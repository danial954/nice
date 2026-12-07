package app.nice.face.geometry.profile

import app.nice.face.geometry.Vec2
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Soft-tissue points of a face profile (codes as in the accuracy lab).
 *
 * Lab result (Dec 7, 2026, 17 photos of one person): [SUBNASALE] 0.8 % of N–Me, [PRONASALE]
 * median 1.1 %, [LABRALE_SUPERIUS] / [POGONION] ~1.7 %, [NASION] / [COLUMELLA] ~3 %,
 * [MENTON] ~4 %. [GLABELLA] is not reliable from an outline and [HUMP] has no meaning without a
 * hump; both are only used internally to construct the other points.
 */
enum class ProfilePoint { GLABELLA, NASION, HUMP, PRONASALE, COLUMELLA, SUBNASALE, LABRALE_SUPERIUS, POGONION, MENTON }

/**
 * The profile points found on one photo, in the coordinates of the chain they came from.
 * [facing] is +1 when the face looks towards +x.
 */
class ProfileLandmarks(val points: Map<ProfilePoint, Vec2>, val facing: Float) {
    operator fun get(p: ProfilePoint): Vec2? = points[p]

    /** Nasion–pronasale distance, the unit of every proportion here. */
    val noseLength: Float? get() = points[ProfilePoint.NASION]?.let { n -> points[ProfilePoint.PRONASALE]?.distanceTo(n) }

    fun translated(dx: Float, dy: Float) = ProfileLandmarks(points.mapValues { Vec2(it.value.x + dx, it.value.y + dy) }, facing)
}

/** Search windows and plausibility ranges (shares of the nose length unless stated). */
data class ProfilePointsConfig(
    /** Tip search band, as shares of the chain's height. */
    val tipBandTop: Float = 0.2f,
    val tipBandBottom: Float = 0.8f,
    /** Nasion search: between these shares of the crown–tip height above the tip. */
    val nasionFar: Float = 0.5f,
    val nasionNear: Float = 0.12f,
    val glabellaWindow: Float = 0.5f,
    val subnasaleWindow: Float = 0.6f,
    val lipWindow: Float = 0.5f,
    val lowerLipStart: Float = 0.15f,
    val lowerLipEnd: Float = 0.6f,
    val sulcusWindow: Float = 0.6f,
    val chinWindow: Float = 0.7f,
    val mentonWindow: Float = 1.5f,
    /** Menton: where the outline has turned this far (degrees) from "down" towards the neck. */
    val mentonTurnDegrees: Float = 60f,
    /** (a, b, min, max): |a–b| / nose length must lie in [min, max], else b is dropped. */
    val plausible: List<Plausible> = listOf(
        Plausible(ProfilePoint.PRONASALE, ProfilePoint.COLUMELLA, 0.05f, 0.6f),
        Plausible(ProfilePoint.PRONASALE, ProfilePoint.SUBNASALE, 0.2f, 0.9f),
        Plausible(ProfilePoint.SUBNASALE, ProfilePoint.LABRALE_SUPERIUS, 0.15f, 0.9f),
        Plausible(ProfilePoint.LABRALE_SUPERIUS, ProfilePoint.POGONION, 0.5f, 1.8f),
        Plausible(ProfilePoint.POGONION, ProfilePoint.MENTON, 0.1f, 0.9f),
        Plausible(ProfilePoint.NASION, ProfilePoint.GLABELLA, 0.1f, 0.9f),
    ),
) {
    data class Plausible(val a: ProfilePoint, val b: ProfilePoint, val min: Float, val max: Float)
}

/**
 * Finds the profile points on the face-side chain of a [ProfileOutline] by contour geometry:
 * tip = most forward point; nasion / subnasale = deepest points under the chords glabella–tip /
 * tip–upper lip; the tip is then re-taken as the point farthest in front of the
 * glabella–pogonion line (same rule as the hand marks); menton = where the chin outline turns
 * towards the neck. Anatomically impossible distances drop the point (and the points below it)
 * instead of returning a wrong one.
 */
