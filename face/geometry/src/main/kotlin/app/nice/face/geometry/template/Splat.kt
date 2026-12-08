package app.nice.face.geometry.template

import kotlin.math.floor
import kotlin.math.round

/** Result of [Splat.splat]: [channels] planes of per-pixel values and the covered pixels. */
internal class SplatResult(val values: Array<FloatArray>, val covered: BooleanArray)

/**
 * Z-buffered splat of per-vertex values into an image (lab: `relight3d.splat`): the nearest
 * surface per pixel wins (depth test with a per-vertex tolerance against the 3×3-dilated depth
 * buffer), visible vertices are spread bilinearly, then holes are filled from Gaussian-blurred
 * copies (σ 1, 2, 4 px). Used for normal maps, displacement fields and masks.
 */
internal object Splat {
    private val FILL_SIGMAS = floatArrayOf(0f, 1f, 2f, 4f)
    private const val FILLED_BELOW = 0.3f
    private const val DIRECT_MIN_WEIGHT = 0.05f
    private const val BLURRED_MIN_WEIGHT = 2e-3f

    /**
     * @param positions x, y (pixels of the w×h image) and depth towards the camera, per vertex.
     * @param attrs values per vertex, `channels` each.
     * @param keep vertices allowed to take part (e.g. facing the camera).
     * @param tolerance depth tolerance per vertex (pixels), or null for 2 px everywhere.
     */
    fun splat(
        positions: FloatArray,
        attrs: FloatArray,
        channels: Int,
        w: Int,
        h: Int,
        keep: BooleanArray,
        tolerance: FloatArray? = null,
    ): SplatResult {
        val n = positions.size / 3
        val ok = BooleanArray(n) { v ->
            val x = positions[v * 3]
            val y = positions[v * 3 + 1]
            keep[v] && x >= 0 && y >= 0 && x < w - 1 && y < h - 1
        }
        val zb = FloatArray(w * h) { Float.NEGATIVE_INFINITY }
        for (v in 0 until n) if (ok[v]) {
            val i = round(positions[v * 3 + 1]).toInt() * w + round(positions[v * 3]).toInt()
            if (positions[v * 3 + 2] > zb[i]) zb[i] = positions[v * 3 + 2]
        }
        val zd = Planes.dilate(zb, w, h, 3)
        val k = channels + 1
        val acc = Array(k) { FloatArray(w * h) }
        val wts = FloatArray(4)
        val idx = IntArray(4)
        for (v in 0 until n) {
            if (!ok[v]) continue
            val x = positions[v * 3]
            val y = positions[v * 3 + 1]
            val i = round(y).toInt() * w + round(x).toInt()
            val tol = tolerance?.get(v) ?: DEFAULT_TOLERANCE
            if (positions[v * 3 + 2] < zd[i] - tol) continue
            val x0 = floor(x).toInt()
            val y0 = floor(y).toInt()
            val fx = x - x0
            val fy = y - y0
            wts[0] = (1 - fx) * (1 - fy); wts[1] = fx * (1 - fy); wts[2] = (1 - fx) * fy; wts[3] = fx * fy
            idx[0] = y0 * w + x0; idx[1] = idx[0] + 1; idx[2] = idx[0] + w; idx[3] = idx[2] + 1
            for (q in 0 until 4) {
                for (c in 0 until channels) acc[c][idx[q]] += attrs[v * channels + c] * wts[q]
                acc[channels][idx[q]] += wts[q]
            }
        }
        val out = Array(channels) { FloatArray(w * h) }
        val filled = FloatArray(w * h)
        for (sigma in FILL_SIGMAS) {
            val b = if (sigma == 0f) acc else Array(k) { c -> Planes.blur(acc[c], w, h, sigma) }
            val min = if (sigma == 0f) DIRECT_MIN_WEIGHT else BLURRED_MIN_WEIGHT
            val weight = b[channels]
            for (i in 0 until w * h) {
                if (filled[i] < FILLED_BELOW && weight[i] > min) {
                    for (c in 0 until channels) out[c][i] = b[c][i] / weight[i]
                    filled[i] = 1f
                }
            }
        }
        return SplatResult(out, BooleanArray(w * h) { filled[it] > 0f })
    }

