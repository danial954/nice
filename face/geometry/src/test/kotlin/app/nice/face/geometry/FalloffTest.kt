package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class FalloffTest {
    @Test
    fun smoothstepHasFlatEnds() {
        assertEquals(0f, smoothstep(0f, 1f, -1f))
        assertEquals(1f, smoothstep(0f, 1f, 2f))
        assertNear(0.5f, smoothstep(0f, 1f, 0.5f))
        // Derivative ~0 near both edges.
        assertTrue(smoothstep(0f, 1f, 0.01f) < 0.001f)
        assertTrue(smoothstep(0f, 1f, 0.99f) > 0.999f)
    }

    @Test
    fun gaussianIsOneAtCentreAndZeroBeyondCutoff() {
        val g = Falloff.Gaussian(sigma = 4f)
        assertEquals(1f, g.weight(0f))
        assertNear(0.6065f, g.weight(4f)) // exp(-0.5)
        assertEquals(0f, g.weight(12f))
        assertEquals(g.weight(3f), g.weight(-3f))
    }

    @Test
    fun smoothFalloffIsMonotonic() {
        val f = Falloff.Smooth(innerRadius = 2f, outerRadius = 10f)
        assertEquals(1f, f.weight(1f))
        assertEquals(0f, f.weight(10f))
        var previous = 1f
        var d = 0f
        while (d <= 12f) {
            val w = f.weight(d)
            assertTrue(w <= previous + 1e-6f, "weight increased at d=$d")
            previous = w
            d += 0.25f
        }
    }

    @Test
    fun invalidParametersAreRejected() {
        assertFailsWith<IllegalArgumentException> { Falloff.Gaussian(sigma = 0f) }
        assertFailsWith<IllegalArgumentException> { Falloff.Smooth(5f, 5f) }
    }
}
