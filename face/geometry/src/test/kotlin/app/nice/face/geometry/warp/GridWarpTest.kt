package app.nice.face.geometry.warp

import app.nice.face.geometry.Vec2
import kotlin.math.exp
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class GridWarpTest {
    private val region = WarpRegion(100f, 200f, 300f)
    private val warp = GridWarp(GridWarpConfig(size = 31))

    private fun bump(amount: Float) = ImageField { x, y ->
        val r2 = ((x - 250f) * (x - 250f) + (y - 350f) * (y - 350f)) / (40f * 40f)
        Vec2(amount * exp(-r2), 0f)
    }

    @Test
    fun zeroFieldMovesNothing() {
        val mesh = warp.build(region, ImageField { _, _ -> Vec2.ZERO })
        assertFalse(mesh.deformed)
        assertEquals(1f, mesh.foldScale)
    }

    @Test
    fun borderNodesNeverMove() {
        val mesh = warp.build(region, ImageField { _, _ -> Vec2(5f, -3f) })
        for (k in 0 until mesh.size) {
            for ((i, j) in listOf(k to 0, k to mesh.size - 1, 0 to k, mesh.size - 1 to k)) {
                assertEquals(mesh.origin(i, j), mesh.displaced(i, j))
            }
        }
    }

    @Test
    fun aGentleFieldIsKeptAndCentredWhereItWasAsked() {
        val mesh = warp.build(region, bump(8f))
        assertEquals(1f, mesh.foldScale)
        val c = mesh.size / 2
        val moved = mesh.displaced(c, c).x - mesh.origin(c, c).x
        assertTrue(moved in 5f..8f, "centre moved $moved") // smoothing lowers the peak a little
    }

    @Test
    fun aFoldingFieldIsScaledDownUntilNothingFlips() {
        val mesh = warp.build(region, bump(200f))
        assertTrue(mesh.foldScale < 1f && mesh.foldScale > 0f)
        for (j in 0 until mesh.size - 1) for (i in 0 until mesh.size - 1) {
            val a = mesh.displaced(i, j); val b = mesh.displaced(i + 1, j); val d = mesh.displaced(i, j + 1)
            val area = (b - a) cross (d - a)
            assertTrue(area >= 0.29f * mesh.step * mesh.step, "triangle ($i, $j) collapsed: $area")
        }
    }
}
