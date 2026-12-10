package app.nice.face.geometry.library

import app.nice.face.geometry.Vec2
import app.nice.face.geometry.template.LinearAlgebra
import kotlin.math.exp

/**
 * A smooth 2D displacement field: Gaussian radial basis functions fitted so that each control
 * point moves by its displacement (control points with zero displacement pin the surroundings).
 */
class RbfField(points: List<Vec2>, displacements: List<Vec2>, private val sigma: Float, lambda: Double) {
    private val n = points.size
    private val cx = FloatArray(n) { points[it].x }
    private val cy = FloatArray(n) { points[it].y }
    private val wx = FloatArray(n)
    private val wy = FloatArray(n)

    init {
        require(points.size == displacements.size && n > 0) { "Points and displacements must match" }
        val s2 = (sigma * sigma).toDouble()
        val k = DoubleArray(n * n)
        for (i in 0 until n) {
            for (j in 0 until n) {
                val dx = (cx[i] - cx[j]).toDouble()
                val dy = (cy[i] - cy[j]).toDouble()
                k[i * n + j] = exp(-(dx * dx + dy * dy) / s2)
            }
            k[i * n + i] += lambda
        }
        val rhs = DoubleArray(n * 2) { if (it % 2 == 0) displacements[it / 2].x.toDouble() else displacements[it / 2].y.toDouble() }
        val w = LinearAlgebra.solveSpd(k, n, rhs, 2)
        for (i in 0 until n) {
            wx[i] = w[i * 2].toFloat()
            wy[i] = w[i * 2 + 1].toFloat()
        }
    }

    /** Displacement of the point (x, y). */
    fun at(x: Float, y: Float): Vec2 {
        val inv = 1f / (sigma * sigma)
        var sx = 0f
        var sy = 0f
        for (i in 0 until n) {
            val dx = x - cx[i]
            val dy = y - cy[i]
            val q = (dx * dx + dy * dy) * inv
            if (q > CUTOFF) continue
            val g = exp(-q)
            sx += g * wx[i]
            sy += g * wy[i]
        }
        return Vec2(sx, sy)
    }

    private companion object {
        /** exp(−20) ≈ 2e−9: farther control points do not matter. */
        const val CUTOFF = 20f
    }
}