    const val DEFAULT_TOLERANCE = 2f
}

/**
 * Second-order spherical-harmonics shading (lab: `relight.sh_basis` and the trimmed fit in
 * `relight3d.py`): per colour channel, intensity ≈ Σ cₖ Bₖ(n) with
 * B = [1, x, y, z, xy, xz, yz, x² − y², 3z² − 1].
 */
internal class ShLight(private val coef: Array<DoubleArray>) {
    /** Shading of normal (x, y, z) for channel [c], at least [MIN_SHADE]. */
    fun shade(c: Int, x: Float, y: Float, z: Float): Float {
        val k = coef[c]
        val s = k[0] + k[1] * x + k[2] * y + k[3] * z + k[4] * x * y + k[5] * x * z + k[6] * y * z +
            k[7] * (x * x - y * y) + k[8] * (3 * z * z - 1)
        return maxOf(s.toFloat(), MIN_SHADE)
    }

    /** Mean of the three channels' shading. */
    fun brightness(x: Float, y: Float, z: Float): Float = (shade(0, x, y, z) + shade(1, x, y, z) + shade(2, x, y, z)) / 3f

    companion object {
        const val MIN_SHADE = 1e-3f
        private const val TERMS = 9

        private fun basis(x: Float, y: Float, z: Float, out: DoubleArray) {
            out[0] = 1.0; out[1] = x.toDouble(); out[2] = y.toDouble(); out[3] = z.toDouble()
            out[4] = (x * y).toDouble(); out[5] = (x * z).toDouble(); out[6] = (y * z).toDouble()
            out[7] = (x * x - y * y).toDouble(); out[8] = (3 * z * z - 1).toDouble()
        }

        /**
         * Fits the light to [values] (3 channels) at the selected pixels with normals [nx], [ny],
         * [nz]: least squares, then again without the residuals above the [trimPercentile].
         */
        fun fit(
            nx: FloatArray,
            ny: FloatArray,
            nz: FloatArray,
            values: Array<FloatArray>,
            selected: BooleanArray,
            trimPercentile: Float,
        ): ShLight? {
            val idx = selected.indices.filter { selected[it] }
            if (idx.size < TERMS * 4) return null
            val b = DoubleArray(TERMS)
            val coef = ArrayList<DoubleArray>(3)
            for (c in 0 until 3) {
                val first = solve(idx, nx, ny, nz, values[c], null) ?: return null
                val r = FloatArray(idx.size)
                for (j in idx.indices) {
                    val i = idx[j]
                    basis(nx[i], ny[i], nz[i], b)
                    var s = 0.0
                    for (t in 0 until TERMS) s += first[t] * b[t]
                    r[j] = kotlin.math.abs(s - values[c][i]).toFloat()
                }
                val limit = Planes.percentile(r, trimPercentile)
                val use = BooleanArray(idx.size) { r[it] < limit }
                // an (almost) exact fit leaves nothing below the limit: keep the first fit then
                coef += if (use.count { it } < TERMS * 4) first else solve(idx, nx, ny, nz, values[c], use) ?: return null
            }
            return ShLight(coef.toTypedArray())
        }

        private fun solve(
            idx: List<Int>,
            nx: FloatArray,
            ny: FloatArray,
            nz: FloatArray,
            v: FloatArray,
            use: BooleanArray?,
        ): DoubleArray? {
            val ata = DoubleArray(TERMS * TERMS)
            val atb = DoubleArray(TERMS)
            val b = DoubleArray(TERMS)
            idx.forEachIndexed { j, i ->
                if (use != null && !use[j]) return@forEachIndexed
                basis(nx[i], ny[i], nz[i], b)
                for (p in 0 until TERMS) {
                    atb[p] += b[p] * v[i]
                    for (q in 0 until TERMS) ata[p * TERMS + q] += b[p] * b[q]
                }
            }
            // a tiny ridge keeps the solve stable when the normals do not span every term
            var trace = 0.0
            for (p in 0 until TERMS) trace += ata[p * TERMS + p]
            for (p in 0 until TERMS) ata[p * TERMS + p] += 1e-9 * trace
            return runCatching { LinearAlgebra.solveSpd(ata, TERMS, atb, 1) }.getOrNull()
        }
    }
}
