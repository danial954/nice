package app.nice.face.capture

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun assertNear(expected: Float, actual: Float, tolerance: Float) {
    assertTrue(abs(expected - actual) <= tolerance, "expected $expected but was $actual (±$tolerance)")
}

class CaptureSpecTest {
    @Test
    fun bundledSpecIsValid() {
        val s = CaptureSpec.default()
        assertEquals(CaptureView.FRONT, s.sequence.first())
        assertTrue(s.sequence.all { it in s.views })
        assertTrue(s.window(CaptureView.OBLIQUE_RIGHT).yawMin > 0f, "right views have positive yaw")
    }

    private fun bundledText() = CaptureSpec::class.java.getResourceAsStream("capture.json")!!.bufferedReader().readText()

    @Test
    fun rejectsUnknownSchema() {
        assertFailsWith<IllegalArgumentException> { CaptureSpec.parse(bundledText().replace("\"schemaVersion\": 1", "\"schemaVersion\": 2")) }
    }

    @Test
    fun rejectsAWindowOnTheWrongSide() {
        val broken = bundledText().replace(
            "\"OBLIQUE_RIGHT\": { \"yawMin\": 25,   \"yawMax\": 50",
            "\"OBLIQUE_RIGHT\": { \"yawMin\": -50,   \"yawMax\": -25",
        )
        assertFailsWith<IllegalArgumentException> { CaptureSpec.parse(broken) }
    }

    @Test
    fun rejectsInvalidJson() {
        assertFailsWith<IllegalArgumentException> { CaptureSpec.parse("{ \"schemaVersion\": 1 }") }
    }
}

class FaceMeasurerTest {
    @Test
    fun frontalFaceIsCentredAndLevel() {
        val o = assertNotNull(FaceMeasurer.measure(syntheticFace(), 480, 640, mirrored = false))
        assertNear(0f, o.yaw, 0.1f)
        assertNear(0f, o.pitch, 0.1f)
        assertNear(0f, o.roll, 0.1f)
        assertNear(0.5f, o.box.centreX, 0.02f)
        assertTrue(o.box.height > 0.2f)
    }

    @Test
    fun turningToTheSubjectsLeftIsPositiveYawForBothCameras() {
        val rear = assertNotNull(FaceMeasurer.measure(syntheticFace(yaw = 40f), 480, 640, mirrored = false))
        val front = assertNotNull(FaceMeasurer.measure(syntheticFace(yaw = 40f, mirrored = true), 480, 640, mirrored = true))
        assertNear(40f, rear.yaw, 0.1f)
        assertNear(40f, front.yaw, 0.1f)
        // The mirrored box is on the other side of the image, the pose is the same.
        assertNear(1f - rear.box.centreX, front.box.centreX, 1e-3f)
        assertNear(rear.roll, front.roll, 0.1f)
    }

    @Test
    fun measuresPitchAndRoll() {
        val o = assertNotNull(FaceMeasurer.measure(syntheticFace(pitch = -12f), 480, 640, mirrored = false))
        assertNear(12f, o.pitch, 0.1f)
        assertNear(0f, o.roll, 0.1f)
        val r = assertNotNull(FaceMeasurer.measure(syntheticFace(roll = 7f), 480, 640, mirrored = false))
        assertNear(-7f, r.roll, 0.1f)
        assertNear(0f, r.pitch, 0.1f)
    }

    @Test
    fun irisDiameterSurvivesYaw() {
        // The vertical diameter is not foreshortened by a head turn.
        val o = assertNotNull(FaceMeasurer.measure(syntheticFace(yaw = 60f, scale = 50f), 480, 640, mirrored = false))
        assertNear(1.17f * 50f, assertNotNull(o.irisDiameterPx), 0.05f)
    }

    @Test
    fun noIrisWithoutIrisLandmarks() {
        val points = syntheticFace().copyOf(468 * 3)
        assertNull(assertNotNull(FaceMeasurer.measure(points, 480, 640, mirrored = false)).irisDiameterPx)
        assertNull(FaceMeasurer.measure(FloatArray(10), 480, 640, mirrored = false))
    }
}

class DistanceTest {
    @Test
    fun pinholeDistance() {
        // f = 1000 px, iris 11.7 mm over 23.4 px → 500 mm.
        assertNear(500f, assertNotNull(DistanceEstimator.distanceMm(23.4f, 1000f, 11.7f)), 1e-3f)
        assertNull(DistanceEstimator.distanceMm(0f, 1000f, 11.7f))
    }

