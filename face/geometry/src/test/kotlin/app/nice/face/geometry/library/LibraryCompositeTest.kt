package app.nice.face.geometry.library

import app.nice.face.geometry.profile.PixelBox
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class LibraryCompositeTest {
    private val side = 96

    private fun noise(seed: Int): IntArray {
        val r = Random(seed)
        return IntArray(side * side) { val g = r.nextInt(256); (0xFF shl 24) or (g shl 16) or (g shl 8) or g }
    }

    private val mask = FloatArray(side * side) {
        val x = it % side
        val y = it / side
        if (x in 36..60 && y in 36..60) 1f else 0f
    }

    @Test
    fun findsTheShiftOfTheAnswer() {
        val base = noise(1)
        val moved = IntArray(side * side) {
            val x = (it % side - 3).coerceIn(0, side - 1)
            val y = (it / side + 2).coerceIn(0, side - 1)
            base[y * side + x]
        }
        assertEquals(3 to -2, LibraryComposite.shift(base, moved, mask, side))
    }

    @Test
    fun onlyTheMaskChanges() {
        val base = noise(2)
        val answer = IntArray(side * side) { -1 }
        val out = LibraryComposite.compose(base, answer, mask, side)
        assertEquals(base[5 * side + 5], out[5 * side + 5])
        assertEquals(255, out[48 * side + 48] and 0xFF)
    }

    @Test
    fun cropSquareContainsTheMaskAndStaysInside() {
        val crop = LibraryComposite.cropSquare(mask, PixelBox(10, 20, 10 + side, 20 + side), 300, 300)!!
        assertEquals(crop.width, crop.height)
        assertTrue(crop.left <= 46 && crop.right >= 70)
        assertTrue(crop.left >= 0 && crop.bottom <= 300)
    }
}
