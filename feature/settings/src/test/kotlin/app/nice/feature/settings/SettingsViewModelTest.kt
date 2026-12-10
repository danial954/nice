package app.nice.feature.settings

import app.nice.core.common.model.ThemeMode
import app.nice.core.data.prefs.UserPreferencesRepository
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsViewModelTest {

    private val dispatcher = UnconfinedTestDispatcher()

    @BeforeTest
    fun setUp() = Dispatchers.setMain(dispatcher)

    @AfterTest
    fun tearDown() = Dispatchers.resetMain()

    @Test
    fun selectingAThemePersistsIt() = runTest(dispatcher) {
        val repo = FakePreferences()
        val viewModel = SettingsViewModel(repo)
        backgroundScope.launch { viewModel.uiState.collect {} }

        assertEquals(ThemeMode.DARK, viewModel.uiState.value.themeMode)
        viewModel.onThemeModeSelected(ThemeMode.LIGHT)
        assertEquals(ThemeMode.LIGHT, repo.themeMode.first())
        assertEquals(ThemeMode.LIGHT, viewModel.uiState.value.themeMode)
    }

    @Test
    fun savingAnApiKeyShowsThatOneIsStored() = runTest(dispatcher) {
        val repo = FakePreferences()
        val viewModel = SettingsViewModel(repo)
        backgroundScope.launch { viewModel.uiState.collect {} }

        assertEquals(false, viewModel.uiState.value.hasApiKey)
        viewModel.onSaveApiKey("sk-test")
        assertEquals(true, viewModel.uiState.value.hasApiKey)
        viewModel.onSaveApiKey("")
        assertEquals(false, viewModel.uiState.value.hasApiKey)
    }

    @Test
    fun themeOptionsCoverEveryMode() {
        assertEquals(ThemeMode.entries.toSet(), ThemeOptions.toSet())
    }

    private class FakePreferences : UserPreferencesRepository {
        override val themeMode = MutableStateFlow(ThemeMode.Default)
        override suspend fun setThemeMode(mode: ThemeMode) {
            themeMode.value = mode
        }
        override val aiApiKey = MutableStateFlow("")
        override suspend fun setAiApiKey(key: String) {
            aiApiKey.value = key
        }
        override val aiConsent = MutableStateFlow(false)
        override suspend fun setAiConsent(accepted: Boolean) {
            aiConsent.value = accepted
        }
        override suspend fun clear() {
            themeMode.value = ThemeMode.Default
        }
    }
}
