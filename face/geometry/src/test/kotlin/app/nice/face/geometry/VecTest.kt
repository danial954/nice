package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertEquals

class VecTest {
    @Test
    fun crossProductFollowsRightHandRule() {
        assertEquals(Vec3.UNIT_Z, Vec3.UNIT_X cross Vec3.UNIT_Y)
    }

    @Test
    fun lengthAndNormalize() {
        val v = Vec3(3f, 4f, 12f)
        assertNear(13f, v.length)
        assertNear(1f, v.normalized().length)
        assertEquals(Vec3.ZERO, Vec3.ZERO.normalized())
    }

    @Test
    fun centroidIsMean() {
        assertNear(Vec3(1f, 2f, 3f), centroid(listOf(Vec3(0f, 0f, 0f), Vec3(2f, 4f, 6f))))
        assertEquals(Vec3.ZERO, centroid(emptyList()))
    }

    @Test
    fun lerpEndpoints() {
        val a = Vec2(0f, 0f)
        val b = Vec2(10f, -4f)
        assertEquals(a, lerp(a, b, 0f))
        assertEquals(b, lerp(a, b, 1f))
        assertEquals(Vec2(5f, -2f), lerp(a, b, 0.5f))
    }
}
