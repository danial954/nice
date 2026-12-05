package app.nice.face.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FrameRateRangesTest {
    @Test
    fun prefersTheFixedTargetRange() {
        val ranges = listOf(15..30, 24..30, 30..30, 7..30)
        assertEquals(30..30, chooseFrameRateRange(ranges, 30))
    }

    @Test
    fun otherwiseTheHighestFloorThatTopsOutAtTheTarget() {
        val ranges = listOf(15..30, 24..30, 7..30, 30..60)
        assertEquals(24..30, chooseFrameRateRange(ranges, 30))
    }

    @Test
    fun fallsBackToARangeContainingTheTarget() {
        val ranges = listOf(15..15, 15..60, 24..60, 24..120)
        assertEquals(24..60, chooseFrameRateRange(ranges, 30))
    }

    @Test
    fun nullWhenNoRangeReachesTheTarget() {
        assertNull(chooseFrameRateRange(listOf(7..15, 15..24), 30))
        assertNull(chooseFrameRateRange(emptyList(), 30))
    }
}
