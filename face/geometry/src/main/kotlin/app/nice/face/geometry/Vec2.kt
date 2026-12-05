package app.nice.face.geometry

import kotlin.math.sqrt

/** Immutable 2D vector (e.g. a landmark projected into image space). */
data class Vec2(val x: Float, val y: Float) {
    operator fun plus(o: Vec2) = Vec2(x + o.x, y + o.y)
    operator fun minus(o: Vec2) = Vec2(x - o.x, y - o.y)
    operator fun times(s: Float) = Vec2(x * s, y * s)
    operator fun div(s: Float) = Vec2(x / s, y / s)
    operator fun unaryMinus() = Vec2(-x, -y)

    infix fun dot(o: Vec2): Float = x * o.x + y * o.y

    /** z-component of the 3D cross product; positive when [o] is counter-clockwise from this. */
    infix fun cross(o: Vec2): Float = x * o.y - y * o.x

    val length: Float get() = sqrt(x * x + y * y)

    fun distanceTo(o: Vec2): Float = (this - o).length

    fun normalized(): Vec2 {
        val l = length
        return if (l < EPSILON) ZERO else this / l
    }

    companion object {
        val ZERO = Vec2(0f, 0f)
    }
}

fun lerp(a: Vec2, b: Vec2, t: Float): Vec2 = Vec2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
