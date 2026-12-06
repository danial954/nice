package app.nice.face.engine.deform

import app.nice.face.engine.FaceFrame
import app.nice.face.geometry.CanonicalFaceMesh
import app.nice.face.geometry.FacePose
import app.nice.face.geometry.Vec3
import app.nice.face.geometry.smoothstep
import app.nice.procedures.api.FaceGeometry
import app.nice.procedures.api.Procedure
import app.nice.procedures.api.ProcedureSelection
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Tunables of the deformation (engine-wide; procedure limits live in the procedure JSON). */
data class DeformationConfig(
    /** Inter-canthal distance that defines one face millimetre (spec default 32 mm). */
    val interCanthalMm: Float = FacePose.DEFAULT_INTER_CANTHAL_MM,
    /** Nodes per side of the image-space warp grid laid over the edited regions. */
    val gridSize: Int = 72,
    /**
     * Landmarks are reliable from the front to about three-quarter view; beyond
     * [yawFadeStartDegrees] the edit fades out, and it is gone at [yawFadeEndDegrees].
     */
    val yawFadeStartDegrees: Float = 40f,
    val yawFadeEndDegrees: Float = 50f,
    /** Region safety falloff: full strength up to this fraction of the region radius. */
    val regionInnerFraction: Float = 0.8f,
    /** Passes of a [1 2 1] smoothing filter over the grid displacements (removes kinks at silhouettes). */
    val smoothingPasses: Int = 2,
    /**
     * Fold guard: no grid triangle may shrink below this fraction of its area (and none may
     * flip). If one would, the whole edit is scaled down just enough.
     */
    val minAreaRatio: Float = 0.3f,
)

/**
 * One rendered mesh: per point x, y (displaced) and u, v (original) in normalised display-image
 * coordinates (see `ImageMapping`), plus the triangle list.
 */
class MeshFrame(
    val vertices: FloatArray,
    val triangles: ShortArray,
    /** Width / height of the analysis image the coordinates are normalised by. */
    val imageAspect: Float,
    /** Strength of the edit after the yaw fade, 0..1. */
    val effect: Float,
    /** True when at least one point moved. */
    val deformed: Boolean,
    val yawDegrees: Float,
    /** Share of the requested edit that was applied (below 1 when the fold guard stepped in). */
    val foldScale: Float = 1f,
) {
    val pointCount: Int get() = vertices.size / FLOATS_PER_POINT

    companion object {
        const val FLOATS_PER_POINT = 4
    }
}

/**
 * Turns a tracked face and the active procedures into an image warp.
 *
 * 1. [FacePose] gives the face-local frame (face-mm) of the landmarks.
 * 2. A regular grid is laid over the procedures' regions **in the image**. Each grid node looks
 *    up the visible face surface under it (front-most canonical-mesh triangle) and so gets a
 *    face-local 3D position.
 * 3. The procedures evaluate their displacement fields at those surface points
 *    ([FaceGeometry.point] beyond the landmarks). Each displacement is faded towards its region
 *    radius (safety net) and by head yaw, then projected into the image.
 * 4. The 2D field is smoothed (silhouettes, where the surface under neighbouring nodes jumps, would
 *    otherwise kink) and a fold guard scales it down if any grid triangle would flip or collapse.
 *
 * The renderer draws the camera image and then the grid: vertex = displaced node, texture
 * coordinate = node. The grid border never moves, so there are no seams; the warp is a smooth
 * bijection of the image, so occluded parts never smear over visible ones.
 *
 * Pure Kotlin (no Android): unit-tested. Not thread-safe; use from one thread.
 */
