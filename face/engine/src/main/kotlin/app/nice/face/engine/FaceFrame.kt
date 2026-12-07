package app.nice.face.engine

import app.nice.face.capture.FaceImageStats

/**
 * One smoothed face detection. Coordinates are in pixels of the upright analysis image
 * ([imageWidth] × [imageHeight]), mirrored when [mirrored] (front camera) — the orientation the
 * user sees in the preview.
 *
 * @property points x, y, z per landmark (z uses the x scale; negative = towards the camera).
 * @property transform facial transformation matrix (4×4, column-major) in the camera's own,
 *   un-mirrored space, or null if unavailable. Only [points] are mirrored.
 * @property blendshapes MediaPipe expression scores by category name, if requested.
 * @property faceStats light and sharpness of the face crop, if requested.
 */
class FaceFrame(
    val points: FloatArray,
    val imageWidth: Int,
    val imageHeight: Int,
    val transform: FloatArray?,
    val timestampMillis: Long,
    val mirrored: Boolean = true,
    val blendshapes: Map<String, Float>? = null,
    val faceStats: FaceImageStats? = null,
) {
    val landmarkCount: Int get() = points.size / 3

    fun x(index: Int): Float = points[index * 3]

    fun y(index: Int): Float = points[index * 3 + 1]

    fun z(index: Int): Float = points[index * 3 + 2]
}

/** Which MediaPipe delegate runs the model. */
enum class EngineDelegate { GPU, CPU }

/** Live numbers for the debug overlay. */
data class EngineStats(
    /** Frames the camera captures per second (measured on the camera, before analysis). */
    val cameraFps: Float = 0f,
    /** The camera's auto-exposure frame-rate range, or null for the camera's default. */
    val cameraFpsRange: IntRange? = null,
    /** Detection results per second. */
    val detectionFps: Float = 0f,
    /** Time from handing a frame to MediaPipe until its result arrives. */
    val detectionMillis: Float = 0f,
    /** Time to turn a camera frame into the model input (copy into the reused bitmap). */
    val prepMillis: Float = 0f,
    /**
     * Time the detector sits idle between a result and the next frame it is given: waiting for
     * the camera. detection ms + idle ms ≈ 1000 / detection fps.
     */
    val idleMillis: Float = 0f,
    val delegate: EngineDelegate? = null,
    /** Size of the upright analysis frames, 0 until the first frame. */
    val frameWidth: Int = 0,
    val frameHeight: Int = 0,
)
