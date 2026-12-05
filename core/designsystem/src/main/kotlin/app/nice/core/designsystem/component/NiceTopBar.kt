package app.nice.core.designsystem.component

import androidx.annotation.DrawableRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/**
 * The Latin "Nice" wordmark in the primary colour, optionally with its Persian tagline
 * underneath. The wordmark is always laid out left-to-right, even in RTL screens.
 */
@Composable
fun NiceWordmark(
    modifier: Modifier = Modifier,
    showTagline: Boolean = true,
) {
    Column(modifier = modifier) {
        Text(
            text = stringResource(R.string.brand_wordmark),
            style = NiceTheme.typography.wordmark,
            color = NiceTheme.colors.primary,
            modifier = Modifier.semantics { heading() },
        )
        if (showTagline) {
            Text(
                text = stringResource(R.string.brand_tagline),
                style = NiceTheme.typography.caption,
                color = NiceTheme.colors.textSecondary,
            )
        }
    }
}

/** 48dp circular icon button. */
@Composable
fun NiceIconButton(
    @DrawableRes icon: Int,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    Box(
        modifier = modifier
            .sizeIn(minWidth = spacing.minTouchTarget, minHeight = spacing.minTouchTarget)
            .clip(CircleShape)
            .clickable(role = Role.Button, onClickLabel = contentDescription, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painter = painterResource(icon),
            contentDescription = contentDescription,
            tint = NiceTheme.colors.textPrimary,
            modifier = Modifier.size(spacing.iconSize),
        )
    }
}

/**
 * Home-style top bar: the wordmark on the left, actions on the right — in both layout
 * directions, as in the design mockup (the Latin wordmark reads left-to-right). Handles insets.
 */
@Composable
fun NiceBrandTopBar(
    modifier: Modifier = Modifier,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val spacing = NiceTheme.spacing
    val contentDirection = LocalLayoutDirection.current
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Row(
            modifier = modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .heightIn(min = spacing.topBarHeight)
                .padding(start = spacing.screenPadding, end = spacing.s),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            NiceWordmark(showTagline = false)
            Spacer(Modifier.weight(1f))
            CompositionLocalProvider(LocalLayoutDirection provides contentDirection) {
                Row(verticalAlignment = Alignment.CenterVertically, content = actions)
            }
        }
    }
}

/**
 * Screen top bar. With [onBack] it shows a back button and a start-aligned title (inner
 * screens); without it the title is centred (top-level tabs). The back arrow mirrors in RTL.
 */
@Composable
fun NiceTopBar(
    title: String,
    onBack: (() -> Unit)?,
    modifier: Modifier = Modifier,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val spacing = NiceTheme.spacing
    val titleText: @Composable (Modifier) -> Unit = { textModifier ->
        Text(
            text = title,
            style = NiceTheme.typography.title,
            color = NiceTheme.colors.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = if (onBack == null) TextAlign.Center else TextAlign.Start,
            modifier = textModifier.semantics { heading() },
        )
    }
    Box(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .heightIn(min = spacing.topBarHeight)
            .padding(horizontal = spacing.xs),
        contentAlignment = Alignment.CenterStart,
    ) {
        if (onBack == null) {
            titleText(
                Modifier
                    .align(Alignment.Center)
                    .padding(horizontal = spacing.minTouchTarget + spacing.s),
            )
            Row(Modifier.align(Alignment.CenterEnd), verticalAlignment = Alignment.CenterVertically, content = actions)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                NiceIconButton(
                    icon = R.drawable.ic_nice_back,
                    contentDescription = stringResource(R.string.ds_cd_back),
                    onClick = onBack,
                )
                Spacer(Modifier.width(spacing.xs))
                titleText(Modifier.weight(1f))
                actions()
            }
        }
    }
}

@NicePreviews
@Composable
private fun NiceTopBarPreview() {
    NicePreviewSurface {
        Column {
            NiceBrandTopBar {
                NiceIconButton(R.drawable.ic_nice_bell, stringResource(R.string.ds_cd_info), {})
            }
            NiceTopBar(title = stringResource(R.string.ds_preview_card_title), onBack = {})
            NiceTopBar(title = stringResource(R.string.ds_preview_nav_settings), onBack = null)
        }
    }
}
