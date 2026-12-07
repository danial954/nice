package app.nice.face.geometry.profile

import kotlin.math.exp
import kotlin.math.floor

/**
 * A float RGB image (channels 0..255, row-major, 3 floats per pixel). Pixel (x, y) is sampled
 * at integer coordinates, as in the lab (OpenCV/NumPy convention).
 */
class RgbImage(val width: Int, val height: Int, val data: FloatArray) {
    init {
        require(width > 0 && height > 0 && data.size == width * height * CHANNELS) { "Bad image size" }
    }

    /** Separable Gaussian blur (edges clamped). */
    fun blurred(sigma: Float): RgbImage {
        if (sigma <= 0f) return this
        val k = gaussianKernel(sigma)
        val r = k.size / 2
        val tmp = FloatArray(data.size)
        val out = FloatArray(data.size)
        for (y in 0 until height) for (x in 0 until width) for (c in 0 until CHANNELS) {
            var s = 0f
            for (i in k.indices) s += k[i] * data[(y * width + (x + i - r).coerceIn(0, width - 1)) * CHANNELS + c]
            tmp[(y * width + x) * CHANNELS + c] = s
        }
        for (y in 0 until height) for (x in 0 until width) for (c in 0 until CHANNELS) {
            var s = 0f
            for (i in k.indices) s += k[i] * tmp[((y + i - r).coerceIn(0, height - 1) * width + x) * CHANNELS + c]
            out[(y * width + x) * CHANNELS + c] = s
        }
        return RgbImage(width, height, out)
    }

    /** Bilinear sample of channel [c] at (x, y), clamped to the image. */
    fun sample(x: Float, y: Float, c: Int): Float {
        val cx = x.coerceIn(0f, width - 1.001f)
        val cy = y.coerceIn(0f, height - 1.001f)
        val x0 = floor(cx).toInt()
        val y0 = floor(cy).toInt()
        val fx = cx - x0
        val fy = cy - y0
        fun px(xx: Int, yy: Int) = data[(yy * width + xx) * CHANNELS + c]
        val a = px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx
        val b = px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx
        return a * (1 - fy) + b * fy
    }

    companion object {
        const val CHANNELS = 3

        /** From packed ARGB pixels (e.g. `Bitmap.getPixels`). */
        fun fromArgb(pixels: IntArray, width: Int, height: Int): RgbImage {
            val d = FloatArray(width * height * CHANNELS)
            for (i in 0 until width * height) {
                val p = pixels[i]
                d[i * 3] = ((p shr 16) and 0xFF).toFloat()
                d[i * 3 + 1] = ((p shr 8) and 0xFF).toFloat()
                d[i * 3 + 2] = (p and 0xFF).toFloat()
            }
            return RgbImage(width, height, d)
        }
    }
}

/** A per-pixel probability mask (e.g. person confidence from a segmenter), row-major. */
class ProbabilityMask(val width: Int, val height: Int, val values: FloatArray) {
    init {
        require(width > 0 && height > 0 && values.size == width * height) { "Bad mask size" }
    }

    operator fun get(x: Int, y: Int): Float = values[y * width + x]

    /** Value at the nearest pixel, clamped to the mask. */
    fun nearest(x: Float, y: Float): Float =
        get(x.toInt().coerceIn(0, width - 1), y.toInt().coerceIn(0, height - 1))
}

/** Normalised Gaussian kernel with radius int(3σ)+1 (as the lab's smoothing). */
internal fun gaussianKernel(sigma: Float): FloatArray {
    val r = (3 * sigma).toInt() + 1
    val k = FloatArray(2 * r + 1) { i -> val t = (i - r) / sigma; exp(-0.5f * t * t) }
    val sum = k.sum()
    for (i in k.indices) k[i] /= sum
    return k
}
