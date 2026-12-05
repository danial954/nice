package app.nice.procedures.api

import app.nice.face.geometry.Vec3

/**
 * The face as procedures see it: smoothed landmarks expressed in the face-local 3D frame
 * (+X subject's left, +Y up, +Z out of the face; origin between the inner eye corners), in face
 * millimetres.
 *
 * Working in this frame — not in image pixels — keeps a change consistent from every angle.
 *
 * Procedures move **mesh points**: the first [landmarkCount] points are the face landmarks
 * (same indices as MediaPipe's mesh); the engine adds further points between them where a
 * region needs a finer mesh. A procedure should evaluate its displacement field at every point
 * ([pointCount]), not only at landmarks.
 */
interface FaceGeometry {
    val landmarkCount: Int

    /** Landmark [index] in face-local millimetres. */
    fun landmark(index: Int): Vec3

    /** Number of mesh points (>= [landmarkCount]). */
    val pointCount: Int

    /** Mesh point [index] in face-local millimetres; equals [landmark] for a landmark index. */
    fun point(index: Int): Vec3
}

/**
 * Per-point 3D displacement in face-local millimetres. Points not present do not move.
 * Displacements from several active procedures are summed per vertex.
 */
class Displacements(offsets: Map<Int, Vec3> = emptyMap()) {
    private val offsets: Map<Int, Vec3> = offsets.toMap()

    operator fun get(index: Int): Vec3 = offsets[index] ?: Vec3.ZERO

    val indices: Set<Int> get() = offsets.keys

    operator fun plus(other: Displacements): Displacements {
        val merged = offsets.toMutableMap()
        for ((i, d) in other.offsets) merged[i] = (merged[i] ?: Vec3.ZERO) + d
        return Displacements(merged)
    }

    companion object {
        val NONE = Displacements()

        /** Sums the displacements of all active procedures. */
        fun sum(all: List<Displacements>): Displacements = all.fold(NONE) { acc, d -> acc + d }
    }
}
