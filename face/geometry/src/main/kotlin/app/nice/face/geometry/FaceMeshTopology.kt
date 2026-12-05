package app.nice.face.geometry

/**
 * The deformation mesh: the canonical face triangles, with the triangles near the edited regions
 * subdivided so curves stay smooth.
 *
 * Points 0 until [CanonicalFaceMesh.VERTEX_COUNT] are the face landmarks; every further point is
 * a fixed weighted combination of up to three landmarks (a point on an original triangle), so
 * it moves with the face. Midpoints on shared edges are shared, so the subdivided area is
 * watertight. At the border of the subdivided area a coarse neighbour meets a split edge; that
 * border lies outside every edit region (see [build]), where nothing moves, so it cannot open.
 *
 * Pure Kotlin: unit-tested.
 */
class FaceMeshTopology private constructor(
    /** Total number of mesh points (landmarks + subdivision points). */
    val pointCount: Int,
    /** Three point indices per triangle. */
    val triangles: IntArray,
    /** For each subdivision point: three landmark indices (point - landmarkCount) * 3 … */
    private val parents: IntArray,
    /** … and their weights (summing to 1). */
    private val weights: FloatArray,
) {
    val landmarkCount: Int get() = CanonicalFaceMesh.VERTEX_COUNT
    val triangleCount: Int get() = triangles.size / 3

    /**
     * Writes every mesh point (x, y, z) into [out] from the landmark positions in [landmarks]
     * (x, y, z per landmark; extra landmarks such as the irises are ignored).
     */
    fun evaluate(landmarks: FloatArray, out: FloatArray) {
        require(out.size >= pointCount * 3) { "Output too small" }
        System.arraycopy(landmarks, 0, out, 0, landmarkCount * 3)
        for (k in 0 until pointCount - landmarkCount) {
            val i0 = parents[k * 3] * 3
            val i1 = parents[k * 3 + 1] * 3
            val i2 = parents[k * 3 + 2] * 3
            val w0 = weights[k * 3]
            val w1 = weights[k * 3 + 1]
            val w2 = weights[k * 3 + 2]
            val o = (landmarkCount + k) * 3
            for (c in 0 until 3) out[o + c] = w0 * landmarks[i0 + c] + w1 * landmarks[i1 + c] + w2 * landmarks[i2 + c]
        }
    }

    /** Landmark indices and weights behind point [index] (a landmark is itself with weight 1). */
    fun composition(index: Int): List<Pair<Int, Float>> {
        if (index < landmarkCount) return listOf(index to 1f)
        val k = index - landmarkCount
        return (0 until 3).map { parents[k * 3 + it] to weights[k * 3 + it] }.filter { it.second != 0f }
    }

    companion object {
        /** The plain canonical mesh, no subdivision. */
        fun canonical(): FaceMeshTopology = build(emptyList(), 0)

        /**
         * Subdivides, [levels] times (each splits a triangle into four), every triangle with a
         * vertex within one of the [zones]: centre and radius in canonical centimetres.
         */
        fun build(zones: List<Pair<Vec3, Float>>, levels: Int): FaceMeshTopology {
            val base = CanonicalFaceMesh.triangles
            val n = CanonicalFaceMesh.VERTEX_COUNT
            // Every point as a weight map over landmarks; landmarks are themselves.
            val compositions = ArrayList<Map<Int, Float>>(n)
            for (i in 0 until n) compositions += mapOf(i to 1f)
            val midpoints = HashMap<Long, Int>()

            fun midpoint(a: Int, b: Int): Int {
                val key = if (a < b) a.toLong() shl 32 or b.toLong() else b.toLong() shl 32 or a.toLong()
                return midpoints.getOrPut(key) {
                    val merged = HashMap<Int, Float>()
                    for ((i, w) in compositions[a]) merged[i] = (merged[i] ?: 0f) + w * 0.5f
                    for ((i, w) in compositions[b]) merged[i] = (merged[i] ?: 0f) + w * 0.5f
                    check(merged.size <= 3) { "A subdivision point must lie on one original triangle" }
                    compositions += merged
                    compositions.size - 1
                }
            }

            fun inZone(vertex: Int): Boolean {
                val v = CanonicalFaceMesh.vertex(vertex)
                return zones.any { (centre, radius) -> v.distanceTo(centre) <= radius }
            }

            val coarse = ArrayList<Int>()
            var fine = ArrayList<Int>()
            for (t in 0 until base.size / 3) {
                val a = base[t * 3]
                val b = base[t * 3 + 1]
                val c = base[t * 3 + 2]
                val target = if (levels > 0 && (inZone(a) || inZone(b) || inZone(c))) fine else coarse
                target += a; target += b; target += c
            }
            repeat(levels) {
                val next = ArrayList<Int>(fine.size * 4)
                for (t in 0 until fine.size / 3) {
                    val a = fine[t * 3]
                    val b = fine[t * 3 + 1]
                    val c = fine[t * 3 + 2]
                    val ab = midpoint(a, b)
                    val bc = midpoint(b, c)
                    val ca = midpoint(c, a)
                    next.addAll(listOf(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca))
                }
                fine = next
            }
            val extra = compositions.size - n
            val parents = IntArray(extra * 3)
            val weights = FloatArray(extra * 3)
            for (k in 0 until extra) {
                val entries = compositions[n + k].entries.toList()
                for (j in 0 until 3) {
                    val e = entries.getOrNull(j)
                    parents[k * 3 + j] = e?.key ?: entries[0].key
                    weights[k * 3 + j] = e?.value ?: 0f
                }
            }
            return FaceMeshTopology(compositions.size, (coarse + fine).toIntArray(), parents, weights)
        }
    }
}
