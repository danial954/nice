package app.nice.face.geometry.profile

import app.nice.face.geometry.Vec2
import kotlin.math.sign

/** An axis-aligned pixel box (left/top inclusive, right/bottom exclusive). */
data class PixelBox(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val width: Int get() = right - left
    val height: Int get() = bottom - top
}

/**
 * What [ProfileAnalyzer.trace] found: the points, the face-side outline chain they lie on and the
 * closed person outline (edge-snapped), all in the same pixels.
 */
class ProfileTrace(
    val landmarks: ProfileLandmarks,
    val chainX: FloatArray,
    val chainY: FloatArray,
    val contourX: FloatArray,
    val contourY: FloatArray,
) {
    /** Index of the chain point nearest to [p] (e.g. the nasion), or null if the point is missing. */
    fun chainIndex(p: ProfilePoint): Int? {
        val q = landmarks[p] ?: return null
        var best = -1
        var bd = Float.MAX_VALUE
        for (i in chainX.indices) {
            val d = (chainX[i] - q.x) * (chainX[i] - q.x) + (chainY[i] - q.y) * (chainY[i] - q.y)
            if (d < bd) { bd = d; best = i }
        }
        return best.takeIf { it >= 0 }
    }

    /** The same trace with every coordinate mapped by x · s + dx, y · s + dy. */
    fun mapped(s: Float, dx: Float, dy: Float) = ProfileTrace(
        ProfileLandmarks(landmarks.points.mapValues { (_, v) -> Vec2(v.x * s + dx, v.y * s + dy) }, landmarks.facing),
        FloatArray(chainX.size) { chainX[it] * s + dx }, FloatArray(chainY.size) { chainY[it] * s + dy },
        FloatArray(contourX.size) { contourX[it] * s + dx }, FloatArray(contourY.size) { contourY[it] * s + dy },
    )
}

/**
 * Profile photo → soft-tissue profile points, from a person mask (MediaPipe Selfie Segmenter on
 * the device, the same model in the lab). Two passes, as in the lab: a mask of the whole photo
 * gives the head box ([headBox]); the caller segments that crop again at full model resolution
 * and calls [analyze] with it.
 */
object ProfileAnalyzer {
    /**
     * Head box from a whole-photo mask: the width of the top of the head (first 18 % of the
     * person's height below the crown), a square of 1.9× that width below the crown.
     */
    fun headBox(mask: ProbabilityMask, threshold: Float = 0.5f): PixelBox? {
        var top = -1
        loop@ for (y in 0 until mask.height) for (x in 0 until mask.width) if (mask[x, y] > threshold) { top = y; break@loop }
        if (top < 0) return null
        val bandEnd = minOf(mask.height, top + maxOf(10, (0.18f * (mask.height - top)).toInt()))
        var minX = Int.MAX_VALUE
        var maxX = -1
        for (y in top until bandEnd) for (x in 0 until mask.width) if (mask[x, y] > threshold) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
        }
        val wh = (maxX - minX).toFloat()
        if (wh <= 0f) return null
        val cx = (minX + maxX) / 2f
        val side = 1.9f * wh
        val y0 = top - 0.1f * wh
        return PixelBox(
            maxOf(0, (cx - side / 2).toInt()),
            maxOf(0, y0.toInt()),
            minOf(mask.width, (cx + side / 2).toInt()),
            minOf(mask.height, (y0 + side).toInt()),
        )
    }

    /**
     * Points on the head crop [image] with its mask; coordinates are crop pixels.
     * [facingHint] (+1 / −1) is used when known (e.g. from face landmarks), else the facing is
     * taken from the outline.
     */
    fun analyze(
        image: RgbImage,
        mask: ProbabilityMask,
        facingHint: Float? = null,
        outlineConfig: OutlineConfig = OutlineConfig(),
        pointsConfig: ProfilePointsConfig = ProfilePointsConfig(),
    ): ProfileLandmarks? = trace(image, mask, facingHint, outlineConfig, pointsConfig)?.landmarks

    /** [analyze] with the outline it was found on (crop pixels). */
    fun trace(
        image: RgbImage,
        mask: ProbabilityMask,
        facingHint: Float? = null,
        outlineConfig: OutlineConfig = OutlineConfig(),
        pointsConfig: ProfilePointsConfig = ProfilePointsConfig(),
    ): ProfileTrace? {
        val outline = ProfileOutline.trace(image, mask, outlineConfig) ?: return null
        if (outline.onBorder.count { !it } <= MIN_OUTLINE_POINTS) return null
        val chains = outline.chains()
        if (chains.isEmpty()) return null
        val facing = facingHint ?: ProfileOutline.facing(chains, image.width.toFloat())
        val chain = chains.maxWith(
            compareBy<Pair<FloatArray, FloatArray>> { (x, _) -> sign(x.average().toFloat() - x[0]) == facing }
                .thenBy { it.first.size },
        )
        val landmarks = ProfilePoints.find(chain.first, chain.second, facing, pointsConfig)
        return ProfileTrace(landmarks, chain.first, chain.second, outline.x, outline.y)
    }

    private const val MIN_OUTLINE_POINTS = 50
}
