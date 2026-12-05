package app.nice.core.designsystem.theme

import androidx.compose.foundation.LocalIndication
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalConfiguration
import androidx.core.os.ConfigurationCompat
import app.nice.core.common.text.DigitShaper
import app.nice.core.common.text.DigitSystem

/**
 * Which digits each kind of text uses. Persian UI text uses Persian digits; measurement
 * read-outs use Latin digits for a precise, instrument feel. A theme switch, not hard-coded.
 */
@Immutable
data class NiceNumerals(
    val ui: DigitSystem = DigitSystem.PERSIAN,
    val readout: DigitSystem = DigitSystem.LATIN,
)

val LocalNiceNumerals = staticCompositionLocalOf { NiceNumerals() }

/**
 * Root theme of Nice. [darkTheme] defaults to true: dark is the hero experience.
 */
@Composable
fun NiceTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) DarkNiceColors else LightNiceColors
    val typography = DefaultNiceTypography
    val reduced = rememberReducedMotion()
    val motion = remember(reduced) { NiceMotion(reduced = reduced) }
    val configuration = LocalConfiguration.current
    val numerals = remember(configuration) {
        val language = ConfigurationCompat.getLocales(configuration)[0]?.language
        if (language == PERSIAN_LANGUAGE) NiceNumerals() else NiceNumerals(ui = DigitSystem.LATIN)
    }

    CompositionLocalProvider(
        LocalNiceColors provides colors,
        LocalNiceTypography provides typography,
        LocalNiceSpacing provides NiceSpacing(),
        LocalNiceShapes provides NiceShapes(),
        LocalNiceAlpha provides NiceAlpha(),
        LocalNiceMotion provides motion,
        LocalNiceNumerals provides numerals,
    ) {
        MaterialTheme(
            colorScheme = colors.toMaterialColorScheme(),
            typography = typography.toMaterialTypography(),
        ) {
            CompositionLocalProvider(
                LocalContentColor provides colors.textPrimary,
                LocalTextStyle provides typography.body,
                LocalIndication provides ripple(color = colors.textPrimary),
                content = content,
            )
        }
    }
}

private const val PERSIAN_LANGUAGE = "fa"

/** Accessors for the current theme tokens, mirroring `MaterialTheme`. */
object NiceTheme {
    val colors: NiceColors
        @Composable @ReadOnlyComposable get() = LocalNiceColors.current
    val typography: NiceTypography
        @Composable @ReadOnlyComposable get() = LocalNiceTypography.current
    val spacing: NiceSpacing
        @Composable @ReadOnlyComposable get() = LocalNiceSpacing.current
    val shapes: NiceShapes
        @Composable @ReadOnlyComposable get() = LocalNiceShapes.current
    val alpha: NiceAlpha
        @Composable @ReadOnlyComposable get() = LocalNiceAlpha.current
    val motion: NiceMotion
        @Composable @ReadOnlyComposable get() = LocalNiceMotion.current
    val numerals: NiceNumerals
        @Composable @ReadOnlyComposable get() = LocalNiceNumerals.current
}

/** Re-shapes digits in UI text to the theme's UI digit system (Persian in Persian UI). */
@Composable
@ReadOnlyComposable
fun String.withUiDigits(): String = DigitShaper.shape(this, NiceTheme.numerals.ui)

/** Re-shapes digits for technical read-outs (Latin by default). */
@Composable
@ReadOnlyComposable
fun String.withReadoutDigits(): String = DigitShaper.shape(this, NiceTheme.numerals.readout)