class DeformationEngine(
    procedures: Collection<Procedure>,
    private val config: DeformationConfig = DeformationConfig(),
) {
    private val byId = procedures.associateBy { it.id }
    private val n = config.gridSize

    init {
        require(n in 2..MAX_GRID) { "Grid size must be in 2..$MAX_GRID" }
    }

    /** Grid points per frame (debug read-out). */
    val pointCount: Int get() = n * n

    /** Triangle indices of the grid, shared by every frame. */
    val triangles: ShortArray = ShortArray((n - 1) * (n - 1) * 6).also { t ->
        var k = 0
        for (j in 0 until n - 1) for (i in 0 until n - 1) {
            val a = j * n + i
            val b = a + 1
            val c = a + n
            val d = c + 1
            t[k++] = a.toShort(); t[k++] = b.toShort(); t[k++] = c.toShort()
            t[k++] = b.toShort(); t[k++] = d.toShort(); t[k++] = c.toShort()
        }
    }

    // Per-frame buffers, reused.
    private val observed = FloatArray(CanonicalFaceMesh.VERTEX_COUNT * 3)
    private val local = FloatArray(CanonicalFaceMesh.VERTEX_COUNT * 3)
    private val depth = FloatArray(n * n)
    private val surface = FloatArray(n * n * 3)
    private val covered = IntArray(n * n)
    private val dx = FloatArray(n * n)
    private val dy = FloatArray(n * n)
    private val scratch = FloatArray(n * n)

    /** Deforms [frame] with [selections]; null if the pose cannot be fitted. */
    fun deform(frame: FaceFrame, selections: List<ProcedureSelection>): MeshFrame? {
        val width = frame.imageWidth.toFloat()
        val height = frame.imageHeight.toFloat()
        val landmarks = CanonicalFaceMesh.VERTEX_COUNT
        if (width <= 0f || height <= 0f || frame.landmarkCount < landmarks) return null

        // Mirrored display points (as tracked) → un-mirrored observed space.
        for (i in 0 until landmarks) {
            observed[i * 3] = width - frame.points[i * 3]
            observed[i * 3 + 1] = frame.points[i * 3 + 1]
            observed[i * 3 + 2] = frame.points[i * 3 + 2]
        }
        val pose = FacePose.fit(observed, config.interCanthalMm) ?: return null
        val effect = 1f - smoothstep(config.yawFadeStartDegrees, config.yawFadeEndDegrees, abs(pose.yawDegrees))
        for (i in 0 until landmarks) {
            val p = pose.toLocal(Vec3(observed[i * 3], observed[i * 3 + 1], observed[i * 3 + 2]))
            local[i * 3] = p.x; local[i * 3 + 1] = p.y; local[i * 3 + 2] = p.z
        }

        val active = selections.mapNotNull { s -> byId[s.procedureId]?.let { it to s } }
        val regionProcedures = active.map { it.first }.ifEmpty { byId.values.toList() }
        val grid = gridFor(regionProcedures, pose) ?: return null
        dx.fill(0f)
        dy.fill(0f)

        var foldScale = 1f
        if (effect > 0f && active.isNotEmpty()) {
            val count = sampleSurface(grid)
            val face = SampledFace(count)
            for ((procedure, selection) in active) {
                val displacements = procedure.displacements(face, selection.values)
                if (displacements.indices.isEmpty()) continue
                val centre = regionCentre(procedure)
                val radius = procedure.region.falloffRadiusMm
                for (index in displacements.indices) {
                    val k = index - landmarks
                    if (k !in 0 until count) continue // landmarks themselves are not drawn
                    val node = covered[k]
                    val p = face.point(index)
                    val weight = effect * (1f - smoothstep(config.regionInnerFraction * radius, radius, p.distanceTo(centre)))
                    if (weight <= 0f) continue
                    val d = pose.localDeltaToObserved(displacements[index] * weight)
                    dx[node] += d.x
                    dy[node] += d.y
                }
            }
            repeat(config.smoothingPasses) { smooth(dx); smooth(dy) }
            clearBorder(dx)
            clearBorder(dy)
            foldScale = foldGuard(grid.step)
        }

        var deformed = false
        val vertices = FloatArray(n * n * MeshFrame.FLOATS_PER_POINT)
        for (j in 0 until n) for (i in 0 until n) {
            val node = j * n + i
            val ox = grid.x0 + i * grid.step
            val oy = grid.y0 + j * grid.step
            val mx = dx[node] * foldScale
            val my = dy[node] * foldScale
            if (mx != 0f || my != 0f) deformed = true
            // Back to the mirrored display image: x flips, y stays.
            vertices[node * 4] = (width - ox - mx) / width
            vertices[node * 4 + 1] = (oy + my) / height
            vertices[node * 4 + 2] = (width - ox) / width
            vertices[node * 4 + 3] = oy / height
        }
        return MeshFrame(vertices, triangles, width / height, effect, deformed, pose.yawDegrees, foldScale)
    }

    /** Square grid in observed pixels: origin and node spacing. */
    private class Grid(val x0: Float, val y0: Float, val step: Float)

    private fun gridFor(procedures: List<Procedure>, pose: FacePose): Grid? {
        if (procedures.isEmpty()) return null
        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        for (procedure in procedures) {
            val c = pose.toObserved(regionCentre(procedure))
            val r = procedure.region.falloffRadiusMm * pose.pixelsPerMm
            minX = min(minX, c.x - r); maxX = max(maxX, c.x + r)
            minY = min(minY, c.y - r); maxY = max(maxY, c.y + r)
        }
        val side = max(maxX - minX, maxY - minY)
        if (side <= 0f) return null
        val cx = (minX + maxX) / 2f
        val cy = (minY + maxY) / 2f
        return Grid(cx - side / 2f, cy - side / 2f, side / (n - 1))
    }

    /** Face-local region centre: the centroid of the region's centre landmarks. */
    private fun regionCentre(procedure: Procedure): Vec3 {
        var x = 0f
        var y = 0f
        var z = 0f
        val indices = procedure.region.centerIndices
        for (i in indices) { x += local[i * 3]; y += local[i * 3 + 1]; z += local[i * 3 + 2] }
        val k = indices.size.coerceAtLeast(1).toFloat()
        return Vec3(x / k, y / k, z / k)
    }

    /**
     * For every grid node, the face-local position of the front-most face surface under it
     * (canonical triangles rasterised in observed space with a depth test). Fills [covered] with
     * the covered nodes and returns their number.
     */
    private fun sampleSurface(grid: Grid): Int {
        depth.fill(Float.MAX_VALUE)
        val tris = CanonicalFaceMesh.triangles
        val o = observed
        for (t in 0 until tris.size / 3) {
            val a = tris[t * 3]; val b = tris[t * 3 + 1]; val c = tris[t * 3 + 2]
            // Triangle in grid units.
            val ax = (o[a * 3] - grid.x0) / grid.step; val ay = (o[a * 3 + 1] - grid.y0) / grid.step
            val bx = (o[b * 3] - grid.x0) / grid.step; val by = (o[b * 3 + 1] - grid.y0) / grid.step
            val cx = (o[c * 3] - grid.x0) / grid.step; val cy = (o[c * 3 + 1] - grid.y0) / grid.step
            val den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if (abs(den) < EPSILON) continue
            val i0 = max(0, ceil(min(ax, min(bx, cx))).toInt())
            val i1 = min(n - 1, floor(max(ax, max(bx, cx))).toInt())
            val j0 = max(0, ceil(min(ay, min(by, cy))).toInt())
            val j1 = min(n - 1, floor(max(ay, max(by, cy))).toInt())
            for (j in j0..j1) for (i in i0..i1) {
                val l0 = ((by - cy) * (i - cx) + (cx - bx) * (j - cy)) / den
                val l1 = ((cy - ay) * (i - cx) + (ax - cx) * (j - cy)) / den
                val l2 = 1f - l0 - l1
                if (l0 < -BARY_TOLERANCE || l1 < -BARY_TOLERANCE || l2 < -BARY_TOLERANCE) continue
                val z = l0 * o[a * 3 + 2] + l1 * o[b * 3 + 2] + l2 * o[c * 3 + 2]
                val node = j * n + i
                if (z >= depth[node]) continue // observed z points away from the camera
                depth[node] = z
                for (k in 0 until 3) {
                    surface[node * 3 + k] = l0 * local[a * 3 + k] + l1 * local[b * 3 + k] + l2 * local[c * 3 + k]
                }
            }
        }
        var count = 0
        for (node in 0 until n * n) if (depth[node] != Float.MAX_VALUE) covered[count++] = node
        return count
    }

    /** One pass of a separable [1 2 1] / 4 filter; nodes outside the grid count as unmoved. */
    private fun smooth(f: FloatArray) {
        for (j in 0 until n) for (i in 0 until n) {
            val l = if (i > 0) f[j * n + i - 1] else 0f
            val r = if (i < n - 1) f[j * n + i + 1] else 0f
            scratch[j * n + i] = (l + 2f * f[j * n + i] + r) * 0.25f
        }
        for (j in 0 until n) for (i in 0 until n) {
            val u = if (j > 0) scratch[(j - 1) * n + i] else 0f
            val d = if (j < n - 1) scratch[(j + 1) * n + i] else 0f
            f[j * n + i] = (u + 2f * scratch[j * n + i] + d) * 0.25f
        }
    }

    private fun clearBorder(f: FloatArray) {
        for (k in 0 until n) {
            f[k] = 0f
            f[(n - 1) * n + k] = 0f
            f[k * n] = 0f
            f[k * n + n - 1] = 0f
        }
    }

    /**
     * Largest scale s ≤ 1 of the displacement field for which every grid triangle keeps at least
     * [DeformationConfig.minAreaRatio] of its area (so none flips).
     */
    private fun foldGuard(step: Float): Float {
        // area(s) / area(0) = 1 + B·s + C·s² per triangle; grid edges are (step, 0) and (0, step).
        fun worst(s: Float): Float {
            var minRatio = Float.MAX_VALUE
            for (j in 0 until n - 1) for (i in 0 until n - 1) {
                val a = j * n + i
                val b = a + 1
                val c = a + n
                val d = c + 1
                // Triangle a-b-c: e1 = (step, 0), e2 = (0, step).
                minRatio = min(minRatio, ratio(s, step, dx[b] - dx[a], dy[b] - dy[a], dx[c] - dx[a], dy[c] - dy[a]))
                // Triangle d-c-b: e1 = (-step, 0), e2 = (0, -step) — the same form with signs flipped.
                minRatio = min(minRatio, ratio(s, step, dx[d] - dx[c], dy[d] - dy[c], dx[d] - dx[b], dy[d] - dy[b]))
            }
            return minRatio
        }
        if (worst(1f) >= config.minAreaRatio) return 1f
        var lo = 0f
        var hi = 1f
        repeat(FOLD_ITERATIONS) {
            val mid = (lo + hi) / 2f
            if (worst(mid) >= config.minAreaRatio) lo = mid else hi = mid
        }
        return lo
    }

    /** Area ratio of a grid triangle with axis edges of length [step] whose edge deltas are (p, q), (r, t). */
    private fun ratio(s: Float, step: Float, px: Float, py: Float, rx: Float, ry: Float): Float {
        val ax = step + s * px
        val ay = s * py
        val bx = s * rx
        val by = step + s * ry
        return (ax * by - ay * bx) / (step * step)
    }

    /** Landmarks and the sampled surface points in face-local millimetres. */
    private inner class SampledFace(private val count: Int) : FaceGeometry {
        override val landmarkCount: Int get() = CanonicalFaceMesh.VERTEX_COUNT
        override val pointCount: Int get() = landmarkCount + count

        override fun landmark(index: Int): Vec3 = Vec3(local[index * 3], local[index * 3 + 1], local[index * 3 + 2])

        override fun point(index: Int): Vec3 {
            if (index < landmarkCount) return landmark(index)
            val node = covered[index - landmarkCount]
            return Vec3(surface[node * 3], surface[node * 3 + 1], surface[node * 3 + 2])
        }
    }

    private companion object {
        const val MAX_GRID = 181 // n² must fit 16-bit indices
        const val EPSILON = 1e-6f
        const val BARY_TOLERANCE = 1e-4f
        const val FOLD_ITERATIONS = 12
    }
}
