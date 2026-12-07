package app.nice.face.geometry

import kotlin.test.Test
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class FacePoseTest {
    /**
     * The canonical face as a camera would see it: turned by [yaw] about the vertical axis, then
     * into image space (y down, z away), [scale] pixels per centimetre, centred at (320, 240).
     */
    private fun observed(yaw: Float = 0f, pitch: Float = 0f, roll: Float = 0f, scale: Float = 40f): FloatArray {
        val pose = Mat4.rotationX(180f) * Mat4.rotationY(yaw) * Mat4.rotationX(pitch) * Mat4.rotationZ(roll)
        val out = FloatArray(CanonicalFaceMesh.VERTEX_COUNT * 3)
        for (i in 0 until CanonicalFaceMesh.VERTEX_COUNT) {
            val p = pose.transformDirection(CanonicalFaceMesh.vertex(i)) * scale + Vec3(320f, 240f, 0f)
            out[i * 3] = p.x; out[i * 3 + 1] = p.y; out[i * 3 + 2] = p.z
        }
        return out
    }

    @Test
    fun frontalFaceHasCanonicalAxes() {
        val pose = assertNotNull(FacePose.fit(observed()))
        assertNear(Vec3(1f, 0f, 0f), pose.xAxis, 1e-3f)
        assertNear(Vec3(0f, -1f, 0f), pose.yAxis, 1e-3f)
        assertNear(Vec3(0f, 0f, -1f), pose.zAxis, 1e-3f) // out of the face = towards the camera
        assertNear(0f, pose.yawDegrees, 0.05f)
        assertNear(0f, pose.pitchDegrees, 0.05f)
    }

    @Test
    fun innerEyeCornersAreHalfTheInterCanthalDistanceFromTheOrigin() {
        val points = observed(yaw = 25f)
        val pose = assertNotNull(FacePose.fit(points, interCanthalMm = 32f))
        assertNear(Vec3(-16f, 0f, 0f), pose.toLocal(FacePose.point(points, 133)), 0.01f)
        assertNear(Vec3(16f, 0f, 0f), pose.toLocal(FacePose.point(points, 362)), 0.01f)
    }

    @Test
    fun measuresYawAndPitch() {
        assertNear(30f, assertNotNull(FacePose.fit(observed(yaw = 30f))).yawDegrees, 0.05f)
        assertNear(-80f, assertNotNull(FacePose.fit(observed(yaw = -80f))).yawDegrees, 0.05f)
        assertNear(15f, assertNotNull(FacePose.fit(observed(pitch = -15f))).pitchDegrees, 0.05f)
    }

    @Test
    fun measuresRoll() {
        // Rolling about the face's own Z by +12° lifts the subject's left side: roll −12°.
        val pose = assertNotNull(FacePose.fit(observed(roll = 12f)))
        assertNear(-12f, pose.rollDegrees, 0.05f)
        assertNear(0f, pose.yawDegrees, 0.05f)
        assertNear(8f, assertNotNull(FacePose.fit(observed(yaw = 40f, roll = -8f))).rollDegrees, 0.05f)
    }

    @Test
    fun localCoordinatesDoNotDependOnHeadPose() {
        // The nose tip sits at the same face-local position whatever the yaw: edits stay put.
        val front = observed()
        val turned = observed(yaw = 40f, scale = 55f)
        val a = assertNotNull(FacePose.fit(front)).toLocal(FacePose.point(front, 4))
        val b = assertNotNull(FacePose.fit(turned)).toLocal(FacePose.point(turned, 4))
        assertNear(a, b, 0.01f)
        assertTrue(a.z > 20f, "the tip is well in front of the eyes")
    }

    @Test
    fun displacementsRoundTrip() {
        val points = observed(yaw = -35f, pitch = 10f)
        val pose = assertNotNull(FacePose.fit(points))
        val local = Vec3(1f, -2f, 3f)
        assertNear(local, pose.toLocal(pose.toObserved(local)), 1e-3f)
        val delta = pose.localDeltaToObserved(Vec3(0f, 0f, -2f))
        assertNear(2f * pose.pixelsPerMm, delta.length, 1e-3f)
    }
}
