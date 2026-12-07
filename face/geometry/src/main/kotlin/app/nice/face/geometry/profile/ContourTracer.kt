package app.nice.face.geometry.profile

/**
 * Outer contour of the largest 8-connected blob of a binary mask (Moore-neighbour tracing),
 * as pixel coordinates in order around the blob. Equivalent to OpenCV's `findContours`
 * (external, no approximation) on the largest contour, which the lab used.
 */
internal object ContourTracer {
    // Clockwise in image coordinates (y down), starting at west.
    private val DX = intArrayOf(-1, -1, 0, 1, 1, 1, 0, -1)
    private val DY = intArrayOf(0, -1, -1, -1, 0, 1, 1, 1)

    /** Contour as interleaved x, y (FloatArray of size 2n), or null for an empty mask. */
    fun largestOuterContour(mask: ProbabilityMask, threshold: Float): FloatArray? {
        val w = mask.width
        val h = mask.height
        val label = IntArray(w * h)
        val queue = IntArray(w * h)
        var best = 0
        var bestSize = 0
        var bestStart = -1
        var next = 0
        for (start in 0 until w * h) {
            if (label[start] != 0 || mask.values[start] < threshold) continue
            next++
            var head = 0
            var tail = 0
            queue[tail++] = start
            label[start] = next
            while (head < tail) {
                val p = queue[head++]
                val px = p % w
                val py = p / w
                for (d in 0 until 8) {
                    val x = px + DX[d]
                    val y = py + DY[d]
                    if (x < 0 || y < 0 || x >= w || y >= h) continue
                    val q = y * w + x
                    if (label[q] == 0 && mask.values[q] >= threshold) {
                        label[q] = next
                        queue[tail++] = q
                    }
                }
            }
            if (tail > bestSize) {
                bestSize = tail
                best = next
                bestStart = start // first pixel in raster order: its west neighbour is outside
            }
        }
        if (bestStart < 0) return null

        fun inside(x: Int, y: Int) = x in 0 until w && y in 0 until h && label[y * w + x] == best
        val sx = bestStart % w
        val sy = bestStart / w
        val out = ArrayList<Int>()
        out.add(sx); out.add(sy)
        var cx = sx
        var cy = sy
        var back = 0 // direction from the current pixel to the last background pixel checked
        var firstMove = -1
        val limit = 4 * w * h + 8
        for (step in 0 until limit) {
            var moved = -1
            for (k in 1..8) {
                val d = (back + k) % 8
                if (inside(cx + DX[d], cy + DY[d])) { moved = d; break }
            }
            if (moved < 0) break // single pixel
            if (cx == sx && cy == sy) {
                if (firstMove < 0) firstMove = moved else if (moved == firstMove) break
            }
            val prev = (moved + 7) % 8 // the background neighbour checked just before
            val bx = cx + DX[prev]
            val by = cy + DY[prev]
            cx += DX[moved]
            cy += DY[moved]
            back = directionOf(bx - cx, by - cy)
            if (cx == sx && cy == sy) continue
            out.add(cx); out.add(cy)
        }
        return FloatArray(out.size) { out[it].toFloat() }
    }

    private fun directionOf(dx: Int, dy: Int): Int {
        for (d in 0 until 8) if (DX[d] == dx && DY[d] == dy) return d
        error("Not a neighbour: $dx, $dy")
    }
}
