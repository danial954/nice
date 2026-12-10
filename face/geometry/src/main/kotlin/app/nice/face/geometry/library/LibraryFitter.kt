package app.nice.face.geometry.library

import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.PixelBox
import app.nice.face.geometry.profile.ProfilePoint
import app.nice.face.geometry.profile.ProfileTrace
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Places a [LibraryNose] on a photo: the port of `tools/lab/nose_library/apply_profile.py` and
 * `apply_front.py` (the reference implementation, tuned on the owner's photos).
 */
object LibraryFitter {
    private const val ARC_POINTS = 24
    private const val PROFILE_SIGMA = 0.32f
    private const val PROFILE_LAMBDA = 2e-3
    private const val FRONT_SIGMA = 0.28f
    private const val FRONT_LAMBDA = 0.05

    /** MediaPipe points on the nose edge, (image left, image right), top to bottom. */
    private val EDGE = listOf(188 to 412, 236 to 456, 198 to 420, 131 to 360, 49 to 279, 129 to 358)
    private const val NASION = 168
    private const val SUBNASALE = 2

    /** Points of the old nose base: nostrils, lobule, columella. */
    private val BASE = listOf(129, 358, 98, 327, 97, 326, 2, 60, 290, 240, 460, 64, 294, 219, 439, 166, 392, 59, 289, 45, 275, 4, 1)

    /**
     * Profile: the nose outline nasion → tip → subnasale is moved onto the library nose's midline
     * silhouette, scaled and turned so that its nasion and subnasale fall on the photo's.
     * Null when the photo's outline has no usable nasion / subnasale.
     */
    fun profile(trace: ProfileTrace, nose: LibraryNose, width: Int, height: Int): LibraryFit? {
        val iN = trace.chainIndex(ProfilePoint.NASION) ?: return null
        val iS = trace.chainIndex(ProfilePoint.SUBNASALE) ?: return null
        if (abs(iS - iN) < ARC_POINTS) return null
        val facing = if (trace.landmarks.facing >= 0f) 1f else -1f
        val step = if (iS > iN) 1 else -1
        val arc = List(abs(iS - iN) + 1) { Vec2(trace.chainX[iN + it * step], trace.chainY[iN + it * step]) }
        val n = arc.first()
        val s = arc.last()
        val chord = hypot(s.x - n.x, s.y - n.y)
        if (chord < 1f) return null
        var nx = (s.y - n.y) / chord
        var ny = -(s.x - n.x) / chord
        if (nx * facing < 0f) {
            nx = -nx
            ny = -ny
        }
        var tip = 0
        var best = -Float.MAX_VALUE
        for (i in arc.indices) {
            val d = (arc[i].x - n.x) * nx + (arc[i].y - n.y) * ny
            if (d > best) {
                best = d
                tip = i
            }
        }
        if (tip < 1 || tip > arc.size - 2) return null
        val length = arc[tip].distanceTo(n)
        val src = join(resample(arc.subList(0, tip + 1), ARC_POINTS), resample(arc.subList(tip, arc.size), ARC_POINTS))

        // Library outline in side coordinates (forward, down), then the similarity onto N and Sn.
        val side = List(nose.outlineZ.size) { Vec2(facing * nose.outlineZ[it], -nose.outlineY[it]) }
        val a0 = side.first()
        val a1 = side.last()
        val ux = a1.x - a0.x
        val uy = a1.y - a0.y
        val vx = s.x - n.x
        val vy = s.y - n.y
        val len2 = ux * ux + uy * uy
        val re = (vx * ux + vy * uy) / len2
        val im = (vy * ux - vx * uy) / len2
        val tx = n.x - (re * a0.x - im * a0.y)
        val ty = n.y - (im * a0.x + re * a0.y)
        val placed = side.map { Vec2(re * it.x - im * it.y + tx, im * it.x + re * it.y + ty) }
        val target = join(
            resample(placed.subList(0, nose.tipIndex + 1), ARC_POINTS),
            resample(placed.subList(nose.tipIndex, placed.size), ARC_POINTS),
        )

        val points = ArrayList<Vec2>(src)
        val moves = ArrayList<Vec2>()
        for (i in src.indices) moves.add(Vec2(target[i].x - src[i].x, target[i].y - src[i].y))
        fun anchor(p: Vec2) {
            points.add(p)
            moves.add(Vec2(0f, 0f))
        }
        val back = -facing
        for (i in src.indices step 3) {
            for (k in floatArrayOf(0.35f, 0.7f, 1.1f)) anchor(Vec2(src[i].x + back * k * length, src[i].y))
            anchor(Vec2(src[i].x - back * 0.9f * length, src[i].y))
        }
        // Along the outline above the nasion and below the subnasale.
        for ((start, direction) in listOf(iN to -step, iS to step)) {
            for (k in floatArrayOf(0.25f, 0.5f)) {
                val j = start + direction * (k * length).toInt()
                if (j in trace.chainX.indices) anchor(Vec2(trace.chainX[j], trace.chainY[j]))
            }
        }
        val field = RbfField(points, moves, PROFILE_SIGMA * length, PROFILE_LAMBDA)

        val cx = (n.x + s.x + arc[tip].x) / 3f
        val cy = (n.y + s.y + arc[tip].y) / 3f
        val half = 2.6f * length
        val box = box(cx - half, cy - half, cx + half, cy + half, width, height) ?: return null
        val p = nose.pixelsPerUnit
        val ox = nose.sideOriginX
        val oy = nose.sideOriginY
        // map pixel → mesh (z = (u − ox)/p, y = (oy − v)/p) → side coordinates → photo
        val map = MapToPhoto(
            a = re * facing / p,
            b = -im / p,
            c = tx - re * facing * ox / p + im * oy / p,
            d = im * facing / p,
            e = re / p,
            f = ty - im * facing * ox / p - re * oy / p,
        )
        val count = trace.contourX.size
        val outX = FloatArray(count)
        val outY = FloatArray(count)
        for (i in 0 until count) {
            val d = field.at(trace.contourX[i], trace.contourY[i])
            outX[i] = trace.contourX[i] + d.x
            outY[i] = trace.contourY[i] + d.y
        }
        return LibraryFit(field, box, map, side = true, mirrored = facing < 0f, noseLength = length, silhouetteX = outX, silhouetteY = outY)
    }

    /**
     * Front: the nose edges move to the library nose's width at the same height (scaled by the
     * photo's nasion–subnasale length). Everything is measured along and across the nose's own
     * axis (nasion → subnasale), so the library nose leans with a tilted head.
     * [landmarks]: MediaPipe points, x, y, z each, pixels.
     */
    fun front(landmarks: FloatArray, nose: LibraryNose, width: Int, height: Int): LibraryFit? {
        fun point(i: Int) = Vec2(landmarks[i * 3], landmarks[i * 3 + 1])
        if (landmarks.size < 468 * 3) return null
        val n = point(NASION)
        val s = point(SUBNASALE)
        val length = n.distanceTo(s)
        if (length < 8f || s.y <= n.y) return null
        // Unit vectors down the nose and across it (towards the image's right).
        val ax = (s.x - n.x) / length
        val ay = (s.y - n.y) / length
        val px = ay
        val py = -ax
        val scale = length / (nose.nasionY - nose.subnasaleY)
        val points = ArrayList<Vec2>()
        val moves = ArrayList<Vec2>()
        for ((left, right) in EDGE) {
            for ((index, sign) in listOf(left to -1f, right to 1f)) {
                val p = point(index)
                val along = (p.x - n.x) * ax + (p.y - n.y) * ay
                val across = (p.x - n.x) * px + (p.y - n.y) * py
                val t = (1f - along / length).coerceIn(0f, 1f)
                val delta = sign * nose.halfWidthAt(t) * scale - across
                points.add(p)
                moves.add(Vec2(px * delta, py * delta))
            }
        }
        /** A fixed point [side] nose lengths across and [up] above the subnasale. */
        fun anchor(side: Float, up: Float) {
            points.add(Vec2(s.x + (px * side - ax * up) * length, s.y + (py * side - ay * up) * length))
            moves.add(Vec2(0f, 0f))
        }
        for (off in floatArrayOf(0.9f, 1.4f)) {
            for (k in floatArrayOf(-1f, 1f)) {
                for (up in floatArrayOf(-0.5f, -0.2f, 0.2f, 0.5f, 0.9f)) anchor(k * off, up)
            }
        }
        anchor(0f, 1.3f)
        anchor(0f, -0.45f)
        anchor(-0.3f, -0.45f)
        anchor(0.3f, -0.45f)
        val field = RbfField(points, moves, FRONT_SIGMA * length, FRONT_LAMBDA)
        val cx = (n.x + s.x) / 2f
        val box = box(cx - 1.7f * length, s.y - 1.5f * length, cx + 1.7f * length, s.y + 0.8f * length, width, height) ?: return null
        val k = scale / nose.pixelsPerUnit
        val ox = nose.frontOriginX * k
        val oy = nose.frontOriginY * k
        val up = nose.subnasaleY * scale
        // map pixel → mesh (x across, y up) → s + across·x − down·(y − subnasale)
        val map = MapToPhoto(
            a = px * k,
            b = ax * k,
            c = s.x - px * ox - ax * oy + ax * up,
            d = py * k,
            e = ay * k,
            f = s.y - py * ox - ay * oy + ay * up,
        )
        val cover = BASE.map { i ->
            val q = point(i)
            val d = field.at(q.x, q.y)
            Vec2(q.x + d.x, q.y + d.y)
        }
        return LibraryFit(field, box, map, side = false, mirrored = false, noseLength = length, cover = cover, roll = atan2(py, px))
    }

    private fun box(x0: Float, y0: Float, x1: Float, y1: Float, width: Int, height: Int): PixelBox? {
        val left = max(0, x0.toInt())
        val top = max(0, y0.toInt())
        val right = min(width, x1.toInt())
        val bottom = min(height, y1.toInt())
        return if (right - left > 8 && bottom - top > 8) PixelBox(left, top, right, bottom) else null
    }

    private fun join(up: List<Vec2>, down: List<Vec2>): List<Vec2> = up + down.drop(1)

    /** [count] points evenly spaced along the polyline [line]. */
    internal fun resample(line: List<Vec2>, count: Int): List<Vec2> {
        val s = FloatArray(line.size)
        for (i in 1 until line.size) s[i] = s[i - 1] + line[i].distanceTo(line[i - 1])
        val total = s.last()
        var j = 0
        return List(count) { k ->
            val at = total * k / (count - 1)
            while (j < line.size - 2 && s[j + 1] < at) j++
            val seg = s[j + 1] - s[j]
            val t = if (seg > 0f) ((at - s[j]) / seg).coerceIn(0f, 1f) else 0f
            Vec2(line[j].x + t * (line[j + 1].x - line[j].x), line[j].y + t * (line[j + 1].y - line[j].y))
        }
    }
}
