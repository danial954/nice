package app.nice.procedures.rhinoplasty

import app.nice.face.geometry.template.FrontRelight
import app.nice.face.geometry.template.NoseComposite
import app.nice.face.geometry.template.NoseTemplate
import app.nice.face.geometry.template.ProfileRelight
import app.nice.procedures.api.PresetLevel
import app.nice.procedures.api.ProcedureConfig
import org.junit.Assume.assumeTrue
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.test.Test
import kotlin.test.assertNotNull

/**
 * Port check of the template method against the lab (off-device; photos never enter git).
 * `tools/lab/nose_relight` run with NICE_EXPORT=<dir> writes the inputs (front.argb + its
 * landmarks, profile.argb + its outline) and the lab's results `py_*.png`; this writes the
 * Kotlin results `kt_*.argb` next to them; `port_check.py <dir>` compares. Run with
 * `-PniceLab=<dir>`; skipped otherwise. Images are raw ARGB (Android unit tests have no codecs).
 */
class TemplateRelightLab {
    private val dir = System.getProperty("nice.lab")?.let(::File)
    private val config = ProcedureConfig.parse(File("src/main/assets/procedures/rhinoplasty.json").readText(), Rhinoplasty.ID)
    private val rhinoplasty = Rhinoplasty(config)
    private val styles = mapOf("natural" to PresetLevel.NATURAL, "semi" to PresetLevel.MODERATE, "fancy" to PresetLevel.PRONOUNCED)

    private val template: NoseTemplate by lazy {
        var d: File? = File("").absoluteFile
        val asset = "face/engine/src/main/assets/nose_template.bin"
        while (d != null && !File(d, asset).exists()) d = d.parentFile
        File(requireNotNull(d), asset).inputStream().use { NoseTemplate.read(it) }
    }

    private fun load(name: String): Triple<IntArray, Int, Int> {
        val b = ByteBuffer.wrap(File(dir, name).readBytes()).order(ByteOrder.LITTLE_ENDIAN)
        val w = b.int
        val h = b.int
        return Triple(IntArray(w * h) { b.int }, w, h)
    }

    private fun numbers(name: String) = File(dir, name).readLines().filter { it.isNotBlank() }.map { l ->
        l.trim().split(Regex("\\s+")).map { it.toFloat() }
    }

    private fun save(px: IntArray, w: Int, h: Int, name: String) {
        val b = ByteBuffer.allocate(8 + px.size * 4).order(ByteOrder.LITTLE_ENDIAN)
        b.putInt(w).putInt(h)
        for (p in px) b.putInt(p)
        File(dir, name).writeBytes(b.array())
    }

    @Test
    fun front() {
        assumeTrue(dir != null && File(dir, "front_landmarks.txt").exists())
        val (px, w, h) = load("front.argb")
        val lm = numbers("front_landmarks.txt").flatten().toFloatArray()
        val t0 = System.nanoTime()
        val relight = assertNotNull(FrontRelight.create(template, px, w, h, lm))
        println("front: analysis ${(System.nanoTime() - t0) / 1_000_000} ms, canvas ${relight.canvas.width}x${relight.canvas.height} scale ${relight.canvas.scale}")
        for ((name, level) in styles) {
            val t1 = System.nanoTime()
            val edit = assertNotNull(relight.edit(rhinoplasty.deformTemplate(template, config.presets.getValue(level))))
            val patch = assertNotNull(NoseComposite.apply(px, w, h, edit))
            println("front $name: edit+composite ${(System.nanoTime() - t1) / 1_000_000} ms, roi ${edit.roi}")
            save(applied(px, w, patch), w, h, "kt_front_$name.argb")
        }
    }

    @Test
    fun profile() {
        assumeTrue(dir != null && File(dir, "profile_chain.txt").exists())
        val (px, w, h) = load("profile.argb")
        val chain = numbers("profile_chain.txt")
        val contour = numbers("profile_contour.txt")
        val meta = numbers("profile_meta.txt").first()
        val t0 = System.nanoTime()
        val relight = assertNotNull(
            ProfileRelight.create(
                template, px, w, h,
                FloatArray(chain.size) { chain[it][0] }, FloatArray(chain.size) { chain[it][1] },
                meta[0].toInt(), meta[1].toInt(),
                FloatArray(contour.size) { contour[it][0] }, FloatArray(contour.size) { contour[it][1] },
                meta[2],
            ),
        )
        println("profile: analysis ${(System.nanoTime() - t0) / 1_000_000} ms, canvas ${relight.canvas.width}x${relight.canvas.height} scale ${relight.canvas.scale}")
        for ((name, level) in styles) {
            val t1 = System.nanoTime()
            val edit = assertNotNull(relight.edit(rhinoplasty.deformTemplate(template, config.presets.getValue(level))))
            val patch = assertNotNull(NoseComposite.apply(px, w, h, edit))
            println("profile $name: edit+composite ${(System.nanoTime() - t1) / 1_000_000} ms, roi ${edit.roi}")
            save(applied(px, w, patch), w, h, "kt_profile_$name.argb")
        }
    }

    private fun applied(px: IntArray, w: Int, patch: app.nice.face.geometry.template.EditedPatch): IntArray {
        val out = px.copyOf()
        for (y in 0 until patch.height) for (x in 0 until patch.width) {
            out[(patch.top + y) * w + patch.left + x] = patch.pixels[y * patch.width + x]
        }
        return out
    }
}
