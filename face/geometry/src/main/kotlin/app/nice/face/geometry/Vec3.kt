package app.nice.face.geometry

import kotlin.math.sqrt

/** Tolerance used for degenerate-vector checks across the geometry module. */
const val EPSILON = 1e-6f

/** Immutable 3D vector. In face-local space the unit is "face millimetres". */
data class Vec3(val x: Float, val y: Float, val z: Float) {
    operator fun plus(o: Vec3) = Vec3(x + o.x, y + o.y, z + o.z)
    operator fun minus(o: Vec3) = Vec3(x - o.x, y - o.y, z - o.z)
    operator fun times(s: Float) = Vec3(x * s, y * s, z * s)
    operator fun div(s: Float) = Vec3(x / s, y / s, z / s)
    operator fun unaryMinus() = Vec3(-x, -y, -z)

    infix fun dot(o: Vec3): Float = x * o.x + y * o.y + z * o.z

    infix fun cross(o: Vec3) = Vec3(
        y * o.z - z * o.y,
        z * o.x - x * o.z,
        x * o.y - y * o.x,
    )

    val lengthSquared: Float get() = x * x + y * y + z * z
    val length: Float get() = sqrt(lengthSquared)

    fun distanceTo(o: Vec3): Float = (this - o).length

    fun normalized(): Vec3 {
        val l = length
        return if (l < EPSILON) ZERO else this / l
    }

    fun xy(): Vec2 = Vec2(x, y)

    companion object {
        val ZERO = Vec3(0f, 0f, 0f)
        val UNIT_X = Vec3(1f, 0f, 0f)
        val UNIT_Y = Vec3(0f, 1f, 0f)
        val UNIT_Z = Vec3(0f, 0f, 1f)
    }
}

fun lerp(a: Vec3, b: Vec3, t: Float): Vec3 = a + (b - a) * t

/** Arithmetic mean of [points]; [Vec3.ZERO] for an empty list. */
fun centroid(points: List<Vec3>): Vec3 {
    if (points.isEmpty()) return Vec3.ZERO
    var sx = 0f
    var sy = 0f
    var sz = 0f
    for (p in points) {
        sx += p.x; sy += p.y; sz += p.z
    }
    val n = points.size.toFloat()
    return Vec3(sx / n, sy / n, sz / n)
}
