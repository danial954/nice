package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.Vec3
import app.nice.face.geometry.smoothstep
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
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin

/**
 * Rhinoplasty: six parameters, each a smooth displacement field over the face-local frame
 * (+X subject's left, +Y up, +Z out of the face; millimetres). Every field is zero far from the
 * nose and continuous everywhere, so the mesh never tears.
 *
 * The nasal axis runs from nasion to pronasale; `t` is a point's position along it (0 at the
 * nasion, 1 at the tip). Limits, presets and every shape constant come from
 * `assets/procedures/rhinoplasty.json` ([config]).
 */
class Rhinoplasty(private val config: ProcedureConfig) : Procedure {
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

        val nose = Nose(face)
        // Tip rotation about the subnasale, around the face's X axis; positive turns the tip up.
        val angle = Math.toRadians(-rotation.toDouble())
        val cosA = cos(angle).toFloat()
        val sinA = sin(angle).toFloat()

        val out = HashMap<Int, Vec3>()
        for (i in 0 until face.pointCount) {
            val p = face.point(i)
            if (p.distanceTo(nose.centre) > config.falloffRadiusMm) continue
            val t = nose.along(p)
            val lateral = p.x - nose.midlineX(t)
            var dx = 0f
            var dy = 0f
            var dz = 0f

            if (hump != 0f) {
                val w = window(t, tune.humpRiseStart, tune.humpRiseEnd, tune.humpFallStart, tune.humpFallEnd) *
                    edge(abs(lateral), tune.humpCore, tune.humpEdge)
                // Lower the bridge perpendicular to the nasal axis (into the face).
                dx -= nose.dorsalNormal.x * hump * w
                dy -= nose.dorsalNormal.y * hump * w
                dz -= nose.dorsalNormal.z * hump * w
            }
            if (dorsalWidth != 0f) {
                val w = window(t, tune.dorsumStart, tune.dorsumFull, tune.dorsumFade, tune.dorsumEnd) *
                    edge(abs(lateral), tune.dorsumCore, tune.dorsumEdge)
                dx -= lateral * dorsalWidth * w
            }
            val tipWeight = gaussian(p.distanceTo(nose.tip), tune.tipSigma)
            if (rotation != 0f && tipWeight > 0f) {
                val ry = p.y - nose.pivot.y
                val rz = p.z - nose.pivot.z
                dy += (ry * cosA - rz * sinA - ry) * tipWeight
                dz += (ry * sinA + rz * cosA - rz) * tipWeight
            }
            if (projection != 0f) dz += projection * tipWeight
            if (refinement != 0f) {
                dx -= (p.x - nose.tip.x) * refinement * gaussian(p.distanceTo(nose.tip), tune.refineSigma)
            }
            if (alar != 0f) {
                val w = edge(abs(p.y - nose.alarBaseY), tune.alarCoreHeight, tune.alarEdgeHeight) *
                    edge(abs(lateral), nose.alarHalfWidth, nose.alarHalfWidth + tune.alarOuterMargin)
                dx -= lateral * alar * w
            }
            if (dx != 0f || dy != 0f || dz != 0f) out[i] = Vec3(dx, dy, dz)
        }
        return Displacements(out)
    }

    /** Key nose geometry of the current face (face-local mm). */
    private class Nose(face: FaceGeometry) {
        val nasion = face.landmark(RhinoplastyLandmarks.NASION)
        val tip = face.landmark(RhinoplastyLandmarks.PRONASALE)
        val pivot = face.landmark(RhinoplastyLandmarks.SUBNASALE)
        private val alaRight = face.landmark(RhinoplastyLandmarks.ALA_LATERAL_RIGHT)
        private val alaLeft = face.landmark(RhinoplastyLandmarks.ALA_LATERAL_LEFT)
        val alarHalfWidth = abs(alaLeft.x - alaRight.x) / 2f
        val alarBaseY = (alaLeft.y + alaRight.y) / 2f
        private val axis = tip - nasion
        private val lengthSq = axis.lengthSquared.coerceAtLeast(1e-6f)
        val centre = (nasion + tip + pivot) / 3f

        /** Unit vector perpendicular to the nasal axis, pointing out of the face. */
        val dorsalNormal: Vec3 = run {
            val a = axis.normalized()
            (Vec3.UNIT_Z - a * (Vec3.UNIT_Z dot a)).normalized()
        }

        fun along(p: Vec3): Float = ((p - nasion) dot axis) / lengthSq

        fun midlineX(t: Float): Float = nasion.x + (tip.x - nasion.x) * t.coerceIn(0f, 1f)
    }

    private class Tuning(c: ProcedureConfig) {
        val humpRiseStart = c.tuning("hump_rise_start")
        val humpRiseEnd = c.tuning("hump_rise_end")
        val humpFallStart = c.tuning("hump_fall_start")
        val humpFallEnd = c.tuning("hump_fall_end")
        val humpCore = c.tuning("hump_core_half_width_mm")
        val humpEdge = c.tuning("hump_edge_half_width_mm")
        val dorsumStart = c.tuning("dorsum_start")
        val dorsumFull = c.tuning("dorsum_full")
        val dorsumFade = c.tuning("dorsum_fade")
        val dorsumEnd = c.tuning("dorsum_end")
        val dorsumCore = c.tuning("dorsum_core_half_width_mm")
        val dorsumEdge = c.tuning("dorsum_edge_half_width_mm")
        val tipSigma = c.tuning("tip_sigma_mm")
        val refineSigma = c.tuning("tip_refine_sigma_mm")
        val alarCoreHeight = c.tuning("alar_core_height_mm")
        val alarEdgeHeight = c.tuning("alar_edge_height_mm")
        val alarOuterMargin = c.tuning("alar_outer_margin_mm")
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
        private const val GAUSSIAN_FADE_SIGMAS = 2f
        private const val GAUSSIAN_CUTOFF_SIGMAS = 3f

        /** 0 before [a], rising to 1 at [b], 1 until [c], falling to 0 at [d] (smoothstep edges). */
        internal fun window(t: Float, a: Float, b: Float, c: Float, d: Float): Float =
            smoothstep(a, b, t) * (1f - smoothstep(c, d, t))

        /** 1 within [core], falling smoothly to 0 at [edge]. */
        internal fun edge(distance: Float, core: Float, edge: Float): Float = 1f - smoothstep(core, edge, distance)

        /** Gaussian of [distance], faded smoothly to exactly 0 between two and three sigma. */
        internal fun gaussian(distance: Float, sigma: Float): Float {
            if (distance >= sigma * GAUSSIAN_CUTOFF_SIGMAS) return 0f
            val fade = 1f - smoothstep(sigma * GAUSSIAN_FADE_SIGMAS, sigma * GAUSSIAN_CUTOFF_SIGMAS, distance)
            return exp(-(distance * distance) / (2f * sigma * sigma)) * fade
        }
    }
}
