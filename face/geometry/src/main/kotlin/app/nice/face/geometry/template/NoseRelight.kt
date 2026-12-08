package app.nice.face.geometry.template

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt

/**
 * Tunables of the template method. Pixel values are at the processing scale, where the nose is
 * as long as in the lab photos the method was tuned on ([frontNoseLengthPx], [profileNoseLengthPx]);
 * every photo is resampled to that scale first, so the lab's constants hold unchanged.
 */
data class RelightConfig(
    /** Front: nasion–subnasale distance at the processing scale (lab photo `me-1/front`). */
    val frontNoseLengthPx: Float = 162.6f,
    /** Profile: nasion–pronasale distance at the processing scale (lab photo `me-1/profile-left`). */
    val profileNoseLengthPx: Float = 136.3f,
    /** Room around the placed template, in nose lengths. */
    val canvasMarginNoseLengths: Float = 0.4f,
    val normalBlurPx: Float = 1.2f,
    val lightBlurPx: Float = 2f,
    val lightMinValue: Float = 0.02f,
    val lightTrimPercentile: Float = 85f,
    /** The light is fitted on every n-th pixel in x and y (the fit is smooth; 4× faster at 2). */
    val lightSampleStride: Int = 2,
    val ratioBlurPx: Float = 2f,
    val ratioMin: Float = 0.6f,
    val ratioMax: Float = 1.7f,
    val invertIterations: Int = 25,
    /** Splat: vertices facing the camera at least this much draw normals. */
    val facingMinZ: Float = 0.05f,
    /** Depth tolerance base + slope · tan(view angle), capped. */
    val depthToleranceBase: Float = 2f,
    val depthToleranceSlope: Float = 2.5f,
    val depthToleranceMax: Float = 15f,
    /** Displacement fields come from vertices with normal z above this. */
    val fieldMinZ: Float = -0.5f,
    /** Front: skin for the light fit, eroded by this many nose lengths. */
    val skinErodeNoseLengths: Float = 0.087f,
    /** Front: nostrils = pixels darker than this share of the local brightness, low on the nose. */
    val nostrilDarkness: Float = 0.45f,
    val nostrilLocalBlurHalfWidths: Float = 0.6f,
    val nostrilBand: FloatArray = floatArrayOf(0.8f, 1.05f, 0.05f),
    val nostrilLateral: FloatArray = floatArrayOf(1f, 1.4f),
    val nostrilBlurPx: Float = 1.5f,
    /** Front: the nose underside (normal pointing down, low on the nose) keeps the photo's shading. */
    val undersideNormalY: Float = 0.35f,
    val undersideStart: Float = 0.7f,
    val undersideGain: Float = 1.5f,
    val undersideBlurPx: Float = 1.5f,
    /** Front: the edited region = where the style moved vertices, dilated and blurred. */
    val movedMinMetres: Float = 2e-5f,
    val regionThreshold: Float = 0.02f,
    val regionDilatePx: Int = 5,
    val regionBlurHalfWidths: Float = 0.08f,
    /** Profile: light fitted where the template faces the camera at least this much. */
    val profileLightMinZ: Float = 0.2f,
    /** Profile: the field continues beyond the outline over this many nose lengths. */
    val profileExtensionNoseLengths: Float = 0.25f,
    /** Profile: re-shading fades out where the surface is seen edge-on. */
    val profileTrustZ: FloatArray = floatArrayOf(0.15f, 0.45f),
    val profileTrustBlurPx: Float = 2f,
    /** Profile: re-shading only inside the person (no fringe on the background). */
    val profileInside: FloatArray = floatArrayOf(0.6f, 1f),
)

/**
 * One style's edit at the processing scale, on [roi] of the canvas: for every ROI pixel the
 * source position on the canvas ([sourceX], [sourceY]), the shading gain and the blend weight.
 * Output pixel = mix(photo, photo(source) · gain, alpha), in linear light. See [NoseComposite].
 */
class RelightEdit(
    val canvas: Canvas,
    val roi: Roi,
    val sourceX: FloatArray,
    val sourceY: FloatArray,
    val gain: FloatArray,
    val alpha: FloatArray,
)

/** Integer rectangle on the canvas. */
data class Roi(val left: Int, val top: Int, val width: Int, val height: Int)

/**
 * The processing canvas: canvas pixel (x, y) is still pixel ((x + left) / scale, (y + top) / scale).
 */
