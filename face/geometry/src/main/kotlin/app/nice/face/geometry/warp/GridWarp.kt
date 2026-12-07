package app.nice.face.geometry.warp

import app.nice.face.geometry.Vec2
import kotlin.math.min

/** A square region of an image (pixels): the grid is laid over it; outside nothing moves. */
data class WarpRegion(val x0: Float, val y0: Float, val side: Float)

/**
 * A 2D displacement field in image pixels: where the content at (x, y) goes, relative to
 * (x, y). Must be smooth; zero far from the edit.
 */
fun interface ImageField {
    fun displacement(x: Float, y: Float): Vec2
}

/**
 * The warp of one image region: a regular [size]×[size] grid of nodes; node (i, j) sits at
 * [x0] + i·[step], [y0] + j·[step] and its content moves by ([dx], [dy]) (already scaled by
 * [foldScale]). Border nodes never move, so drawing the region over the original image leaves no
 * seam.
 */
class WarpMesh(
    val size: Int,
    val x0: Float,
    val y0: Float,
    val step: Float,
    val dx: FloatArray,
    val dy: FloatArray,
    /** Share of the requested field that was applied (below 1 when the fold guard stepped in). */
    val foldScale: Float,
) {
    val deformed: Boolean get() = dx.any { it != 0f } || dy.any { it != 0f }

    /** Original position of node (i, j). */
    fun origin(i: Int, j: Int) = Vec2(x0 + i * step, y0 + j * step)

    /** Displaced position of node (i, j). */
    fun displaced(i: Int, j: Int): Vec2 {
        val k = j * size + i
        return Vec2(x0 + i * step + dx[k], y0 + j * step + dy[k])
    }
}

/** Tunables of the image warp (same meaning as in the live `DeformationEngine`). */
data class GridWarpConfig(
    val size: Int = 72,
    /** Passes of a [1 2 1] smoothing filter over the node displacements. */
    val smoothingPasses: Int = 2,
    /** No grid triangle may shrink below this share of its area (and none may flip). */
    val minAreaRatio: Float = 0.3f,
)

/**
 * Samples an [ImageField] on a grid over a region, smooths it, pins the border and scales it
 * down just enough that no grid triangle folds: the result is always a bijection of the region,
 * so the warped image cannot tear or smear. Pure Kotlin; the renderer draws the region with node
 * texture coordinates = [WarpMesh.origin] and positions = [WarpMesh.displaced].
 */
class GridWarp(private val config: GridWarpConfig = GridWarpConfig()) {
    private val n = config.size

    init {
        require(n in 3..MAX_SIZE) { "Grid size must be in 3..$MAX_SIZE" }
    }

    fun build(region: WarpRegion, field: ImageField): WarpMesh {
        val step = region.side / (n - 1)
        val dx = FloatArray(n * n)
        val dy = FloatArray(n * n)
        for (j in 1 until n - 1) for (i in 1 until n - 1) {
            val d = field.displacement(region.x0 + i * step, region.y0 + j * step)
            dx[j * n + i] = d.x
            dy[j * n + i] = d.y
        }
        val scratch = FloatArray(n * n)
        repeat(config.smoothingPasses) { smooth(dx, scratch); smooth(dy, scratch) }
        clearBorder(dx)
        clearBorder(dy)
        val scale = foldScale(dx, dy, step)
        if (scale < 1f) for (k in dx.indices) { dx[k] *= scale; dy[k] *= scale }
        return WarpMesh(n, region.x0, region.y0, step, dx, dy, scale)
    }

    /** One pass of a separable [1 2 1] / 4 filter; nodes outside the grid count as unmoved. */
    private fun smooth(f: FloatArray, scratch: FloatArray) {
        for (j in 0 until n) for (i in 0 until n) {
            val l = if (i > 0) f[j * n + i - 1] else 0f
            val r = if (i < n - 1) f[j * n + i + 1] else 0f
            scratch[j * n + i] = (l + 2f * f[j * n + i] + r) * 0.25f
        }
        for (j in 0 until n) for (i in 0 until n) {
            val u = if (j > 0) scratch[(j - 1) * n + i] else 0f
            val d = if (j < n - 1) scratch[(j + 1) * n + i] else 0f
            f[j * n + i] = (u + 2f * scratch[j * n + i] + d) * 0.25f
        }
    }

    private fun clearBorder(f: FloatArray) {
        for (k in 0 until n) {
            f[k] = 0f
            f[(n - 1) * n + k] = 0f
            f[k * n] = 0f
            f[k * n + n - 1] = 0f
        }
    }

    /** Largest s ≤ 1 for which every grid triangle keeps at least minAreaRatio of its area. */
    private fun foldScale(dx: FloatArray, dy: FloatArray, step: Float): Float {
        fun worst(s: Float): Float {
            var m = Float.MAX_VALUE
            for (j in 0 until n - 1) for (i in 0 until n - 1) {
                val a = j * n + i
                val b = a + 1
                val c = a + n
                val d = c + 1
                m = min(m, ratio(s, step, dx[b] - dx[a], dy[b] - dy[a], dx[c] - dx[a], dy[c] - dy[a]))
                m = min(m, ratio(s, step, dx[d] - dx[c], dy[d] - dy[c], dx[d] - dx[b], dy[d] - dy[b]))
            }
            return m
        }
        if (worst(1f) >= config.minAreaRatio) return 1f
        var lo = 0f
        var hi = 1f
        repeat(FOLD_ITERATIONS) {
            val mid = (lo + hi) / 2f
            if (worst(mid) >= config.minAreaRatio) lo = mid else hi = mid
        }
        return lo
    }

    private fun ratio(s: Float, step: Float, px: Float, py: Float, rx: Float, ry: Float): Float {
        val ax = step + s * px
        val ay = s * py
        val bx = s * rx
        val by = step + s * ry
        return (ax * by - ay * bx) / (step * step)
    }

    private companion object {
        const val MAX_SIZE = 181 // n² must fit 16-bit indices
        const val FOLD_ITERATIONS = 12
    }
}
