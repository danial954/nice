package app.nice.face.geometry.profile

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.test.Test
import kotlin.test.assertTrue

/**
 * Off-device check of the Kotlin port against the Python accuracy lab, on the owner's real
 * profile photos (exported by `tools/lab/accuracy/export_port.py`; never in git).
 * Skipped unless run with `-PniceLab=<phase-c>/_lab/port`.
 */
class ProfilePortLab {
    private val codes = mapOf(
        "G" to ProfilePoint.GLABELLA, "N" to ProfilePoint.NASION, "K" to ProfilePoint.HUMP,
        "Prn" to ProfilePoint.PRONASALE, "Cm" to ProfilePoint.COLUMELLA, "Sn" to ProfilePoint.SUBNASALE,
        "Ls" to ProfilePoint.LABRALE_SUPERIUS, "Pg" to ProfilePoint.POGONION, "Me" to ProfilePoint.MENTON,
    )

    @Test
    fun matchesThePythonLab() {
        val dir = System.getProperty("nice.lab")?.takeIf { it.isNotBlank() }?.let(::File) ?: return
        val diffs = ArrayList<Float>()
        var missing = 0
        for (meta in dir.listFiles { f -> f.name.endsWith(".txt") }!!.sortedBy { it.name.removeSuffix(".txt").toInt() }) {
            val lines = meta.readLines()
            val head = lines[0].split(" ", limit = 4)
            val w = head[0].toInt()
            val h = head[1].toInt()
            val facing = head[2].toFloat()
            val base = meta.path.removeSuffix(".txt")
            val bytes = File("$base.rgb").readBytes()
            val image = RgbImage(w, h, FloatArray(w * h * 3) { (bytes[it].toInt() and 0xFF).toFloat() })
            val fb = ByteBuffer.wrap(File("$base.mask").readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            val mask = ProbabilityMask(w, h, FloatArray(w * h) { fb.get(it) })
            val t0 = System.nanoTime()
            val result = ProfileAnalyzer.analyze(image, mask, facing)
            val ms = (System.nanoTime() - t0) / 1_000_000
            val nose = result?.noseLength ?: 1f
            val row = StringBuilder("${head[3].padEnd(32)} ${ms}ms ")
            for (line in lines.drop(1)) {
                val (code, px, py) = line.split(" ")
                val k = result?.get(codes.getValue(code))
                if (k == null) { missing++; row.append("$code:— "); continue }
                val d = kotlin.math.hypot(k.x - px.toFloat(), k.y - py.toFloat()) / nose * 100
                diffs.add(d)
                row.append("$code:${"%.1f".format(d)} ")
            }
            val extra = result?.points?.keys?.map { p -> codes.entries.first { it.value == p }.key }
                ?.filter { c -> lines.drop(1).none { it.startsWith("$c ") } }.orEmpty()
            if (extra.isNotEmpty()) row.append(" extra:$extra")
            println(row)
        }
        diffs.sort()
        println("points ${diffs.size}, missing $missing; diff in % of nose length: median ${diffs[diffs.size / 2]}, " +
            "90th ${diffs[(diffs.size * 9) / 10]}, max ${diffs.last()}")
        assertTrue(diffs[diffs.size / 2] < 2f, "Port differs from the lab")
    }
}