    @Test
    fun focalLengthMatchesLongSides() {
        // 4.0 × 3.0 mm sensor, 4 mm lens, portrait 480 × 640 frame: 160 px/mm → 640 px.
        assertNear(640f, assertNotNull(DistanceEstimator.focalLengthPx(4f, 4f, 3f, 480, 640)), 1e-3f)
        assertNear(1280f, assertNotNull(DistanceEstimator.focalLengthPx(4f, 4f, 3f, 480, 640, zoomRatio = 2f)), 1e-3f)
        // 16:9 stream cropped from the 4:3 sensor: the full width gives the scale (480 px/mm).
        assertNear(1920f, assertNotNull(DistanceEstimator.focalLengthPx(4f, 4f, 3f, 1920, 1080)), 1e-2f)
        assertNull(DistanceEstimator.focalLengthPx(0f, 4f, 3f, 480, 640))
    }

    @Test
    fun syntheticFaceDistanceRoundTrips() {
        // Orthographic synthetic face: 40 px per cm → iris 46.8 px; with f = 2000 px that is 500 mm.
        val o = assertNotNull(FaceMeasurer.measure(syntheticFace(scale = 40f), 480, 640, mirrored = false))
        assertNear(500f, assertNotNull(DistanceEstimator.distanceMm(o.irisDiameterPx!!, 2000f, 11.7f)), 0.5f)
    }
}

class ImageQualityTest {
    private fun grid(w: Int, h: Int, f: (Int, Int) -> Int) = IntArray(w * h) { f(it % w, it / w) }

    @Test
    fun flatImageHasNoSharpness() {
        val s = ImageQuality.analyze(grid(16, 16) { _, _ -> 120 }, 16, 16)
        assertNear(120f, s.meanLuma, 1e-3f)
        assertNear(0f, s.sharpness, 1e-3f)
        assertNear(0f, s.imbalance, 1e-3f)
    }

    @Test
    fun blurLowersSharpness() {
        val crisp = grid(32, 32) { x, y -> if ((x / 2 + y / 2) % 2 == 0) 40 else 200 }
        val blurred = IntArray(crisp.size) { i ->
            val x = i % 32
            val y = i / 32
            var sum = 0
            var n = 0
            for (dy in -2..2) for (dx in -2..2) {
                val xx = x + dx
                val yy = y + dy
                if (xx in 0 until 32 && yy in 0 until 32) { sum += crisp[yy * 32 + xx]; n++ }
            }
            sum / n
        }
        assertTrue(ImageQuality.sharpness(crisp, 32, 32) > 10f * ImageQuality.sharpness(blurred, 32, 32))
    }

    @Test
    fun oneSidedLightIsImbalanced() {
        val s = ImageQuality.analyze(grid(20, 10) { x, _ -> if (x < 10) 60 else 180 }, 20, 10)
        assertNear(60f, s.leftLuma, 1e-3f)
        assertNear(180f, s.rightLuma, 1e-3f)
        assertNear(0.5f, s.imbalance, 1e-3f)
    }

    @Test
    fun sampleLumaAveragesTheBox() {
        // 4 × 2 image: left half white, right half black; sample the whole image to width 2.
        val white = 0xFFFFFFFF.toInt()
        val black = 0xFF000000.toInt()
        val pixels = IntArray(8) { if (it % 4 < 2) white else black }
        val g = assertNotNull(ImageQuality.sampleLuma(pixels, 4, 2, NormBox(0f, 0f, 1f, 1f), 2))
        assertEquals(2, g.width)
        assertEquals(1, g.height)
        assertEquals(255, g.luma[0])
        assertEquals(0, g.luma[1])
        assertNull(ImageQuality.sampleLuma(pixels, 4, 2, NormBox(0.5f, 0.5f, 0.5f, 0.5f), 2))
    }

    @Test
    fun lumaWeightsGreenMost() {
        assertEquals(76, ImageQuality.luma(0xFFFF0000.toInt()))
        assertEquals(149, ImageQuality.luma(0xFF00FF00.toInt()))
        assertEquals(29, ImageQuality.luma(0xFF0000FF.toInt()))
    }
}

class ViewClassifierTest {
    @Test
    fun classifiesByYaw() {
        assertEquals(CaptureView.FRONT, ViewClassifier.classify(spec, observation(yaw = 2f)))
        assertEquals(CaptureView.OBLIQUE_RIGHT, ViewClassifier.classify(spec, observation(yaw = 38f)))
        assertEquals(CaptureView.OBLIQUE_LEFT, ViewClassifier.classify(spec, observation(yaw = -38f)))
        assertEquals(CaptureView.PROFILE_RIGHT, ViewClassifier.classify(spec, observation(yaw = 85f)))
        assertNull(ViewClassifier.classify(spec, observation(yaw = 15f)), "between front and oblique")
        assertNull(ViewClassifier.classify(spec, null))
    }

    @Test
    fun undetectedPhotoCanOnlyBeAProfile() {
        assertTrue(ViewClassifier.matches(spec, CaptureView.PROFILE_RIGHT, null))
        assertTrue(!ViewClassifier.matches(spec, CaptureView.FRONT, null))
        assertTrue(!ViewClassifier.matches(spec, CaptureView.FRONT, observation(yaw = 30f)))
    }
}
