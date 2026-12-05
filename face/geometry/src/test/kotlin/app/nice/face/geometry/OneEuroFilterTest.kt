package app.nice.face.geometry

import kotlin.math.abs
import kotlin.math.sin
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class OneEuroFilterTest {
    private val frameDt = 1.0 / 30.0

    @Test
    fun firstSamplePassesThrough() {
        val bank = OneEuroFilterBank(2)
        val v = floatArrayOf(3f, -7f)
        bank.filter(v, 0.0)
        assertEquals(3f, v[0])
        assertEquals(-7f, v[1])
    }

    @Test
    fun constantInputStaysConstant() {
        val bank = OneEuroFilterBank(1)
        repeat(100) { i ->
            val v = floatArrayOf(42f)
            bank.filter(v, i * frameDt)
            assertEquals(42f, v[0], 1e-4f)
        }
    }

    @Test
    fun jitterOnAStillHeadIsStronglyReduced() {
        // ±1 px noise around a still point: the RMS jitter must drop to well under half.
        val bank = OneEuroFilterBank(1)
        val random = Random(7)
        var rawSquares = 0.0
        var filteredSquares = 0.0
        repeat(300) { i ->
            val raw = 100f + (random.nextFloat() - 0.5f) * 2f
            val v = floatArrayOf(raw)
            bank.filter(v, i * frameDt)
            if (i > 30) {
                rawSquares += (raw - 100.0) * (raw - 100.0)
                filteredSquares += (v[0] - 100.0) * (v[0] - 100.0)
            }
        }
        assertTrue(filteredSquares < rawSquares * 0.25, "filtered $filteredSquares vs raw $rawSquares")
    }

    @Test
    fun fastMovementHasLittleLag() {
        // 300 px/s pan: the speed term must open the filter so the output follows closely.
        val bank = OneEuroFilterBank(1)
        var lag = 0f
        repeat(60) { i ->
            val t = i * frameDt
            val raw = (300.0 * t).toFloat()
            val v = floatArrayOf(raw)
            bank.filter(v, t)
            lag = raw - v[0]
        }
        assertTrue(lag < 10f, "lag $lag px")
    }

    @Test
    fun slowerFilterWithoutBetaLagsMore() {
        fun lagWith(beta: Double): Float {
            val bank = OneEuroFilterBank(1, OneEuroParams(beta = beta))
            var lag = 0f
            repeat(60) { i ->
                val t = i * frameDt
                val raw = (100.0 * sin(t * 3)).toFloat() * 3f
                val v = floatArrayOf(raw)
                bank.filter(v, t)
                lag = abs(raw - v[0])
            }
            return lag
        }
        assertTrue(lagWith(0.0) > lagWith(0.05))
    }

    @Test
    fun resetStartsFresh() {
        val bank = OneEuroFilterBank(1)
        bank.filter(floatArrayOf(0f), 0.0)
        bank.filter(floatArrayOf(0f), frameDt)
        bank.reset()
        val v = floatArrayOf(500f)
        bank.filter(v, 2 * frameDt)
        assertEquals(500f, v[0])
    }

    @Test
    fun repeatedTimestampKeepsLastOutput() {
        val bank = OneEuroFilterBank(1)
        bank.filter(floatArrayOf(10f), 0.0)
        val v = floatArrayOf(99f)
        bank.filter(v, 0.0)
        assertEquals(10f, v[0])
    }

    @Test
    fun rejectsWrongSizeAndBadParams() {
        assertFailsWith<IllegalArgumentException> { OneEuroFilterBank(2).filter(floatArrayOf(1f), 0.0) }
        assertFailsWith<IllegalArgumentException> { OneEuroParams(minCutoff = 0.0) }
    }
}
