package app.nice.core.designsystem.theme

import androidx.compose.material3.Typography
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.nice.core.designsystem.R

/** Persian UI typeface (SIL OFL 1.1), bundled. */
val Vazirmatn = FontFamily(
    Font(R.font.vazirmatn_light, FontWeight.Light),
    Font(R.font.vazirmatn_regular, FontWeight.Normal),
    Font(R.font.vazirmatn_medium, FontWeight.Medium),
    Font(R.font.vazirmatn_bold, FontWeight.Bold),
)

/** Latin wordmark and technical read-outs (SIL OFL 1.1), bundled and subset to Latin. */
val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
)

/**
 * Type scale (size / line-height, sp): Display 32/40, Title 22/28, Body 16/24,
 * Label 14/20, Caption 12/16. Read-outs use Inter with tabular figures.
 */
@Immutable
data class NiceTypography(
    val display: TextStyle,
    val title: TextStyle,
    /** Title in bold, for hero headlines (e.g. the procedure card on Home). */
    val titleStrong: TextStyle,
    val body: TextStyle,
    val bodyStrong: TextStyle,
    val label: TextStyle,
    val caption: TextStyle,
    val button: TextStyle,
    val readout: TextStyle,
    val readoutLarge: TextStyle,
    val wordmark: TextStyle,
)

private val BaseStyle = TextStyle(
    fontFamily = Vazirmatn,
    platformStyle = PlatformTextStyle(includeFontPadding = false),
    lineHeightStyle = LineHeightStyle(
        alignment = LineHeightStyle.Alignment.Center,
        trim = LineHeightStyle.Trim.None,
    ),
)

/** Read-outs (angles, mm, versions) are Latin and always laid out left-to-right, even in RTL. */
private val ReadoutStyle = BaseStyle.copy(
    fontFamily = Inter,
    fontFeatureSettings = "tnum",
    textDirection = TextDirection.Ltr,
)

val DefaultNiceTypography = NiceTypography(
    display = BaseStyle.copy(fontSize = 32.sp, lineHeight = 40.sp, fontWeight = FontWeight.Medium),
    title = BaseStyle.copy(fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Medium),
    titleStrong = BaseStyle.copy(fontSize = 22.sp, lineHeight = 32.sp, fontWeight = FontWeight.Bold),
    body = BaseStyle.copy(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Normal),
    bodyStrong = BaseStyle.copy(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Medium),
    label = BaseStyle.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    caption = BaseStyle.copy(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal),
    button = BaseStyle.copy(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Medium),
    readout = ReadoutStyle.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    readoutLarge = ReadoutStyle.copy(fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Medium),
    wordmark = ReadoutStyle.copy(
        fontSize = 30.sp,
        lineHeight = 36.sp,
        fontWeight = FontWeight.Normal,
        letterSpacing = (-0.01).em,
        fontFeatureSettings = "ss01, cv11",
    ),
)

val LocalNiceTypography = staticCompositionLocalOf { DefaultNiceTypography }

internal fun NiceTypography.toMaterialTypography(): Typography = Typography(
    displayLarge = display,
    displayMedium = display,
    displaySmall = display,
    headlineLarge = display,
    headlineMedium = title,
    headlineSmall = title,
    titleLarge = title,
    titleMedium = bodyStrong,
    titleSmall = label,
    bodyLarge = body,
    bodyMedium = body,
    bodySmall = caption,
    labelLarge = button,
    labelMedium = label,
    labelSmall = caption,
)
