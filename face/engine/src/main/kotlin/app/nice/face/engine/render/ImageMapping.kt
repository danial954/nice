package app.nice.face.engine.render

/**
 * 2D affine maps used by the renderer, as column-major 3×3 matrices (GLSL `mat3`).
 *
 * Mesh and background coordinates are **normalised display-image coordinates**: (0, 0) top-left
 * and (1, 1) bottom-right of the upright, mirrored camera image — the image the user sees, in
 * which FaceTracker reports landmarks (divided by the analysis frame size).
 *
 * Pure Kotlin: unit-tested.
 */
object ImageMapping {
    /**
     * Display image → normalised device coordinates for a fill-centre fit of an image with
     * [imageAspect] (width / height) into a [viewWidth] × [viewHeight] viewport: the image covers
     * the view and the overflow is cropped equally on both sides (same as FillCenterTransform).
     */
    fun imageToNdc(imageAspect: Float, viewWidth: Float, viewHeight: Float): FloatArray {
        require(imageAspect > 0f && viewWidth > 0f && viewHeight > 0f) { "Sizes must be positive" }
        val scale = maxOf(viewWidth / imageAspect, viewHeight)
        val sx = imageAspect * scale / viewWidth // displayed width / view width
        val sy = scale / viewHeight
        // x_ndc = (2u − 1)·sx, y_ndc = −(2v − 1)·sy
        return affine(a = 2f * sx, b = 0f, c = -sx, d = 0f, e = -2f * sy, f = sy)
    }

    /**
     * Display image → texture coordinates of the raw camera buffer (s right, t down — the order
     * of the buffer's rows), given CameraX's [rotationDegrees] (the clockwise rotation that makes
     * the buffer upright) and whether the display image is [mirrored]. [extraRotationDegrees] and
     * [extraFlip] are a debug override applied to the upright image first.
     */
    fun imageToBuffer(
        rotationDegrees: Int,
        mirrored: Boolean = true,
        extraRotationDegrees: Int = 0,
        extraFlip: Boolean = false,
    ): FloatArray {
        var m = IDENTITY
        if (extraFlip) m = multiply(FLIP_X, m)
        if (extraRotationDegrees != 0) m = multiply(uprightToBuffer(extraRotationDegrees), m)
        if (mirrored) m = multiply(FLIP_X, m)
        return multiply(uprightToBuffer(rotationDegrees), m)
    }

    /**
     * Upright image → buffer when the buffer must be turned [degrees] clockwise to be upright
     * (all coordinates normalised, y down).
     */
    internal fun uprightToBuffer(degrees: Int): FloatArray = when (normalise(degrees)) {
        0 -> IDENTITY
        90 -> affine(a = 0f, b = 1f, c = 0f, d = -1f, e = 0f, f = 1f) // s = v, t = 1 − u
        180 -> affine(a = -1f, b = 0f, c = 1f, d = 0f, e = -1f, f = 1f) // s = 1 − u, t = 1 − v
        270 -> affine(a = 0f, b = -1f, c = 1f, d = 1f, e = 0f, f = 0f) // s = 1 − v, t = u
        else -> throw IllegalArgumentException("Rotation must be a multiple of 90°: $degrees")
    }

    /** Width / height of the upright image for a buffer of [width] × [height] turned by [rotationDegrees]. */
    fun uprightAspect(width: Int, height: Int, rotationDegrees: Int): Float =
        if (normalise(rotationDegrees) % 180 == 0) width.toFloat() / height else height.toFloat() / width

    /** Applies the column-major 3×3 affine [m] to (x, y). */
    fun apply(m: FloatArray, x: Float, y: Float): Pair<Float, Float> =
        (m[0] * x + m[3] * y + m[6]) to (m[1] * x + m[4] * y + m[7])

    /** Matrix product a·b (apply b first). */
    fun multiply(a: FloatArray, b: FloatArray): FloatArray {
        val r = FloatArray(9)
        for (col in 0 until 3) for (row in 0 until 3) {
            var s = 0f
            for (k in 0 until 3) s += a[k * 3 + row] * b[col * 3 + k]
            r[col * 3 + row] = s
        }
        return r
    }

    /** x' = a·x + b·y + c, y' = d·x + e·y + f as a column-major mat3. */
    private fun affine(a: Float, b: Float, c: Float, d: Float, e: Float, f: Float) =
        floatArrayOf(a, d, 0f, b, e, 0f, c, f, 1f)

    private fun normalise(degrees: Int): Int = ((degrees % 360) + 360) % 360

    private val IDENTITY = affine(1f, 0f, 0f, 0f, 1f, 0f)
    private val FLIP_X = affine(-1f, 0f, 1f, 0f, 1f, 0f)
}
