package app.nice.core.designsystem.component

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/**
 * Calm, centred empty / "coming soon" state: an outline icon in a soft round badge,
 * a title and one sentence.
 */
@Composable
fun NiceEmptyState(
    @DrawableRes icon: Int,
    title: String,
    body: String,
    modifier: Modifier = Modifier,
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val shape = NiceTheme.shapes.pill
    Column(
        modifier = modifier.padding(horizontal = spacing.xl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(spacing.s),
    ) {
        Box(
            modifier = Modifier
                .size(spacing.emptyStateBadge)
                .clip(shape)
                .background(colors.surfaceElevated)
                .border(spacing.hairline, colors.outline, shape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                painter = painterResource(icon),
                contentDescription = null,
                tint = colors.primary,
                modifier = Modifier.size(spacing.iconSizeLarge),
            )
        }
        Text(
            text = title,
            style = NiceTheme.typography.title,
            color = colors.textPrimary,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = spacing.s),
        )
        Text(
            text = body,
            style = NiceTheme.typography.body,
            color = colors.textSecondary,
            textAlign = TextAlign.Center,
        )
    }
}

@NicePreviews
@Composable
private fun NiceEmptyStatePreview() {
    NicePreviewSurface {
        NiceEmptyState(
            icon = R.drawable.ic_nice_clinic,
            title = stringResource(R.string.ds_preview_empty_title),
            body = stringResource(R.string.ds_preview_empty_body),
        )
    }
}
