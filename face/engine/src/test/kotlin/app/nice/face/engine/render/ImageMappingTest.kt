package app.nice.face.engine.render

import app.nice.face.geometry.FillCenterTransform
import org.junit.Assert.assertEquals
import org.junit.Test

class ImageMappingTest {
    private fun assertMaps(m: FloatArray, from: Pair<Float, Float>, to: Pair<Float, Float>) {
        val (x, y) = ImageMapping.apply(m, from.first, from.second)
        assertEquals("x of $from", to.first, x, 1e-5f)
        assertEquals("y of $from", to.second, y, 1e-5f)
    }

    @Test
    fun fillCentreMatchesTheLandmarkOverlay() {
        // 480×640 analysis image in a 1080×2340 view: the same pixel as FillCenterTransform.
        val ndc = ImageMapping.imageToNdc(480f / 640f, 1080f, 2340f)
        val overlay = FillCenterTransform(480f, 640f, 1080f, 2340f)
        for ((px, py) in listOf(0f to 0f, 240f to 320f, 100f to 600f, 480f to 640f)) {
            val (x, y) = ImageMapping.apply(ndc, px / 480f, py / 640f)
            assertEquals(overlay.mapX(px), (x + 1f) / 2f * 1080f, 0.05f)
            assertEquals(overlay.mapY(py), (1f - y) / 2f * 2340f, 0.05f)
        }
    }

    @Test
    fun fillCentreCoversTheView() {
        val ndc = ImageMapping.imageToNdc(0.75f, 1080f, 2340f)
        // Taller view than image: full height, sides cropped beyond ±1.
        assertMaps(ndc, 0.5f to 0.5f, 0f to 0f)
        val (left, top) = ImageMapping.apply(ndc, 0f, 0f)
        assertEquals(1f, top, 1e-5f)
        assert(left < -1f)
    }

    @Test
    fun bufferRotationsSendTheTopLeftCornerToTheRightPlace() {
        // Un-mirrored: top-left of the upright image comes from …
        assertMaps(ImageMapping.imageToBuffer(0, mirrored = false), 0f to 0f, 0f to 0f)
        assertMaps(ImageMapping.imageToBuffer(90, mirrored = false), 0f to 0f, 0f to 1f) // … buffer bottom-left
        assertMaps(ImageMapping.imageToBuffer(180, mirrored = false), 0f to 0f, 1f to 1f)
        assertMaps(ImageMapping.imageToBuffer(270, mirrored = false), 0f to 0f, 1f to 0f) // … buffer top-right
    }

    @Test
    fun rotationsMatchTurningTheBufferClockwise() {
        // A buffer pixel at (s, t) lands, after turning the buffer 90° clockwise, at (1 − t, s).
        val m = ImageMapping.imageToBuffer(90, mirrored = false)
        for ((s, t) in listOf(0.2f to 0.1f, 0.7f to 0.4f)) assertMaps(m, (1f - t) to s, s to t)
        val m270 = ImageMapping.imageToBuffer(270, mirrored = false)
        for ((s, t) in listOf(0.2f to 0.1f, 0.7f to 0.4f)) assertMaps(m270, t to (1f - s), s to t)
    }

    @Test
    fun mirroringFlipsTheDisplayImage() {
        val plain = ImageMapping.imageToBuffer(270, mirrored = false)
        val mirrored = ImageMapping.imageToBuffer(270, mirrored = true)
        val (sx, sy) = ImageMapping.apply(plain, 0.8f, 0.3f)
        assertMaps(mirrored, 0.2f to 0.3f, sx to sy)
    }

    @Test
    fun debugOverrideCanUndoAWrongRotation() {
        // An extra 180° on top of 90° equals 270°.
        val a = ImageMapping.imageToBuffer(90, extraRotationDegrees = 180)
        val b = ImageMapping.imageToBuffer(270)
        for (p in listOf(0f to 0f, 0.3f to 0.9f)) {
            val expected = ImageMapping.apply(b, p.first, p.second)
            assertMaps(a, p, expected)
        }
    }

    @Test
    fun uprightAspectSwapsForQuarterTurns() {
        assertEquals(0.75f, ImageMapping.uprightAspect(1440, 1080, 270), 1e-6f)
        assertEquals(4f / 3f, ImageMapping.uprightAspect(1440, 1080, 0), 1e-6f)
    }
}
