package app.nice.core.data.prefs

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import app.nice.core.common.model.ThemeMode
import java.io.IOException
import javax.inject.Inject
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

/** User settings that survive restarts. Stored locally only. */
interface UserPreferencesRepository {
    val themeMode: Flow<ThemeMode>
    suspend fun setThemeMode(mode: ThemeMode)

    /** The user's key for the image service; empty when none was entered. */
    val aiApiKey: Flow<String>
    suspend fun setAiApiKey(key: String)

    /** Whether the user agreed that the mid-face crop is sent to the image service. */
    val aiConsent: Flow<Boolean>
    suspend fun setAiConsent(accepted: Boolean)

    /** Removes every stored setting (part of "delete all data"). */
    suspend fun clear()
}

internal class DataStoreUserPreferencesRepository @Inject constructor(
    private val dataStore: DataStore<Preferences>,
) : UserPreferencesRepository {

    override val themeMode: Flow<ThemeMode> = dataStore.data
        .catch { e -> if (e is IOException) emit(emptyPreferences()) else throw e }
        .map { prefs -> prefs[Keys.THEME_MODE].toThemeMode() }
        .distinctUntilChanged()

    override suspend fun setThemeMode(mode: ThemeMode) {
        dataStore.edit { it[Keys.THEME_MODE] = mode.name }
    }

    override val aiApiKey: Flow<String> = dataStore.data
        .catch { e -> if (e is IOException) emit(emptyPreferences()) else throw e }
        .map { prefs -> prefs[Keys.AI_API_KEY].orEmpty() }
        .distinctUntilChanged()

    override suspend fun setAiApiKey(key: String) {
        // Keys are pasted: spaces and line breaks around or inside them are never meant.
        val clean = key.filterNot { it.isWhitespace() }
        dataStore.edit { if (clean.isEmpty()) it.remove(Keys.AI_API_KEY) else it[Keys.AI_API_KEY] = clean }
    }

    override val aiConsent: Flow<Boolean> = dataStore.data
        .catch { e -> if (e is IOException) emit(emptyPreferences()) else throw e }
        .map { prefs -> prefs[Keys.AI_CONSENT] == true }
        .distinctUntilChanged()

    override suspend fun setAiConsent(accepted: Boolean) {
        dataStore.edit { it[Keys.AI_CONSENT] = accepted }
    }

    override suspend fun clear() {
        dataStore.edit { it.clear() }
    }

    private object Keys {
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val AI_API_KEY = stringPreferencesKey("ai_api_key")
        val AI_CONSENT = booleanPreferencesKey("ai_consent")
    }
}

internal fun String?.toThemeMode(): ThemeMode =
    ThemeMode.entries.firstOrNull { it.name == this } ?: ThemeMode.Default
