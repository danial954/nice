package app.nice.core.designsystem.component

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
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
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/**
 * Calm, always-legible notice (e.g. "this is a simulation"). Never alarming, never hidden.
 */
@Composable
fun DisclaimerBanner(
    text: String,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int = R.drawable.ic_nice_info,
) {
    val spacing = NiceTheme.spacing
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(NiceTheme.shapes.small)
            .background(NiceTheme.colors.surfaceElevated)
            .padding(horizontal = spacing.m, vertical = spacing.s + spacing.xs),
        horizontalArrangement = Arrangement.spacedBy(spacing.s + spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            painter = painterResource(icon),
            contentDescription = null,
            tint = NiceTheme.colors.textSecondary,
            modifier = Modifier.size(spacing.iconSizeSmall),
        )
        Text(text, style = NiceTheme.typography.caption, color = NiceTheme.colors.textSecondary)
    }
}

@NicePreviews
@Composable
private fun DisclaimerBannerPreview() {
    NicePreviewSurface {
        DisclaimerBanner(stringResource(R.string.ds_preview_disclaimer))
    }
}
