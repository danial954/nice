package app.nice.face.geometry.template

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Maps template space into a photo: x, y in work-image pixels, z towards the camera in the same
 * pixel scale. [place] maps vertex positions (template space, x, y, z each) — the template as it
 * is, or deformed by a style.
 */
interface TemplatePlacement {
    /** Pixels per template metre (for depth tolerances and the like). */
    val scale: Float

    fun place(positions: FloatArray): FloatArray
}

/** Tunables of the front-view fit (lab: `relight3d.rbf_place`). */
data class FrontFitConfig(
    /** Gaussian RBF width in template metres (σ in exp(−r²/σ²)). */
    val rbfSigma: Float = 0.012f,
    /** Regularisation added to the RBF kernel's diagonal. */
    val rbfLambda: Float = 0.3f,
    /** Landmarks farther than this many median residuals from the first affine fit are left out. */
    val outlierMedians: Float = 3f,
)

/**
 * Front and oblique views: an affine fit of the template's usable landmarks onto the photo's
 * (x, y and depth towards the camera, pixels), outliers left out, plus a Gaussian RBF correction
 * of the remaining residuals, so the template follows the user's face. Port of the lab's
 * `rbf_place`.
 */
class FrontPlacement internal constructor(
    /** Linear part, row-major 3×3 (template metres → pixels). */
    val linear: DoubleArray,
    private val offset: DoubleArray,
    private val centres: DoubleArray,
    private val weights: DoubleArray,
    private val sigma: Double,
) : TemplatePlacement {
    override val scale: Float = Math.cbrt(abs(det3(linear))).toFloat()

    // RBF centres binned in a grid of cells as wide as the cutoff radius: a vertex only needs the
    // centres of its own and the neighbouring cells.
    private val cell = sqrt(RBF_CUTOFF) * sigma
    private val minX = (0 until centres.size / 3).minOf { centres[it * 3] }
    private val minY = (0 until centres.size / 3).minOf { centres[it * 3 + 1] }
    private val cols = ((0 until centres.size / 3).maxOf { centres[it * 3] } - minX).div(cell).toInt() + 1
    private val rows = ((0 until centres.size / 3).maxOf { centres[it * 3 + 1] } - minY).div(cell).toInt() + 1
    private val bins: Array<IntArray> = run {
        val lists = Array(cols * rows) { ArrayList<Int>() }
        for (c in 0 until centres.size / 3) lists[cellOf(centres[c * 3], centres[c * 3 + 1])] += c
        Array(lists.size) { lists[it].toIntArray() }
    }

    private fun cellOf(x: Double, y: Double): Int {
        val cx = ((x - minX) / cell).toInt().coerceIn(0, cols - 1)
        val cy = ((y - minY) / cell).toInt().coerceIn(0, rows - 1)
        return cy * cols + cx
    }

    override fun place(positions: FloatArray): FloatArray {
        val out = FloatArray(positions.size)
        val inv = 1.0 / (sigma * sigma)
        val cutoff = RBF_CUTOFF * sigma * sigma
        for (v in 0 until positions.size / 3) {
            val x = positions[v * 3].toDouble()
            val y = positions[v * 3 + 1].toDouble()
            val z = positions[v * 3 + 2].toDouble()
            var ox = linear[0] * x + linear[1] * y + linear[2] * z + offset[0]
            var oy = linear[3] * x + linear[4] * y + linear[5] * z + offset[1]
            var oz = linear[6] * x + linear[7] * y + linear[8] * z + offset[2]
            val cx = floor((x - minX) / cell).toInt()
            val cy = floor((y - minY) / cell).toInt()
            for (by in cy - 1..cy + 1) for (bx in cx - 1..cx + 1) {
                if (bx < 0 || by < 0 || bx >= cols || by >= rows) continue
                for (c in bins[by * cols + bx]) {
                    val dx = x - centres[c * 3]
                    val dy = y - centres[c * 3 + 1]
                    val dz = z - centres[c * 3 + 2]
                    val d2 = dx * dx + dy * dy + dz * dz
                    if (d2 > cutoff) continue
                    val k = exp(-d2 * inv)
                    ox += k * weights[c * 3]; oy += k * weights[c * 3 + 1]; oz += k * weights[c * 3 + 2]
                }
            }
            out[v * 3] = ox.toFloat(); out[v * 3 + 1] = oy.toFloat(); out[v * 3 + 2] = oz.toFloat()
        }
        return out
    }

    /** Maps a template-space displacement (linear part only, as the lab maps style changes). */
    fun mapDelta(dx: Float, dy: Float, dz: Float, out: FloatArray, at: Int) {
        out[at] = (linear[0] * dx + linear[1] * dy + linear[2] * dz).toFloat()
        out[at + 1] = (linear[3] * dx + linear[4] * dy + linear[5] * dz).toFloat()
        out[at + 2] = (linear[6] * dx + linear[7] * dy + linear[8] * dz).toFloat()
    }

    private companion object {
        /** Kernel terms below exp(−9) (beyond 3σ; weights are a few pixels, so < 0.01 px) are skipped. */
        const val RBF_CUTOFF = 9.0

        fun det3(m: DoubleArray) =
            m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6])
    }
}

