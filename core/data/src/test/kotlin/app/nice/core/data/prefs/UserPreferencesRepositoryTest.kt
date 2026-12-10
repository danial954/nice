package app.nice.core.data.prefs

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import app.nice.core.common.model.ThemeMode
import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class UserPreferencesRepositoryTest {

    private fun repository(scope: TestScope): UserPreferencesRepository {
        val dir: File = Files.createTempDirectory("prefs").toFile()
        val store = PreferenceDataStoreFactory.create(
            scope = scope.backgroundScope,
            produceFile = { File(dir, "test.preferences_pb") },
        )
        return DataStoreUserPreferencesRepository(store)
    }

    @Test
    fun defaultThemeIsDark() = runTest(UnconfinedTestDispatcher()) {
        assertEquals(ThemeMode.DARK, repository(this).themeMode.first())
    }

    @Test
    fun themeChoiceIsPersistedAndCleared() = runTest(UnconfinedTestDispatcher()) {
        val repo = repository(this)
        repo.setThemeMode(ThemeMode.LIGHT)
        assertEquals(ThemeMode.LIGHT, repo.themeMode.first())
        repo.clear()
        assertEquals(ThemeMode.DARK, repo.themeMode.first())
    }

    @Test
    fun apiKeyIsStoredWithoutWhitespace() = runTest(UnconfinedTestDispatcher()) {
        val repo = repository(this)
        assertEquals("", repo.aiApiKey.first())
        repo.setAiApiKey(" sk-abc\n123 ")
        assertEquals("sk-abc123", repo.aiApiKey.first())
        repo.setAiApiKey("")
        assertEquals("", repo.aiApiKey.first())
    }

    @Test
    fun unknownStoredValueFallsBackToDefault() {
        assertEquals(ThemeMode.DARK, "PURPLE".toThemeMode())
        assertEquals(ThemeMode.SYSTEM, "SYSTEM".toThemeMode())
    }
}
