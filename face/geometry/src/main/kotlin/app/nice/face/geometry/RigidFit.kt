package app.nice.face.geometry

import kotlin.math.abs
import kotlin.math.sqrt

/**
 * A similarity transform `p = scale · R · c + translation` (rotation, uniform scale,
 * translation). The rotation is stored as the images of the source axes: [xAxis] = R·(1,0,0),
 * and so on — orthonormal, right-handed.
 */
data class Similarity(
    val xAxis: Vec3,
    val yAxis: Vec3,
    val zAxis: Vec3,
    val scale: Float,
    val translation: Vec3,
) {
    fun rotate(v: Vec3): Vec3 = xAxis * v.x + yAxis * v.y + zAxis * v.z

    fun apply(c: Vec3): Vec3 = rotate(c) * scale + translation
}

/**
 * Weighted least-squares similarity fit (Horn 1987, unit quaternions): finds the rotation,
 * uniform scale and translation that best map [source] points onto [target] points.
 * Reflections are impossible by construction, so the target must have the source's handedness.
 *
 * Pure Kotlin: unit-tested.
 */
object RigidFit {
    fun fit(source: List<Vec3>, target: List<Vec3>, weights: FloatArray? = null): Similarity {
        require(source.size == target.size && source.size >= 3) { "Need >= 3 point pairs" }
        val w = weights ?: FloatArray(source.size) { 1f }
        require(w.size == source.size) { "One weight per point" }
        var total = 0.0
        var cs = Vec3.ZERO
        var ct = Vec3.ZERO
        for (i in source.indices) {
            total += w[i]
            cs += source[i] * w[i]
            ct += target[i] * w[i]
        }
        require(total > 0.0) { "Weights must not all be zero" }
        cs /= total.toFloat()
        ct /= total.toFloat()

        // Weighted cross-covariance S[a][b] = Σ w · sourceₐ · targetᵦ of the centred points.
        val s = Array(3) { DoubleArray(3) }
        var sourceSpread = 0.0
        for (i in source.indices) {
            val a = source[i] - cs
            val b = target[i] - ct
            val av = doubleArrayOf(a.x.toDouble(), a.y.toDouble(), a.z.toDouble())
            val bv = doubleArrayOf(b.x.toDouble(), b.y.toDouble(), b.z.toDouble())
            for (r in 0 until 3) for (c in 0 until 3) s[r][c] += w[i] * av[r] * bv[c]
            sourceSpread += w[i] * a.lengthSquared
        }
        require(sourceSpread > 0.0) { "Source points are degenerate" }
        val (sxx, sxy, sxz) = s[0]
        val (syx, syy, syz) = s[1]
        val (szx, szy, szz) = s[2]
        val n = arrayOf(
            doubleArrayOf(sxx + syy + szz, syz - szy, szx - sxz, sxy - syx),
            doubleArrayOf(syz - szy, sxx - syy - szz, sxy + syx, szx + sxz),
            doubleArrayOf(szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy),
            doubleArrayOf(sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz),
        )
        val q = largestEigenvector(n)
        val (qw, qx, qy, qz) = q
        val xAxis = Vec3(
            (qw * qw + qx * qx - qy * qy - qz * qz).toFloat(),
            (2 * (qx * qy + qw * qz)).toFloat(),
            (2 * (qx * qz - qw * qy)).toFloat(),
        )
        val yAxis = Vec3(
            (2 * (qx * qy - qw * qz)).toFloat(),
            (qw * qw - qx * qx + qy * qy - qz * qz).toFloat(),
            (2 * (qy * qz + qw * qx)).toFloat(),
        )
        val zAxis = Vec3(
            (2 * (qx * qz + qw * qy)).toFloat(),
            (2 * (qy * qz - qw * qx)).toFloat(),
            (qw * qw - qx * qx - qy * qy + qz * qz).toFloat(),
        )
        var aligned = 0.0
        for (i in source.indices) {
            val a = source[i] - cs
            val ra = xAxis * a.x + yAxis * a.y + zAxis * a.z
            aligned += w[i] * (ra dot (target[i] - ct))
        }
        val scale = (aligned / sourceSpread).toFloat()
        val rotatedCentre = xAxis * cs.x + yAxis * cs.y + zAxis * cs.z
        return Similarity(xAxis, yAxis, zAxis, scale, ct - rotatedCentre * scale)
    }

    /** Eigenvector of the largest eigenvalue of a symmetric 4×4 matrix (cyclic Jacobi), unit length. */
    internal fun largestEigenvector(matrix: Array<DoubleArray>): DoubleArray {
        val a = Array(4) { matrix[it].copyOf() }
        val v = Array(4) { r -> DoubleArray(4) { c -> if (r == c) 1.0 else 0.0 } }
        for (sweep in 0 until MAX_SWEEPS) {
            var off = 0.0
            for (p in 0 until 4) for (q in p + 1 until 4) off += a[p][q] * a[p][q]
            if (off < 1e-22) break
            for (p in 0 until 4) {
                for (q in p + 1 until 4) {
                    if (abs(a[p][q]) < 1e-300) continue
                    val theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
                    val t = (if (theta >= 0) 1.0 else -1.0) / (abs(theta) + sqrt(theta * theta + 1))
                    val c = 1 / sqrt(t * t + 1)
                    val sn = t * c
                    for (k in 0 until 4) {
                        val akp = a[k][p]
                        val akq = a[k][q]
                        a[k][p] = c * akp - sn * akq
                        a[k][q] = sn * akp + c * akq
                    }
                    for (k in 0 until 4) {
                        val apk = a[p][k]
                        val aqk = a[q][k]
                        a[p][k] = c * apk - sn * aqk
                        a[q][k] = sn * apk + c * aqk
                    }
                    for (k in 0 until 4) {
                        val vkp = v[k][p]
                        val vkq = v[k][q]
                        v[k][p] = c * vkp - sn * vkq
                        v[k][q] = sn * vkp + c * vkq
                    }
                }
            }
        }
        val best = (0 until 4).maxBy { a[it][it] }
        val e = DoubleArray(4) { v[it][best] }
        val norm = sqrt(e.sumOf { it * it })
        return DoubleArray(4) { e[it] / norm }
    }

    private const val MAX_SWEEPS = 30
}