class Canvas(val scale: Float, val left: Float, val top: Float, val width: Int, val height: Int)

/** Gamma 2.2 as in the lab (not the sRGB curve). */
internal object Gamma {
    private const val G = 2.2f
    val toLinear = FloatArray(256) { (it / 255f).pow(G) }
    private const val ENCODE_STEPS = 4096
    private val encode = IntArray(ENCODE_STEPS + 1) { (255f * (it.toFloat() / ENCODE_STEPS).pow(1f / G) + 0.5f).toInt() }
    fun toByte(linear: Float): Int = encode[(linear.coerceIn(0f, 1f) * ENCODE_STEPS).toInt()]
}

/**
 * A photo region at the processing scale as linear RGB planes, resampled from packed ARGB
 * still pixels (area average when shrinking, bilinear when enlarging).
 */
internal class WorkImage(val canvas: Canvas, argb: IntArray, stillWidth: Int, stillHeight: Int) {
    val w = canvas.width
    val h = canvas.height
    val rgb = Array(3) { FloatArray(w * h) }

    init {
        val inv = 1f / canvas.scale
        val box = max(1, floor(inv).toInt())
        for (y in 0 until h) for (x in 0 until w) {
            val sx = (x + canvas.left) * inv
            val sy = (y + canvas.top) * inv
            val i = y * w + x
            if (box > 1) {
                val x0 = (sx - box / 2f).toInt().coerceIn(0, stillWidth - 1)
                val y0 = (sy - box / 2f).toInt().coerceIn(0, stillHeight - 1)
                var r = 0f; var g = 0f; var b = 0f; var n = 0
                for (yy in y0 until min(stillHeight, y0 + box)) for (xx in x0 until min(stillWidth, x0 + box)) {
                    val p = argb[yy * stillWidth + xx]
                    r += Gamma.toLinear[(p shr 16) and 0xFF]; g += Gamma.toLinear[(p shr 8) and 0xFF]; b += Gamma.toLinear[p and 0xFF]
                    n++
                }
                rgb[0][i] = r / n; rgb[1][i] = g / n; rgb[2][i] = b / n
            } else {
                for (c in 0 until 3) rgb[c][i] = sampleStill(argb, stillWidth, stillHeight, sx, sy, c)
            }
        }
    }

    fun luminance(): FloatArray = FloatArray(w * h) { (rgb[0][it] + rgb[1][it] + rgb[2][it]) / 3f }

    companion object {
        /** Bilinear sample of channel [c] (0 = red) in linear light, clamped to the still. */
        fun sampleStill(argb: IntArray, w: Int, h: Int, x: Float, y: Float, c: Int): Float {
            val cx = x.coerceIn(0f, w - 1.001f)
            val cy = y.coerceIn(0f, h - 1.001f)
            val x0 = cx.toInt()
            val y0 = cy.toInt()
            val fx = cx - x0
            val fy = cy - y0
            val shift = 16 - 8 * c
            fun px(xx: Int, yy: Int) = Gamma.toLinear[(argb[yy * w + xx] shr shift) and 0xFF]
            val a = px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx
            val b = px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx
            return a * (1 - fy) + b * fy
        }
    }
}

/**
 * The template method on one photo (lab: `relight3d.py` front, `relight_profile.py` profile).
 * Created once per photo (template fit, normal map, light); [edit] then turns a deformed
 * template (a style's target shape, template space) into a [RelightEdit]. Not thread-safe.
 */
