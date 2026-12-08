package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.Vec3
import app.nice.face.geometry.smoothstep
import app.nice.face.geometry.template.NoseTemplate
import app.nice.face.geometry.warp.ImageField
import app.nice.procedures.api.CaptureView
import app.nice.procedures.api.Displacements
import app.nice.procedures.api.FaceGeometry
import app.nice.procedures.api.FaceRegion
import app.nice.procedures.api.MeasurementSpec
import app.nice.procedures.api.ParameterSpec
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureCategory
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.api.ProcedureId
import app.nice.procedures.api.ProfileDeformable
import app.nice.procedures.api.ProfileGeometry
import app.nice.procedures.api.TemplateDeformable
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Rhinoplasty as six smooth displacement fields over the face-local frame (+X subject's left,
 * +Y up, +Z out of the face; millimetres), each modelled on what the operation changes:
 *
 * - **Dorsal hump reduction** (mm): the dorsal ridge is taken down (straight back, −Z) by the
 *   value at the hump, tapering towards radix and tip and towards the sidewalls. Seen from the
 *   side and three-quarter view; from the front it barely changes the image, as in reality.
 * - **Tip rotation** (°): the tip complex (lobule, columella, alar rims) turns about the level
 *   of the alar creases; positive turns the tip up (shorter nose, more nostril show). The
 *   supratip takes up the movement; the lip below the subnasale follows only slightly.
 * - **Tip projection** (mm): the tip complex moves out of (+) or into (−) the face.
 * - **Alar base reduction** (%): the alae move towards the midline so the alar width shrinks by
 *   the given share; the cheek next to them follows and fades out.
 * - **Dorsal width reduction** (%): the nasal pyramid between radix and supratip narrows by the
 *   given share (as after osteotomies); the cheek next to it follows and fades out.
 * - **Tip refinement** (%): the tip lobule narrows by the given share (and slightly in height).
 *
 * Every value means what it says on the canonical face (the tests check: alar width −20 % is
 * −20 % between the alae). Shapes adapt to the user's nose through its landmarks. Every field
 * is zero far from the nose and continuous; the engine evaluates them on the visible surface.
 * Limits, presets and every shape constant come from `assets/procedures/rhinoplasty.json`.
 */
class Rhinoplasty(private val config: ProcedureConfig) : Procedure, ProfileDeformable, TemplateDeformable {
    init {
        require(config.id == ID) { "Not a rhinoplasty config: ${config.id}" }
        PARAMETER_IDS.forEach { config.parameter(it) } // every parameter the fields read must exist
    }

    override val id: ProcedureId get() = ID
    override val nameKey: String get() = config.nameKey
    override val category: ProcedureCategory get() = config.category
    override val region = FaceRegion(
        landmarkIndices = RhinoplastyLandmarks.ALL,
        centerIndices = RhinoplastyLandmarks.DORSUM + RhinoplastyLandmarks.TIP,
        falloffRadiusMm = config.falloffRadiusMm,
    )
    override val parameters: List<ParameterSpec> get() = config.parameters
    override val presets: Map<PresetLevel, ParameterValues> get() = config.presets
    override val requiredViews: Set<CaptureView> get() = config.requiredViews
    override val measurements: List<MeasurementSpec> get() = config.measurements

    private val tune = Tuning(config)
    private val profile = RhinoplastyProfile(config)
    private val template = RhinoplastyTemplate(config)

    /** The operation on the nose template (photo studio); see [RhinoplastyTemplate]. */
    override fun deformTemplate(template: NoseTemplate, values: ParameterValues): FloatArray =
        this.template.deform(template, values)

    /** The same operation on a profile photo (image plane); see [RhinoplastyProfile]. */
    override fun profileField(profile: ProfileGeometry, values: ParameterValues): ImageField? =
        this.profile.field(profile, values)

