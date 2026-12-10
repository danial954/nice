package app.nice.face.engine.still

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import app.nice.face.geometry.library.FieldWarp
import app.nice.face.geometry.library.LibraryComposite
import app.nice.face.geometry.library.LibraryFit
import app.nice.face.geometry.library.LibraryFitter
import app.nice.face.geometry.library.LibraryNose
import app.nice.face.geometry.profile.PixelBox
import java.io.ByteArrayOutputStream
import kotlin.math.cos
import kotlin.math.sin
import org.json.JSONObject

/**
 * A still with one library nose on it.
 *
 * @property preview the whole photo with the nose reshaped (the instant, on-device result).
 * @property box the region of [mask] and [normals].
 * @property mask 1 where the image model may repaint.
 * @property normals the new nose's surface directions as colours (grey elsewhere).
 * @property crop the square of the photo that is sent to the model.
 * @property headTurned a profile still whose head is not fully sideways. The library's side view
 *   is a 90° view, so the model is then only asked to retouch the preview.
 */
class LibraryEdit(
    val preview: Bitmap,
    val box: PixelBox,
    val mask: FloatArray,
    val normals: Bitmap,
    val crop: PixelBox,
    val headTurned: Boolean = false,
)

/** One image-model request: its instructions and PNG files ([normals] only for exact views). */
class AiImages(val prompt: String, val photo: ByteArray, val mask: ByteArray, val normals: ByteArray?)

/**
 * The 3D nose library on stills (blocking: call from a background thread; not thread-safe):
 * reshapes the photo to the chosen nose, prepares the image-model request and puts the model's
 * answer back inside the nose mask.
 */
class NoseLibraryEditor(context: Context) {
    private val assets = context.applicationContext.assets
    private val noses = HashMap<String, LibraryNose>()
    private val maps = HashMap<String, Bitmap>()

    private val prompt: String by lazy { text("prompt.txt") }
    private val retouchPrompt: String by lazy { text("prompt_retouch.txt") }

    private fun text(name: String) = assets.open("$DIR/$name").bufferedReader().use { it.readText() }.trim()

    /** Null when the photo does not have what its view needs (or the view is not supported). */
    fun edit(photo: StudioPhoto, noseId: String): LibraryEdit? {
        val nose = nose(noseId)
        val g = photo.geometry
        val fit = when (g.kind) {
            StudioViewKind.PROFILE -> g.profileTrace?.let { LibraryFitter.profile(it, nose, g.width, g.height) }
            StudioViewKind.FRONT -> g.landmarks?.let { LibraryFitter.front(it, nose, g.width, g.height) }
            StudioViewKind.OBLIQUE -> null
        } ?: return null
        val box = fit.box
        val w = box.width
        val h = box.height
        val pixels = IntArray(w * h)
        photo.bitmap.getPixels(pixels, 0, w, box.left, box.top, w, h)
        val preview = photo.bitmap.copy(Bitmap.Config.ARGB_8888, true)
        preview.setPixels(FieldWarp.warp(pixels, box, fit.field), 0, w, box.left, box.top, w, h)

        val map = normalMap(noseId, fit)
        val matrix = Matrix().apply {
            val m = fit.map
            setValues(floatArrayOf(m.a, m.b, m.c - box.left, m.d, m.e, m.f - box.top, 0f, 0f, 1f))
        }
        val paint = Paint(Paint.FILTER_BITMAP_FLAG)
        val layer = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(layer).drawBitmap(map, matrix, paint)
        val layerPixels = IntArray(w * h).also { layer.getPixels(it, 0, w, 0, 0, w, h) }
        val alpha = FloatArray(w * h) { Color.alpha(layerPixels[it]) / 255f }
        val mask = LibraryComposite.mask(alpha, fit)
        val normalPixels = IntArray(w * h) {
            if (mask[it] > 0.5f && alpha[it] > 0.5f) turn(layerPixels[it] or OPAQUE, fit.roll) else GREY
        }
        val normals = Bitmap.createBitmap(normalPixels, w, h, Bitmap.Config.ARGB_8888)
        layer.recycle()
        val crop = LibraryComposite.cropSquare(mask, box, preview.width, preview.height) ?: return null
        // Face Landmarker finds no face in a full profile: when it does, the head is turned.
        val headTurned = g.kind == StudioViewKind.PROFILE && g.landmarks != null
        return LibraryEdit(preview, box, mask, normals, crop, headTurned)
    }

    /** The direction stored in [color] (red = x, green = y) turned by [roll] radians in the image. */
    private fun turn(color: Int, roll: Float): Int {
        if (roll == 0f) return color
        val x = Color.red(color) / 127.5f - 1f
        val y = Color.green(color) / 127.5f - 1f
        val c = cos(roll)
        val s = sin(roll)
        val r = ((c * x - s * y + 1f) * 127.5f + 0.5f).toInt().coerceIn(0, 255)
        val gr = ((s * x + c * y + 1f) * 127.5f + 0.5f).toInt().coerceIn(0, 255)
        return Color.rgb(r, gr, Color.blue(color))
    }

