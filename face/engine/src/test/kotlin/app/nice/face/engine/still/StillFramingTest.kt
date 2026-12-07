package app.nice.face.engine.still

import app.nice.face.geometry.profile.PixelBox
import kotlin.math.max
import kotlin.math.min
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class StillFramingTest {
    private val rw = 4000
    private val rh = 3000

    /** Raw → upright, as decodeUpright does it: mirror first, then rotate clockwise. */
    private fun forward(x: Int, y: Int, rotation: Int, mirror: Boolean): Pair<Int, Int> {
        val mx = if (mirror) rw - x else x
        return when (rotation) {
            90 -> (rh - y) to mx
            180 -> (rw - mx) to (rh - y)
            270 -> y to (rw - mx)
            else -> mx to y
        }
    }

    @Test
    fun rawRectMapsBackToTheUprightBoxForEveryExifOrientation() {
        val upright = PixelBox(700, 900, 1500, 1950)
        for (rotation in listOf(0, 90, 180, 270)) for (mirror in listOf(false, true)) {
            val raw = StillFraming.rawRect(upright, rotation, mirror, rw, rh)
            val corners = listOf(raw.left to raw.top, raw.right to raw.bottom).map { (x, y) -> forward(x, y, rotation, mirror) }
            val back = PixelBox(
                min(corners[0].first, corners[1].first), min(corners[0].second, corners[1].second),
                max(corners[0].first, corners[1].first), max(corners[0].second, corners[1].second),
            )
            assertEquals(upright, back, "rotation $rotation mirror $mirror")
        }
    }

    @Test
    fun faceCropIsPortraitAndContainsTheFace() {
        val face = PixelBox(1200, 1000, 1700, 1650)
        val crop = StillFraming.aroundFace(face, 3000, 4000)
        assertTrue(crop.left <= face.left && crop.right >= face.right && crop.top <= face.top && crop.bottom >= face.bottom, "$crop")
        assertEquals(StillFraming.ASPECT, crop.width.toFloat() / crop.height, 0.01f)
    }

    @Test
    fun headCropKeepsTheCrownAndStaysInTheImage() {
        val head = PixelBox(800, 600, 2000, 1800)
        val crop = StillFraming.aroundHead(head, 3000, 4000)
        assertTrue(crop.top < head.top, "no room above the crown: $crop")
        assertTrue(crop.left <= head.left && crop.right >= head.right)
        val edge = StillFraming.aroundHead(PixelBox(0, 0, 1500, 1500), 1600, 1700)
        assertTrue(edge.left >= 0 && edge.top >= 0 && edge.right <= 1600 && edge.bottom <= 1700, "$edge")
    }
}