object FrontFit {
    /**
     * Fits [template] to [landmarks] (x, y, depth towards the camera, pixels; at least the 468
     * face points). Null when too few usable landmarks remain.
     */
    fun fit(template: NoseTemplate, landmarks: FloatArray, config: FrontFitConfig = FrontFitConfig()): FrontPlacement? {
        val idx = (0 until NoseLandmarks.FACE_POINTS).filter { template.landmarkUsable[it] && it * 3 + 2 < landmarks.size }
        if (idx.size < MIN_POINTS) return null
        fun pairs(use: List<Int>): Pair<DoubleArray, DoubleArray> {
            val s = DoubleArray(use.size * 3)
            val d = DoubleArray(use.size * 3)
            use.forEachIndexed { k, i ->
                for (c in 0 until 3) {
                    s[k * 3 + c] = template.landmarks[i * 3 + c].toDouble()
                    d[k * 3 + c] = landmarks[i * 3 + c].toDouble()
                }
            }
            return s to d
        }

        val (s0, d0) = pairs(idx)
        val first = LinearAlgebra.affine3(s0, d0, idx.size)
        val residual = DoubleArray(idx.size) { k -> residual(first, s0, d0, k).let { r -> sqrt(r[0] * r[0] + r[1] * r[1] + r[2] * r[2]) } }
        val limit = max(config.outlierMedians * median(residual), 1e-9)
        val keep = idx.filterIndexed { k, _ -> residual[k] < limit }
        if (keep.size < MIN_POINTS) return null

        val (src, dst) = pairs(keep)
        val affine = LinearAlgebra.affine3(src, dst, keep.size)
        val n = keep.size
        val res = DoubleArray(n * 3) { residual(affine, src, dst, it / 3)[it % 3] }
        val sigma = config.rbfSigma.toDouble()
        val kernel = DoubleArray(n * n)
        for (i in 0 until n) for (j in 0 until n) {
            val dx = src[i * 3] - src[j * 3]
            val dy = src[i * 3 + 1] - src[j * 3 + 1]
            val dz = src[i * 3 + 2] - src[j * 3 + 2]
            kernel[i * n + j] = exp(-(dx * dx + dy * dy + dz * dz) / (sigma * sigma)) + if (i == j) config.rbfLambda.toDouble() else 0.0
        }
        val weights = LinearAlgebra.solveSpd(kernel, n, res, 3)
        return FrontPlacement(affine.copyOfRange(0, 9), affine.copyOfRange(9, 12), src, weights, sigma)
    }

    /** dst − (M src + t) for pair [k]. */
    private fun residual(a: DoubleArray, src: DoubleArray, dst: DoubleArray, k: Int): DoubleArray {
        val x = src[k * 3]; val y = src[k * 3 + 1]; val z = src[k * 3 + 2]
        return DoubleArray(3) { c -> dst[k * 3 + c] - (a[c * 3] * x + a[c * 3 + 1] * y + a[c * 3 + 2] * z + a[9 + c]) }
    }

    private const val MIN_POINTS = 12
}

