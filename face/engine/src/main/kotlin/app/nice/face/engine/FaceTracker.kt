package app.nice.face.engine

import android.content.Context
import android.graphics.Bitmap
import android.os.SystemClock
import android.util.Log
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import app.nice.face.capture.FaceImageStats
import app.nice.face.capture.ImageQuality
import app.nice.face.capture.NormBox
import app.nice.face.geometry.OneEuroFilterBank
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * Live face tracking: CameraX analysis frames → MediaPipe Face Landmarker (LIVE_STREAM) →
 * One Euro smoothing → [frames].
 *
 * - Delegate: [DelegateSelector] benchmarks the delegates [FaceTrackerConfig.delegatePolicy]
 *   allows, keeps the faster one and switches when it throttles; a delegate that fails is dropped.
 * - One detection in flight. A frame that arrives meanwhile is dropped or held until the
 *   detector is free ([FaceTrackerConfig.busyFrames]); frames are never queued.
 * - Input: upright RGBA frames (rotated by CameraX) copied into one reused bitmap; the
 *   front-camera mirroring is applied to the landmark coordinates, not to pixels.
 * - Optional outputs (transformation matrix, blendshapes) are requested only when configured.
 * - The model is loaded on the analysis thread, never on the main thread. No UI here.
 * - [reconfigure] takes effect on the analysis thread between two detections.
 * - As a [CameraFrameListener] it also measures the camera's own frame rate.
 */
