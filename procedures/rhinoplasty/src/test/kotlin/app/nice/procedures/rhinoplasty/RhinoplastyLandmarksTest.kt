package app.nice.procedures.rhinoplasty

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RhinoplastyLandmarksTest {
    private val groups = with(RhinoplastyLandmarks) { listOf(RADIX, DORSUM, TIP, COLUMELLA, ALA_LEFT, ALA_RIGHT) }

    @Test
    fun indicesAreInsideTheMesh() {
        assertTrue(RhinoplastyLandmarks.ALL.all { it in 0 until RhinoplastyLandmarks.MESH_SIZE })
    }

    @Test
    fun groupsDoNotOverlap() {
        assertEquals(groups.sumOf { it.size }, RhinoplastyLandmarks.ALL.size)
    }

    @Test
    fun alaeAreSymmetric() {
        assertEquals(RhinoplastyLandmarks.ALA_LEFT.size, RhinoplastyLandmarks.ALA_RIGHT.size)
    }
}