    override fun displacements(face: FaceGeometry, values: ParameterValues): Displacements {
        val v = values.clampedTo(config.parameters)
        val hump = v.getOrDefault(config.parameter(DORSAL_HUMP))
        val rotation = v.getOrDefault(config.parameter(TIP_ROTATION))
        val projection = v.getOrDefault(config.parameter(TIP_PROJECTION))
        val alar = v.getOrDefault(config.parameter(ALAR_WIDTH)) / PERCENT
        val dorsalWidth = v.getOrDefault(config.parameter(DORSAL_WIDTH)) / PERCENT
        val refinement = v.getOrDefault(config.parameter(TIP_REFINEMENT)) / PERCENT
        if (hump == 0f && rotation == 0f && projection == 0f && alar == 0f && dorsalWidth == 0f && refinement == 0f) {
            return Displacements.NONE
        }

        val nose = Nose(face, tune)
        // Tip rotation in the face's Y-Z plane; positive turns the tip up.
        val angle = Math.toRadians(rotation.toDouble())
        val cosA = cos(angle).toFloat()
        val sinA = sin(angle).toFloat()

        val out = HashMap<Int, Vec3>()
        for (i in 0 until face.pointCount) {
            val p = face.point(i)
            if (p.distanceTo(nose.centre) > config.falloffRadiusMm) continue
            val t = nose.height(p)
            val lateral = p.x - nose.midlineX(p.y)
            val side = abs(lateral)
            var dx = 0f
            var dy = 0f
            var dz = 0f

            if (hump != 0f) {
                val halfWidth = nose.halfWidth(p.y)
                val w = bump(t, tune.humpStart, nose.humpPeak, tune.humpEnd) *
                    (1f - smoothstep(tune.humpRidgeHalfWidth, halfWidth * tune.humpSideFraction, side))
                dz -= hump * w
            }
            if (dorsalWidth != 0f) {
                val halfWidth = nose.halfWidth(p.y)
                val w = window(t, tune.dorsumRiseStart, tune.dorsumRiseEnd, tune.dorsumFallStart, tune.dorsumFallEnd) *
                    (1f - smoothstep(halfWidth, halfWidth + tune.dorsumCheekFalloff, side))
                dx -= lateral * dorsalWidth * w
            }
            if (rotation != 0f || projection != 0f) {
                val w = smoothstep(tune.tipAxisStart, tune.tipAxisFull, t) *
                    smoothstep(nose.subnasale.y - tune.tipLipFalloff, nose.subnasale.y + tune.tipLipOverlap, p.y) *
                    (1f - smoothstep(nose.alarHalfWidth * tune.tipLateralCore, nose.alarHalfWidth + tune.tipLateralMargin, side))
                if (w > 0f) {
                    if (rotation != 0f) {
                        val ry = p.y - nose.pivot.y
                        val rz = p.z - nose.pivot.z
                        dy += (ry * cosA + rz * sinA - ry) * w
                        dz += (rz * cosA - ry * sinA - rz) * w
                    }
                    dz += projection * w
                }
            }
            if (alar != 0f) {
                val w = (1f - smoothstep(nose.alarHalfWidth + tune.alarCheekMargin, nose.alarHalfWidth + tune.alarCheekFalloff, side)) *
                    smoothstep(nose.subnasale.y - tune.alarLipFalloff, nose.subnasale.y, p.y) *
                    (1f - smoothstep(nose.tip.y, nose.tip.y + tune.alarUpperFalloff, p.y))
                dx -= lateral * alar * w
            }
            if (refinement != 0f) {
                val ex = (p.x - nose.tip.x) / nose.lobuleHalfWidth
                val ey = (p.y - nose.lobuleCentreY) / tune.refineHeight
                val w = 1f - smoothstep(tune.refineCore, tune.refineEdge, sqrt(ex * ex + ey * ey))
                dx -= (p.x - nose.tip.x) * refinement * w
                dy -= (p.y - nose.lobuleCentreY) * refinement * tune.refineVerticalRatio * w
            }
            if (dx != 0f || dy != 0f || dz != 0f) out[i] = Vec3(dx, dy, dz)
        }
        return Displacements(out)
    }