abstract class NoseRelight internal constructor(
    protected val template: NoseTemplate,
    protected val config: RelightConfig,
    val canvas: Canvas,
    /** Template vertices on the canvas (x, y, depth px). */
    internal val placed: FloatArray,
) {
    protected val w = canvas.width
    protected val h = canvas.height

    /** The edit for the template deformed to [deformed] (template space, x, y, z per vertex). */
    abstract fun edit(deformed: FloatArray): RelightEdit?

    /** Camera-facing normal map of [positions] on a w×h image (blurred, unit length) + coverage. */
    internal fun render(positions: FloatArray, normals: FloatArray, rw: Int, rh: Int): Pair<Array<FloatArray>, BooleanArray> {
        val n = positions.size / 3
        val keep = BooleanArray(n) { normals[it * 3 + 2] > config.facingMinZ }
        val tol = FloatArray(n) { v ->
            val nz = normals[v * 3 + 2].coerceIn(config.facingMinZ, 1f)
            (config.depthToleranceBase + config.depthToleranceSlope * sqrt(1 - nz * nz) / nz)
                .coerceIn(config.depthToleranceBase, config.depthToleranceMax)
        }
        val s = Splat.splat(positions, normals, 3, rw, rh, keep, tol)
        val b = Array(3) { Planes.blur(s.values[it], rw, rh, config.normalBlurPx) }
        for (i in 0 until rw * rh) {
            val l = max(sqrt(b[0][i] * b[0][i] + b[1][i] * b[1][i] + b[2][i] * b[2][i]), 1e-6f)
            b[0][i] /= l; b[1][i] /= l; b[2][i] /= l
        }
        return b to s.covered
    }

    /** Light fit + brightness map; null if the light could not be fitted. */
    internal fun fitLight(image: WorkImage, n: Array<FloatArray>, selected: BooleanArray): Pair<ShLight, FloatArray>? {
        val values = Array(3) { Planes.blur(image.rgb[it], w, h, config.lightBlurPx) }
        val lum = image.luminance()
        val k = config.lightSampleStride
        val sel = BooleanArray(w * h) { selected[it] && lum[it] > config.lightMinValue && (it % w) % k == 0 && (it / w) % k == 0 }
        val light = ShLight.fit(n[0], n[1], n[2], values, sel, config.lightTrimPercentile) ?: return null
        val bright = FloatArray(w * h) { light.brightness(n[0][it], n[1][it], n[2][it]) }
        return light to bright
    }

    /** ROI of the canvas around the vertices that move, [margin] px larger. */
    internal fun roiAround(before: FloatArray, after: FloatArray, moved: BooleanArray, margin: Float): Roi? {
        var x0 = Float.MAX_VALUE; var y0 = Float.MAX_VALUE; var x1 = -Float.MAX_VALUE; var y1 = -Float.MAX_VALUE
        for (v in moved.indices) if (moved[v]) for (p in arrayOf(before, after)) {
            x0 = min(x0, p[v * 3]); x1 = max(x1, p[v * 3]); y0 = min(y0, p[v * 3 + 1]); y1 = max(y1, p[v * 3 + 1])
        }
        if (x0 > x1) return null
        val l = max(0, floor(x0 - margin).toInt())
        val t = max(0, floor(y0 - margin).toInt())
        val r = min(w, (x1 + margin).toInt() + 2)
        val b = min(h, (y1 + margin).toInt() + 2)
        if (r - l < 4 || b - t < 4) return null
        return Roi(l, t, r - l, b - t)
    }

    /** [positions] shifted into [roi] coordinates. */
    internal fun shifted(positions: FloatArray, roi: Roi) = FloatArray(positions.size) { i ->
        when (i % 3) {
            0 -> positions[i] - roi.left
            1 -> positions[i] - roi.top
            else -> positions[i]
        }
    }

    /** A canvas plane sampled at ROI source positions (ROI coordinates). */
    internal fun remapCanvas(plane: FloatArray, roi: Roi, sx: FloatArray, sy: FloatArray) =
        FloatArray(sx.size) { Planes.sample(plane, w, h, sx[it] + roi.left, sy[it] + roi.top) }

    /** A canvas plane cut to [roi]. */
    internal fun cut(plane: FloatArray, roi: Roi) =
        FloatArray(roi.width * roi.height) { plane[(it / roi.width + roi.top) * w + it % roi.width + roi.left] }

    companion object {
        /**
         * Canvas around [placedOnScaled] (template on the photo scaled by [scale]) with
         * [margin] px, inside the scaled still.
         */
        internal fun canvasAround(placedOnScaled: FloatArray, scale: Float, stillW: Int, stillH: Int, margin: Float): Canvas? {
            var x0 = Float.MAX_VALUE; var y0 = Float.MAX_VALUE; var x1 = -Float.MAX_VALUE; var y1 = -Float.MAX_VALUE
            for (v in 0 until placedOnScaled.size / 3) {
                x0 = min(x0, placedOnScaled[v * 3]); x1 = max(x1, placedOnScaled[v * 3])
                y0 = min(y0, placedOnScaled[v * 3 + 1]); y1 = max(y1, placedOnScaled[v * 3 + 1])
            }
            val l = max(0f, floor(x0 - margin))
            val t = max(0f, floor(y0 - margin))
            val r = min(stillW * scale, x1 + margin)
            val b = min(stillH * scale, y1 + margin)
            val cw = (r - l).toInt()
            val ch = (b - t).toInt()
            if (cw < MIN_CANVAS || ch < MIN_CANVAS) return null
            return Canvas(scale, l, t, cw, ch)
        }

        private const val MIN_CANVAS = 16

        internal fun toCanvas(placedOnScaled: FloatArray, canvas: Canvas) = FloatArray(placedOnScaled.size) { i ->
            when (i % 3) {
                0 -> placedOnScaled[i] - canvas.left
                1 -> placedOnScaled[i] - canvas.top
                else -> placedOnScaled[i]
            }
        }
    }
}

