package app.nice.core.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/** Surface container with the 20dp card radius and a hairline outline. */
@Composable
fun NiceCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    elevated: Boolean = false,
    contentPadding: PaddingValues = PaddingValues(NiceTheme.spacing.m),
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = NiceTheme.colors
    val shape = NiceTheme.shapes.card
    val clickModifier = if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier
    Column(
        modifier = modifier
            .clip(shape)
            .background(if (elevated) colors.surfaceElevated else colors.surface)
            .border(NiceTheme.spacing.hairline, colors.outline, shape)
            .then(clickModifier)
            .padding(contentPadding),
        verticalArrangement = Arrangement.spacedBy(NiceTheme.spacing.s),
        content = content,
    )
}

@NicePreviews
@Composable
private fun NiceCardPreview() {
    NicePreviewSurface {
        NiceCard(Modifier.fillMaxWidth(), onClick = {}) {
            Text(stringResource(R.string.ds_preview_card_title), style = NiceTheme.typography.title)
            Text(
                stringResource(R.string.ds_preview_card_body),
                style = NiceTheme.typography.body,
                color = NiceTheme.colors.textSecondary,
            )
        }
    }
}
