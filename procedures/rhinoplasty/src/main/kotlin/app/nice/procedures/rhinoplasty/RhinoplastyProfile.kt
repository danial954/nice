package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.ProfilePoint
import app.nice.face.geometry.smoothstep
import app.nice.face.geometry.warp.ImageField
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.api.ProfileGeometry
import kotlin.math.cos
import kotlin.math.sin

/**
 * Rhinoplasty on a profile photo, in the image plane (profile photos have no face mesh).
 *
 * Frame: `up` points from the subnasale to the nasion, `fwd` is perpendicular to it, out of the
 * face. Values mean what they say, in millimetres via [ProfileGeometry.pixelsPerMm]:
 *
 * - **Dorsal hump reduction** (mm): the dorsum between nasion and tip moves back towards the face
 *   (perpendicular to the nasion–tip chord) by the value at the hump, tapering to radix and tip;
 *   the background in front follows, the inside of the nose is compressed and fades out.
 * - **Tip rotation** (°): the tip complex turns about a pivot behind the subnasale (at the alar
 *   crease); positive turns the tip up. Fades out above the tip, into the lip below the subnasale,
 *   behind the pivot and in front of the tip.
 * - **Tip projection** (mm): the tip complex moves forward (+) or back (−) with the same weight.
 *
 * Alar width, dorsal width and tip refinement do not show in profile and are ignored. Every
 * constant comes from `tuning` in `rhinoplasty.json` (keys `profile_*`).
 */
internal class RhinoplastyProfile(private val config: ProcedureConfig) {
    private val humpStart = config.tuning("hump_start")
    private val humpEnd = config.tuning("hump_end")
    private val humpPeakMin = config.tuning("hump_peak_min")
    private val humpPeakMax = config.tuning("hump_peak_max")
    private val humpPeakDefault = config.tuning("hump_peak_default")
    private val humpMinExcess = config.tuning("hump_min_excess_mm")
    private val humpFrontCore = config.tuning("profile_hump_front_core_mm")
    private val humpFrontEdge = config.tuning("profile_hump_front_edge_mm")
    private val humpDepthCore = config.tuning("profile_hump_depth_core_mm")
    private val humpDepthEdge = config.tuning("profile_hump_depth_edge_mm")
    private val pivotBack = config.tuning("profile_pivot_back")
    private val pivotUp = config.tuning("profile_pivot_up")
    private val tipStart = config.tuning("profile_tip_start")
    private val tipFull = config.tuning("profile_tip_full")
    private val tipLipFalloff = config.tuning("tip_lip_falloff_mm")
    private val tipLipOverlap = config.tuning("tip_lip_overlap_mm")
    private val tipBackCore = config.tuning("profile_tip_back_core_mm")
    private val tipBackEdge = config.tuning("profile_tip_back_edge_mm")
    private val tipReachCore = config.tuning("profile_tip_reach_core")
    private val tipReachEdge = config.tuning("profile_tip_reach_edge")
    private val regionInner = config.tuning("profile_region_inner_fraction")

    fun field(profile: ProfileGeometry, values: ParameterValues): ImageField? {
        val v = values.clampedTo(config.parameters)
        val hump = v.getOrDefault(config.parameter(Rhinoplasty.DORSAL_HUMP))
        val rotation = v.getOrDefault(config.parameter(Rhinoplasty.TIP_ROTATION))
        val projection = v.getOrDefault(config.parameter(Rhinoplasty.TIP_PROJECTION))
        if (hump == 0f && rotation == 0f && projection == 0f) return ImageField { _, _ -> Vec2.ZERO }

        val n = profile.point(ProfilePoint.NASION) ?: return null
        val tip = profile.point(ProfilePoint.PRONASALE) ?: return null
        val sn = profile.point(ProfilePoint.SUBNASALE) ?: return null
        val px = profile.pixelsPerMm
        if (px <= 0f) return null

        val up = (n - sn).normalized()
        var fwd = Vec2(up.y, -up.x)
        if (fwd.x * profile.facing < 0f) fwd = -fwd
        val noseLength = tip.distanceTo(n)
        val centre = (n + tip + sn) / 3f
        val radius = config.falloffRadiusMm * px

        // Hump: chord nasion → tip, outward normal on the forward side.
        val axis = tip - n
        val axisLengthSq = (axis dot axis).coerceAtLeast(1e-6f)
        var out = Vec2(axis.y, -axis.x).normalized()
        if (out dot fwd < 0f) out = -out
        val humpPeak = profile.point(ProfilePoint.HUMP)
            ?.takeIf { ((it - n) dot out) > humpMinExcess * px }
            ?.let { (((it - n) dot axis) / axisLengthSq).coerceIn(humpPeakMin, humpPeakMax) }
            ?: humpPeakDefault

        // Tip: pivot behind the subnasale, at the alar crease.
        val pivot = sn - fwd * (pivotBack * noseLength) + up * (pivotUp * noseLength)
        val upToTip = ((n - tip) dot up).coerceAtLeast(1f)
        val pivotToTip = tip.distanceTo(pivot).coerceAtLeast(1f)
        val angle = Math.toRadians(rotation.toDouble())
        val cosA = cos(angle).toFloat()
        val sinA = sin(angle).toFloat()

        return ImageField { x, y ->
            val p = Vec2(x, y)
            val region = 1f - smoothstep(regionInner * radius, radius, p.distanceTo(centre))
            if (region <= 0f) return@ImageField Vec2.ZERO
            var d = Vec2.ZERO

            if (hump != 0f) {
                val t = ((p - n) dot axis) / axisLengthSq
                val s = ((p - n) dot out) / px // mm in front of the chord (negative: inside)
                val along = Rhinoplasty.bump(t, humpStart, humpPeak, humpEnd)
                val across = if (s >= 0f) {
                    1f - smoothstep(humpFrontCore, humpFrontEdge, s)
                } else {
                    1f - smoothstep(humpDepthCore, humpDepthEdge, -s)
                }
                d -= out * (hump * px * along * across)
            }
            if (rotation != 0f || projection != 0f) {
                val height = ((n - p) dot up) / upToTip // 0 at the nasion, 1 at the tip level
                val aboveSn = ((p - sn) dot up) / px
                val behindPivot = ((pivot - p) dot fwd) / px
                val w = smoothstep(tipStart, tipFull, height) *
                    smoothstep(-tipLipFalloff, tipLipOverlap, aboveSn) *
                    (1f - smoothstep(tipBackCore, tipBackEdge, behindPivot)) *
                    // Beyond the tip the background follows only nearby (a rotation's arc grows with
                    // the distance from the pivot).
                    (1f - smoothstep(tipReachCore, tipReachEdge, p.distanceTo(pivot) / pivotToTip))
                if (w > 0f) {
                    if (rotation != 0f) {
                        val q = p - pivot
                        val a = q dot fwd
                        val b = q dot up
                        val ra = a * cosA - b * sinA
                        val rb = a * sinA + b * cosA
                        d += (fwd * (ra - a) + up * (rb - b)) * w
                    }
                    d += fwd * (projection * px * w)
                }
            }
            d * region
        }
    }
}
