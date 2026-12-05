package app.nice.ui

import android.app.Application
import androidx.annotation.DrawableRes
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.Image
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import app.nice.R
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.testing.NiceScreenshot
import app.nice.core.testing.captureNiceScreen
import app.nice.core.testing.disableSystemAnimations
import app.nice.feature.clinics.navigation.ClinicsDestination
import app.nice.feature.info.navigation.MoreDestination
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The whole app shell (NavHost + bottom bar) and the launcher icon. A plain Application is
 * used so the test does not need the Hilt graph; the screens shown here have no ViewModel.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL, application = Application::class)
class AppShellScreenshotTest {

    @Test
    fun appHome() = captureNiceScreen("app_home") {
        NiceApp(appVersion = VERSION, showDesignGallery = false)
    }

    @Test
    fun launcherIcon() = captureNiceScreen("launcher_icon", themes = listOf(true)) {
        Row(Modifier.padding(24.dp), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            // Circle and rounded-square masks, as launchers crop the 108dp adaptive layers.
            IconPreview(CircleShape, colorResource(R.color.ic_launcher_background), R.drawable.ic_launcher_foreground, null)
            IconPreview(RoundedCornerShape(22.dp), colorResource(R.color.ic_launcher_background), R.drawable.ic_launcher_foreground, null)
            // Android 13+ themed icon (monochrome layer tinted by the system).
            IconPreview(CircleShape, Color(0xFFDCE3F5), R.drawable.ic_launcher_monochrome, Color(0xFF243048))
        }
    }

    private companion object {
        const val VERSION = "0.1.0-debug"
    }
}

@Composable
private fun IconPreview(shape: Shape, background: Color, @DrawableRes foreground: Int, tint: Color?) {
    // The visible part of an adaptive icon is the inner 72 of 108 dp; shown here at 4/3:
    // a 144dp layer, centred and cropped by a 96dp mask, as a launcher does.
    Box(
        Modifier
            .size(96.dp)
            .clip(shape)
            .background(background),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painter = painterResource(foreground),
            contentDescription = null,
            colorFilter = tint?.let { ColorFilter.tint(it) },
            modifier = Modifier.requiredSize(144.dp),
        )
    }
}

/** Tabs reached through navigation, to check the bottom bar's selected state in the shell. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL, application = Application::class)
class AppTabsScreenshotTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun clinicsTab() = captureTab(ClinicsDestination, "app_clinics_dark")

    @Test
    fun moreTab() = captureTab(MoreDestination, "app_more_dark")

    private fun captureTab(route: Any, name: String) {
        disableSystemAnimations()
        lateinit var nav: NavHostController
        compose.setContent {
            nav = rememberNavController()
            NiceTheme(darkTheme = true) {
                NiceApp(appVersion = "0.1.0-debug", showDesignGallery = false, navController = nav)
            }
        }
        compose.runOnUiThread { nav.navigate(route) }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("${NiceScreenshot.OUTPUT_DIR}/$name.png")
    }
}
