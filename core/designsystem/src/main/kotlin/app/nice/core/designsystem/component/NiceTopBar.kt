package app.nice.core.designsystem.component

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.clickable
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/**
 * The Latin "Nice" wordmark with its Persian tagline underneath. The wordmark is always
 * laid out left-to-right, even in RTL screens.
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
            color = NiceTheme.colors.textPrimary,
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

/** Home-style top bar: wordmark + tagline at the start, actions at the end. Handles insets. */
@Composable
fun NiceBrandTopBar(
    modifier: Modifier = Modifier,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val spacing = NiceTheme.spacing
    Row(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .heightIn(min = spacing.topBarHeight)
            .padding(start = spacing.screenPadding, end = spacing.s),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        NiceWordmark(Modifier.weight(1f))
        actions()
    }
}

/** Inner-screen top bar: back button + title. The back arrow mirrors in RTL. */
@Composable
fun NiceTopBar(
    title: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val spacing = NiceTheme.spacing
    Row(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .heightIn(min = spacing.topBarHeight)
            .padding(horizontal = spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Start,
    ) {
        NiceIconButton(
            icon = R.drawable.ic_nice_back,
            contentDescription = stringResource(R.string.ds_cd_back),
            onClick = onBack,
        )
        Spacer(Modifier.width(spacing.xs))
        Text(
            text = title,
            style = NiceTheme.typography.title,
            color = NiceTheme.colors.textPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier
                .weight(1f)
                .semantics { heading() },
        )
        actions()
    }
}

@NicePreviews
@Composable
private fun NiceTopBarPreview() {
    NicePreviewSurface {
        Column {
            NiceBrandTopBar {
                NiceIconButton(R.drawable.ic_nice_tune, stringResource(R.string.ds_cd_info), {})
            }
            NiceTopBar(title = stringResource(R.string.ds_preview_card_title), onBack = {})
        }
    }
}
