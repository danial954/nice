package app.nice.face.capture

import kotlin.math.abs

/** Light and sharpness of a face crop. */
data class FaceImageStats(
    /** Mean luma, 0–255. */
    val meanLuma: Float,
    /** Mean luma of the crop's left and right halves (image left / right). */
    val leftLuma: Float,
    val rightLuma: Float,
    /** See [ImageQuality.sharpness]. */
    val sharpness: Float,
) {
    /** |left − right| / (left + right): 0 for even light, towards 1 for one-sided light. */
    val imbalance: Float get() = if (leftLuma + rightLuma <= 0f) 0f else abs(leftLuma - rightLuma) / (leftLuma + rightLuma)
}

/**
 * Image measurements on a luma grid (0–255, row-major). The engine resamples the face crop to a
 * fixed width first ([StillLimits.cropSampleWidth]), so sharpness is comparable between the
 * live analysis frames and full-resolution stills. Pure, unit-tested.
 */
object ImageQuality {
    fun analyze(luma: IntArray, width: Int, height: Int): FaceImageStats {
        require(width > 0 && height > 0 && luma.size >= width * height) { "luma grid too small" }
        var sum = 0L
        var left = 0L
        var right = 0L
        var leftCount = 0
        var rightCount = 0
        val half = width / 2
        for (y in 0 until height) {
            val row = y * width
            for (x in 0 until width) {
                val v = luma[row + x]
                sum += v
                if (x < half) {
                    left += v; leftCount++
                } else if (x >= width - half) {
                    right += v; rightCount++
                }
            }
        }
        return FaceImageStats(
            meanLuma = sum.toFloat() / (width * height),
            leftLuma = if (leftCount == 0) 0f else left.toFloat() / leftCount,
            rightLuma = if (rightCount == 0) 0f else right.toFloat() / rightCount,
            sharpness = sharpness(luma, width, height),
        )
    }

    /**
     * Variance of the 4-neighbour Laplacian over the grid's interior: high for crisp edges and
     * pore texture, low for motion blur or missed focus. 0 for grids smaller than 3 × 3.
     */
    fun sharpness(luma: IntArray, width: Int, height: Int): Float {
        if (width < 3 || height < 3) return 0f
        var sum = 0.0
        var sumSq = 0.0
        var n = 0
        for (y in 1 until height - 1) {
            val row = y * width
            for (x in 1 until width - 1) {
                val i = row + x
                val lap = (4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - width] - luma[i + width]).toDouble()
                sum += lap
                sumSq += lap * lap
                n++
            }
        }
        val mean = sum / n
        return (sumSq / n - mean * mean).toFloat()
    }

    /** Rec. 601 luma of a packed ARGB / RGBA-as-int colour (alpha ignored). */
    fun luma(argb: Int): Int {
        val r = (argb shr 16) and 0xFF
        val g = (argb shr 8) and 0xFF
        val b = argb and 0xFF
        return (299 * r + 587 * g + 114 * b) / 1000
    }

    /**
     * The [box] of an ARGB image ([pixels], [imageWidth] × [imageHeight]) as an area-averaged
     * luma grid at most [targetWidth] wide (height keeps the aspect ratio), or null for an empty
     * box. Averaging (not point sampling) keeps sensor noise from passing for sharpness.
     */
    fun sampleLuma(
        pixels: IntArray,
        imageWidth: Int,
        imageHeight: Int,
        box: NormBox,
        targetWidth: Int,
    ): LumaGrid? {
        val x0 = (box.left * imageWidth).toInt().coerceIn(0, imageWidth - 1)
        val y0 = (box.top * imageHeight).toInt().coerceIn(0, imageHeight - 1)
        val x1 = (box.right * imageWidth).toInt().coerceIn(x0 + 1, imageWidth)
        val y1 = (box.bottom * imageHeight).toInt().coerceIn(y0 + 1, imageHeight)
        val w = x1 - x0
        val h = y1 - y0
        if (w < 2 || h < 2 || targetWidth < 2) return null
        val outW = minOf(targetWidth, w)
        val outH = (h.toLong() * outW / w).toInt().coerceAtLeast(1)
        val sums = LongArray(outW * outH)
        val counts = IntArray(outW * outH)
        for (sy in y0 until y1) {
            val row = ((sy - y0).toLong() * outH / h).toInt() * outW
            val src = sy * imageWidth
            for (sx in x0 until x1) {
                val cell = row + ((sx - x0).toLong() * outW / w).toInt()
                sums[cell] += luma(pixels[src + sx]).toLong()
                counts[cell]++
            }
        }
        val out = IntArray(outW * outH) { if (counts[it] == 0) 0 else (sums[it] / counts[it]).toInt() }
        return LumaGrid(out, outW, outH)
    }
}

class LumaGrid(val luma: IntArray, val width: Int, val height: Int) {
    fun analyze(): FaceImageStats = ImageQuality.analyze(luma, width, height)
}
