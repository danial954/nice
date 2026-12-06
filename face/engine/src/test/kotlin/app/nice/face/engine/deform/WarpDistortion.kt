package app.nice.face.engine.deform

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** Measures how much a [MeshFrame] stretches the image (test-only). */
internal object WarpDistortion {
    /** Distortion of the warp: flipped triangles and the extreme singular values of the moved ones. */
    data class Distortion(val flipped: Int, val maxStretch: Float, val minStretch: Float)

    fun distortion(mesh: MeshFrame, width: Float, height: Float): Distortion {
        val v = mesh.vertices
        val t = mesh.triangles
        var flipped = 0
        var maxS = 1f
        var minS = 1f
        for (k in 0 until t.size / 3) {
            val i = IntArray(3) { t[k * 3 + it].toInt() and 0xFFFF }
            val ox = FloatArray(3) { v[i[it] * 4 + 2] * width }; val oy = FloatArray(3) { v[i[it] * 4 + 3] * height }
            val dx = FloatArray(3) { v[i[it] * 4] * width }; val dy = FloatArray(3) { v[i[it] * 4 + 1] * height }
            if ((0 until 3).all { ox[it] == dx[it] && oy[it] == dy[it] }) continue
            // Affine map from original edges to displaced edges.
            val e1x = ox[1] - ox[0]; val e1y = oy[1] - oy[0]; val e2x = ox[2] - ox[0]; val e2y = oy[2] - oy[0]
            val f1x = dx[1] - dx[0]; val f1y = dy[1] - dy[0]; val f2x = dx[2] - dx[0]; val f2y = dy[2] - dy[0]
            val det = e1x * e2y - e2x * e1y
            if (abs(det) < 1e-6f) continue
            // J = F · E⁻¹
            val a = (f1x * e2y - f2x * e1y) / det; val b = (-f1x * e2x + f2x * e1x) / det
            val c = (f1y * e2y - f2y * e1y) / det; val d = (-f1y * e2x + f2y * e1x) / det
            val jdet = a * d - b * c
            if (jdet <= 0f) { flipped++; continue }
            val s = a * a + b * b + c * c + d * d
            val r = sqrt(max(0f, s * s - 4 * jdet * jdet))
            val s1 = sqrt((s + r) / 2); val s2 = sqrt(max(0f, (s - r) / 2))
            maxS = max(maxS, s1); minS = min(minS, s2)
        }
        return Distortion(flipped, maxS, minS)
    }
}
