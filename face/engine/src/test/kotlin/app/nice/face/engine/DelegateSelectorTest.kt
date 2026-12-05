package app.nice.face.engine

import app.nice.face.engine.EngineDelegate.CPU
import app.nice.face.engine.EngineDelegate.GPU
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DelegateSelectorTest {
    private fun selector() = DelegateSelector(warmUpSamples = 2, samplesPerDelegate = 5, sustainSamples = 3, averageWeight = 1f)

    /** Feeds [n] samples of [ms] on the current delegate; returns the last switch decision. */
    private fun DelegateSelector.feed(n: Int, ms: Float): EngineDelegate? {
        var decision: EngineDelegate? = null
        repeat(n) { onDetection(current, ms)?.let { decision = it } }
        return decision
    }

    @Test
    fun startsOnGpuAndBenchmarksCpuNext() {
        val s = selector()
        assertEquals(GPU, s.current)
        assertTrue(s.benchmarking)
        assertEquals(CPU, s.feed(7, 40f))
        assertEquals(CPU, s.current)
    }

    @Test
    fun keepsTheFasterDelegateAfterTheBenchmark() {
        val s = selector()
        s.feed(7, 40f) // GPU slow
        assertNull(s.feed(7, 15f)) // CPU fast: stays on CPU
        assertEquals(CPU, s.current)
        assertFalse(s.benchmarking)
    }

    @Test
    fun goesBackToGpuWhenItWasFaster() {
        val s = selector()
        s.feed(7, 12f)
        assertEquals(GPU, s.feed(7, 30f))
        assertEquals(GPU, s.current)
    }

    @Test
    fun warmUpFramesAreIgnored() {
        val s = selector()
        s.onDetection(GPU, 500f) // first-frame shader compilation
        s.onDetection(GPU, 500f)
        s.feed(5, 12f)
        s.feed(7, 30f)
        assertEquals(GPU, s.current)
    }

    @Test
    fun switchesWhenTheActiveDelegateThrottles() {
        val s = selector()
        s.feed(7, 12f)
        s.feed(7, 30f) // back on GPU (12 ms), CPU known at 30 ms
        assertNull(s.feed(4, 40f)) // slower, but not 1.5 × 30 = 45
        assertEquals(CPU, s.feed(6, 60f)) // sustained throttling
        assertEquals(CPU, s.current)
    }

    @Test
    fun doesNotFlipBackImmediately() {
        val s = selector()
        s.feed(7, 12f)
        s.feed(7, 30f)
        s.feed(6, 60f) // → CPU; GPU's reference is now 60 ms
        assertNull(s.feed(20, 35f)) // CPU at 35 ms is not 1.5 × slower than 60
        assertEquals(CPU, s.current)
    }

    @Test
    fun singleDelegateNeverSwitches() {
        val s = DelegateSelector(available = listOf(CPU), warmUpSamples = 0, samplesPerDelegate = 2)
        assertFalse(s.benchmarking)
        assertNull(s.feed(50, 100f))
    }

    @Test
    fun unavailableDelegateIsDropped() {
        val s = selector()
        assertEquals(CPU, s.markUnavailable(GPU))
        assertEquals(CPU, s.current)
        assertNull(s.feed(50, 80f))
        assertNull(s.markUnavailable(CPU))
    }

    @Test
    fun lateResultsFromTheOldDelegateAreIgnored() {
        val s = selector()
        s.feed(7, 40f) // now benchmarking CPU
        assertNull(s.onDetection(GPU, 1f))
        assertEquals(CPU, s.current)
    }
}