    /** Key nose geometry of the current face (face-local mm). */
    private class Nose(face: FaceGeometry, tune: Tuning) {
        private val radix = face.landmark(RhinoplastyLandmarks.RADIX_POINT)
        val tip = face.landmark(RhinoplastyLandmarks.PRONASALE)
        val subnasale = face.landmark(RhinoplastyLandmarks.SUBNASALE)
        private val alaRight = face.landmark(RhinoplastyLandmarks.ALA_LATERAL_RIGHT)
        private val alaLeft = face.landmark(RhinoplastyLandmarks.ALA_LATERAL_LEFT)
        val alarHalfWidth = abs(alaLeft.x - alaRight.x) / 2f
        val lobuleHalfWidth = (
            abs(face.landmark(RhinoplastyLandmarks.LOBULE_LEFT).x - face.landmark(RhinoplastyLandmarks.LOBULE_RIGHT).x) / 2f
            ).coerceAtLeast(MIN_SIZE_MM)
        val lobuleCentreY = (tip.y + face.landmark(RhinoplastyLandmarks.INFRATIP).y) / 2f

        /** Tip rotation pivot: on the midline at the level and depth of the alar creases. */
        val pivot: Vec3 = run {
            val r = face.landmark(RhinoplastyLandmarks.ALAR_CREASE_RIGHT)
            val l = face.landmark(RhinoplastyLandmarks.ALAR_CREASE_LEFT)
            Vec3(subnasale.x, (r.y + l.y) / 2f, (r.z + l.z) / 2f)
        }
        private val axis = tip - radix
        private val lengthSq = axis.lengthSquared.coerceAtLeast(MIN_SIZE_MM)
        val centre = (radix + tip + subnasale) / 3f

        /** Nasofacial half-width samples, top to bottom: (y, half-width). */
        private val widths: List<Pair<Float, Float>> = RhinoplastyLandmarks.NASOFACIAL.map { (r, l) ->
            val a = face.landmark(r)
            val b = face.landmark(l)
            (a.y + b.y) / 2f to abs(b.x - a.x) / 2f
        }.sortedByDescending { it.first }

        /** Where along the axis the dorsal ridge stands highest above the radix–tip line. */
        val humpPeak: Float = run {
            val normal = (Vec3.UNIT_Z - axis.normalized() * (Vec3.UNIT_Z dot axis.normalized())).normalized()
            val best = RhinoplastyLandmarks.DORSAL_RIDGE.map { face.landmark(it) }
                .maxByOrNull { ((it - radix) dot normal) - along(it) * ((tip - radix) dot normal) }
            val excess = best?.let { ((it - radix) dot normal) - along(it) * ((tip - radix) dot normal) } ?: 0f
            if (best != null && excess > tune.humpMinExcess) {
                height(best).coerceIn(tune.humpPeakMin, tune.humpPeakMax)
            } else {
                tune.humpPeakDefault
            }
        }

        /** Position along the nasal axis: 0 at the radix, 1 at the tip (3D projection). */
        fun along(p: Vec3): Float = ((p - radix) dot axis) / lengthSq

        /**
         * Height on the nose: 0 at the radix, 1 at the tip, by face-local Y only. Unlike [along]
         * it does not depend on depth, so it varies smoothly across the image even where the
         * surface depth jumps (alar crease, sidewall), which keeps the warp smooth.
         */
        fun height(p: Vec3): Float = (radix.y - p.y) / (radix.y - tip.y).coerceAtLeast(MIN_SIZE_MM)

        /** X of the nasal midline at height [y] (radix → tip → subnasale). */
        fun midlineX(y: Float): Float = if (y >= tip.y) {
            lerp(radix.x, tip.x, ((radix.y - y) / (radix.y - tip.y).coerceAtLeast(MIN_SIZE_MM)).coerceIn(0f, 1f))
        } else {
            lerp(tip.x, subnasale.x, ((tip.y - y) / (tip.y - subnasale.y).coerceAtLeast(MIN_SIZE_MM)).coerceIn(0f, 1f))
        }

