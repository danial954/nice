package app.nice.core.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/**
 * Section title used to group content on a screen. [emphasized] headers (e.g. "My looks" on
 * Home) use stronger, primary text; plain ones are quiet group labels.
 */
@Composable
fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    emphasized: Boolean = false,
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = if (emphasized) NiceTheme.typography.bodyStrong else NiceTheme.typography.label,
            color = if (emphasized) NiceTheme.colors.textPrimary else NiceTheme.colors.textSecondary,
            modifier = Modifier.semantics { heading() },
        )
    }
}

/** Small outlined pill for statuses such as "coming soon" or "licensed". */
@Composable
fun StatusPill(
    text: String,
    modifier: Modifier = Modifier,
    highlighted: Boolean = false,
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val shape = NiceTheme.shapes.pill
    Text(
        text = text,
        style = NiceTheme.typography.caption,
        color = if (highlighted) colors.onPrimary else colors.textSecondary,
        modifier = modifier
            .clip(shape)
            .background(if (highlighted) colors.primary else colors.surfaceElevated)
            .border(spacing.hairline, if (highlighted) colors.primary else colors.outline, shape)
            .padding(horizontal = spacing.s + spacing.xs, vertical = spacing.xs),
    )
}

@NicePreviews
@Composable
private fun SectionHeaderPreview() {
    NicePreviewSurface {
        Column(verticalArrangement = Arrangement.spacedBy(NiceTheme.spacing.s)) {
            SectionHeader(stringResource(R.string.ds_preview_section))
            Row(horizontalArrangement = Arrangement.spacedBy(NiceTheme.spacing.s)) {
                StatusPill(stringResource(R.string.ds_preview_chip))
                StatusPill(stringResource(R.string.ds_preview_chip), highlighted = true)
            }
        }
    }
}
