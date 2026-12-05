package app.nice.core.designsystem.preview

import android.content.res.Configuration
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import app.nice.core.designsystem.theme.NiceTheme

/**
 * Every component is previewed in dark and light, RTL (Persian) and LTR (English).
 */
@Preview(name = "Dark · RTL", group = "dark", locale = "fa", uiMode = Configuration.UI_MODE_NIGHT_YES)
@Preview(name = "Light · RTL", group = "light", locale = "fa", uiMode = Configuration.UI_MODE_NIGHT_NO)
@Preview(name = "Dark · LTR", group = "dark", locale = "en", uiMode = Configuration.UI_MODE_NIGHT_YES)
@Preview(name = "Light · LTR", group = "light", locale = "en", uiMode = Configuration.UI_MODE_NIGHT_NO)
annotation class NicePreviews

/** Wraps preview content in the theme that matches the preview's ui mode, on the app background. */
@Composable
fun NicePreviewSurface(content: @Composable () -> Unit) {
    NiceTheme(darkTheme = isSystemInDarkTheme()) {
        Box(
            Modifier
                .background(NiceTheme.colors.background)
                .padding(NiceTheme.spacing.screenPadding),
        ) {
            content()
        }
    }
}