class FaceTracker(
    context: Context,
    initialConfig: FaceTrackerConfig = FaceTrackerConfig(),
) : ImageAnalysis.Analyzer, CameraFrameListener, AutoCloseable {

    private val appContext = context.applicationContext
    private val _frames = MutableStateFlow<FaceFrame?>(null)
    private val _stats = MutableStateFlow(EngineStats())

    /** Latest smoothed face, or null when no face is visible. */
    val frames: StateFlow<FaceFrame?> = _frames.asStateFlow()

    /** Camera and detection rates, timings and the active delegate, for the debug overlay. */
    val stats: StateFlow<EngineStats> = _stats.asStateFlow()

    /** The configuration in use (a [reconfigure] request is applied before the next detection). */
    @Volatile var config: FaceTrackerConfig = initialConfig
        private set

    @Volatile private var pendingConfig: FaceTrackerConfig? = null
    @Volatile private var landmarker: FaceLandmarker? = null
    @Volatile private var delegate: EngineDelegate? = null
    private val selectorLock = Any()
    private var selector = DelegateSelector(initialConfig.delegatePolicy.delegates)
    @Volatile private var requestedDelegate: EngineDelegate = selector.current
    private var input: Bitmap? = null
    private var packed: ByteBuffer? = null
    private var cropPixels: IntArray? = null
    @Volatile private var closed = false

    // Detector state: busy from detectAsync until its result or error; waiters use idleLock.
    private val busy = AtomicBoolean(false)
    private val idleLock = Object()
    @Volatile private var sentAtNanos = 0L
    @Volatile private var sentAtMillis = 0L
    @Volatile private var sentDelegate: EngineDelegate? = null
    @Volatile private var lastResultNanos = 0L
    @Volatile private var prepNanos = 0L
    @Volatile private var idleNanos = 0L
    private var lastTimestamp = 0L
    private var filter: OneEuroFilterBank? = null
    @Volatile private var frameWidth = 0
    @Volatile private var frameHeight = 0

    // Rates: camera frames (camera thread), detection results (MediaPipe thread).
    private val cameraRate = RateMeter()
    private val detectionRate = RateMeter()

    /** Requests a new configuration; applied on the analysis thread before the next detection. */
    fun reconfigure(newConfig: FaceTrackerConfig) {
        if (newConfig != config || pendingConfig != null) pendingConfig = newConfig
    }

    override fun analyze(image: ImageProxy) {
        try {
            if (closed || !awaitDetector()) return
            applyPendingConfig()
            if (landmarker != null && delegate != requestedDelegate) {
                landmarker?.close()
                landmarker = null
            }
            val detector = landmarker ?: createLandmarker() ?: return
            val prepStart = System.nanoTime()
            val bitmap = image.copyIntoInput()
            frameWidth = bitmap.width
            frameHeight = bitmap.height
            val timestamp = maxOf(SystemClock.uptimeMillis(), lastTimestamp + 1)
            lastTimestamp = timestamp
            val sendNanos = System.nanoTime()
            prepNanos = sendNanos - prepStart
            idleNanos = if (lastResultNanos == 0L) 0L else (prepStart - lastResultNanos).coerceAtLeast(0L)
            busy.set(true)
            sentAtNanos = sendNanos
            sentAtMillis = timestamp
            sentDelegate = delegate
            detector.detectAsync(BitmapImageBuilder(bitmap).build(), timestamp)
        } catch (e: RuntimeException) {
            markIdle()
            Log.w(TAG, "Face detection failed on this frame", e)
        } finally {
            image.close()
        }
    }

    /**
     * True if a new detection may start now. A busy detector either drops this frame or, with
     * [BusyFramePolicy.WAIT], blocks the analysis thread until it is free. A detection that
     * never reports back is given up after [FaceTrackerConfig.stuckDetectionMillis].
     */
    private fun awaitDetector(): Boolean {
        if (!busy.get()) return true
        val limit = config.stuckDetectionMillis
        if (config.busyFrames == BusyFramePolicy.DROP) return SystemClock.uptimeMillis() - sentAtMillis >= limit
        synchronized(idleLock) {
            while (busy.get() && !closed) {
                val remaining = limit - (SystemClock.uptimeMillis() - sentAtMillis)
                if (remaining <= 0) return true
                idleLock.wait(remaining)
            }
        }
        return !closed
    }

    private fun markIdle() {
        busy.set(false)
        synchronized(idleLock) { idleLock.notifyAll() }
    }

    /** Applies a [reconfigure] request; runs on the analysis thread while no detection is running. */
    private fun applyPendingConfig() {
        val next = pendingConfig ?: return
        pendingConfig = null
        val previous = config
        config = next
        landmarker?.close()
        landmarker = null
        if (next.delegatePolicy != previous.delegatePolicy) {
            synchronized(selectorLock) {
                selector = DelegateSelector(next.delegatePolicy.delegates)
                requestedDelegate = selector.current
            }
        }
        filter = null
        lastResultNanos = 0L
        synchronized(detectionRate) { detectionRate.reset() }
        _frames.value = null
        _stats.update { it.copy(detectionFps = 0f, detectionMillis = 0f, prepMillis = 0f, idleMillis = 0f, delegate = null) }
    }

    /** Creates the landmarker on [requestedDelegate]; a delegate that cannot start is dropped. */
    private fun createLandmarker(): FaceLandmarker? {
        while (true) {
            val candidate = requestedDelegate
            val created = runCatching { buildLandmarker(candidate) }
                .onFailure { Log.w(TAG, "Face Landmarker unavailable on $candidate", it) }
                .getOrNull()
            if (created != null) {
                landmarker = created
                delegate = candidate
                _stats.update { it.copy(delegate = candidate) }
                return created
            }
            requestedDelegate = synchronized(selectorLock) { selector.markUnavailable(candidate) } ?: return null
        }
    }

    private fun buildLandmarker(candidate: EngineDelegate): FaceLandmarker {
        val config = config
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
            .setOutputFaceBlendshapes(config.outputBlendshapes)
            .setOutputFacialTransformationMatrixes(config.outputTransform)
            .setResultListener(::onResult)
            .setErrorListener(::onError)
            .build()
        return FaceLandmarker.createFromOptions(appContext, options)
    }

    @Suppress("UNUSED_PARAMETER")
    private fun onResult(result: FaceLandmarkerResult, input: MPImage) {
        val now = System.nanoTime()
        val detectionMillis = (now - sentAtNanos) / NANOS_PER_MILLI
        val imageWidth = frameWidth
        val imageHeight = frameHeight
        // Before markIdle: the analysis thread may overwrite the input bitmap once it is idle.
        val faceStats = config.faceStatsWidth?.let { width ->
            result.faceLandmarks().firstOrNull()?.let { faceCropStats(it, width) }
        }
        updateStats(now, detectionMillis)
        sentDelegate?.let { used ->
            synchronized(selectorLock) { selector.onDetection(used, detectionMillis) }?.let { requestedDelegate = it }
        }
        lastResultNanos = now
        markIdle()
        val face = result.faceLandmarks().firstOrNull()
        if (face == null) {
            filter?.reset()
            _frames.value = null
            return
        }
        val width = imageWidth.toFloat()
        val height = imageHeight.toFloat()
        val mirror = config.mirrorX
        val points = FloatArray(face.size * 3)
        face.forEachIndexed { i, landmark ->
            points[i * 3] = (if (mirror) 1f - landmark.x() else landmark.x()) * width // like the preview
            points[i * 3 + 1] = landmark.y() * height
            points[i * 3 + 2] = landmark.z() * width
        }
        val bank = filter?.takeIf { it.size == points.size }
            ?: OneEuroFilterBank(points.size, config.smoothing).also { filter = it }
        bank.filter(points, result.timestampMs() / MILLIS_PER_SECOND)
        val transform = if (config.outputTransform) {
            result.facialTransformationMatrixes().orElse(null)?.firstOrNull()
        } else {
            null
        }
        val blendshapes = if (config.outputBlendshapes) {
            result.faceBlendshapes().orElse(null)?.firstOrNull()?.associate { it.categoryName() to it.score() }
        } else {
            null
        }
        _frames.value = FaceFrame(
            points = points,
            imageWidth = imageWidth,
            imageHeight = imageHeight,
            transform = transform,
            timestampMillis = result.timestampMs(),
            mirrored = mirror,
            blendshapes = blendshapes,
            faceStats = faceStats,
        )
    }

    /** Light and sharpness of the face's bounding box in the input bitmap (analysis thread idle). */
    private fun faceCropStats(face: List<NormalizedLandmark>, targetWidth: Int): FaceImageStats? {
        val bitmap = input ?: return null
        var minX = 1f
        var minY = 1f
        var maxX = 0f
        var maxY = 0f
        for (i in 0 until minOf(face.size, FACE_POINTS)) {
            val p = face[i]
            minX = minOf(minX, p.x()); maxX = maxOf(maxX, p.x())
            minY = minOf(minY, p.y()); maxY = maxOf(maxY, p.y())
        }
        val x0 = (minX.coerceIn(0f, 1f) * bitmap.width).toInt()
        val y0 = (minY.coerceIn(0f, 1f) * bitmap.height).toInt()
        val w = (maxX.coerceIn(0f, 1f) * bitmap.width).toInt() - x0
        val h = (maxY.coerceIn(0f, 1f) * bitmap.height).toInt() - y0
        if (w < 2 || h < 2) return null
        val pixels = cropPixels?.takeIf { it.size >= w * h } ?: IntArray(w * h).also { cropPixels = it }
        bitmap.getPixels(pixels, 0, w, x0, y0, w, h)
        return ImageQuality.sampleLuma(pixels, w, h, FULL_BOX, targetWidth)?.analyze()
    }

    private fun updateStats(now: Long, detection: Float) {
        val k = config.statsSmoothing
        val fps = synchronized(detectionRate) { detectionRate.tick(now) }
        _stats.update { previous ->
            previous.copy(
                detectionFps = fps,
                detectionMillis = smoothed(previous.detectionMillis, detection, k),
                prepMillis = smoothed(previous.prepMillis, prepNanos / NANOS_PER_MILLI, k),
                idleMillis = smoothed(previous.idleMillis, idleNanos / NANOS_PER_MILLI, k),
                delegate = delegate,
                frameWidth = frameWidth,
                frameHeight = frameHeight,
            )
        }
    }

    private fun onError(error: RuntimeException) {
        Log.w(TAG, "Face Landmarker error on $delegate", error)
        markIdle()
        // A delegate that fails at run time is dropped; the next frame rebuilds on another one.
        val failed = delegate ?: return
        synchronized(selectorLock) { selector.markUnavailable(failed) }?.let { requestedDelegate = it }
    }

    override fun onCameraStarted(fpsRange: IntRange?) {
        synchronized(cameraRate) { cameraRate.reset() }
        _stats.update { it.copy(cameraFps = 0f, cameraFpsRange = fpsRange) }
    }

    override fun onCameraFrame(timestampNanos: Long) {
        val previous = _stats.value.cameraFps
        val fps = synchronized(cameraRate) { cameraRate.tick(timestampNanos) }
        // Publish only visible changes: the overlay need not redraw for every camera frame.
        if (abs(fps - previous) >= CAMERA_FPS_STEP) _stats.update { it.copy(cameraFps = fps) }
    }

    override fun close() {
        closed = true
        synchronized(idleLock) { idleLock.notifyAll() }
        landmarker?.close()
        landmarker = null
    }

    /** Copies the upright RGBA frame into the reused input bitmap (no per-frame allocation). */
    private fun ImageProxy.copyIntoInput(): Bitmap {
        val plane = planes[0]
        val bitmap = input?.takeIf { it.width == width && it.height == height }
            ?: Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { input = it }
        val rowBytes = width * BYTES_PER_PIXEL
        val source = plane.buffer.apply { rewind() }
        if (plane.rowStride == rowBytes) {
            bitmap.copyPixelsFromBuffer(source)
        } else {
            // Rows are padded: pack them first.
            val target = packed?.takeIf { it.capacity() == rowBytes * height }
                ?: ByteBuffer.allocateDirect(rowBytes * height).also { packed = it }
            target.clear()
            for (row in 0 until height) {
                source.limit(row * plane.rowStride + rowBytes)
                source.position(row * plane.rowStride)
                target.put(source)
            }
            target.flip()
            bitmap.copyPixelsFromBuffer(target)
        }
        return bitmap
    }

    private companion object {
        const val TAG = "FaceTracker"
        const val BYTES_PER_PIXEL = 4
        const val MILLIS_PER_SECOND = 1000.0
        const val NANOS_PER_MILLI = 1_000_000f
        const val CAMERA_FPS_STEP = 0.5f
        const val FACE_POINTS = 468
        val FULL_BOX = NormBox(0f, 0f, 1f, 1f)
    }
}

/** Receives the camera's own frame timing from [LiveCamera] (independent of analysis). */
interface CameraFrameListener {
    /** The camera (re)started; [fpsRange] is the auto-exposure frame-rate range in use, if set. */
    fun onCameraStarted(fpsRange: IntRange?)

    /** One frame was captured at [timestampNanos] (sensor timestamp). Called on a camera thread. */
    fun onCameraFrame(timestampNanos: Long)
}
