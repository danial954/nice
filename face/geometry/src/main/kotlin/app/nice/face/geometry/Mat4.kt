package app.nice.face.geometry

/**
 * 4x4 matrix in column-major order (the layout used by OpenGL and by MediaPipe's
 * facial transformation matrix), so it can be uploaded to a shader unchanged.
 *
 * Element (row r, column c) is stored at index `c * 4 + r`.
 */
class Mat4(values: FloatArray) {
    private val m: FloatArray = values.copyOf()

    init {
        require(values.size == 16) { "Mat4 needs 16 values, got ${values.size}" }
    }

    operator fun get(row: Int, col: Int): Float = m[col * 4 + row]

    fun toFloatArray(): FloatArray = m.copyOf()

    operator fun times(o: Mat4): Mat4 {
        val r = FloatArray(16)
        for (col in 0 until 4) {
            for (row in 0 until 4) {
                var s = 0f
                for (k in 0 until 4) s += this[row, k] * o[k, col]
                r[col * 4 + row] = s
            }
        }
        return Mat4(r)
    }

    /** Transforms a point (w = 1), applying translation. */
    fun transformPoint(p: Vec3): Vec3 {
        val x = this[0, 0] * p.x + this[0, 1] * p.y + this[0, 2] * p.z + this[0, 3]
        val y = this[1, 0] * p.x + this[1, 1] * p.y + this[1, 2] * p.z + this[1, 3]
        val z = this[2, 0] * p.x + this[2, 1] * p.y + this[2, 2] * p.z + this[2, 3]
        val w = this[3, 0] * p.x + this[3, 1] * p.y + this[3, 2] * p.z + this[3, 3]
        return if (w != 0f && w != 1f) Vec3(x / w, y / w, z / w) else Vec3(x, y, z)
    }

    /** Transforms a direction (w = 0): rotation/scale only, no translation. */
    fun transformDirection(d: Vec3): Vec3 = Vec3(
        this[0, 0] * d.x + this[0, 1] * d.y + this[0, 2] * d.z,
        this[1, 0] * d.x + this[1, 1] * d.y + this[1, 2] * d.z,
        this[2, 0] * d.x + this[2, 1] * d.y + this[2, 2] * d.z,
    )

    /**
     * Inverse of a rigid (rotation + uniform scale + translation) transform such as the
     * facial transformation matrix. Cheaper and numerically steadier than a general inverse.
     */
    fun inverseRigid(): Mat4 {
        val c0 = Vec3(this[0, 0], this[1, 0], this[2, 0])
        val scaleSq = c0.lengthSquared
        require(scaleSq > EPSILON) { "Degenerate matrix" }
        val r = FloatArray(16)
        // R^T / s^2 for the upper 3x3.
        for (row in 0 until 3) for (col in 0 until 3) r[col * 4 + row] = this[col, row] / scaleSq
        val t = Vec3(this[0, 3], this[1, 3], this[2, 3])
        val inv = Mat4(r.also { it[15] = 1f })
        val rt = inv.transformDirection(t)
        r[12] = -rt.x; r[13] = -rt.y; r[14] = -rt.z
        return Mat4(r)
    }

    override fun equals(other: Any?): Boolean = other is Mat4 && m.contentEquals(other.m)
    override fun hashCode(): Int = m.contentHashCode()
    override fun toString(): String = "Mat4(${m.joinToString()})"

    companion object {
        val IDENTITY = Mat4(floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f))

        fun translation(t: Vec3) = Mat4(
            floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, t.x, t.y, t.z, 1f),
        )

        fun scale(s: Float) = Mat4(
            floatArrayOf(s, 0f, 0f, 0f, 0f, s, 0f, 0f, 0f, 0f, s, 0f, 0f, 0f, 0f, 1f),
        )

        /** Rotation about the Y axis (yaw) by [degrees], right-handed. */
        fun rotationY(degrees: Float): Mat4 {
            val r = Math.toRadians(degrees.toDouble())
            val c = kotlin.math.cos(r).toFloat()
            val s = kotlin.math.sin(r).toFloat()
            return Mat4(floatArrayOf(c, 0f, -s, 0f, 0f, 1f, 0f, 0f, s, 0f, c, 0f, 0f, 0f, 0f, 1f))
        }

        /** Rotation about the X axis (pitch) by [degrees], right-handed. */
        fun rotationX(degrees: Float): Mat4 {
            val r = Math.toRadians(degrees.toDouble())
            val c = kotlin.math.cos(r).toFloat()
            val s = kotlin.math.sin(r).toFloat()
            return Mat4(floatArrayOf(1f, 0f, 0f, 0f, 0f, c, s, 0f, 0f, -s, c, 0f, 0f, 0f, 0f, 1f))
        }

        /** Rotation about the Z axis (roll) by [degrees], right-handed. */
        fun rotationZ(degrees: Float): Mat4 {
            val r = Math.toRadians(degrees.toDouble())
            val c = kotlin.math.cos(r).toFloat()
            val s = kotlin.math.sin(r).toFloat()
            return Mat4(floatArrayOf(c, s, 0f, 0f, -s, c, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f))
        }
    }
}
