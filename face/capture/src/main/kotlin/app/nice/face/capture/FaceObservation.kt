package app.nice.face.capture

import app.nice.face.geometry.FacePose
import kotlin.math.hypot

/** An axis-aligned box in normalised image coordinates (0–1, x right, y down). */
data class NormBox(val left: Float, val top: Float, val right: Float, val bottom: Float) {
    val width: Float get() = right - left
    val height: Float get() = bottom - top
    val centreX: Float get() = (left + right) / 2f
    val centreY: Float get() = (top + bottom) / 2f

    /** This box grown by [fraction] of its size on every side, clipped to the image. */
    fun expanded(fraction: Float): NormBox = NormBox(
        (left - width * fraction).coerceAtLeast(0f),
        (top - height * fraction).coerceAtLeast(0f),
        (right + width * fraction).coerceAtMost(1f),
        (bottom + height * fraction).coerceAtMost(1f),
    )
}

/**
 * Head pose and framing of one detection, as capture needs them.
 *
 * @property yaw see [CaptureView]: positive = subject turned to their left (right side shown).
 * @property box face landmarks' bounding box in the image as given (mirrored if the preview is).
 * @property irisDiameterPx largest visible iris diameter, or null without iris landmarks.
 */
data class FaceObservation(
    val yaw: Float,
    val pitch: Float,
    val roll: Float,
    val box: NormBox,
    val irisDiameterPx: Float?,
    val imageWidth: Int,
    val imageHeight: Int,
)

/** MediaPipe blendshape scores capture cares about (0–1). */
data class Expression(
    val smile: Float,
    val jawOpen: Float,
    val blinkLeft: Float,
    val blinkRight: Float,
) {
    companion object {
        /** MediaPipe category names. */
        val CATEGORIES = listOf("mouthSmileLeft", "mouthSmileRight", "jawOpen", "eyeBlinkLeft", "eyeBlinkRight")

        /** From MediaPipe blendshapes by category name; missing categories count as 0. */
        fun from(scores: Map<String, Float>): Expression = Expression(
            smile = ((scores["mouthSmileLeft"] ?: 0f) + (scores["mouthSmileRight"] ?: 0f)) / 2f,
            jawOpen = scores["jawOpen"] ?: 0f,
            blinkLeft = scores["eyeBlinkLeft"] ?: 0f,
            blinkRight = scores["eyeBlinkRight"] ?: 0f,
        )
    }
}

/** Turns MediaPipe landmarks into a [FaceObservation]. Pure, unit-tested. */
object FaceMeasurer {
    private const val FACE_POINTS = 468
    private const val LANDMARKS_WITH_IRIS = 478

    /** Iris ring landmarks: (a, b) pairs across each iris (horizontal and vertical). */
    private val IRIS_DIAMETERS = listOf(469 to 471, 470 to 472, 474 to 476, 475 to 477)

    /**
     * @param points x, y, z per landmark in pixels (z on the x scale), at least the 468 face points.
     * @param mirrored true if x is mirrored (front-camera preview); the pose is measured on the
     *   un-mirrored face, so yaw keeps its subject-relative meaning for both cameras.
     */
    fun measure(points: FloatArray, imageWidth: Int, imageHeight: Int, mirrored: Boolean): FaceObservation? {
        if (points.size < FACE_POINTS * 3 || imageWidth <= 0 || imageHeight <= 0) return null
        val observed = if (mirrored) {
            points.copyOf().also { p -> for (i in 0 until p.size / 3) p[i * 3] = imageWidth - p[i * 3] }
        } else {
            points
        }
        val pose = FacePose.fit(observed) ?: return null
        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        for (i in 0 until FACE_POINTS) {
            val x = points[i * 3]
            val y = points[i * 3 + 1]
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
        }
        val iris = if (points.size >= LANDMARKS_WITH_IRIS * 3) {
            IRIS_DIAMETERS.maxOf { (a, b) ->
                hypot(points[a * 3] - points[b * 3], points[a * 3 + 1] - points[b * 3 + 1])
            }.takeIf { it > 0f }
        } else {
            null
        }
        return FaceObservation(
            yaw = pose.yawDegrees,
            pitch = pose.pitchDegrees,
            roll = pose.rollDegrees,
            box = NormBox(minX / imageWidth, minY / imageHeight, maxX / imageWidth, maxY / imageHeight),
            irisDiameterPx = iris,
            imageWidth = imageWidth,
            imageHeight = imageHeight,
        )
    }
}
