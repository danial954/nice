package app.nice.face.capture

import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.Mat4
import app.nice.face.geometry.Vec3

/**
 * 478 MediaPipe-style landmarks of the canonical face, turned by [yaw]/[pitch]/[roll] and
 * projected (orthographically) into an un-mirrored [width] × [height] image at [scale] pixels per
 * canonical centimetre around ([cx], [cy]) (fractions of the image). Iris rings (468–477) are
 * circles of [irisMm] in the face plane around each eye.
 */
internal fun syntheticFace(
    yaw: Float = 0f,
    pitch: Float = 0f,
    roll: Float = 0f,
    scale: Float = 40f,
    width: Int = 480,
    height: Int = 640,
    cx: Float = 0.5f,
    cy: Float = 0.5f,
    irisMm: Float = 11.7f,
    mirrored: Boolean = false,
): FloatArray {
    val pose = Mat4.rotationX(180f) * Mat4.rotationY(yaw) * Mat4.rotationX(pitch) * Mat4.rotationZ(roll)
    val centre = Vec3(cx * width, cy * height, 0f)
    val local = ArrayList<Vec3>(478)
    for (i in 0 until CanonicalFaceMesh.VERTEX_COUNT) local += CanonicalFaceMesh.vertex(i)
    val r = irisMm / 20f // radius in canonical centimetres
    for ((outer, inner) in listOf(33 to 133, 263 to 362)) {
        val c = (CanonicalFaceMesh.vertex(outer) + CanonicalFaceMesh.vertex(inner)) * 0.5f
        local += c
        local += c + Vec3(r, 0f, 0f)
        local += c + Vec3(0f, r, 0f)
        local += c + Vec3(-r, 0f, 0f)
        local += c + Vec3(0f, -r, 0f)
    }
    val out = FloatArray(local.size * 3)
    local.forEachIndexed { i, v ->
        val p = pose.transformDirection(v) * scale + centre
        out[i * 3] = if (mirrored) width - p.x else p.x
        out[i * 3 + 1] = p.y
        out[i * 3 + 2] = p.z
    }
    return out
}

internal fun observation(
    yaw: Float = 0f,
    pitch: Float = 0f,
    roll: Float = 0f,
    box: NormBox = NormBox(0.35f, 0.33f, 0.65f, 0.67f),
    iris: Float? = 20f,
) = FaceObservation(yaw, pitch, roll, box, iris, 480, 640)

internal val spec: CaptureSpec by lazy { CaptureSpec.default() }
