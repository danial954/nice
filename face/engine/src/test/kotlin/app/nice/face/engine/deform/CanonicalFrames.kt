package app.nice.face.engine.deform

import app.nice.face.engine.FaceFrame
import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.Mat4
import app.nice.face.geometry.Vec3

/** The canonical face as FaceTracker reports it: 480×640, y down, x mirrored. */
internal object CanonicalFrames {
    /** At [yaw] and [pitch] degrees (positive pitch looks up), 20 px per canonical cm. */
    fun frame(yaw: Float = 0f, pitch: Float = 0f): FaceFrame {
        val pose = Mat4.rotationX(180f) * Mat4.rotationX(-pitch) * Mat4.rotationY(yaw)
        val points = FloatArray(478 * 3)
        for (i in 0 until CanonicalFaceMesh.VERTEX_COUNT) {
            val p = pose.transformDirection(CanonicalFaceMesh.vertex(i)) * 20f + Vec3(240f, 320f, 0f)
            points[i * 3] = 480f - p.x // mirrored like the preview
            points[i * 3 + 1] = p.y
            points[i * 3 + 2] = p.z
        }
        return FaceFrame(points, 480, 640, null, 0L)
    }
}
