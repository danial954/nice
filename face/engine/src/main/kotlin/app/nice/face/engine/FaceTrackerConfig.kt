package app.nice.face.engine

import app.nice.face.geometry.OneEuroParams

/** Tunables of the live face tracker and its camera (defaults from the spec). */
data class FaceTrackerConfig(
    val modelAssetPath: String = "face_landmarker.task",
    val minDetectionConfidence: Float = 0.5f,
    val minPresenceConfidence: Float = 0.5f,
    val minTrackingConfidence: Float = 0.5f,
    val smoothing: OneEuroParams = OneEuroParams(minCutoff = 1.0, beta = 0.01),
    /** Analysis frames are about this size (4:3), the preview uses the same aspect ratio. */
    val analysisSize: AnalysisSize = AnalysisSize.VGA,
    /**
     * Camera frame-rate target: the auto-exposure range is chosen with
     * [chooseFrameRateRange]; null leaves the camera's default range (which may fall to
     * 15 fps or lower indoors).
     */
    val targetCameraFps: Int? = 30,
    /** Which delegates may run the model; [DelegatePolicy.AUTO] benchmarks both. */
    val delegatePolicy: DelegatePolicy = DelegatePolicy.AUTO,
    /** Facial transformation matrix (head pose); used by the phase-3 face frame. */
    val outputTransform: Boolean = true,
    /** Expression blendshapes; only the capture guide uses them (neutral-expression check). */
    val outputBlendshapes: Boolean = false,
    /**
     * Mirror landmark x like a selfie preview (front camera). The rear camera's preview is not
     * mirrored, so capture with the rear camera turns this off.
     */
    val mirrorX: Boolean = true,
    /**
     * Light and sharpness of the face crop per detection ([FaceFrame.faceStats]), resampled to
     * this width; null = off (only the capture guide uses it).
     */
    val faceStatsWidth: Int? = null,
    /**
     * What happens to a camera frame that arrives while a detection is still running. WAIT is
     * the default: measured on a Redmi Note 12 Pro (GPU) it gave 30 detections/s at 28 ms
     * against 14–19/s with DROP, because the detector never idles and the GPU stays clocked up.
     */
    val busyFrames: BusyFramePolicy = BusyFramePolicy.WAIT,
    /** Weight of the newest sample in the fps / timing averages. */
    val statsSmoothing: Float = 0.1f,
    /** A detection that never reports back is given up after this long. */
    val stuckDetectionMillis: Long = 1_000,
)

/** Analysis frame sizes (4:3, upright landscape numbers; portrait frames are swapped). */
enum class AnalysisSize(val width: Int, val height: Int) {
    QVGA(320, 240),
    VGA(640, 480),
}

/** Which MediaPipe delegates the tracker may use. */
enum class DelegatePolicy(val delegates: List<EngineDelegate>) {
    AUTO(EngineDelegate.entries),
    GPU_ONLY(listOf(EngineDelegate.GPU)),
    CPU_ONLY(listOf(EngineDelegate.CPU)),
}

/** Handling of camera frames that arrive while the detector is busy. */
enum class BusyFramePolicy {
    /** Close the frame; the next detection starts with the next camera frame (freshest frame). */
    DROP,

    /**
     * Hold the frame until the detector is free and send it at once, so the detector never
     * waits for the camera (highest detection rate, the frame is a little older).
     */
    WAIT,
}