/** Nose-aligned image coordinates (lab: `relight.NoseFrame`): t = 0 at the nasion, 1 at the subnasale. */
internal class NoseFrame(lm: FloatArray) {
    private val nx = lm[NoseLandmarks.NASION * 3]
    private val ny = lm[NoseLandmarks.NASION * 3 + 1]
    val length: Float
    private val dx: Float
    private val dy: Float
    val halfWidth: Float
    private val mid: Float

    init {
        val ax = lm[NoseLandmarks.SUBNASALE * 3] - nx
        val ay = lm[NoseLandmarks.SUBNASALE * 3 + 1] - ny
        length = hypot(ax, ay)
        dx = ax / length
        dy = ay / length
        val lat = NoseLandmarks.ALAR.map { (lm[it * 3] - nx) * -dy + (lm[it * 3 + 1] - ny) * dx }
        halfWidth = (lat.max() - lat.min()) / 2
        mid = (lat.max() + lat.min()) / 2
    }

    fun t(x: Float, y: Float) = ((x - nx) * dx + (y - ny) * dy) / length

    fun u(x: Float, y: Float): Float {
        val t = t(x, y)
        val lat = (x - nx) * -dy + (y - ny) * dx
        return (lat - mid * Planes.smoothstep(0.3f, 0.9f, t)) / halfWidth
    }
}

