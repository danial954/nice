package app.nice.face.engine.still

import app.nice.face.engine.FaceFrame
import app.nice.face.engine.deform.DeformationConfig
import app.nice.face.engine.deform.DeformationEngine
import app.nice.face.engine.deform.MeshFrame
import app.nice.face.geometry.Vec2
import app.nice.face.geometry.profile.ProfileLandmarks
import app.nice.face.geometry.profile.ProfilePoint
import app.nice.face.geometry.warp.GridWarp
import app.nice.face.geometry.warp.ImageField
import app.nice.face.geometry.warp.WarpMesh
import app.nice.face.geometry.warp.WarpRegion
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureSelection
import app.nice.procedures.api.ProfileDeformable
import app.nice.procedures.api.ProfileGeometry
import kotlin.math.max

/** The three studio views of a capture set. */
enum class StudioViewKind { FRONT, OBLIQUE, PROFILE }

/**
 * What the analysis found on one still (pixels of the decoded, upright still).
 *
 * @property landmarks Face Landmarker points (x, y, z per point, z on the x scale), un-mirrored;
 *   null if no face was found (full profiles).
 * @property profile soft-tissue profile points from the person outline (profile view only).
 */
class StillGeometry(
    val kind: StudioViewKind,
    val width: Int,
    val height: Int,
    val landmarks: FloatArray?,
    val profile: ProfileLandmarks?,
) {
    /** True when the photo has what its view needs to be edited. */
    val editable: Boolean
        get() = when (kind) {
            StudioViewKind.PROFILE -> profile?.let { p ->
                p[ProfilePoint.NASION] != null && p[ProfilePoint.PRONASALE] != null && p[ProfilePoint.SUBNASALE] != null
            } == true
            else -> landmarks != null
        }
}

/** Tunables of the still warp. */
data class StillWarpConfig(
    /**
     * Profile photos have no other scale: the soft-tissue nasion–subnasale distance is taken as
     * this many millimetres (adult average) to turn the procedure's millimetres into pixels.
     */
    val profileNasionSubnasaleMm: Float = 50f,
    /** The 3D face fit is trusted on stills up to about this yaw (oblique views measure 28–36°). */
    val yawFadeStartDegrees: Float = 50f,
    val yawFadeEndDegrees: Float = 60f,
)

/**
 * Turns a still's geometry and the active procedures into a [WarpMesh] in still pixels:
 * front and oblique through the 3D [DeformationEngine] (the same fields as the live studio had),
 * profile through each procedure's [ProfileDeformable] field on a [GridWarp].
 *
 * Pure Kotlin; not thread-safe (one caller at a time).
 */
class StillWarpBuilder(
    procedures: Collection<Procedure>,
    private val config: StillWarpConfig = StillWarpConfig(),
) {
    private val byId = procedures.associateBy { it.id }
    private val engine = DeformationEngine(
        procedures,
        DeformationConfig(yawFadeStartDegrees = config.yawFadeStartDegrees, yawFadeEndDegrees = config.yawFadeEndDegrees),
    )
    private val gridWarp = GridWarp()

    /** The mesh, or null when the still cannot be edited (no face / no profile points). */
    fun build(still: StillGeometry, selections: List<ProcedureSelection>): WarpMesh? = when (still.kind) {
        StudioViewKind.PROFILE -> profileMesh(still, selections)
        else -> faceMesh(still, selections)
    }

    private fun faceMesh(still: StillGeometry, selections: List<ProcedureSelection>): WarpMesh? {
        val lm = still.landmarks ?: return null
        val w = still.width.toFloat()
        // The engine takes display (mirrored) points, as the live camera gave them.
        val display = FloatArray(lm.size) { i -> if (i % 3 == 0) w - lm[i] else lm[i] }
        val frame = FaceFrame(display, still.width, still.height, transform = null, timestampMillis = 0L, mirrored = true)
        return engine.deform(frame, selections)?.toWarpMesh(w, still.height.toFloat())
    }

    private fun profileMesh(still: StillGeometry, selections: List<ProcedureSelection>): WarpMesh? {
        val profile = still.profile ?: return null
        val n = profile[ProfilePoint.NASION] ?: return null
        val tip = profile[ProfilePoint.PRONASALE] ?: return null
        val sn = profile[ProfilePoint.SUBNASALE] ?: return null
        val pxPerMm = n.distanceTo(sn) / config.profileNasionSubnasaleMm
        if (pxPerMm <= 0f) return null
        val geometry = object : ProfileGeometry {
            override val facing: Float = profile.facing
            override val pixelsPerMm: Float = pxPerMm
            override fun point(p: ProfilePoint): Vec2? = profile[p]
        }
        var radiusMm = 0f
        val fields = selections.mapNotNull { s ->
            val procedure = byId[s.procedureId] ?: return@mapNotNull null
            val field = (procedure as? ProfileDeformable)?.profileField(geometry, s.values) ?: return@mapNotNull null
            radiusMm = max(radiusMm, procedure.region.falloffRadiusMm)
            field
        }
        if (fields.isEmpty()) return null
        val sum = ImageField { x, y -> fields.fold(Vec2.ZERO) { acc, f -> acc + f.displacement(x, y) } }
        // Centred on the nose and not clamped to the still: a region cut by the image edge would
        // pin its border through the nose when the tip is close to the edge. Outside the still the
        // region is empty and the field there is faded out.
        val centre = (n + tip + sn) / 3f
        val side = 2f * radiusMm * pxPerMm
        return gridWarp.build(WarpRegion(centre.x - side / 2f, centre.y - side / 2f, side), sum)
    }

    private companion object {
        /** MeshFrame (normalised, mirrored display coordinates) → WarpMesh in still pixels. */
        fun MeshFrame.toWarpMesh(width: Float, height: Float): WarpMesh {
            val count = pointCount
            val n = kotlin.math.sqrt(count.toFloat()).toInt()
            require(n * n == count) { "Not a square grid" }
            val f = MeshFrame.FLOATS_PER_POINT
            fun originX(k: Int) = width * (1f - vertices[k * f + 2])
            fun originY(k: Int) = height * vertices[k * f + 3]
            val dx = FloatArray(count) { k -> width * (1f - vertices[k * f]) - originX(k) }
            val dy = FloatArray(count) { k -> height * vertices[k * f + 1] - originY(k) }
            return WarpMesh(n, originX(0), originY(0), originX(1) - originX(0), dx, dy, foldScale)
        }
    }
}
