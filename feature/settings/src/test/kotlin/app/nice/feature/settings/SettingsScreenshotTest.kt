package app.nice.feature.settings

import app.nice.feature.settings.gallery.DesignGalleryScreen
import app.nice.core.testing.NiceScreenshot
import app.nice.core.testing.captureNiceScreen
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL)
class SettingsScreenshotTest {
    @Test
    fun settings() = captureNiceScreen("settings") {
        SettingsScreen(
            uiState = SettingsUiState(),
            appVersion = "0.1.0-debug",
            showDesignGallery = true,
            onThemeModeSelected = {},
            onOpenDesignGallery = {},
        )
    }

    @Test
    fun designGallery() = captureNiceScreen("design_gallery") {
        DesignGalleryScreen(onBack = {})
    }
}