    /** The photo square, its edit mask (transparent = repaint) and, for exact views, the normal map. */
    fun request(edit: LibraryEdit): AiImages {
        val crop = edit.crop
        val side = crop.width
        val photo = IntArray(side * side)
        edit.preview.getPixels(photo, 0, side, crop.left, crop.top, side, side)
        val mask = cropMask(edit)
        val masked = IntArray(side * side) { if (mask[it] > 0.5f) 0 else photo[it] or OPAQUE }
        val normals = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
        Canvas(normals).apply {
            drawColor(GREY)
            drawBitmap(edit.normals, (edit.box.left - crop.left).toFloat(), (edit.box.top - crop.top).toFloat(), null)
        }
        return AiImages(
            prompt = if (edit.headTurned) retouchPrompt else prompt,
            photo = png(Bitmap.createBitmap(photo, side, side, Bitmap.Config.ARGB_8888)),
            mask = png(Bitmap.createBitmap(masked, side, side, Bitmap.Config.ARGB_8888)),
            normals = if (edit.headTurned) null else png(normals),
        )
    }

    /** The whole photo with the model's [answer] inside the nose mask; null if it is no image. */
    fun compose(edit: LibraryEdit, answer: ByteArray): Bitmap? {
        val decoded = BitmapFactory.decodeByteArray(answer, 0, answer.size) ?: return null
        val crop = edit.crop
        val side = crop.width
        val scaled = Bitmap.createScaledBitmap(decoded, side, side, true)
        val answerPixels = IntArray(side * side).also { scaled.getPixels(it, 0, side, 0, 0, side, side) }
        val base = IntArray(side * side).also { edit.preview.getPixels(it, 0, side, crop.left, crop.top, side, side) }
        val result = edit.preview.copy(Bitmap.Config.ARGB_8888, true)
        result.setPixels(LibraryComposite.compose(base, answerPixels, cropMask(edit), side), 0, side, crop.left, crop.top, side, side)
        return result
    }

    private fun cropMask(edit: LibraryEdit): FloatArray {
        val crop = edit.crop
        val side = crop.width
        val box = edit.box
        return FloatArray(side * side) {
            val x = it % side + crop.left - box.left
            val y = it / side + crop.top - box.top
            if (x in 0 until box.width && y in 0 until box.height) edit.mask[y * box.width + x] else 0f
        }
    }

    private fun png(bitmap: Bitmap): ByteArray {
        val scaled = Bitmap.createScaledBitmap(bitmap, REQUEST_SIZE, REQUEST_SIZE, true)
        return ByteArrayOutputStream().also { scaled.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }

    private fun nose(id: String): LibraryNose = noses.getOrPut(id) {
        val json = JSONObject(assets.open("$DIR/$id.json").bufferedReader().use { it.readText() })
        val outline = json.getJSONArray("outline")
        val t = json.getJSONArray("halfWidthT")
        val hw = json.getJSONArray("halfWidth")
        val front = json.getJSONObject("front")
        val side = json.getJSONObject("side")
        fun JSONObject.float(key: String) = getDouble(key).toFloat()
        LibraryNose(
            id = id,
            outlineZ = FloatArray(outline.length()) { outline.getJSONArray(it).getDouble(0).toFloat() },
            outlineY = FloatArray(outline.length()) { outline.getJSONArray(it).getDouble(1).toFloat() },
            tipIndex = json.getInt("tipIndex"),
            nasionY = json.float("nasionY"),
            subnasaleY = json.float("subnasaleY"),
            halfWidthT = FloatArray(t.length()) { t.getDouble(it).toFloat() },
            halfWidth = FloatArray(hw.length()) { hw.getDouble(it).toFloat() },
            pixelsPerUnit = json.float("pixelsPerUnit"),
            frontOriginX = front.float("originX"),
            frontOriginY = front.float("originY"),
            sideOriginX = side.float("originX"),
            sideOriginY = side.float("originY"),
        )
    }

    /** The front or side normal map; mirrored faces get the x component of the normals inverted. */
    private fun normalMap(id: String, fit: LibraryFit): Bitmap {
        val name = if (fit.side) "${id}_side" else "${id}_front"
        val key = if (fit.mirrored) "$name-mirrored" else name
        return maps.getOrPut(key) {
            val bitmap = assets.open("$DIR/$name.png").use { BitmapFactory.decodeStream(it) }
            if (!fit.mirrored) {
                bitmap
            } else {
                val p = IntArray(bitmap.width * bitmap.height)
                bitmap.getPixels(p, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
                for (i in p.indices) {
                    val c = p[i]
                    if (Color.alpha(c) > 0) p[i] = Color.argb(Color.alpha(c), 255 - Color.red(c), Color.green(c), Color.blue(c))
                }
                Bitmap.createBitmap(p, bitmap.width, bitmap.height, Bitmap.Config.ARGB_8888)
            }
        }
    }

    private companion object {
        const val DIR = "noselib"
        const val REQUEST_SIZE = 1024
        const val OPAQUE = 0xFF shl 24
        const val GREY = 0xFF808080.toInt()
    }
}
