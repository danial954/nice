package app.nice.face.geometry.template

import kotlin.math.sqrt

/** Small dense linear algebra for the template fits (double precision, row-major). */
internal object LinearAlgebra {
    /**
     * Solves A X = B for a symmetric positive-definite n×n [a] and n×m [b] (Cholesky). Returns X
     * (n×m). Throws if A is not positive definite.
     */
    fun solveSpd(a: DoubleArray, n: Int, b: DoubleArray, m: Int): DoubleArray {
        val l = DoubleArray(n * n)
        for (i in 0 until n) {
            for (j in 0..i) {
                var s = a[i * n + j]
                for (k in 0 until j) s -= l[i * n + k] * l[j * n + k]
                if (i == j) {
                    require(s > 0.0) { "Matrix is not positive definite" }
                    l[i * n + i] = sqrt(s)
                } else {
                    l[i * n + j] = s / l[j * n + j]
                }
            }
        }
        val x = b.copyOf()
        for (c in 0 until m) {
            for (i in 0 until n) { // L y = b
                var s = x[i * m + c]
                for (k in 0 until i) s -= l[i * n + k] * x[k * m + c]
                x[i * m + c] = s / l[i * n + i]
            }
            for (i in n - 1 downTo 0) { // Lᵀ x = y
                var s = x[i * m + c]
                for (k in i + 1 until n) s -= l[k * n + i] * x[k * m + c]
                x[i * m + c] = s / l[i * n + i]
            }
        }
        return x
    }

    /**
     * Least squares for an affine map R^3 → R^3: dst ≈ M src + t over the [count] point pairs
     * ([src], [dst]: x, y, z each). Returns 12 values: M row-major (9), then t (3).
     */
    fun affine3(src: DoubleArray, dst: DoubleArray, count: Int): DoubleArray {
        val ata = DoubleArray(16)
        val atb = DoubleArray(12)
        val row = DoubleArray(4)
        for (p in 0 until count) {
            row[0] = src[p * 3]; row[1] = src[p * 3 + 1]; row[2] = src[p * 3 + 2]; row[3] = 1.0
            for (i in 0 until 4) {
                for (j in 0 until 4) ata[i * 4 + j] += row[i] * row[j]
                for (c in 0 until 3) atb[i * 3 + c] += row[i] * dst[p * 3 + c]
            }
        }
        val x = solveSpd(ata, 4, atb, 3) // 4×3: column c gives output coordinate c
        return doubleArrayOf(
            x[0], x[3], x[6],
            x[1], x[4], x[7],
            x[2], x[5], x[8],
            x[9], x[10], x[11],
        )
    }
}
