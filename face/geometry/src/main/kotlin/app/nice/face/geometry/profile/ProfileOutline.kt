package app.nice.face.geometry.profile

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign
import kotlin.math.sqrt

/** Tunables of the outline refinement (defaults = the accuracy lab, `tools/lab/accuracy`). */
data class OutlineConfig(
    val maskThreshold: Float = 0.5f,
    /** Smoothing of the raw pixel contour (px). */
    val contourSigma: Float = 2f,
    /** Blur of the photo before measuring edges (px). */
    val edgeBlurSigma: Float = 1f,
    /** Edge search radius along the normal, as a share of the crop width (at least [minEdgeRadius]). */
    val edgeRadiusFraction: Float = 0.012f,
    val minEdgeRadius: Float = 4f,
    /** Half window of the median filter over the edge offsets (points). */
    val offsetMedianHalfWindow: Int = 7,
    /** Smoothing after the snap (px). */
    val snappedSigma: Float = 1f,
    /** Points closer than this to the crop border are not part of the real outline. */
    val borderMargin: Float = 3f,
)

/**
 * The refined outline of a person in a head crop: the outer contour of the segmentation mask,
 * resampled every pixel and moved along its normals onto the strongest colour edge of the photo.
 *
 * @property x, y contour points (crop pixels), in order around the head.
 * @property onBorder true where a point lies on the crop border (cut by the crop, not an outline).
 */
class ProfileOutline(val x: FloatArray, val y: FloatArray, val onBorder: BooleanArray) {
    val size: Int get() = x.size

    /**
     * The two open chains from the top of the head down each side to the crop border, as
     * (x, y) arrays. One of them is the face profile.
     */
    fun chains(): List<Pair<FloatArray, FloatArray>> {
        var top = -1
        for (i in 0 until size) if (!onBorder[i] && (top < 0 || y[i] < y[top])) top = i
        if (top < 0) return emptyList()
        return listOf(1, -1).map { step ->
            val idx = ArrayList<Int>()
            idx.add(top)
            var i = top
            for (k in 0 until size - 1) {
                i = Math.floorMod(i + step, size)
                if (onBorder[i]) break
                idx.add(i)
            }
            FloatArray(idx.size) { x[idx[it]] } to FloatArray(idx.size) { y[idx[it]] }
        }
    }