object ProfilePoints {
    private val BELOW = listOf(
        ProfilePoint.COLUMELLA, ProfilePoint.SUBNASALE, ProfilePoint.LABRALE_SUPERIUS, ProfilePoint.POGONION, ProfilePoint.MENTON,
    )

    fun find(x: FloatArray, y: FloatArray, facing: Float, config: ProfilePointsConfig = ProfilePointsConfig()): ProfileLandmarks {
        val out = LinkedHashMap<ProfilePoint, Vec2>()
        val n = x.size
        if (n < 10) return ProfileLandmarks(out, facing)
        val a = FloatArray(n) { x[it] * facing }
        val y0 = y.min()
        val span = y.max() - y0
        val back = Vec2(-facing, 0f)
        fun p(i: Int) = Vec2(x[i], y[i])

        var prn = argMax(a) { y[it] > y0 + config.tipBandTop * span && y[it] < y0 + config.tipBandBottom * span }
            ?: return ProfileLandmarks(out, facing)
        out[ProfilePoint.PRONASALE] = p(prn)
        val d0 = y[prn] - y0

        val n0 = argMin(a) { it < prn && y[it] > y[prn] - config.nasionFar * d0 && y[it] < y[prn] - config.nasionNear * d0 }
        if (n0 != null) {
            val nose0 = p(prn).distanceTo(p(n0))
            val g = argMax(a) { it < n0 && y[it] > y[n0] - config.glabellaWindow * nose0 }
            if (g != null) {
                out[ProfilePoint.GLABELLA] = p(g)
                val nas = depth(x, y, g, prn, back)
                out[ProfilePoint.NASION] = p(nas)
                out[ProfilePoint.HUMP] = p(depth(x, y, nas, prn, -back))
            }
        }
        val nasion = out[ProfilePoint.NASION] ?: return ProfileLandmarks(out, facing)
        val nose = p(prn).distanceTo(nasion)

        val sn0 = argMin(a) { it > prn && y[it] < y[prn] + config.subnasaleWindow * nose } ?: return done(out, facing, config)
        val ls = argMax(a) { it > sn0 && y[it] < y[sn0] + config.lipWindow * nose } ?: return done(out, facing, config)
        out[ProfilePoint.LABRALE_SUPERIUS] = p(ls)
        var sn = depth(x, y, prn, ls, back)
        out[ProfilePoint.SUBNASALE] = p(sn)
        val down = Vec2(0f, 1f)
        out[ProfilePoint.COLUMELLA] = p(depth(x, y, prn, sn, -back + down))

        val li = argMax(a) { it > ls && y[it] > y[ls] + config.lowerLipStart * nose && y[it] < y[ls] + config.lowerLipEnd * nose }
            ?: return done(out, facing, config)
        val b = argMin(a) { it > li && y[it] < y[li] + config.sulcusWindow * nose } ?: return done(out, facing, config)
        val pg = argMax(a) { it > b && y[it] < y[b] + config.chinWindow * nose } ?: return done(out, facing, config)
        out[ProfilePoint.POGONION] = p(pg)

        // Tip = farthest in front of the glabella–pogonion line, between nasion and subnasale.
        val g = out[ProfilePoint.GLABELLA]
        if (g != null) {
            val gp = p(pg) - g
            var fwd = Vec2(gp.y, -gp.x).normalized()
            if (fwd.x * facing < 0) fwd = -fwd
            var nn = 0
            for (i in 0 until n) if (p(i).distanceTo(nasion) < p(nn).distanceTo(nasion)) nn = i
            var prn2 = nn
            for (i in nn..sn) if ((p(i) - g) dot fwd > (p(prn2) - g) dot fwd) prn2 = i
            if (prn2 != prn) {
                prn = prn2
                out[ProfilePoint.PRONASALE] = p(prn)
                out[ProfilePoint.HUMP] = p(depth(x, y, nn, prn, -back))
                sn = depth(x, y, prn, ls, back)
                out[ProfilePoint.SUBNASALE] = p(sn)
                out[ProfilePoint.COLUMELLA] = p(depth(x, y, prn, sn, -back + down))
            }
        }

        // Menton: first point after the pogonion where the outline has turned from "down" by
        // mentonTurnDegrees towards the back of the head.
        val end = min(n, (pg + config.mentonWindow * nose).toInt())
        if (end - pg > 8) {
            val (sx, sy) = smoothOpen(x.copyOfRange(pg, end), y.copyOfRange(pg, end), max(1f, 0.03f * nose))
            for (k in sx.indices) {
                val tx = gradient(sx, k)
                val ty = gradient(sy, k)
                val angle = Math.toDegrees(atan2((tx * -facing).toDouble(), ty.toDouble()))
                if (angle >= config.mentonTurnDegrees) {
                    out[ProfilePoint.MENTON] = p(pg + k)
                    break
                }
            }
        }
        return done(out, facing, config)
    }

