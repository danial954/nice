package app.nice.face.engine

import android.content.Context
import android.util.Log
import android.util.Size
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Binds the front camera: a 4:3 preview into a [PreviewView] and 4:3 analysis frames
 * (about 640×480, RGBA, latest-only) into an [ImageAnalysis.Analyzer] on its own thread.
 * Preview and analysis share the aspect ratio, so landmarks map onto the preview exactly.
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
    fun bind(
        owner: LifecycleOwner,
        previewView: PreviewView,
        analyzer: ImageAnalysis.Analyzer,
        onError: (Throwable) -> Unit,
    ) {
        val future = ProcessCameraProvider.getInstance(appContext)
        future.addListener({
            if (released) return@addListener
            try {
                val cameraProvider = future.get()
                val newPreview = Preview.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                            .build(),
                    )
                    .build()
                    .also { it.surfaceProvider = previewView.surfaceProvider }
                val newAnalysis = ImageAnalysis.Builder()
                    .setResolutionSelector(
                        ResolutionSelector.Builder()
                            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                            .setResolutionStrategy(
                                ResolutionStrategy(
                                    Size(config.analysisWidth, config.analysisHeight),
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

    private companion object {
        const val TAG = "LiveCamera"
    }
}
