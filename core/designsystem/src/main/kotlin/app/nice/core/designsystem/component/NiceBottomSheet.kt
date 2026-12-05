package app.nice.core.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviewSurface
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/** Modal bottom sheet with the 28dp sheet radius, Nice surface colour and a slim handle. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NiceBottomSheet(
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = NiceTheme.colors
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        modifier = modifier,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        shape = NiceTheme.shapes.sheet,
        containerColor = colors.surface,
        contentColor = colors.textPrimary,
        scrimColor = colors.scrim,
        dragHandle = { NiceSheetHandle() },
    ) {
        NiceSheetContent(title = title, content = content)
    }
}

@Composable
private fun NiceSheetHandle() {
    val spacing = NiceTheme.spacing
    Box(
        Modifier
            .padding(vertical = spacing.s)
            .size(width = spacing.sheetHandleWidth, height = spacing.sheetHandleHeight)
            .clip(NiceTheme.shapes.pill)
            .background(NiceTheme.colors.outline),
    )
}

/** The inner layout of a sheet; separate so it can be previewed without a window. */
@Composable
internal fun NiceSheetContent(
    title: String?,
    content: @Composable ColumnScope.() -> Unit,
) {
    val spacing = NiceTheme.spacing
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = spacing.screenPadding)
            .padding(bottom = spacing.l)
            .navigationBarsPadding(),
        verticalArrangement = Arrangement.spacedBy(spacing.m),
    ) {
        if (title != null) {
            Text(title, style = NiceTheme.typography.title, color = NiceTheme.colors.textPrimary)
        }
        content()
    }
}

@NicePreviews
@Composable
private fun NiceSheetContentPreview() {
    NicePreviewSurface {
        Column(
            Modifier
                .clip(NiceTheme.shapes.sheet)
                .background(NiceTheme.colors.surface),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            NiceSheetHandle()
            NiceSheetContent(title = stringResource(R.string.ds_preview_slider_label)) {
                NiceSlider(
                    label = stringResource(R.string.ds_preview_slider_label),
                    value = 2f,
                    onValueChange = {},
                    valueRange = 0f..4f,
                    valueText = stringResource(R.string.ds_preview_slider_value),
                    detents = listOf(1f, 2f, 3.5f),
                )
            }
        }
    }
}