        /** Half-width of the nasal pyramid (to the nasofacial line) at height [y]. */
        fun halfWidth(y: Float): Float {
            if (y >= widths.first().first) return widths.first().second
            for (k in 1 until widths.size) {
                val (y1, w1) = widths[k]
                if (y >= y1) {
                    val (y0, w0) = widths[k - 1]
                    return lerp(w0, w1, (y0 - y) / (y0 - y1).coerceAtLeast(MIN_SIZE_MM))
                }
            }
            return widths.last().second
        }
    }

    private class Tuning(c: ProcedureConfig) {
        val humpStart = c.tuning("hump_start")
        val humpEnd = c.tuning("hump_end")
        val humpPeakMin = c.tuning("hump_peak_min")
        val humpPeakMax = c.tuning("hump_peak_max")
        val humpPeakDefault = c.tuning("hump_peak_default")
        val humpMinExcess = c.tuning("hump_min_excess_mm")
        val humpRidgeHalfWidth = c.tuning("hump_ridge_half_width_mm")
        val humpSideFraction = c.tuning("hump_side_fraction")
        val dorsumRiseStart = c.tuning("dorsum_rise_start")
        val dorsumRiseEnd = c.tuning("dorsum_rise_end")
        val dorsumFallStart = c.tuning("dorsum_fall_start")
        val dorsumFallEnd = c.tuning("dorsum_fall_end")
        val dorsumCheekFalloff = c.tuning("dorsum_cheek_falloff_mm")
        val tipAxisStart = c.tuning("tip_axis_start")
        val tipAxisFull = c.tuning("tip_axis_full")
        val tipLipFalloff = c.tuning("tip_lip_falloff_mm")
        val tipLipOverlap = c.tuning("tip_lip_overlap_mm")
        val tipLateralCore = c.tuning("tip_lateral_core_fraction")
        val tipLateralMargin = c.tuning("tip_lateral_margin_mm")
        val alarCheekMargin = c.tuning("alar_cheek_margin_mm")
        val alarCheekFalloff = c.tuning("alar_cheek_falloff_mm")
        val alarLipFalloff = c.tuning("alar_lip_falloff_mm")
        val alarUpperFalloff = c.tuning("alar_upper_falloff_mm")
        val refineCore = c.tuning("refine_core")
        val refineEdge = c.tuning("refine_edge")
        val refineHeight = c.tuning("refine_height_mm")
        val refineVerticalRatio = c.tuning("refine_vertical_ratio")
    }

    companion object {
        val ID = ProcedureId("rhinoplasty")

        /** Asset path of the configuration. */
        const val CONFIG_ASSET = "procedures/rhinoplasty.json"

        const val DORSAL_HUMP = "dorsal_hump_reduction"
        const val TIP_ROTATION = "tip_rotation"
        const val TIP_PROJECTION = "tip_projection"
        const val ALAR_WIDTH = "alar_width_reduction"
        const val DORSAL_WIDTH = "dorsal_width_reduction"
        const val TIP_REFINEMENT = "tip_refinement"
        private val PARAMETER_IDS = listOf(DORSAL_HUMP, TIP_ROTATION, TIP_PROJECTION, ALAR_WIDTH, DORSAL_WIDTH, TIP_REFINEMENT)
        private const val PERCENT = 100f
        private const val MIN_SIZE_MM = 1e-3f

        /** 0 before [a], rising to 1 at [b], 1 until [c], falling to 0 at [d] (smoothstep edges). */
        internal fun window(t: Float, a: Float, b: Float, c: Float, d: Float): Float =
            smoothstep(a, b, t) * (1f - smoothstep(c, d, t))

        /** 0 at [a], 1 at [peak], 0 at [b], smooth on both sides. */
        internal fun bump(t: Float, a: Float, peak: Float, b: Float): Float =
            if (t <= peak) smoothstep(a, peak, t) else 1f - smoothstep(peak, b, t)

        private fun lerp(a: Float, b: Float, t: Float): Float = a + (b - a) * t
    }
}