/** Tunables of the profile fit (lab: `relight_profile.Fit2D`). */
data class ProfileFitConfig(
    /** RBF width as a share of the template's nasion–pronasale distance. */
    val rbfSigmaNoseLengths: Float = 0.35f,
    val rbfLambda: Float = 0.05f,
)

/**
 * Profile view: the template's side outline (nasion → tip → subnasale, [NoseTemplate.side]) is
 * matched point by point to the photo's outline by a similarity transform plus a 2D Gaussian RBF
 * correction; depth (towards the camera = the template's lateral axis) is scaled by the
 * similarity's scale. Port of the lab's `Fit2D` / `to_photo`.
 */
class ProfilePlacement internal constructor(
    /** +1 when the face looks towards +x in the image. */
    val facing: Float,
    private val a: DoubleArray, // 2×2 row-major, scale included
    private val t: DoubleArray,
    private val centres: DoubleArray,
    private val weights: DoubleArray,
    private val sigma: Double,
) : TemplatePlacement {
    override val scale: Float = sqrt(abs(a[0] * a[3] - a[1] * a[2])).toFloat()

    /** Template side view: (forward, down, towards the camera) for this facing. */
    override fun place(positions: FloatArray): FloatArray {
        val out = FloatArray(positions.size)
        val nc = centres.size / 2
        val inv = 1.0 / (sigma * sigma)
        for (v in 0 until positions.size / 3) {
            val f = positions[v * 3 + 2].toDouble() * facing
            val d = positions[v * 3 + 1].toDouble()
            val (x, y) = map(f, d, nc, inv)
            out[v * 3] = x.toFloat()
            out[v * 3 + 1] = y.toFloat()
            out[v * 3 + 2] = (positions[v * 3] * scale)
        }
        return out
    }

    /** Photo position of a side-view point (forward, down) in template metres. */
    fun mapSide(forward: Double, down: Double): Pair<Double, Double> = map(forward, down, centres.size / 2, 1.0 / (sigma * sigma))

    private fun map(f: Double, d: Double, nc: Int, inv: Double): Pair<Double, Double> {
        var x = a[0] * f + a[1] * d + t[0]
        var y = a[2] * f + a[3] * d + t[1]
        for (c in 0 until nc) {
            val dx = f - centres[c * 2]
            val dy = d - centres[c * 2 + 1]
            val k = exp(-(dx * dx + dy * dy) * inv)
            x += k * weights[c * 2]; y += k * weights[c * 2 + 1]
        }
        return x to y
    }
}

object ProfileFit {
    /**
     * Fits the template's side outline to [outline]: the photo's nose outline as the same number
     * of points ([NoseTemplate.sidePoints]: nasion → pronasale → subnasale, equal arc length per
     * half, see [ProfileOutlineArcs]).
     */
    fun fit(template: NoseTemplate, outline: FloatArray, facing: Float, config: ProfileFitConfig = ProfileFitConfig()): ProfilePlacement? {
        val n = template.sidePoints
        if (outline.size != n * 2) return null
        val src = DoubleArray(n * 2) { i -> template.side[i].toDouble() * if (i % 2 == 0) facing else 1f }
        val dst = DoubleArray(n * 2) { outline[it].toDouble() }
        // Umeyama similarity (2D, no reflection)
        var msx = 0.0; var msy = 0.0; var mdx = 0.0; var mdy = 0.0
        for (i in 0 until n) {
            msx += src[i * 2]; msy += src[i * 2 + 1]; mdx += dst[i * 2]; mdy += dst[i * 2 + 1]
        }
        msx /= n; msy /= n; mdx /= n; mdy /= n
        var dotSum = 0.0; var crossSum = 0.0; var norm = 0.0
        for (i in 0 until n) {
            val ax = src[i * 2] - msx; val ay = src[i * 2 + 1] - msy
            val bx = dst[i * 2] - mdx; val by = dst[i * 2 + 1] - mdy
            dotSum += ax * bx + ay * by
            crossSum += ax * by - ay * bx
            norm += ax * ax + ay * ay
        }
        if (norm <= 0.0) return null
        val angle = atan2(crossSum, dotSum)
        val s = hypot(dotSum, crossSum) / norm
        val a = doubleArrayOf(s * cos(angle), -s * sin(angle), s * sin(angle), s * cos(angle))
        val t = doubleArrayOf(mdx - (a[0] * msx + a[1] * msy), mdy - (a[2] * msx + a[3] * msy))
        val k = (n + 1) / 2
        val sigma = config.rbfSigmaNoseLengths * hypot(src[0] - src[(k - 1) * 2], src[1] - src[(k - 1) * 2 + 1])
        val res = DoubleArray(n * 2) { i ->
            val p = i / 2
            val fx = a[0] * src[p * 2] + a[1] * src[p * 2 + 1] + t[0]
            val fy = a[2] * src[p * 2] + a[3] * src[p * 2 + 1] + t[1]
            if (i % 2 == 0) dst[i] - fx else dst[i] - fy
        }
        val kernel = DoubleArray(n * n)
        for (i in 0 until n) for (j in 0 until n) {
            val dx = src[i * 2] - src[j * 2]
            val dy = src[i * 2 + 1] - src[j * 2 + 1]
            kernel[i * n + j] = exp(-(dx * dx + dy * dy) / (sigma * sigma)) + if (i == j) config.rbfLambda.toDouble() else 0.0
        }
        val weights = LinearAlgebra.solveSpd(kernel, n, res, 2)
        return ProfilePlacement(facing, a, t, src, weights, sigma)
    }
}

