package app.nice.face.engine.deform

import app.nice.face.engine.FaceFrame
import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.FaceMeshTopology
import app.nice.face.geometry.FacePose
import app.nice.face.geometry.Vec3
import app.nice.face.geometry.centroid
import app.nice.face.geometry.smoothstep
import app.nice.procedures.api.FaceGeometry
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureSelection
import kotlin.math.abs

/** Tunables of the deformation (engine-wide; procedure limits live in the procedure JSON). */
data class DeformationConfig(
    /** Inter-canthal distance that defines one face millimetre (spec default 32 mm). */
    val interCanthalMm: Float = FacePose.DEFAULT_INTER_CANTHAL_MM,
    /** Midpoint subdivisions of the triangles in the edit regions (each splits one into four). */
    val subdivisionLevels: Int = 2,
    /**
     * Landmarks are reliable from the front to about three-quarter view; beyond
     * [yawFadeStartDegrees] the edit fades out, and it is gone at [yawFadeEndDegrees].
     */
    val yawFadeStartDegrees: Float = 40f,
    val yawFadeEndDegrees: Float = 50f,
    /** Region safety falloff: full strength up to this fraction of the region radius. */
    val regionInnerFraction: Float = 0.8f,
)

/**
 * One rendered mesh: per point x, y (displaced) and u, v (original) in normalised display-image
 * coordinates (see `ImageMapping`), plus the shared triangle list.
 */
class MeshFrame(
    val vertices: FloatArray,
    val triangles: ShortArray,
    /** Width / height of the analysis image the coordinates are normalised by. */
    val imageAspect: Float,
    /** Strength of the edit after the yaw fade, 0..1. */
    val effect: Float,
    /** True when at least one point moved. */
    val deformed: Boolean,
    val yawDegrees: Float,
) {
    val pointCount: Int get() = vertices.size / FLOATS_PER_POINT

    companion object {
        const val FLOATS_PER_POINT = 4
    }
}

/**
 * Turns a tracked face and the active procedures into a deformed mesh.
 *
 * 1. Mesh points = landmarks + subdivision points near the procedures' regions ([topology]).
 * 2. [FacePose] gives the face-local frame (mm); procedures compute displacements there.
 * 3. Each procedure's result is faded out towards its region radius (safety net), the sum is
 *    faded by head yaw, mapped back into the image and mirrored like the display.
 *
 * Pure Kotlin (no Android): unit-tested. Not thread-safe; use from one thread.
 */
class DeformationEngine(
    procedures: Collection<Procedure>,
    private val config: DeformationConfig = DeformationConfig(),
) {
    private val byId = procedures.associateBy { it.id }

    val topology: FaceMeshTopology = FaceMeshTopology.build(
        zones = procedures.map { canonicalZone(it) },
        levels = config.subdivisionLevels,
    )

    /** Triangle indices for GL (the mesh stays well below 65 536 points). */
    val triangles: ShortArray = ShortArray(topology.triangles.size) { topology.triangles[it].toShort() }.also {
        check(topology.pointCount <= UShort.MAX_VALUE.toInt()) { "Mesh too large for 16-bit indices" }
    }

    /** Deforms [frame] with [selections]; null if the pose cannot be fitted. */
    fun deform(frame: FaceFrame, selections: List<ProcedureSelection>): MeshFrame? {
        val width = frame.imageWidth.toFloat()
        val height = frame.imageHeight.toFloat()
        if (width <= 0f || height <= 0f || frame.landmarkCount < CanonicalFaceMesh.VERTEX_COUNT) return null
        val pointCount = topology.pointCount

        // Mirrored display points (as tracked) → all mesh points → un-mirrored observed space.
        val mirrored = FloatArray(pointCount * 3)
        topology.evaluate(frame.points, mirrored)
        val observed = FloatArray(pointCount * 3)
        for (i in 0 until pointCount) {
            observed[i * 3] = width - mirrored[i * 3]
            observed[i * 3 + 1] = mirrored[i * 3 + 1]
            observed[i * 3 + 2] = mirrored[i * 3 + 2]
        }
        val pose = FacePose.fit(observed, config.interCanthalMm) ?: return null
        val effect = 1f - smoothstep(config.yawFadeStartDegrees, config.yawFadeEndDegrees, abs(pose.yawDegrees))

        val vertices = FloatArray(pointCount * MeshFrame.FLOATS_PER_POINT)
        for (i in 0 until pointCount) {
            val u = mirrored[i * 3] / width
            val v = mirrored[i * 3 + 1] / height
            vertices[i * 4] = u
            vertices[i * 4 + 1] = v
            vertices[i * 4 + 2] = u
            vertices[i * 4 + 3] = v
        }
        var deformed = false
        if (effect > 0f && selections.isNotEmpty()) {
            val face = LocalFace(pose, observed, pointCount)
            for (selection in selections) {
                val procedure = byId[selection.procedureId] ?: continue
                val displacements = procedure.displacements(face, selection.values)
                if (displacements.indices.isEmpty()) continue
                val radius = procedure.region.falloffRadiusMm
                val centre = centroid(procedure.region.centerIndices.map { face.landmark(it) })
                for (i in displacements.indices) {
                    if (i !in 0 until pointCount) continue
                    val weight = effect * (1f - smoothstep(config.regionInnerFraction * radius, radius, face.point(i).distanceTo(centre)))
                    if (weight <= 0f) continue
                    val d = pose.localDeltaToObserved(displacements[i] * weight)
                    // Back to the mirrored display image: x flips, y stays.
                    vertices[i * 4] -= d.x / width
                    vertices[i * 4 + 1] += d.y / height
                    deformed = true
                }
            }
        }
        return MeshFrame(vertices, triangles, width / height, effect, deformed, pose.yawDegrees)
    }

    /** Canonical-space subdivision zone (centre, radius in cm) for a procedure's region. */
    private fun canonicalZone(procedure: Procedure): Pair<Vec3, Float> {
        val icdCm = CanonicalFaceMesh.vertex(CanonicalFaceMesh.INNER_CANTHUS_RIGHT)
            .distanceTo(CanonicalFaceMesh.vertex(CanonicalFaceMesh.INNER_CANTHUS_LEFT))
        val centre = centroid(procedure.region.centerIndices.map { CanonicalFaceMesh.vertex(it) })
        return centre to procedure.region.falloffRadiusMm * icdCm / config.interCanthalMm
    }

    /** The mesh in face-local millimetres, computed lazily per point. */
    private class LocalFace(
        private val pose: FacePose,
        private val observed: FloatArray,
        override val pointCount: Int,
    ) : FaceGeometry {
        private val cache = arrayOfNulls<Vec3>(pointCount)
        override val landmarkCount: Int get() = CanonicalFaceMesh.VERTEX_COUNT

        override fun landmark(index: Int): Vec3 = point(index)

        override fun point(index: Int): Vec3 = cache[index] ?: pose.toLocal(
            Vec3(observed[index * 3], observed[index * 3 + 1], observed[index * 3 + 2]),
        ).also { cache[index] = it }
    }
}
