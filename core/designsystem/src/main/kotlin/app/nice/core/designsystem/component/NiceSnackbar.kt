package app.nice.core.designsystem.component

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import app.nice.core.designsystem.theme.NiceTheme

/** Snackbar host styled for Nice: elevated surface, card radius, hairline outline. */
@Composable
fun NiceSnackbarHost(
    hostState: SnackbarHostState,
    modifier: Modifier = Modifier,
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val shape = NiceTheme.shapes.medium
    SnackbarHost(hostState = hostState, modifier = modifier) { data ->
        Snackbar(
            modifier = Modifier
                .padding(horizontal = spacing.screenPadding, vertical = spacing.s)
                .border(spacing.hairline, colors.outline, shape),
            shape = shape,
            containerColor = colors.surfaceElevated,
            contentColor = colors.textPrimary,
        ) {
            Text(data.visuals.message, style = NiceTheme.typography.body, color = colors.textPrimary)
        }
    }
}