/**
 * The photo's nose outline in the form [ProfileFit] needs (lab: `relight_profile.nose_arcs` on
 * an open chain): along [x], [y] (the face-side outline chain, pixels) from index [iN] (nasion)
 * to [iS] (subnasale); the pronasale is the chain point farthest in front of the N–Sn line
 * (towards [facing]); each half is resampled to [perHalf] points by arc length and the halves
 * joined (2·perHalf − 1 points, x, y each).
 */
object ProfileOutlineArcs {
    fun arcs(x: FloatArray, y: FloatArray, iN: Int, iS: Int, facing: Float, perHalf: Int): FloatArray? {
        if (iN == iS) return null
        val step = if (iS > iN) 1 else -1
        val idx = generateSequence(iN) { it + step }.takeWhile { it != iS + step }.toList()
        val dx = x[iS] - x[iN]
        val dy = y[iS] - y[iN]
        val l = hypot(dx, dy)
        if (l <= 0f) return null
        var nx = dy / l
        var ny = -dx / l
        if (nx * facing < 0) { nx = -nx; ny = -ny }
        var k = 0
        var best = -Float.MAX_VALUE
        idx.forEachIndexed { j, i ->
            val d = (x[i] - x[iN]) * nx + (y[i] - y[iN]) * ny
            if (d > best) { best = d; k = j }
        }
        if (k == 0 || k == idx.size - 1) return null
        val up = resample(idx.subList(0, k + 1), x, y, perHalf)
        val down = resample(idx.subList(k, idx.size), x, y, perHalf)
        return up + down.copyOfRange(2, down.size)
    }

    private fun resample(idx: List<Int>, x: FloatArray, y: FloatArray, n: Int): FloatArray {
        val s = DoubleArray(idx.size)
        for (j in 1 until idx.size) s[j] = s[j - 1] + hypot((x[idx[j]] - x[idx[j - 1]]).toDouble(), (y[idx[j]] - y[idx[j - 1]]).toDouble())
        val out = FloatArray(n * 2)
        var j = 0
        for (q in 0 until n) {
            val target = s.last() * q / (n - 1)
            while (j < idx.size - 2 && s[j + 1] < target) j++
            val span = s[j + 1] - s[j]
            val f = if (span > 0) ((target - s[j]) / span).coerceIn(0.0, 1.0) else 0.0
            out[q * 2] = (x[idx[j]] + (x[idx[j + 1]] - x[idx[j]]) * f).toFloat()
            out[q * 2 + 1] = (y[idx[j]] + (y[idx[j + 1]] - y[idx[j]]) * f).toFloat()
        }
        return out
    }
}

internal fun median(v: DoubleArray): Double {
    val s = v.sortedArray()
    val m = s.size / 2
    return if (s.size % 2 == 1) s[m] else (s[m - 1] + s[m]) / 2
}
