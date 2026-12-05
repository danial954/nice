package app.nice

import android.app.UiModeManager
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.nice.core.common.model.ThemeMode
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.ui.NiceApp
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    private val viewModel: MainViewModel by viewModels()

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLocale.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            val uiState by viewModel.uiState.collectAsStateWithLifecycle()
            val ready = uiState as? MainUiState.Ready ?: return@setContent // Window background shows meanwhile.
            val darkTheme = when (ready.themeMode) {
                ThemeMode.SYSTEM -> isSystemInDarkTheme()
                ThemeMode.DARK -> true
                ThemeMode.LIGHT -> false
            }

            DisposableEffect(darkTheme) {
                val style = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { darkTheme }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
                onDispose {}
            }
            LaunchedEffect(ready.themeMode) { applyApplicationNightMode(ready.themeMode) }

            NiceTheme(darkTheme = darkTheme) {
                NiceApp(
                    appVersion = BuildConfig.VERSION_NAME,
                    showDesignGallery = BuildConfig.DEBUG,
                    showEngineDebug = BuildConfig.DEBUG,
                )
            }
        }
    }

    /**
     * On Android 12+ the app-level night mode is persisted by the system, so the window
     * background and system splash already match the user's theme on the next cold start.
     *
     * The manifest declares `configChanges="uiMode"`: applying the night mode updates the
     * configuration in place instead of recreating the activity. Recreation caused a visible
     * flicker (new theme -> old theme for one frame -> new theme) when switching themes.
     */
    private fun applyApplicationNightMode(mode: ThemeMode) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val uiModeManager = getSystemService(UiModeManager::class.java) ?: return
        val target = when (mode) {
            ThemeMode.SYSTEM -> UiModeManager.MODE_NIGHT_AUTO
            ThemeMode.DARK -> UiModeManager.MODE_NIGHT_YES
            ThemeMode.LIGHT -> UiModeManager.MODE_NIGHT_NO
        }
        // Guarded per process: applying it can recreate the activity, which re-runs this effect.
        if (lastAppliedNightMode != target) {
            lastAppliedNightMode = target
            uiModeManager.setApplicationNightMode(target)
        }
    }

    private companion object {
        @Volatile
        var lastAppliedNightMode: Int? = null
    }
}
