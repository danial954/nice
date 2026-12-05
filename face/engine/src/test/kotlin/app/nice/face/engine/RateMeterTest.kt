package app.nice.face.engine

import org.junit.Assert.assertEquals
import org.junit.Test

class RateMeterTest {
    private val millis = 1_000_000L

    @Test
    fun noRateBeforeTheSecondEvent() {
        val meter = RateMeter()
        assertEquals(0f, meter.perSecond, 0f)
        assertEquals(0f, meter.tick(0), 0f)
    }

    @Test
    fun steadyIntervalsGiveTheExactRate() {
        val meter = RateMeter()
        repeat(10) { meter.tick(it * 40 * millis) }
        assertEquals(25f, meter.perSecond, 0.001f)
    }

    @Test
    fun oneLateFrameMovesTheRateOnlySlightly() {
        val meter = RateMeter(weight = 0.1f)
        repeat(30) { meter.tick(it * 33 * millis) }
        meter.tick(29 * 33 * millis + 100 * millis)
        // Average interval 33 + 0.1 × 67 = 39.7 ms → 25.2 fps, not 10 fps.
        assertEquals(1000f / 39.7f, meter.perSecond, 0.05f)
    }

    @Test
    fun followsASustainedChange() {
        val meter = RateMeter(weight = 0.1f)
        var t = 0L
        repeat(30) { t += 33 * millis; meter.tick(t) }
        repeat(100) { t += 100 * millis; meter.tick(t) }
        assertEquals(10f, meter.perSecond, 0.1f)
    }

    @Test
    fun ignoresTimestampsThatDoNotMoveForward() {
        val meter = RateMeter()
        meter.tick(0)
        meter.tick(50 * millis)
        meter.tick(50 * millis)
        meter.tick(40 * millis)
        assertEquals(20f, meter.perSecond, 0.001f)
    }

    @Test
    fun resetForgetsHistory() {
        val meter = RateMeter()
        meter.tick(0)
        meter.tick(50 * millis)
        meter.reset()
        assertEquals(0f, meter.perSecond, 0f)
        meter.tick(1_000 * millis)
        meter.tick(1_100 * millis)
        assertEquals(10f, meter.perSecond, 0.001f)
    }

    @Test
    fun smoothedTakesTheFirstSampleAsIs() {
        assertEquals(42f, smoothed(0f, 42f, 0.1f), 0f)
        assertEquals(41f, smoothed(40f, 50f, 0.1f), 0.0001f)
    }
}