    companion object {
        /**
         * Traces and refines the outline of [mask] on [image] (same size: the head crop). Null if
         * the mask is empty.
         */
        fun trace(image: RgbImage, mask: ProbabilityMask, config: OutlineConfig = OutlineConfig()): ProfileOutline? {
            require(image.width == mask.width && image.height == mask.height) { "Image and mask differ in size" }
            val raw = ContourTracer.largestOuterContour(mask, config.maskThreshold) ?: return null
            if (raw.size < 16) return null
            var (cx, cy) = resampleClosed(smoothClosed(split(raw), config.contourSigma), 1f)
            val (nx, ny) = outwardNormals(cx, cy, mask)
            val radius = max(config.minEdgeRadius, config.edgeRadiusFraction * image.width)
            val offsets = snapToEdges(image.blurred(config.edgeBlurSigma), cx, cy, nx, ny, radius)
            val filtered = circularMedian(offsets, config.offsetMedianHalfWindow)
            for (i in cx.indices) {
                cx[i] += filtered[i] * nx[i]
                cy[i] += filtered[i] * ny[i]
            }
            val smoothed = smoothClosed(cx to cy, config.snappedSigma)
            cx = smoothed.first
            cy = smoothed.second
            val m = config.borderMargin
            val border = BooleanArray(cx.size) { cx[it] < m || cy[it] < m || cx[it] > mask.width - 1 - m || cy[it] > mask.height - 1 - m }
            return ProfileOutline(cx, cy, border)
        }

        /**
         * +1 if the face looks towards +x in the image, −1 otherwise: the face side has the
         * sharpest forward extreme (the nose); the back of the head is round. [scale] is the crop
         * width.
         */
        fun facing(chains: List<Pair<FloatArray, FloatArray>>, scale: Float): Float {
            var best = -Float.MAX_VALUE
            var dir = 1f
            for ((x, y) in chains) {
                if (x.isEmpty()) continue
                val d = sign(x.average().toFloat() - x[0]).let { if (it == 0f) 1f else it }
                val p = pointiness(x, y, d, scale)
                if (p > best) { best = p; dir = d }
            }
            return dir
        }

        private fun pointiness(x: FloatArray, y: FloatArray, direction: Float, scale: Float): Float {
            val y0 = y.min()
            val span = y.max() - y0
            var i = -1
            var count = 0
            for (k in x.indices) {
                if (y[k] > y0 + 0.2f * span && y[k] < y0 + 0.75f * span) {
                    count++
                    if (i < 0 || x[k] * direction > x[i] * direction) i = k
                }
            }
            if (count < 10) return 0f
            val w = (0.06f * scale).toInt()
            val lo = max(0, i - w)
            val hi = min(x.size - 1, i + w)
            return (x[i] * direction - 0.5f * (x[lo] + x[hi]) * direction) / scale
        }

        private fun split(xy: FloatArray): Pair<FloatArray, FloatArray> =
            FloatArray(xy.size / 2) { xy[it * 2] } to FloatArray(xy.size / 2) { xy[it * 2 + 1] }

        internal fun smoothClosed(c: Pair<FloatArray, FloatArray>, sigma: Float): Pair<FloatArray, FloatArray> {
            if (sigma <= 0f) return c
            val k = gaussianKernel(sigma)
            val r = k.size / 2
            val n = c.first.size
            fun conv(v: FloatArray) = FloatArray(n) { i ->
                var s = 0f
                for (j in k.indices) s += k[j] * v[Math.floorMod(i + j - r, n)]
                s
            }
            return conv(c.first) to conv(c.second)
        }

        internal fun resampleClosed(c: Pair<FloatArray, FloatArray>, step: Float): Pair<FloatArray, FloatArray> {
            val (x, y) = c
            val n = x.size
            val s = FloatArray(n + 1)
            for (i in 0 until n) s[i + 1] = s[i] + hypot(x[(i + 1) % n] - x[i], y[(i + 1) % n] - y[i])
            val total = s[n]
            val m = max(8, (total / step).toInt())
            val ox = FloatArray(m)
            val oy = FloatArray(m)
            var seg = 0
            for (k in 0 until m) {
                val t = total * k / m
                while (seg < n - 1 && s[seg + 1] < t) seg++
                val len = s[seg + 1] - s[seg]
                val f = if (len > 0f) (t - s[seg]) / len else 0f
                ox[k] = x[seg] + (x[(seg + 1) % n] - x[seg]) * f
                oy[k] = y[seg] + (y[(seg + 1) % n] - y[seg]) * f
            }
            return ox to oy
        }

        /** Unit normals (from the tangent over ±2 points), oriented to point out of the mask. */
        private fun outwardNormals(x: FloatArray, y: FloatArray, mask: ProbabilityMask): Pair<FloatArray, FloatArray> {
            val n = x.size
            val nx = FloatArray(n)
            val ny = FloatArray(n)
            var insideCount = 0
            for (i in 0 until n) {
                val tx = x[(i + 2) % n] - x[Math.floorMod(i - 2, n)]
                val ty = y[(i + 2) % n] - y[Math.floorMod(i - 2, n)]
                val l = hypot(tx, ty) + 1e-9f
                nx[i] = ty / l
                ny[i] = -tx / l
                if (mask.nearest(x[i] + 3 * nx[i] + 0.5f, y[i] + 3 * ny[i] + 0.5f) > 0.5f) insideCount++
            }
            if (insideCount > n / 2) for (i in 0 until n) { nx[i] = -nx[i]; ny[i] = -ny[i] }
            return nx to ny
        }

        /**
         * Offset along each normal to the strongest colour edge within ±[radius]: the derivative of
         * the colour profile along the normal, weighted by a Gaussian prior (σ = radius / 2) around
         * the mask edge, refined to sub-pixel by a parabola.
         */
        internal fun snapToEdges(
            image: RgbImage,
            x: FloatArray,
            y: FloatArray,
            nx: FloatArray,
            ny: FloatArray,
            radius: Float,
            step: Float = 0.5f,
        ): FloatArray {
            val count = floor(2 * radius / step).toInt() + 1
            val t = FloatArray(count) { -radius + it * step }
            val prior = FloatArray(count) { val u = t[it] / (radius / 2); exp(-0.5f * u * u) }
            val prof = Array(RgbImage.CHANNELS) { FloatArray(count) }
            val der = FloatArray(count)
            val out = FloatArray(x.size)
            for (i in x.indices) {
                for (k in 0 until count) {
                    val sx = x[i] + nx[i] * t[k]
                    val sy = y[i] + ny[i] * t[k]
                    for (c in 0 until RgbImage.CHANNELS) prof[c][k] = image.sample(sx, sy, c)
                }
                for (k in 0 until count) {
                    var sum = 0f
                    for (c in 0 until RgbImage.CHANNELS) {
                        val p = prof[c]
                        val d = when (k) {
                            0 -> (p[1] - p[0]) / step
                            count - 1 -> (p[k] - p[k - 1]) / step
                            else -> (p[k + 1] - p[k - 1]) / (2 * step)
                        }
                        sum += d * d
                    }
                    der[k] = sqrt(sum)
                }
                var best = 0
                for (k in 1 until count) if (der[k] * prior[k] > der[best] * prior[best]) best = k
                if (der[best] < MIN_EDGE) { out[i] = 0f; continue } // no edge (e.g. the crop border): stay
                best = best.coerceIn(1, count - 2)
                val a = der[best - 1] * prior[best - 1]
                val b = der[best] * prior[best]
                val c = der[best + 1] * prior[best + 1]
                val den = a - 2 * b + c
                val frac = if (abs(den) > 1e-9f) (0.5f * (a - c) / den).coerceIn(-1f, 1f) else 0f
                out[i] = t[best] + frac * step
            }
            return out
        }

        /** Weakest colour derivative (per px, 0..255 channels) that counts as an edge. */
        private const val MIN_EDGE = 1f

        private fun circularMedian(v: FloatArray, half: Int): FloatArray {
            val n = v.size
            val window = FloatArray(2 * half + 1)
            return FloatArray(n) { i ->
                for (j in window.indices) window[j] = v[Math.floorMod(i + j - half, n)]
                window.sort()
                window[half]
            }
        }
    }
}
