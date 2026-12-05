package app.nice.feature.home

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
class HomeScreenScreenshotTest {
    @Test
    fun home() = captureNiceScreen("home") {
        HomeScreen(onOpenClinics = {}, onOpenStudio = {})
    }
}
