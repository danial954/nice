package app.nice.core.designsystem.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * The single colour-token set of Nice. Components read colours only from here
 * (via [NiceTheme.colors]); no component uses a raw hex value.
 *
 * Accent tokens ([primary], [measure], [success], [warning], [error]) are for fills, lines and
 * icons. Body text always uses [textPrimary] / [textSecondary] so it meets WCAG AA (4.5:1).
 */
@Immutable
data class NiceColors(
    val background: Color,
    val surface: Color,
    val surfaceElevated: Color,
    val primary: Color,
    val onPrimary: Color,
    val measure: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val outline: Color,
    val success: Color,
    val warning: Color,
    val error: Color,
    val scrim: Color,
    /** Soft rose light sweep drawn behind content (primary at low alpha). Never behind text alone. */
    val glow: Color,
    val isDark: Boolean,
)

/** Dark theme — the default, hero experience. Values exactly as in the product spec. */
val DarkNiceColors = NiceColors(
    background = Color(0xFF0E0F12),
    surface = Color(0xFF17191E),
    surfaceElevated = Color(0xFF1F2228),
    primary = Color(0xFFF2B8A2),
    onPrimary = Color(0xFF1A1110),
    measure = Color(0xFF7FD1C7),
    textPrimary = Color(0xFFF5F5F7),
    textSecondary = Color(0xFFA1A4AB),
    outline = Color(0xFF2C2F36),
    success = Color(0xFF6FCF97),
    warning = Color(0xFFF2C94C),
    error = Color(0xFFEB5757),
    scrim = Color(0x99000000),
    glow = Color(0x2EF2B8A2),
    isDark = true,
)

/**
 * Light theme. Three deliberate deviations from the spec table, for WCAG AA (see PROGRESS.md):
 * - onPrimary #1A1110 instead of #FFFFFF: white on #C9785F is only 3.3:1, dark text is 5.6:1.
 * - success #2B9558 instead of #2F9E5F and warning #A67B0C instead of #B98A0E: the spec values
 *   fall below the 3:1 non-text contrast minimum on the light surfaces.
 */
val LightNiceColors = NiceColors(
    background = Color(0xFFFAF8F6),
    surface = Color(0xFFFFFFFF),
    surfaceElevated = Color(0xFFF2EEEA),
    primary = Color(0xFFC9785F),
    onPrimary = Color(0xFF1A1110),
    measure = Color(0xFF2E8F84),
    textPrimary = Color(0xFF16171A),
    textSecondary = Color(0xFF5D6068),
    outline = Color(0xFFE2DDD8),
    success = Color(0xFF2B9558),
    warning = Color(0xFFA67B0C),
    error = Color(0xFFC93C3C),
    scrim = Color(0x66000000),
    glow = Color(0x24C9785F),
    isDark = false,
)

val LocalNiceColors = staticCompositionLocalOf { DarkNiceColors }

/** Maps Nice tokens onto Material 3 so any Material component we use is already on-brand. */
internal fun NiceColors.toMaterialColorScheme(): ColorScheme {
    val base = if (isDark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = primary,
        onPrimary = onPrimary,
        primaryContainer = surfaceElevated,
        onPrimaryContainer = textPrimary,
        secondary = measure,
        onSecondary = background,
        tertiary = measure,
        background = background,
        onBackground = textPrimary,
        surface = surface,
        onSurface = textPrimary,
        surfaceVariant = surfaceElevated,
        onSurfaceVariant = textSecondary,
        surfaceTint = Color.Transparent,
        inverseSurface = textPrimary,
        inverseOnSurface = background,
        error = error,
        onError = onPrimary,
        outline = outline,
        outlineVariant = outline,
        scrim = scrim,
        surfaceBright = surfaceElevated,
        surfaceDim = background,
        surfaceContainerLowest = background,
        surfaceContainerLow = surface,
        surfaceContainer = surface,
        surfaceContainerHigh = surfaceElevated,
        surfaceContainerHighest = surfaceElevated,
    )
}
