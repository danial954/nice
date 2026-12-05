package app.nice.core.testing

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import android.provider.Settings
import app.nice.core.designsystem.theme.NiceTheme
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.RoborazziOptions
import com.github.takahirom.roborazzi.captureRoboImage
import org.robolectric.RuntimeEnvironment

/**
 * Shared settings for every screenshot test. Use on the test class:
 *
 * ```
 * @RunWith(RobolectricTestRunner::class)
 * @GraphicsMode(GraphicsMode.Mode.NATIVE)
 * @Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL)
 * ```
 */
object NiceScreenshot {
    /**
     * Android API the screenshots render with. 34 runs on JDK 17 (used by CI);
     * Robolectric needs JDK 21 for 35+. Rendering is the same for our UI.
     */
    const val SDK = 34

    /**
     * Persian (RTL) on a typical 6.3" phone: 411 × 891 dp at 420 dpi (1080 × 2340 px).
     * `ldrtl` is required: Robolectric does not derive the layout direction from the locale.
     */
    const val PHONE_RTL = "fa-ldrtl-w411dp-h891dp-normal-long-notround-port-420dpi"

    /** English (LTR) on the same phone, for mirror checks. */
    const val PHONE_LTR = "en-ldltr-w411dp-h891dp-normal-long-notround-port-420dpi"

    /** Where PNGs are written by `recordRoborazziDebug` (relative to the module). */
    const val OUTPUT_DIR = "build/outputs/roborazzi"
}

/**
 * Renders [content] twice — dark and light theme — and records `<name>_dark.png` and
 * `<name>_light.png`. [content] is drawn on the theme background, full screen.
 *
 * System animations are switched off first, so entrance animations (which honour the
 * "remove animations" setting) show their final state and every capture is deterministic.
 */
@OptIn(ExperimentalRoborazziApi::class)
fun captureNiceScreen(
    name: String,
    themes: List<Boolean> = listOf(true, false),
    content: @Composable () -> Unit,
) {
    disableSystemAnimations()
    themes.forEach { dark ->
        captureRoboImage(
            filePath = "${NiceScreenshot.OUTPUT_DIR}/${name}_${if (dark) "dark" else "light"}.png",
            roborazziOptions = RoborazziOptions(),
        ) {
            NiceTheme(darkTheme = dark) {
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(NiceTheme.colors.background),
                ) {
                    content()
                }
            }
        }
    }
}

/** Same as the user's "remove animations" setting: NiceMotion then snaps every animation. */
fun disableSystemAnimations() {
    Settings.Global.putFloat(
        RuntimeEnvironment.getApplication().contentResolver,
        Settings.Global.ANIMATOR_DURATION_SCALE,
        0f,
    )
}
