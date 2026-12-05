package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class CanonicalFaceMeshTest {
    @Test
    fun loadsTheFullMesh() {
        assertEquals(CanonicalFaceMesh.VERTEX_COUNT * 3, CanonicalFaceMesh.vertices.size)
        assertEquals(898 * 3, CanonicalFaceMesh.triangles.size)
        assertTrue(CanonicalFaceMesh.triangles.all { it in 0 until CanonicalFaceMesh.VERTEX_COUNT })
        assertEquals(33, CanonicalFaceMesh.basisIndices.size)
        assertTrue(CanonicalFaceMesh.basisWeights.all { it > 0f })
    }

    @Test
    fun axesAreAsDocumented() {
        // Nose tip on the midline and furthest out of the face; subject's left eye at +x.
        val tip = CanonicalFaceMesh.vertex(4)
        assertNear(0f, tip.x)
        assertTrue((0 until CanonicalFaceMesh.VERTEX_COUNT).all { CanonicalFaceMesh.vertex(it).z <= tip.z + 1e-3f })
        assertTrue(CanonicalFaceMesh.vertex(263).x > 0f)
        assertTrue(CanonicalFaceMesh.vertex(10).y > CanonicalFaceMesh.vertex(152).y)
    }
}
