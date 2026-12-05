package app.nice.face.engine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import android.util.Log
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import app.nice.face.geometry.OneEuroFilterBank
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Live face tracking: CameraX analysis frames → MediaPipe Face Landmarker (LIVE_STREAM,
 * GPU delegate with automatic CPU fallback) → One Euro smoothing → [frames].
 *
 * Frames are processed one at a time; frames that arrive while a detection is running are
 * dropped (never queued), so latency stays low. The model is loaded lazily on the analysis
 * thread, never on the main thread. Nothing here touches the UI.
 */
class FaceTracker(
    context: Context,
    private val config: FaceTrackerConfig = FaceTrackerConfig(),
) : ImageAnalysis.Analyzer, AutoCloseable {

    private val appContext = context.applicationContext
    private val _frames = MutableStateFlow<FaceFrame?>(null)
    private val _stats = MutableStateFlow(EngineStats())

    /** Latest smoothed face, or null when no face is visible. */
    val frames: StateFlow<FaceFrame?> = _frames.asStateFlow()

    /** fps, detection time and active delegate, for the debug overlay. */
    val stats: StateFlow<EngineStats> = _stats.asStateFlow()

    @Volatile private var landmarker: FaceLandmarker? = null
    @Volatile private var delegate: EngineDelegate? = null
    @Volatile private var closed = false
    private val busy = AtomicBoolean(false)
    @Volatile private var sentAtNanos = 0L
    @Volatile private var sentAtMillis = 0L
    private var lastTimestamp = 0L
    private var lastResultNanos = 0L
    private var filter: OneEuroFilterBank? = null
    @Volatile private var frameWidth = 0
    @Volatile private var frameHeight = 0

    override fun analyze(image: ImageProxy) {
        try {
            if (closed) return
            if (busy.get() && SystemClock.uptimeMillis() - sentAtMillis < config.stuckDetectionMillis) return
            val detector = landmarker ?: createLandmarker() ?: return
            val bitmap = image.toUprightMirroredBitmap()
            frameWidth = bitmap.width
            frameHeight = bitmap.height
            val timestamp = maxOf(SystemClock.uptimeMillis(), lastTimestamp + 1)
            lastTimestamp = timestamp
            busy.set(true)
            sentAtNanos = System.nanoTime()
            sentAtMillis = timestamp
            detector.detectAsync(BitmapImageBuilder(bitmap).build(), timestamp)
        } catch (e: RuntimeException) {
            busy.set(false)
            Log.w(TAG, "Face detection failed on this frame", e)
        } finally {
            image.close()
        }
    }

    private fun createLandmarker(): FaceLandmarker? {
        // GPU first; any failure (unsupported GPU, driver issue) falls back to CPU.
        val order = if (delegate == EngineDelegate.CPU) listOf(EngineDelegate.CPU) else EngineDelegate.entries
        for (candidate in order) {
            val created = runCatching { buildLandmarker(candidate) }
                .onFailure { Log.w(TAG, "Face Landmarker unavailable on $candidate", it) }
                .getOrNull()
            if (created != null) {
                landmarker = created
                delegate = candidate
                _stats.value = _stats.value.copy(delegate = candidate)
                return created
            }
        }
        return null
    }

    private fun buildLandmarker(candidate: EngineDelegate): FaceLandmarker {
        val base = BaseOptions.builder()
            .setModelAssetPath(config.modelAssetPath)
            .setDelegate(if (candidate == EngineDelegate.GPU) Delegate.GPU else Delegate.CPU)
            .build()
        val options = FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(base)
            .setRunningMode(RunningMode.LIVE_STREAM)
            .setNumFaces(1)
            .setMinFaceDetectionConfidence(config.minDetectionConfidence)
            .setMinFacePresenceConfidence(config.minPresenceConfidence)
            .setMinTrackingConfidence(config.minTrackingConfidence)
            .setOutputFaceBlendshapes(true)
            .setOutputFacialTransformationMatrixes(true)
            .setResultListener(::onResult)
            .setErrorListener(::onError)
            .build()
        return FaceLandmarker.createFromOptions(appContext, options)
    }

    @Suppress("UNUSED_PARAMETER")
    private fun onResult(result: FaceLandmarkerResult, input: MPImage) {
        val now = System.nanoTime()
        updateStats(now)
        busy.set(false)
        val face = result.faceLandmarks().firstOrNull()
        if (face == null) {
            filter?.reset()
            _frames.value = null
            return
        }
        val width = frameWidth.toFloat()
        val height = frameHeight.toFloat()
        val points = FloatArray(face.size * 3)
        face.forEachIndexed { i, landmark ->
            points[i * 3] = landmark.x() * width
            points[i * 3 + 1] = landmark.y() * height
            points[i * 3 + 2] = landmark.z() * width
        }
        val bank = filter?.takeIf { it.size == points.size }
            ?: OneEuroFilterBank(points.size, config.smoothing).also { filter = it }
        bank.filter(points, result.timestampMs() / MILLIS_PER_SECOND)
        _frames.value = FaceFrame(
            points = points,
            imageWidth = frameWidth,
            imageHeight = frameHeight,
            transform = result.facialTransformationMatrixes().orElse(null)?.firstOrNull(),
            timestampMillis = result.timestampMs(),
        )
    }

    private fun updateStats(now: Long) {
        val k = config.statsSmoothing
        val previous = _stats.value
        val detection = (now - sentAtNanos) / NANOS_PER_MILLI
        val fps = if (lastResultNanos == 0L) 0f else NANOS_PER_SECOND / (now - lastResultNanos)
        lastResultNanos = now
        _stats.value = previous.copy(
            framesPerSecond = smooth(previous.framesPerSecond, fps, k),
            detectionMillis = smooth(previous.detectionMillis, detection, k),
        )
    }

    private fun smooth(previous: Float, sample: Float, k: Float): Float =
        if (previous == 0f) sample else previous + k * (sample - previous)

    private fun onError(error: RuntimeException) {
        Log.w(TAG, "Face Landmarker error on $delegate", error)
        busy.set(false)
        if (delegate == EngineDelegate.GPU) {
            // GPU failed at run time: rebuild on CPU for the next frame.
            landmarker?.close()
            landmarker = null
            delegate = EngineDelegate.CPU
        }
    }

    override fun close() {
        closed = true
        landmarker?.close()
        landmarker = null
    }

    /** RGBA frame → upright and mirrored like the front-camera preview. */
    private fun ImageProxy.toUprightMirroredBitmap(): Bitmap {
        val source = toBitmap()
        val matrix = Matrix().apply {
            postRotate(imageInfo.rotationDegrees.toFloat())
            postScale(-1f, 1f)
        }
        return Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, false)
    }

    private companion object {
        const val TAG = "FaceTracker"
        const val MILLIS_PER_SECOND = 1000.0
        const val NANOS_PER_MILLI = 1_000_000f
        const val NANOS_PER_SECOND = 1_000_000_000f
    }
}
