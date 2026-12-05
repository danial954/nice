package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertEquals

class FillCenterTransformTest {
    @Test
    fun tallViewCropsTheSides() {
        // 480×640 frame in a 1080×2340 view: height decides the scale, sides are cropped.
        val t = FillCenterTransform(480f, 640f, 1080f, 2340f)
        assertEquals(2340f / 640f, t.scale, 1e-4f)
        assertEquals(0f, t.mapY(0f), 1e-3f)
        assertEquals(2340f, t.mapY(640f), 1e-3f)
        assertEquals(540f, t.mapX(240f), 1e-3f) // centre stays centre
        assertEquals((1080f - 480f * t.scale) / 2f, t.mapX(0f), 1e-3f)
    }

    @Test
    fun wideViewCropsTopAndBottom() {
        val t = FillCenterTransform(480f, 640f, 1000f, 600f)
        assertEquals(1000f / 480f, t.scale, 1e-4f)
        assertEquals(0f, t.mapX(0f), 1e-3f)
        assertEquals(300f, t.mapY(320f), 1e-3f)
    }

    @Test
    fun sameAspectIsAPureScale() {
        val t = FillCenterTransform(3f, 4f, 300f, 400f)
        assertEquals(150f, t.mapX(1.5f), 1e-4f)
        assertEquals(400f, t.mapY(4f), 1e-4f)
    }
}
