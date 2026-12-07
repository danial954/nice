package app.nice.core.data.capture

import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CaptureStoreTest {
    private val root: File = Files.createTempDirectory("captures").toFile()
    private val store = CaptureStore(root)

    private fun record(id: String, created: Long, vararg shots: ShotRecord) = CaptureSetRecord(id, created, "HELPER", shots.toList())

    @Test
    fun savesAndLoadsTheLatestSet() {
        assertNull(store.latest())
        val a = store.newSet()
        val shotA = store.newShotFile(a).apply { writeText("jpeg") }
        store.save(record(a, 1, ShotRecord("FRONT", shotA.name, ShotSource.CAMERA, yaw = 1f)))
        val b = store.newSet()
        val shotB = store.newShotFile(b).apply { writeText("jpeg") }
        val saved = record(b, 2, ShotRecord("PROFILE_RIGHT", shotB.name, ShotSource.GALLERY, poseVerified = false))
        store.save(saved)
        assertEquals(saved, store.latest())
        assertEquals(1f, store.load(a)?.shot("FRONT")?.yaw)
        assertTrue(store.file(b, saved.shots.first()).exists())
    }

    @Test
    fun saveDeletesStillsTheSetNoLongerLists() {
        val id = store.newSet()
        val kept = store.newShotFile(id).apply { writeText("a") }
        val dropped = store.newShotFile(id).apply { writeText("b") }
        store.save(record(id, 1, ShotRecord("FRONT", kept.name, ShotSource.CAMERA)))
        assertTrue(kept.exists())
        assertFalse(dropped.exists())
    }

    @Test
    fun unfinishedSessionsAreRemoved() {
        val done = store.newSet()
        store.save(record(done, 1))
        val open = store.newSet()
        val current = store.newSet()
        store.deleteUnfinished(keep = current)
        assertTrue(store.dir(done).exists())
        assertFalse(store.dir(open).exists())
        assertTrue(store.dir(current).exists())
    }
}