    private fun done(out: LinkedHashMap<ProfilePoint, Vec2>, facing: Float, config: ProfilePointsConfig): ProfileLandmarks =
        ProfileLandmarks(plausible(out, config), facing)

    /**
     * Drops points whose distances are anatomically impossible (the outline was not a face there);
     * a point below the tip is dropped together with every point below it.
     */
    internal fun plausible(points: Map<ProfilePoint, Vec2>, config: ProfilePointsConfig = ProfilePointsConfig()): Map<ProfilePoint, Vec2> {
        val out = LinkedHashMap(points)
        val nasion = out[ProfilePoint.NASION]
        val tip = out[ProfilePoint.PRONASALE]
        if (nasion != null && tip != null) {
            val nose = tip.distanceTo(nasion)
            for (rule in config.plausible) {
                val pa = out[rule.a] ?: continue
                val pb = out[rule.b] ?: continue
                val r = pa.distanceTo(pb) / nose
                if (r < rule.min || r > rule.max) {
                    val k = BELOW.indexOf(rule.b)
                    if (k >= 0) BELOW.drop(k).forEach { out.remove(it) } else out.remove(rule.b)
                }
            }
        }
        return out
    }

    /** Index between i0 and i1 farthest from the chord i0–i1 on the side of [towards]. */
    private fun depth(x: FloatArray, y: FloatArray, i0: Int, i1: Int, towards: Vec2): Int {
        if (i1 - i0 < 3) return (i0 + i1) / 2
        val dx = x[i1] - x[i0]
        val dy = y[i1] - y[i0]
        val l = hypot(dx, dy) + 1e-9f
        var nx = dy / l
        var ny = -dx / l
        if (nx * towards.x + ny * towards.y < 0) { nx = -nx; ny = -ny }
        var best = i0
        var bestD = -Float.MAX_VALUE
        for (i in i0..i1) {
            val d = (x[i] - x[i0]) * nx + (y[i] - y[i0]) * ny
            if (d > bestD) { bestD = d; best = i }
        }
        return best
    }

    private inline fun argMax(v: FloatArray, use: (Int) -> Boolean): Int? {
        var best: Int? = null
        for (i in v.indices) if (use(i) && (best == null || v[i] > v[best])) best = i
        return best
    }

    private inline fun argMin(v: FloatArray, use: (Int) -> Boolean): Int? {
        var best: Int? = null
        for (i in v.indices) if (use(i) && (best == null || v[i] < v[best])) best = i
        return best
    }

    private fun gradient(v: FloatArray, k: Int): Float = when {
        v.size < 2 -> 0f
        k == 0 -> v[1] - v[0]
        k == v.size - 1 -> v[k] - v[k - 1]
        else -> (v[k + 1] - v[k - 1]) / 2f
    }

    private fun smoothOpen(x: FloatArray, y: FloatArray, sigma: Float): Pair<FloatArray, FloatArray> {
        val k = gaussianKernel(sigma)
        val r = k.size / 2
        fun conv(v: FloatArray) = FloatArray(v.size) { i ->
            var s = 0f
            for (j in k.indices) s += k[j] * v[(i + j - r).coerceIn(0, v.size - 1)]
            s
        }
        return conv(x) to conv(y)
    }
}
