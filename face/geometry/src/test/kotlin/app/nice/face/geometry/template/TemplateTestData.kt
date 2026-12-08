package app.nice.face.geometry.template

import java.io.File

/** The engine's template asset, found from the test's working directory (any module of the repo). */
internal object TemplateTestData {
    val template: NoseTemplate by lazy { File(repoRoot(), ASSET).inputStream().use { NoseTemplate.read(it) } }

    private const val ASSET = "face/engine/src/main/assets/nose_template.bin"

    fun repoRoot(): File {
        var dir: File? = File("").absoluteFile
        while (dir != null && !File(dir, ASSET).exists()) dir = dir.parentFile
        return requireNotNull(dir) { "Repository root with $ASSET not found" }
    }
}
