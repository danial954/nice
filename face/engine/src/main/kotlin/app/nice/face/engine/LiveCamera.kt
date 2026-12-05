package app.nice.face.engine

import android.content.Context
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.util.Log
import android.util.Range
import android.util.Size
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Binds the front camera: a 4:3 preview into a [Preview.SurfaceProvider] (the GL `LiveFaceView`,
 * or a plain `PreviewView`) and 4:3 analysis frames
 * ([FaceTrackerConfig.analysisSize], RGBA, latest-only) into an [ImageAnalysis.Analyzer] on its
 * own thread. Preview and analysis share the aspect ratio, so landmarks map onto the preview
 * exactly.
 *
 * The auto-exposure frame-rate range is pinned towards [FaceTrackerConfig.targetCameraFps] (see
 * [chooseFrameRateRange]); the camera's real frame rate is reported to a [CameraFrameListener].
 */
class LiveCamera(
    context: Context,
    private val config: FaceTrackerConfig = FaceTrackerConfig(),
) {
    private val appContext = context.applicationContext
    private val analysisExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private var provider: ProcessCameraProvider? = null
    private var preview: Preview? = null
    private var analysis: ImageAnalysis? = null
    private var released = false

    /** Starts the camera; [onError] runs on the main thread if no front camera can be opened. */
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
                val fpsRange = config.targetCameraFps?.let { target ->
                    chooseFrameRateRange(cameraProvider.frontFrameRateRanges(), target)
                }
                val previewBuilder = Preview.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                            .build(),
                    )
                Camera2Interop.Extender(previewBuilder).apply {
                    if (fpsRange != null) {
                        setCaptureRequestOption(
                            CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE,
                            Range(fpsRange.first, fpsRange.last),
                        )
                    }
                    if (frameListener != null) setSessionCaptureCallback(FrameTimer(frameListener))
                }
                val newPreview = previewBuilder.build().also { it.surfaceProvider = surfaceProvider }
                val size = config.analysisSize
                val newAnalysis = ImageAnalysis.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                            .setResolutionStrategy(
                                ResolutionStrategy(
                                    Size(size.width, size.height),
                                    ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER,
                                ),
                            )
                            .build(),
                    )
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                    // CameraX rotates the buffer natively: frames arrive upright.
                    .setOutputImageRotationEnabled(true)
                    .build()
                    .also { it.setAnalyzer(analysisExecutor, analyzer) }
                cameraProvider.unbind(*listOfNotNull(preview, analysis).toTypedArray())
                cameraProvider.bindToLifecycle(owner, CameraSelector.DEFAULT_FRONT_CAMERA, newPreview, newAnalysis)
                provider = cameraProvider
                preview = newPreview
                analysis = newAnalysis
                frameListener?.onCameraStarted(fpsRange)
            } catch (e: Exception) {
                Log.w(TAG, "Front camera unavailable", e)
                onError(e)
            }
        }, ContextCompat.getMainExecutor(appContext))
    }

    /** Stops the camera; call from the main thread. */
    fun release() {
        released = true
        analysis?.clearAnalyzer()
        provider?.unbind(*listOfNotNull(preview, analysis).toTypedArray())
        provider = null
        preview = null
        analysis = null
        analysisExecutor.shutdown()
    }

    /** The auto-exposure frame-rate ranges the default front camera supports. */
    @OptIn(ExperimentalCamera2Interop::class)
    private fun ProcessCameraProvider.frontFrameRateRanges(): List<IntRange> {
        val info = CameraSelector.DEFAULT_FRONT_CAMERA.filter(availableCameraInfos).firstOrNull() ?: return emptyList()
        val ranges = Camera2CameraInfo.from(info)
            .getCameraCharacteristic(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
            ?: return emptyList()
        return ranges.map { it.lower..it.upper }
    }

    /** Reports every completed capture of the repeating preview request. */
    private class FrameTimer(private val listener: CameraFrameListener) : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(
            session: CameraCaptureSession,
            request: CaptureRequest,
            result: TotalCaptureResult,
        ) {
            listener.onCameraFrame(result.get(CaptureResult.SENSOR_TIMESTAMP) ?: System.nanoTime())
        }
    }

    private companion object {
        const val TAG = "LiveCamera"
    }
}