/** Front and oblique photos: the template follows the Face Landmarker points. */
class FrontRelight private constructor(
    template: NoseTemplate,
    config: RelightConfig,
    canvas: Canvas,
    placed: FloatArray,
    private val placement: FrontPlacement,
    private val frame: NoseFrame,
    private val placedNormals: FloatArray,
    private val underside: FloatArray,
    private val brightness: FloatArray,
    private val light: ShLight,
    private val nostril: FloatArray,
) : NoseRelight(template, config, canvas, placed) {

    override fun edit(deformed: FloatArray): RelightEdit? {
        val n = template.vertexCount
        val v = template.vertices
        val delta = FloatArray(n * 3)
        val moved = BooleanArray(n)
        for (i in 0 until n) {
            val dx = deformed[i * 3] - v[i * 3]
            val dy = deformed[i * 3 + 1] - v[i * 3 + 1]
            val dz = deformed[i * 3 + 2] - v[i * 3 + 2]
            moved[i] = sqrt(dx * dx + dy * dy + dz * dz) > config.movedMinMetres
            placement.mapDelta(dx, dy, dz, delta, i * 3)
        }
        val target = FloatArray(n * 3) { placed[it] + delta[it] }
        val regionSigma = frame.halfWidth * config.regionBlurHalfWidths
        val roi = roiAround(placed, target, moved, 3 * regionSigma + config.regionDilatePx + FILL_REACH) ?: return null
        val rw = roi.width
        val rh = roi.height
        val p = shifted(placed, roi)
        val pt = shifted(target, roi)

        // forward field on the source image, inverted
        val fieldKeep = BooleanArray(n) { placedNormals[it * 3 + 2] > config.fieldMinZ }
        val d2 = FloatArray(n * 2) { delta[(it / 2) * 3 + it % 2] }
        val field = Splat.splat(p, d2, 2, rw, rh, fieldKeep)
        val (sx, sy) = Planes.invert(field.values[0], field.values[1], rw, rh, config.invertIterations)

        // target shading over the warped current shading
        val (nt, _) = render(pt, cameraFacingNormals(pt, template.triangles), rw, rh)
        val cur = remapCanvas(brightness, roi, sx, sy)
        val q = FloatArray(rw * rh) { i ->
            (light.brightness(nt[0][i], nt[1][i], nt[2][i]) / cur[i]).coerceIn(config.ratioMin, config.ratioMax)
        }
        val qb = Planes.blur(q, rw, rh, config.ratioBlurPx)

        // region (where the template moved) and the underside, splatted together
        val all = BooleanArray(n) { true }
        val both = Splat.splat(pt, FloatArray(n * 2) { if (it % 2 == 0) (if (moved[it / 2]) 1f else 0f) else underside[it / 2] }, 2, rw, rh, all)
        val reg = both.values[0]
        val regMask = FloatArray(rw * rh) { if (reg[it] > config.regionThreshold) 1f else 0f }
        val region = Planes.blur(Planes.dilate(regMask, rw, rh, config.regionDilatePx), rw, rh, regionSigma)

        // nostrils and the underside keep the photo's shading
        val und = both.values[1]
        val undB = Planes.blur(FloatArray(rw * rh) { (und[it] * config.undersideGain).coerceIn(0f, 1f) }, rw, rh, config.undersideBlurPx)
        val nos = remapCanvas(nostril, roi, sx, sy)
        val gain = FloatArray(rw * rh) { i ->
            val k = max(nos[i], undB[i])
            k + (1 - k) * qb[i]
        }
        return RelightEdit(canvas, roi, sx.offset(roi.left.toFloat()), sy.offset(roi.top.toFloat()), gain, region)
    }

    companion object {
        /** Splat hole filling reaches up to about this many pixels (σ 4). */
        private const val FILL_REACH = 16f

        /**
         * @param argb the still's pixels; [landmarks] its Face Landmarker points (x, y in still
         *   pixels, depth **towards the camera** in the same scale; MediaPipe's z points away).
         */
        fun create(
            template: NoseTemplate,
            argb: IntArray,
            width: Int,
            height: Int,
            landmarks: FloatArray,
            config: RelightConfig = RelightConfig(),
            fitConfig: FrontFitConfig = FrontFitConfig(),
        ): FrontRelight? {
            val noseLength = hypot(
                landmarks[NoseLandmarks.SUBNASALE * 3] - landmarks[NoseLandmarks.NASION * 3],
                landmarks[NoseLandmarks.SUBNASALE * 3 + 1] - landmarks[NoseLandmarks.NASION * 3 + 1],
            )
            if (noseLength < 1f) return null
            val scale = config.frontNoseLengthPx / noseLength
            val lmScaled = FloatArray(landmarks.size) { landmarks[it] * scale }
            val placement = FrontFit.fit(template, lmScaled, fitConfig) ?: return null
            val onScaled = placement.place(template.vertices)
            val canvas = canvasAround(onScaled, scale, width, height, config.canvasMarginNoseLengths * config.frontNoseLengthPx)
                ?: return null
            val placed = toCanvas(onScaled, canvas)
            val lm = toCanvas(lmScaled, canvas)
            val image = WorkImage(canvas, argb, width, height)
            val w = canvas.width
            val h = canvas.height
            val frame = NoseFrame(lm)

            // underside of the template (normals pointing down, low on the nose)
            val tn = cameraFacingNormals(template.vertices, template.triangles)
            val yN = template.landmarks[NoseLandmarks.NASION * 3 + 1]
            val yS = template.landmarks[NoseLandmarks.SUBNASALE * 3 + 1]
            val underside = FloatArray(template.vertexCount) { v ->
                val t = (template.vertices[v * 3 + 1] - yN) / (yS - yN)
                if (tn[v * 3 + 1] > config.undersideNormalY && t > config.undersideStart) 1f else 0f
            }

            val placedNormals = cameraFacingNormals(placed, template.triangles)
            val proto = object : NoseRelight(template, config, canvas, placed) {
                override fun edit(deformed: FloatArray): RelightEdit? = null
            }
            val (nCur, cov) = proto.render(placed, placedNormals, w, h)
            val skin = skinMask(lm, cov, w, h, (config.skinErodeNoseLengths * frame.length).toInt())
            val (light, brightness) = proto.fitLight(image, nCur, skin) ?: return null
            val nostril = nostrilMask(image, frame, config)
            return FrontRelight(
                template, config, canvas, placed, placement, frame, placedNormals, underside, brightness, light, nostril,
            )
        }

        private fun skinMask(lm: FloatArray, covered: BooleanArray, w: Int, h: Int, erode: Int): BooleanArray {
            val m = FloatArray(w * h) { if (covered[it]) 1f else 0f }
            for (group in NoseLandmarks.NOT_SKIN) {
                Planes.fillConvexHull(m, w, h, group.map { lm[it * 3].toInt() to lm[it * 3 + 1].toInt() }, 0f)
            }
            val e = if (erode > 1) Planes.erode(m, w, h, erode) else m
            return BooleanArray(w * h) { e[it] > 0.5f }
        }

        private fun nostrilMask(image: WorkImage, frame: NoseFrame, config: RelightConfig): FloatArray {
            val w = image.w
            val h = image.h
            val lum = image.luminance()
            val loc = Planes.blur(lum, w, h, frame.halfWidth * config.nostrilLocalBlurHalfWidths)
            val (b0, b1, soft) = config.nostrilBand
            val (l0, l1) = config.nostrilLateral
            val m = FloatArray(w * h) { i ->
                val x = (i % w).toFloat()
                val y = (i / w).toFloat()
                val lower = Planes.band(frame.t(x, y), b0, b1, soft) * (1 - Planes.smoothstep(l0, l1, abs(frame.u(x, y))))
                if (lum[i] < config.nostrilDarkness * loc[i] && lower > 0.5f) 1f else 0f
            }
            return Planes.blur(Planes.dilate(m, w, h, 3), w, h, config.nostrilBlurPx)
        }
    }
}

