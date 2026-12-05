package app.nice.face.geometry

import kotlin.math.acos
import kotlin.math.atan2

/** Unsigned angle between two vectors, in degrees [0, 180]. Returns NaN for a zero vector. */
fun angleBetweenDegrees(a: Vec3, b: Vec3): Float {
    val la = a.length
    val lb = b.length
    if (la < EPSILON || lb < EPSILON) return Float.NaN
    val cos = ((a dot b) / (la * lb)).coerceIn(-1f, 1f)
    return Math.toDegrees(acos(cos).toDouble()).toFloat()
}

/** Angle at [vertex] formed by the rays towards [p1] and [p2], in degrees. */
fun angleAtDegrees(vertex: Vec3, p1: Vec3, p2: Vec3): Float = angleBetweenDegrees(p1 - vertex, p2 - vertex)

/** Signed angle from [a] to [b] in the 2D plane, degrees in (-180, 180]. */
fun signedAngleDegrees(a: Vec2, b: Vec2): Float =
    Math.toDegrees(atan2((a cross b).toDouble(), (a dot b).toDouble())).toFloat()
