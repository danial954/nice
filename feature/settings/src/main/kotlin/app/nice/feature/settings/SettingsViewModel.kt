package app.nice.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.nice.core.common.model.ThemeMode
import app.nice.core.data.prefs.UserPreferencesRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class SettingsUiState(
    val themeMode: ThemeMode = ThemeMode.Default,
    /** A key for the image service is stored. The key itself is never shown again. */
    val hasApiKey: Boolean = false,
)

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val preferences: UserPreferencesRepository,
) : ViewModel() {

    val uiState: StateFlow<SettingsUiState> = combine(preferences.themeMode, preferences.aiApiKey) { theme, key ->
        SettingsUiState(themeMode = theme, hasApiKey = key.isNotEmpty())
    }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS), SettingsUiState())

    fun onThemeModeSelected(mode: ThemeMode) {
        viewModelScope.launch { preferences.setThemeMode(mode) }
    }

    /** Stores the pasted key; an empty one removes it. */
    fun onSaveApiKey(key: String) {
        viewModelScope.launch { preferences.setAiApiKey(key) }
    }

    private companion object {
        const val STOP_TIMEOUT_MILLIS = 5_000L
    }
}

/** Order of the theme options in the segmented control. */
internal val ThemeOptions = listOf(ThemeMode.SYSTEM, ThemeMode.DARK, ThemeMode.LIGHT)
