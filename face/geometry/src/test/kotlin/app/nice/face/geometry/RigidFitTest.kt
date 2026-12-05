package app.nice.face.geometry

import kotlin.random.Random
import kotlin.test.Test

class RigidFitTest {
    private val source = listOf(
        Vec3(0f, 0f, 0f), Vec3(4f, 0f, 1f), Vec3(0f, 3f, 2f), Vec3(1f, 1f, 5f), Vec3(-2f, 4f, -1f), Vec3(3f, -2f, 2f),
    )

    private fun transform(m: Mat4, scale: Float, t: Vec3) = source.map { m.transformDirection(it) * scale + t }

    @Test
    fun recoversRotationScaleAndTranslation() {
        val rotation = Mat4.rotationY(35f) * Mat4.rotationX(-20f)
        val target = transform(rotation, 2.5f, Vec3(10f, -4f, 7f))
        val fit = RigidFit.fit(source, target)
        assertNear(2.5f, fit.scale, 1e-4f)
        assertNear(rotation.transformDirection(Vec3.UNIT_X), fit.xAxis, 1e-4f)
        assertNear(rotation.transformDirection(Vec3.UNIT_Z), fit.zAxis, 1e-4f)
        source.zip(target).forEach { (s, t) -> assertNear(t, fit.apply(s), 1e-3f) }
    }

    @Test
    fun handlesAHalfTurn() {
        // Canonical face → image space is a 180° turn about x (y and z flip).
        val flip = Mat4.rotationX(180f)
        val target = transform(flip, 1f, Vec3.ZERO)
        val fit = RigidFit.fit(source, target)
        assertNear(Vec3(0f, -1f, 0f), fit.yAxis, 1e-4f)
        assertNear(Vec3(0f, 0f, -1f), fit.zAxis, 1e-4f)
    }

    @Test
    fun axesStayOrthonormalAndRightHanded() {
        val random = Random(7)
        val target = transform(Mat4.rotationY(-70f), 3f, Vec3(1f, 2f, 3f))
            .map { it + Vec3(random.nextFloat() - 0.5f, random.nextFloat() - 0.5f, random.nextFloat() - 0.5f) * 0.2f }
        val fit = RigidFit.fit(source, target)
        assertNear(1f, fit.xAxis.length, 1e-4f)
        assertNear(0f, fit.xAxis dot fit.yAxis, 1e-4f)
        assertNear(fit.zAxis, fit.xAxis cross fit.yAxis, 1e-4f)
        assertNear(3f, fit.scale, 0.1f)
    }

    @Test
    fun weightsDecideWhichPointsMatter() {
        val target = transform(Mat4.IDENTITY, 1f, Vec3.ZERO).toMutableList()
        target[5] = target[5] + Vec3(0f, 0f, 30f) // one wild outlier …
        val weights = floatArrayOf(1f, 1f, 1f, 1f, 1f, 0f) // … that carries no weight.
        val fit = RigidFit.fit(source, target, weights)
        assertNear(Vec3.UNIT_X, fit.xAxis, 1e-4f)
        assertNear(1f, fit.scale, 1e-4f)
    }
}
