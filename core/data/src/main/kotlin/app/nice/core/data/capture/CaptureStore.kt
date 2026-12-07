package app.nice.core.data.capture

import java.io.File
import java.util.UUID
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** One still of a capture set. Views and sources are the names of the capture enums. */
@Serializable
data class ShotRecord(
    /** `CaptureView` name, e.g. FRONT, PROFILE_RIGHT. */
    val view: String,
    /** File name inside the set's directory. */
    val file: String,
    val source: ShotSource,
    val yaw: Float? = null,
    val pitch: Float? = null,
    val roll: Float? = null,
    val distanceMm: Float? = null,
    val sharpness: Float? = null,
    /** False when no face could be detected in the still (full profiles). */
    val poseVerified: Boolean = true,
    /** Accepted below the sharpness limit after the maximum number of attempts. */
    val lowQuality: Boolean = false,
)

@Serializable
enum class ShotSource { CAMERA, GALLERY }

/** A capture session's stills (phase B); the photo studio (phase C) opens the latest one. */
@Serializable
data class CaptureSetRecord(
    val id: String,
    val createdAtMillis: Long,
    /** `CaptureMode` name (HELPER / ALONE), or GALLERY for a set made only from imports. */
    val mode: String,
    val shots: List<ShotRecord>,
) {
    fun shot(view: String): ShotRecord? = shots.firstOrNull { it.view == view }
}

/**
 * Stores capture sets in app-private storage only (`files/captures/<id>/`): JPEG stills plus
 * `set.json`. Nothing is written to the shared gallery, and the app's backup rules exclude it.
 * A directory without `set.json` is an unfinished session and is removed by [deleteUnfinished].
 */
class CaptureStore(private val root: File) {
    private val json = Json { ignoreUnknownKeys = true; prettyPrint = true }

    /** A new, empty set directory. */
    fun newSet(): String {
        val id = "${System.currentTimeMillis()}-${UUID.randomUUID().toString().take(SHORT_ID)}"
        dir(id).mkdirs()
        return id
    }

    fun dir(setId: String): File = File(root, setId)

    /** A fresh file name for a still in [setId]. */
    fun newShotFile(setId: String): File = File(dir(setId).apply { mkdirs() }, "shot_${UUID.randomUUID().toString().take(SHORT_ID)}.jpg")

    fun file(setId: String, shot: ShotRecord): File = File(dir(setId), shot.file)

    /**
     * Writes [record] (atomically: temp file + rename). With [prune], stills in the directory that
     * the record does not list are deleted.
     */
    fun save(record: CaptureSetRecord, prune: Boolean = true) {
        val d = dir(record.id).apply { mkdirs() }
        val tmp = File(d, "$SET_FILE.tmp")
        tmp.writeText(json.encodeToString(CaptureSetRecord.serializer(), record))
        val target = File(d, SET_FILE)
        if (!tmp.renameTo(target)) {
            target.delete()
            check(tmp.renameTo(target)) { "Could not write ${target.path}" }
        }
        if (!prune) return
        val keep = record.shots.map { it.file }.toSet() + SET_FILE
        d.listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
    }

    fun load(setId: String): CaptureSetRecord? = File(dir(setId), SET_FILE).takeIf { it.exists() }?.let { f ->
        runCatching { json.decodeFromString(CaptureSetRecord.serializer(), f.readText()) }.getOrNull()
    }

    /** The most recent saved set, or null. */
    fun latest(): CaptureSetRecord? = root.listFiles()
        ?.mapNotNull { if (it.isDirectory) load(it.name) else null }
        ?.maxByOrNull { it.createdAtMillis }

    /** Removes directories without `set.json` (interrupted sessions), except [keep]. */
    fun deleteUnfinished(keep: String? = null) {
        root.listFiles()?.filter { it.isDirectory && it.name != keep && !File(it, SET_FILE).exists() }?.forEach { it.deleteRecursively() }
    }

    fun delete(setId: String) {
        dir(setId).deleteRecursively()
    }

    private companion object {
        const val SET_FILE = "set.json"
        const val SHORT_ID = 8
    }
}