/**
 * Profile photos: the template's side outline follows the photo's nose outline; the field
 * continues a little beyond the outline (the background in front of the nose follows the tip).
 */
class ProfileRelight private constructor(
    template: NoseTemplate,
    config: RelightConfig,
    canvas: Canvas,
    placed: FloatArray,
    private val placement: ProfilePlacement,
    private val noseLength: Float,
    private val flip: Float,
    private val brightness: FloatArray,
    private val covered: FloatArray,
    private val inside: FloatArray,
    private val light: ShLight,
) : NoseRelight(template, config, canvas, placed) {

    private fun normals(positions: FloatArray): FloatArray =
        vertexNormals(positions, template.triangles).also { n -> if (flip < 0) for (i in n.indices) n[i] = -n[i] }

    override fun edit(deformed: FloatArray): RelightEdit? {
        val n = template.vertexCount
        val target = toCanvas(placement.place(deformed), canvas)
        val moved = BooleanArray(n) { v ->
            abs(target[v * 3] - placed[v * 3]) + abs(target[v * 3 + 1] - placed[v * 3 + 1]) + abs(target[v * 3 + 2] - placed[v * 3 + 2]) > 0f
        }
        val ext = config.profileExtensionNoseLengths * noseLength
        val roi = roiAround(placed, target, moved, EXTENSION_REACH * ext + FILL_REACH) ?: return null
        val rw = roi.width
        val rh = roi.height
        val p = shifted(placed, roi)
        val pt = shifted(target, roi)

        // forward field, extended beyond the outline and faded out
        val pn = normals(p)
        val d2 = FloatArray(n * 2) { (pt[(it / 2) * 3 + it % 2] - p[(it / 2) * 3 + it % 2]) }
        val field = Splat.splat(p, d2, 2, rw, rh, BooleanArray(n) { pn[it * 3 + 2] > config.fieldMinZ })
        val f = FloatArray(rw * rh) { if (field.covered[it]) 1f else 0f }
        val den = Planes.blur(f, rw, rh, ext * 0.5f)
        val dist = Planes.distanceTo(field.covered, rw, rh)
        val fld = Array(2) { c ->
            val num = Planes.blur(FloatArray(rw * rh) { field.values[c][it] * f[it] }, rw, rh, ext * 0.5f)
            FloatArray(rw * rh) { i ->
                if (field.covered[i]) field.values[c][i] else num[i] / max(den[i], 1e-6f) * exp(-(dist[i] / ext).let { it * it })
            }
        }
        val (sx, sy) = Planes.invert(fld[0], fld[1], rw, rh, config.invertIterations)

        // re-shading where the target surface faces the camera, inside the person
        val (nt, tcov) = render(pt, normals(pt), rw, rh)
        val cur = remapCanvas(brightness, roi, sx, sy)
        val cov = remapCanvas(covered, roi, sx, sy)
        val ins = remapCanvas(inside, roi, sx, sy)
        val q = FloatArray(rw * rh) { i ->
            (light.brightness(nt[0][i], nt[1][i], nt[2][i]) / cur[i]).coerceIn(config.ratioMin, config.ratioMax)
        }
        val (z0, z1) = config.profileTrustZ
        val trust0 = FloatArray(rw * rh) { i -> if (tcov[i] && cov[i] > 0.5f) Planes.smoothstep(z0, z1, nt[2][i]) else 0f }
        val trustB = Planes.blur(trust0, rw, rh, config.profileTrustBlurPx)
        val qb = Planes.blur(q, rw, rh, config.ratioBlurPx)
        val (i0, i1) = config.profileInside
        val gain = FloatArray(rw * rh) { i -> 1 + trustB[i] * Planes.smoothstep(i0, i1, ins[i]) * (qb[i] - 1) }
        return RelightEdit(canvas, roi, sx.offset(roi.left.toFloat()), sy.offset(roi.top.toFloat()), gain, FloatArray(rw * rh) { 1f })
    }

    companion object {
        private const val FILL_REACH = 16f

        /** The extended field is negligible beyond this many extension lengths. */
        private const val EXTENSION_REACH = 3f

        /**
         * @param chainX, chainY the face-side outline chain (still pixels) with the nasion at
         *   [iN] and the subnasale at [iS]; [contourX], [contourY] the closed person outline;
         *   [facing] +1 when the face looks towards +x.
         */
        fun create(
            template: NoseTemplate,
            argb: IntArray,
            width: Int,
            height: Int,
            chainX: FloatArray,
            chainY: FloatArray,
            iN: Int,
            iS: Int,
            contourX: FloatArray,
            contourY: FloatArray,
            facing: Float,
            config: RelightConfig = RelightConfig(),
            fitConfig: ProfileFitConfig = ProfileFitConfig(),
        ): ProfileRelight? {
            val perHalf = (template.sidePoints + 1) / 2
            val arcs = ProfileOutlineArcs.arcs(chainX, chainY, iN, iS, facing, perHalf) ?: return null
            val k = perHalf - 1
            val noseLengthStill = hypot(arcs[k * 2] - chainX[iN], arcs[k * 2 + 1] - chainY[iN])
            if (noseLengthStill < 1f) return null
            val scale = config.profileNoseLengthPx / noseLengthStill
            val placement = ProfileFit.fit(template, FloatArray(arcs.size) { arcs[it] * scale }, facing, fitConfig) ?: return null
            val onScaled = placement.place(template.vertices)
            val canvas = canvasAround(onScaled, scale, width, height, config.canvasMarginNoseLengths * config.profileNoseLengthPx)
                ?: return null
            val placed = toCanvas(onScaled, canvas)
            val image = WorkImage(canvas, argb, width, height)
            val w = canvas.width
            val h = canvas.height
            val inside = Planes.fillPolygon(
                FloatArray(contourX.size) { contourX[it] * scale - canvas.left },
                FloatArray(contourY.size) { contourY[it] * scale - canvas.top },
                w, h,
            )

            // normal orientation decided once, on the camera-side half of the placed template
            val n0 = vertexNormals(placed, template.triangles)
            val zs = FloatArray(template.vertexCount) { placed[it * 3 + 2] }
            val zMed = median(DoubleArray(zs.size) { zs[it].toDouble() }).toFloat()
            var sum = 0.0
            var count = 0
            for (v in zs.indices) if (zs[v] > zMed) { sum += n0[v * 3 + 2]; count++ }
            val flip = if (count > 0 && sum / count < 0) -1f else 1f
            val normals = n0.also { if (flip < 0) for (i in it.indices) it[i] = -it[i] }

            val proto = object : NoseRelight(template, config, canvas, placed) {
                override fun edit(deformed: FloatArray): RelightEdit? = null
            }
            val (nCur, cov) = proto.render(placed, normals, w, h)
            val sel = BooleanArray(w * h) { cov[it] && inside[it] > 0f && nCur[2][it] > config.profileLightMinZ }
            val (light, brightness) = proto.fitLight(image, nCur, sel) ?: return null
            return ProfileRelight(
                template, config, canvas, placed, placement, config.profileNoseLengthPx, flip, brightness,
                FloatArray(w * h) { if (cov[it]) 1f else 0f }, inside, light,
            )
        }
    }
}

private fun FloatArray.offset(d: Float) = FloatArray(size) { this[it] + d }
