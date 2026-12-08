package app.nice.face.geometry.template

import app.nice.face.geometry.Vec3
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * The nose template: the visible face surface of the MPFB default human (CC0), subdivided, with
 * its 468 Face Landmarker points (found by running MediaPipe on a render of it), built by
 * `tools/lab/nose_relight/mpfb_template.py` and `template_asset.py` (asset `nose_template.bin`).
 *
 * **Template space**: image-like axes — x right (the subject's left), y down, z towards the
 * camera — in metres. The template is fitted to every photo ([FrontFit], [ProfileFit]); styles
 * deform it in template space.
 *
 * @property vertices x, y, z per vertex.
 * @property triangles three vertex indices per triangle.
 * @property landmarks x, y, z per Face Landmarker point (468).
 * @property landmarkUsable false where the landmark fell into a hole of the template (eye
 *   opening, mouth) — fits leave those points out.
 * @property side the nose outline seen from the side for facing +1 (forward = +z, down = +y):
 *   nasion → pronasale → subnasale, `sidePoints` points (forward, down) by equal arc length, the
 *   pronasale in the middle. Negate forward for facing −1.
 */
class NoseTemplate(
    val vertices: FloatArray,
    val triangles: IntArray,
    val landmarks: FloatArray,
    val landmarkUsable: BooleanArray,
    val side: FloatArray,
) {
    val vertexCount: Int get() = vertices.size / 3
    val triangleCount: Int get() = triangles.size / 3
    val sidePoints: Int get() = side.size / 2

    init {
        require(vertices.size % 3 == 0 && triangles.size % 3 == 0) { "Bad template arrays" }
        require(landmarks.size == landmarkUsable.size * 3) { "Bad landmark arrays" }
        require(side.size % 2 == 0 && sidePoints % 2 == 1) { "The side outline needs an odd point count" }
        require(triangles.all { it in 0 until vertexCount }) { "Triangle index out of range" }
    }

    fun vertex(i: Int) = Vec3(vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2])

    fun landmark(i: Int) = Vec3(landmarks[i * 3], landmarks[i * 3 + 1], landmarks[i * 3 + 2])

    companion object {
        /** File name in the engine's assets. */
        const val ASSET = "nose_template.bin"

        private const val MAGIC = 0x4C50544E // "NTPL" little-endian
        private const val VERSION = 2

        /** Reads the binary asset (format in `template_asset.py`). */
        fun read(input: InputStream): NoseTemplate {
            val b = ByteBuffer.wrap(input.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
            require(b.int == MAGIC) { "Not a nose template" }
            val version = b.int
            require(version == VERSION) { "Nose template version $version, expected $VERSION" }
            val nv = b.int
            val nt = b.int
            val nc = b.int
            val vertices = FloatArray(nv * 3) { b.float }
            val triangles = IntArray(nt * 3) { b.short.toInt() and 0xFFFF }
            val landmarks = FloatArray(nc * 3) { b.float }
            val usable = BooleanArray(nc) { b.get().toInt() != 0 }
            val ns = b.int
            val side = FloatArray(ns * 2) { b.float }
            require(!b.hasRemaining()) { "Trailing bytes in the nose template" }
            return NoseTemplate(vertices, triangles, landmarks, usable, side)
        }
    }
}

/** Face Landmarker indices the template method uses. */
object NoseLandmarks {
    const val NASION = 168
    const val PRONASALE = 1
    const val SUBNASALE = 2
    const val ALAR_RIGHT = 129
    const val ALAR_LEFT = 358

    /** Points on the alae, for the nose frame's half width. */
    val ALAR = intArrayOf(48, 64, 98, 129, 278, 294, 327, 358)

    /** Regions excluded from the skin the light is fitted on (MediaPipe connection sets). */
    val LEFT_EYE = intArrayOf(249, 263, 362, 373, 374, 380, 381, 382, 384, 385, 386, 387, 388, 390, 398, 466)
    val RIGHT_EYE = intArrayOf(7, 33, 133, 144, 145, 153, 154, 155, 157, 158, 159, 160, 161, 163, 173, 246)
    val LEFT_EYEBROW = intArrayOf(276, 282, 283, 285, 293, 295, 296, 300, 334, 336)
    val RIGHT_EYEBROW = intArrayOf(46, 52, 53, 55, 63, 65, 66, 70, 105, 107)
    val LIPS = intArrayOf(
        0, 13, 14, 17, 37, 39, 40, 61, 78, 80, 81, 82, 84, 87, 88, 91, 95, 146, 178, 181, 185, 191, 267, 269, 270,
        291, 308, 310, 311, 312, 314, 317, 318, 321, 324, 375, 402, 405, 409, 415,
    )
    val NOT_SKIN = listOf(LEFT_EYE, RIGHT_EYE, LEFT_EYEBROW, RIGHT_EYEBROW, LIPS)

    /** Face mesh points (the iris points after them are not used). */
    const val FACE_POINTS = 468
}

/**
 * Area-weighted vertex normals of a mesh ([positions] x, y, z per vertex), unnormalised sums of
 * the triangles' cross products, then normalised. Orientation follows the triangle winding.
 */
internal fun vertexNormals(positions: FloatArray, triangles: IntArray): FloatArray {
    val n = FloatArray(positions.size)
    for (t in 0 until triangles.size / 3) {
        val a = triangles[t * 3] * 3
        val b = triangles[t * 3 + 1] * 3
        val c = triangles[t * 3 + 2] * 3
        val ux = positions[b] - positions[a]; val uy = positions[b + 1] - positions[a + 1]; val uz = positions[b + 2] - positions[a + 2]
        val vx = positions[c] - positions[a]; val vy = positions[c + 1] - positions[a + 1]; val vz = positions[c + 2] - positions[a + 2]
        val fx = uy * vz - uz * vy
        val fy = uz * vx - ux * vz
        val fz = ux * vy - uy * vx
        for (k in intArrayOf(a, b, c)) {
            n[k] += fx; n[k + 1] += fy; n[k + 2] += fz
        }
    }
    for (i in 0 until n.size / 3) {
        val l = kotlin.math.sqrt(n[i * 3] * n[i * 3] + n[i * 3 + 1] * n[i * 3 + 1] + n[i * 3 + 2] * n[i * 3 + 2])
        if (l > 1e-20f) {
            n[i * 3] /= l; n[i * 3 + 1] /= l; n[i * 3 + 2] /= l
        }
    }
    return n
}

/** [vertexNormals], flipped as a whole so that they face the camera (+z) on average. */
internal fun cameraFacingNormals(positions: FloatArray, triangles: IntArray): FloatArray {
    val n = vertexNormals(positions, triangles)
    var mean = 0.0
    for (i in 0 until n.size / 3) mean += n[i * 3 + 2]
    if (mean < 0) for (i in n.indices) n[i] = -n[i]
    return n
}
