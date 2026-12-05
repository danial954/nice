package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class FaceMeshTopologyTest {
    private val noseZone = listOf(CanonicalFaceMesh.vertex(4) to 2.5f)

    @Test
    fun canonicalMeshIsUnchanged() {
        val mesh = FaceMeshTopology.canonical()
        assertEquals(CanonicalFaceMesh.VERTEX_COUNT, mesh.pointCount)
        assertEquals(898, mesh.triangleCount)
    }

    @Test
    fun subdividesOnlyNearTheZone() {
        val mesh = FaceMeshTopology.build(noseZone, levels = 2)
        assertTrue(mesh.pointCount > CanonicalFaceMesh.VERTEX_COUNT)
        // Each zone triangle became 16; all others stayed.
        val zoneTriangles = (0 until 898).count { t ->
            (0 until 3).any { CanonicalFaceMesh.vertex(CanonicalFaceMesh.triangles[t * 3 + it]).distanceTo(noseZone[0].first) <= 2.5f }
        }
        assertEquals(898 - zoneTriangles + zoneTriangles * 16, mesh.triangleCount)
        assertTrue(mesh.triangles.all { it in 0 until mesh.pointCount })
    }

    @Test
    fun sharedEdgesShareTheirMidpoints() {
        val mesh = FaceMeshTopology.build(noseZone, levels = 2)
        val out = FloatArray(mesh.pointCount * 3)
        mesh.evaluate(CanonicalFaceMesh.vertices, out)
        val positions = (0 until mesh.pointCount).map { Vec3(out[it * 3], out[it * 3 + 1], out[it * 3 + 2]) }
        val distinct = positions.map { Triple(Math.round(it.x * 1e4f), Math.round(it.y * 1e4f), Math.round(it.z * 1e4f)) }.toSet()
        assertEquals(mesh.pointCount, distinct.size, "no duplicated points")
    }

    @Test
    fun subdivisionPointsFollowTheLandmarks() {
        val mesh = FaceMeshTopology.build(noseZone, levels = 1)
        val moved = CanonicalFaceMesh.vertices.copyOf()
        for (i in 0 until CanonicalFaceMesh.VERTEX_COUNT) moved[i * 3] += 1f // shift every landmark by +1 in x
        val before = FloatArray(mesh.pointCount * 3).also { mesh.evaluate(CanonicalFaceMesh.vertices, it) }
        val after = FloatArray(mesh.pointCount * 3).also { mesh.evaluate(moved, it) }
        for (p in 0 until mesh.pointCount) assertNear(before[p * 3] + 1f, after[p * 3], 1e-4f)
        val last = mesh.pointCount - 1
        val composition = mesh.composition(last)
        assertTrue(composition.size in 2..3)
        assertNear(1f, composition.sumOf { it.second.toDouble() }.toFloat(), 1e-5f)
    }
}
