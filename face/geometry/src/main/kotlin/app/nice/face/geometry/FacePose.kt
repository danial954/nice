package app.nice.face.geometry

import kotlin.math.atan2
import kotlin.math.hypot

/**
 * The face-local 3D coordinate frame of one detection, in which procedures work.
 *
 * Built from landmarks in **observed space**: image pixels of the upright, un-mirrored camera
 * frame (x right, y down) with MediaPipe's depth z on the x scale (positive = away from the
 * camera). A weighted similarity fit of MediaPipe's canonical face onto the landmarks gives the
 * face's axes; the origin is the midpoint between the inner eye corners and the unit is the
 * "face millimetre", calibrated from the inter-canthal distance ([interCanthalMm]).
 *
 * Face-local axes: +X towards the subject's left, +Y up, +Z out of the face (towards the viewer
 * when the face looks at the camera). This is the same frame the procedure JSON limits use.
 *
 * Pure Kotlin: unit-tested.
 */
class FacePose private constructor(
    /** Face-local axes as unit vectors in observed space. */
    val xAxis: Vec3,
    val yAxis: Vec3,
    val zAxis: Vec3,
    /** Face-local origin in observed space. */
    val origin: Vec3,
    /** Observed-space pixels per face millimetre. */
    val pixelsPerMm: Float,
) {
    /**
     * Head turn in degrees: 0 facing the camera, positive when the face turns towards image +x
     * (the subject's left in an un-mirrored image), ±90 in full profile.
     */
    val yawDegrees: Float get() = Math.toDegrees(atan2(zAxis.x, -zAxis.z).toDouble()).toFloat()

    /** Head tilt in degrees: positive when the subject looks up. */
    val pitchDegrees: Float
        get() = Math.toDegrees(atan2(-zAxis.y, hypot(zAxis.x, zAxis.z)).toDouble()).toFloat()

    /**
     * Head roll in degrees (tilt in the image plane): positive when the head leans towards the
     * subject's left shoulder (the subject's left side moves down in the image).
     */
    val rollDegrees: Float
        get() = Math.toDegrees(atan2(xAxis.y, hypot(xAxis.x, xAxis.z)).toDouble()).toFloat()

    /** Observed-space point → face-local millimetres. */
    fun toLocal(p: Vec3): Vec3 {
        val d = p - origin
        return Vec3(d dot xAxis, d dot yAxis, d dot zAxis) / pixelsPerMm
    }

    /** Face-local millimetres → observed-space point. */
    fun toObserved(local: Vec3): Vec3 = origin + localDeltaToObserved(local)

    /** A face-local displacement (millimetres) → observed-space displacement (pixels). */
    fun localDeltaToObserved(d: Vec3): Vec3 = (xAxis * d.x + yAxis * d.y + zAxis * d.z) * pixelsPerMm

    companion object {
        /** Default inter-canthal distance (spec: 32 mm, configurable). */
        const val DEFAULT_INTER_CANTHAL_MM = 32f

        /**
         * Fits the pose to [points] (x, y, z per landmark in observed space, at least the 468
         * face landmarks). Returns null for a degenerate detection.
         */
        fun fit(points: FloatArray, interCanthalMm: Float = DEFAULT_INTER_CANTHAL_MM): FacePose? {
            require(points.size >= CanonicalFaceMesh.VERTEX_COUNT * 3) { "Need the 468 face landmarks" }
            val indices = CanonicalFaceMesh.basisIndices
            val source = indices.map { CanonicalFaceMesh.vertex(it) }
            val target = indices.map { point(points, it) }
            val fit = runCatching { RigidFit.fit(source, target, CanonicalFaceMesh.basisWeights) }.getOrNull() ?: return null
            val right = point(points, CanonicalFaceMesh.INNER_CANTHUS_RIGHT)
            val left = point(points, CanonicalFaceMesh.INNER_CANTHUS_LEFT)
            val icdPixels = right.distanceTo(left)
            if (icdPixels < EPSILON || fit.scale <= 0f) return null
            return FacePose(
                xAxis = fit.xAxis.normalized(),
                yAxis = fit.yAxis.normalized(),
                zAxis = fit.zAxis.normalized(),
                origin = (right + left) * 0.5f,
                pixelsPerMm = icdPixels / interCanthalMm,
            )
        }

        internal fun point(points: FloatArray, index: Int) =
            Vec3(points[index * 3], points[index * 3 + 1], points[index * 3 + 2])
    }
}
