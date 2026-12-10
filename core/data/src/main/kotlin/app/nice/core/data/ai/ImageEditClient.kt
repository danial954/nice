package app.nice.core.data.ai

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Base64
import javax.inject.Inject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** Why an image edit failed. */
enum class ImageEditError { KEY, QUOTA, NETWORK, SERVER }

sealed interface ImageEditResult {
    class Success(val image: ByteArray) : ImageEditResult
    class Failure(val error: ImageEditError, val detail: String) : ImageEditResult
}

/** The hosted image model that makes the reshaped nose photographic. */
fun interface ImageEditor {
    /**
     * Sends one edit request: [photo] with [mask] (transparent = may be repainted) and the
     * reference [normals] if there is one, all PNG. Only call after the user agreed to send the
     * photo.
     */
    suspend fun edit(apiKey: String, prompt: String, photo: ByteArray, mask: ByteArray, normals: ByteArray?): ImageEditResult
}

/**
 * [ImageEditor] over an OpenAI-compatible `images/edits` endpoint (GapGPT). The key is typed in
 * by the user in Settings; it is never part of the app or the repository.
 */
internal class GapGptImageEditor @Inject constructor() : ImageEditor {

    override suspend fun edit(
        apiKey: String,
        prompt: String,
        photo: ByteArray,
        mask: ByteArray,
        normals: ByteArray?,
    ): ImageEditResult = withContext(Dispatchers.IO) {
        try {
            send(apiKey, prompt, photo, mask, normals)
        } catch (e: IOException) {
            ImageEditResult.Failure(ImageEditError.NETWORK, e.message.orEmpty())
        } catch (e: IllegalArgumentException) {
            // Not JSON, or a key with characters that cannot go into a header.
            ImageEditResult.Failure(ImageEditError.SERVER, e.message.orEmpty())
        }
    }

    private fun send(apiKey: String, prompt: String, photo: ByteArray, mask: ByteArray, normals: ByteArray?): ImageEditResult {
        val boundary = "nice-" + System.nanoTime()
        val body = ByteArrayOutputStream()
        fun text(name: String, value: String) {
            body.write("--$boundary\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n$value\r\n".toByteArray())
        }
        fun file(name: String, filename: String, bytes: ByteArray) {
            body.write(
                (
                    "--$boundary\r\nContent-Disposition: form-data; name=\"$name\"; filename=\"$filename\"\r\n" +
                        "Content-Type: image/png\r\n\r\n"
                    ).toByteArray(),
            )
            body.write(bytes)
            body.write("\r\n".toByteArray())
        }
        text("model", MODEL)
        text("prompt", prompt)
        text("size", SIZE)
        text("n", "1")
        text("quality", QUALITY)
        if (normals == null) {
            file("image", "image.png", photo)
        } else {
            // Several input images: the mask applies to the first.
            file("image[]", "image.png", photo)
            file("image[]", "normals.png", normals)
        }
        file("mask", "mask.png", mask)
        body.write("--$boundary--\r\n".toByteArray())

        val connection = URL(ENDPOINT).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = CONNECT_TIMEOUT_MILLIS
            connection.readTimeout = READ_TIMEOUT_MILLIS
            connection.doOutput = true
            connection.setRequestProperty("Authorization", "Bearer $apiKey")
            connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            connection.setFixedLengthStreamingMode(body.size())
            connection.outputStream.use { body.writeTo(it) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.use { it.readBytes().decodeToString() }.orEmpty()
            if (code !in 200..299) return ImageEditResult.Failure(errorFor(code, response), "HTTP $code ${response.take(DETAIL)}")
            return parse(response)
        } finally {
            connection.disconnect()
        }
    }

    private fun parse(response: String): ImageEditResult {
        val root = Json.parseToJsonElement(response) as? JsonObject
        val item = root?.get("data")?.jsonArray?.firstOrNull()?.jsonObject
            ?: return ImageEditResult.Failure(errorFor(200, response), response.take(DETAIL))
        item["b64_json"]?.jsonPrimitive?.content?.takeIf { it.isNotEmpty() && it != "null" }?.let {
            return ImageEditResult.Success(Base64.getMimeDecoder().decode(it))
        }
        val url = item["url"]?.jsonPrimitive?.content
            ?: return ImageEditResult.Failure(ImageEditError.SERVER, "no image in the answer")
        val download = URL(url).openConnection() as HttpURLConnection
        return try {
            download.connectTimeout = CONNECT_TIMEOUT_MILLIS
            download.readTimeout = READ_TIMEOUT_MILLIS
            ImageEditResult.Success(download.inputStream.use { it.readBytes() })
        } finally {
            download.disconnect()
        }
    }

    private companion object {
        const val ENDPOINT = "https://api.gapgpt.ir/v1/images/edits"
        const val MODEL = "gpt-image-2"
        const val SIZE = "1024x1024"
        const val QUALITY = "medium"
        const val CONNECT_TIMEOUT_MILLIS = 30_000
        const val READ_TIMEOUT_MILLIS = 300_000
        const val DETAIL = 200
    }
}

/** What a refused request means for the user. */
internal fun errorFor(code: Int, body: String): ImageEditError = when {
    body.contains("quota", ignoreCase = true) || code == 402 || code == 429 -> ImageEditError.QUOTA
    code == 401 || code == 403 -> ImageEditError.KEY
    else -> ImageEditError.SERVER
}
