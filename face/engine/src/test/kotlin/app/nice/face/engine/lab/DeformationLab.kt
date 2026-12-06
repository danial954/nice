package app.nice.face.engine.lab

import app.nice.face.engine.FaceFrame
import app.nice.face.engine.deform.WarpDistortion
import app.nice.face.engine.deform.DeformationEngine
import app.nice.procedures.api.ParameterValues
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.ProcedureConfig
import app.nice.procedures.api.ProcedureSelection
import app.nice.procedures.rhinoplasty.Rhinoplasty
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

/**
 * Off-device look at the deformation on real faces. Skipped unless run with `-PniceLab=<dir>`;
 * the directory holds `<name>.txt` (first line "width height", then x y z per landmark in
 * FaceTracker's convention). For every scenario it writes `<name>__<scenario>.mesh` (header
 * "width height pointCount triangleCount", then x y u v per point, then the triangles), which
 * a script renders onto the matching photo. Photos stay outside the repository.
 */
class DeformationLab {
    private val dir = System.getProperty("nice.lab")?.takeIf { it.isNotBlank() }?.let(::File)

    @Test
    fun export() {
        assumeTrue(dir != null)
        val labDir = requireNotNull(dir)
        val config = ProcedureConfig.parse(
            File("../../procedures/rhinoplasty/src/main/assets/procedures/rhinoplasty.json").readText(),
            Rhinoplasty.ID,
        )
        val procedure = Rhinoplasty(config)
        val engine = DeformationEngine(listOf(procedure))
        val scenarios = buildList {
            add("0_original" to ParameterValues.EMPTY)
            add("1_moderate" to procedure.presets.getValue(PresetLevel.MODERATE))
            add("2_pronounced" to procedure.presets.getValue(PresetLevel.PRONOUNCED))
            config.parameters.forEachIndexed { i, p ->
                add("${3 + i}_${p.id}_${p.max}" to ParameterValues(mapOf(p.id to p.max)))
                if (p.min < 0f) add("${3 + i}_${p.id}_${p.min}" to ParameterValues(mapOf(p.id to p.min)))
            }
        }
        labDir.listFiles { f -> f.extension == "mesh" }?.forEach { it.delete() }
        val names = labDir.listFiles { f -> f.extension == "txt" }.orEmpty().map { it.nameWithoutExtension }.sorted()
        for (name in names) {
            val lines = File(labDir, "$name.txt").readLines()
            val (w, h) = lines.first().split(" ").map { it.toInt() }
            val points = FloatArray((lines.size - 1) * 3)
            lines.drop(1).forEachIndexed { i, line ->
                val (x, y, z) = line.split(" ").map { it.toFloat() }
                points[i * 3] = x; points[i * 3 + 1] = y; points[i * 3 + 2] = z
            }
            val frame = FaceFrame(points, w, h, null, 0L)
            for ((label, values) in scenarios) {
                val started = System.nanoTime()
                val mesh = requireNotNull(engine.deform(frame, listOf(ProcedureSelection(Rhinoplasty.ID, values)))) { "no pose for $name" }
                val millis = (System.nanoTime() - started) / 1e6
                val d = WarpDistortion.distortion(mesh, w.toFloat(), h.toFloat())
                println("LAB %-6s %-34s yaw %4.0f°  flipped %3d  stretch %.2f..%.2f  guard %.2f  %.1f ms".format(name, label, mesh.yawDegrees, d.flipped, d.minStretch, d.maxStretch, mesh.foldScale, millis))
                File(labDir, "${name}__$label.mesh").bufferedWriter().use { out ->
                    out.write("$w $h ${mesh.pointCount} ${mesh.triangles.size / 3}\n")
                    for (i in 0 until mesh.pointCount) {
                        val v = mesh.vertices
                        out.write("${v[i * 4]} ${v[i * 4 + 1]} ${v[i * 4 + 2]} ${v[i * 4 + 3]}\n")
                    }
                    for (k in 0 until mesh.triangles.size / 3) {
                        val t = mesh.triangles
                        out.write("${t[k * 3].toInt() and 0xFFFF} ${t[k * 3 + 1].toInt() and 0xFFFF} ${t[k * 3 + 2].toInt() and 0xFFFF}\n")
                    }
                }
            }
        }
    }
}
