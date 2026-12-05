package app.nice.face.geometry

/**
 * MediaPipe's canonical face mesh (Apache 2.0): the 468 face landmarks of a neutral, frontal
 * face in centimetres (+x subject's left, +y up, +z out of the face), its 898 triangles and the
 * weighted landmark basis MediaPipe uses to fit the face pose.
 *
 * Loaded once from `canonical_face_mesh.txt` (extracted from the bundled face_landmarker.task).
 */
object CanonicalFaceMesh {
    /** Face landmarks in the mesh; the iris points 468–477 are not part of it. */
    const val VERTEX_COUNT = 468

    /** Inner eye corners (endocanthion), subject's right and left. */
    const val INNER_CANTHUS_RIGHT = 133
    const val INNER_CANTHUS_LEFT = 362

    private val data: Data by lazy { load() }

    /** x, y, z per vertex (centimetres). */
    val vertices: FloatArray get() = data.vertices

    /** Three vertex indices per triangle. */
    val triangles: IntArray get() = data.triangles

    /** Landmarks used for the pose fit and their weights. */
    val basisIndices: IntArray get() = data.basisIndices
    val basisWeights: FloatArray get() = data.basisWeights

    fun vertex(index: Int): Vec3 = Vec3(vertices[index * 3], vertices[index * 3 + 1], vertices[index * 3 + 2])

    private class Data(
        val vertices: FloatArray,
        val triangles: IntArray,
        val basisIndices: IntArray,
        val basisWeights: FloatArray,
    )

    private fun load(): Data {
        val stream = requireNotNull(CanonicalFaceMesh::class.java.getResourceAsStream("canonical_face_mesh.txt")) {
            "canonical_face_mesh.txt missing from the classpath"
        }
        val vertices = ArrayList<Float>()
        val triangles = ArrayList<Int>()
        val basis = ArrayList<Int>()
        val weights = ArrayList<Float>()
        stream.bufferedReader().useLines { lines ->
            for (line in lines) {
                if (line.isBlank() || line.startsWith("#")) continue
                val parts = line.trim().split(' ')
                when (parts[0]) {
                    "v" -> parts.drop(1).mapTo(vertices) { it.toFloat() }
                    "t" -> parts.drop(1).mapTo(triangles) { it.toInt() }
                    "b" -> {
                        basis += parts[1].toInt()
                        weights += parts[2].toFloat()
                    }
                    else -> error("Unknown line in canonical_face_mesh.txt: $line")
                }
            }
        }
        check(vertices.size == VERTEX_COUNT * 3) { "Expected $VERTEX_COUNT vertices" }
        return Data(vertices.toFloatArray(), triangles.toIntArray(), basis.toIntArray(), weights.toFloatArray())
    }
}
