package app.nice.core.designsystem.theme

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** 8dp spacing grid plus the few fixed sizes the spec defines. */
@Immutable
data class NiceSpacing(
    val xxs: Dp = 2.dp,
    val xs: Dp = 4.dp,
    val s: Dp = 8.dp,
    val m: Dp = 16.dp,
    val l: Dp = 24.dp,
    val xl: Dp = 32.dp,
    val xxl: Dp = 48.dp,
    val xxxl: Dp = 64.dp,
    /** Horizontal padding of every screen. */
    val screenPadding: Dp = 20.dp,
    /** Minimum touch target for anything tappable. */
    val minTouchTarget: Dp = 48.dp,
    val buttonHeight: Dp = 56.dp,
    /** Compact pill buttons inside cards; still a full 48dp touch target. */
    val buttonHeightCompact: Dp = 48.dp,
    val bottomBarHeight: Dp = 64.dp,
    val topBarHeight: Dp = 64.dp,
    val iconSize: Dp = 24.dp,
    val iconSizeSmall: Dp = 18.dp,
    val iconSizeLarge: Dp = 28.dp,
    /** Round container behind the icon of an empty state. */
    val emptyStateBadge: Dp = 88.dp,
    val hairline: Dp = 1.dp,
    val sliderTrackHeight: Dp = 4.dp,
    val sliderThumbSize: Dp = 22.dp,
    val sliderDetentSize: Dp = 4.dp,
    val segmentedHeight: Dp = 48.dp,
    val sheetHandleWidth: Dp = 36.dp,
    val sheetHandleHeight: Dp = 4.dp,
    val illustrationHeight: Dp = 148.dp,
    /** Home hero card (procedure + call to action). */
    val heroCardHeight: Dp = 216.dp,
    /** Radius of the soft light sweep behind screen content. */
    val glowRadius: Dp = 420.dp,
    /** Dash and gap of dashed outlines (empty slots). */
    val dashLength: Dp = 6.dp,
    val dashGap: Dp = 5.dp,
    /** Live landmark dot field: every mesh point, and the procedure region's points. */
    val landmarkDot: Dp = 1.25.dp,
    val landmarkDotHighlight: Dp = 2.25.dp,
    /** Tallest the studio's fine-tune panel may grow. */
    val studioPanelMaxHeight: Dp = 280.dp,
    /** The "analysing" scan over a photo: the bright line and the glow that trails it. */
    val scanLineHeight: Dp = 2.dp,
    val scanGlowHeight: Dp = 56.dp,
)

/** Corner radii: 20dp cards, 28dp bottom sheets, full pill for primary buttons. */
@Immutable
data class NiceShapes(
    val card: Shape = RoundedCornerShape(20.dp),
    val sheet: Shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
    val small: Shape = RoundedCornerShape(12.dp),
    /** Thumbnails and tiles inside cards. */
    val medium: Shape = RoundedCornerShape(16.dp),
    val pill: Shape = CircleShape,
)

/** Alpha levels used for state layers, never for text contrast. */
@Immutable
data class NiceAlpha(
    val disabled: Float = 0.38f,
    val pressedScale: Float = 0.97f,
    /** The dense landmark field stays subtle; the procedure region is drawn fully opaque. */
    val landmarkField: Float = 0.45f,
    /** Panels over the live camera: mostly opaque so text stays legible, the face shows through a little. */
    val overlayPanel: Float = 0.88f,
    /** Strongest point of the glow that trails the "analysing" scan line. */
    val scanGlow: Float = 0.35f,
    /** A photo that could not be analysed stays visible, dimmed behind the message. */
    val dimmedPhoto: Float = 0.4f,
)

val LocalNiceSpacing = staticCompositionLocalOf { NiceSpacing() }
val LocalNiceShapes = staticCompositionLocalOf { NiceShapes() }
val LocalNiceAlpha = staticCompositionLocalOf { NiceAlpha() }
