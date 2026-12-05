package app.nice.face.engine

import java.io.File
import java.security.MessageDigest
import kotlin.test.Test
import kotlin.test.assertEquals

/** The bundled Face Landmarker model must be exactly the verified upstream file. */
class ModelAssetTest {
    @Test
    fun modelChecksumMatches() {
        val model = File("src/main/assets/${FaceTrackerConfig().modelAssetPath}")
        val sha256 = MessageDigest.getInstance("SHA-256").digest(model.readBytes())
            .joinToString("") { "%02x".format(it) }
        assertEquals(MODEL_SHA256, sha256)
    }

    private companion object {
        /** face_landmarker.task, float16, version 1 (MediaPipe model card, Apache 2.0). */
        const val MODEL_SHA256 = "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
    }
}
