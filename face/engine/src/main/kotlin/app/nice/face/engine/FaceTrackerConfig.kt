package app.nice.face.engine

import app.nice.face.geometry.OneEuroParams

/** Tunables of the live face tracker (defaults from the spec). */
data class FaceTrackerConfig(
    val modelAssetPath: String = "face_landmarker.task",
    val minDetectionConfidence: Float = 0.5f,
    val minPresenceConfidence: Float = 0.5f,
    val minTrackingConfidence: Float = 0.5f,
    val smoothing: OneEuroParams = OneEuroParams(minCutoff = 1.0, beta = 0.01),
    /** Analysis frames are about this size (4:3), the preview uses the same aspect ratio. */
    val analysisWidth: Int = 640,
    val analysisHeight: Int = 480,
    /** Weight of the newest sample in the fps / timing averages. */
    val statsSmoothing: Float = 0.1f,
    /** A detection that never reports back is given up after this long. */
    val stuckDetectionMillis: Long = 1_000,
)
