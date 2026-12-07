package app.nice.face.engine

import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureRequest
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.Surface
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import app.nice.face.capture.DistanceEstimator
import app.nice.face.capture.Lens
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * The guided-capture camera (phase B): front or rear lens, a 4:3 preview, 4:3 analysis frames
 * for the [FaceTracker] (same field of view, so live landmarks map onto preview and still) and a
 * full-resolution 4:3 [ImageCapture] for the stills. The requested zoom is clamped to the lens.
 *
 * Stills are written as JPEG files with an EXIF orientation; they are never mirrored (a front
 * camera still shows the face as others see it, unlike the mirrored preview).
 */
class CaptureCamera(
    context: Context,
    private val lens: Lens,
    private val zoomRatio: Float,
    private val config: FaceTrackerConfig,
) {
    private val appContext = context.applicationContext
    private val analysisExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val captureExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private var provider: ProcessCameraProvider? = null
    private var useCases: List<androidx.camera.core.UseCase> = emptyList()
    private var imageCapture: ImageCapture? = null
    private var camera: Camera? = null
    private var optics: Optics? = null
    @Volatile private var released = false

    private val selector: CameraSelector
        get() = if (lens == Lens.BACK) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA

    /** Lens focal length and sensor size, for the distance estimate. */
    private class Optics(val focalLengthMm: Float, val sensorWidthMm: Float, val sensorHeightMm: Float)

    /** Starts the camera; [onError] runs on the main thread if the lens cannot be opened. */
    @OptIn(ExperimentalCamera2Interop::class)
    fun bind(
        owner: LifecycleOwner,
        surfaceProvider: Preview.SurfaceProvider,
        analyzer: ImageAnalysis.Analyzer,
        frameListener: CameraFrameListener?,
        onError: (Throwable) -> Unit,
    ) {
        val future = ProcessCameraProvider.getInstance(appContext)
        future.addListener({
            if (released) return@addListener
            try {
                val cameraProvider = future.get()
                val info = selector.filter(cameraProvider.availableCameraInfos).firstOrNull()
                    ?: error("No ${lens.name.lowercase()} camera")
                val camera2 = Camera2CameraInfo.from(info)
                val ranges = camera2.getCameraCharacteristic(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
                    ?.map { it.lower..it.upper }.orEmpty()
                val fpsRange = config.targetCameraFps?.let { chooseFrameRateRange(ranges, it) }
                optics = run {
                    val focal = camera2.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.firstOrNull()
                    val sensor = camera2.getCameraCharacteristic(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE)
                    if (focal != null && sensor != null) Optics(focal, sensor.width, sensor.height) else null
                }
                val ratio43 = ResolutionSelector.Builder()
                    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                val previewBuilder = Preview.Builder().setResolutionSelector(ratio43.build())
                Camera2Interop.Extender(previewBuilder).apply {
                    if (fpsRange != null) {
                        setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(fpsRange.first, fpsRange.last))
                    }
                    if (frameListener != null) setSessionCaptureCallback(FrameCounter(frameListener))
                }
                val preview = previewBuilder.build().also { it.surfaceProvider = surfaceProvider }
                val size = config.analysisSize
                val analysis = ImageAnalysis.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                            .setResolutionStrategy(
                                ResolutionStrategy(Size(size.width, size.height), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER),
                            )
                            .build(),
                    )
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                    .setOutputImageRotationEnabled(true)
                    .build()
                    .also { it.setAnalyzer(analysisExecutor, analyzer) }
                val capture = ImageCapture.Builder()
                    .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                            .setResolutionStrategy(ResolutionStrategy.HIGHEST_AVAILABLE_STRATEGY)
                            .build(),
                    )
                    // The capture screen is locked to portrait.
                    .setTargetRotation(Surface.ROTATION_0)
                    .build()
                cameraProvider.unbind(*useCases.toTypedArray())
                val bound = cameraProvider.bindToLifecycle(owner, selector, preview, analysis, capture)
                val maxZoom = bound.cameraInfo.zoomState.value?.maxZoomRatio ?: 1f
                bound.cameraControl.setZoomRatio(zoomRatio.coerceIn(1f, maxZoom))
                provider = cameraProvider
                useCases = listOf(preview, analysis, capture)
                imageCapture = capture
                camera = bound
                frameListener?.onCameraStarted(fpsRange)
            } catch (e: Exception) {
                Log.w(TAG, "Capture camera unavailable", e)
                onError(e)
            }
        }, ContextCompat.getMainExecutor(appContext))
    }

    /**
     * Focal length in pixels of an upright analysis frame of [width] × [height], including the
     * current zoom, or null if the camera does not report its optics.
     */
    fun focalLengthPx(width: Int, height: Int): Float? {
        val o = optics ?: return null
        val zoom = camera?.cameraInfo?.zoomState?.value?.zoomRatio ?: 1f
        return DistanceEstimator.focalLengthPx(o.focalLengthMm, o.sensorWidthMm, o.sensorHeightMm, width, height, zoom)
    }

    /** Takes one full-resolution still into [file]; null if the camera failed or is not ready. */
    suspend fun takePicture(file: File): File? {
        val capture = imageCapture ?: return null
        return suspendCancellableCoroutine { cont ->
            val options = ImageCapture.OutputFileOptions.Builder(file).build()
            capture.takePicture(
                options,
                captureExecutor,
                object : ImageCapture.OnImageSavedCallback {
                    override fun onImageSaved(output: ImageCapture.OutputFileResults) {
                        if (cont.isActive) cont.resume(file)
                    }

                    override fun onError(exception: ImageCaptureException) {
                        Log.w(TAG, "Still capture failed", exception)
                        file.delete()
                        if (cont.isActive) cont.resume(null)
                    }
                },
            )
        }
    }

    /** Stops the camera; call from the main thread. */
    fun release() {
        released = true
        provider?.unbind(*useCases.toTypedArray())
        (useCases.getOrNull(1) as? ImageAnalysis)?.clearAnalyzer()
        provider = null
        useCases = emptyList()
        imageCapture = null
        camera = null
        analysisExecutor.shutdown()
        captureExecutor.shutdown()
    }

    /** Reports every completed capture of the repeating preview request. */
    private class FrameCounter(private val listener: CameraFrameListener) :
        android.hardware.camera2.CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(
            session: android.hardware.camera2.CameraCaptureSession,
            request: CaptureRequest,
            result: android.hardware.camera2.TotalCaptureResult,
        ) {
            listener.onCameraFrame(
                result.get(android.hardware.camera2.CaptureResult.SENSOR_TIMESTAMP) ?: System.nanoTime(),
            )
        }
    }

    private companion object {
        const val TAG = "CaptureCamera"
    }
}
