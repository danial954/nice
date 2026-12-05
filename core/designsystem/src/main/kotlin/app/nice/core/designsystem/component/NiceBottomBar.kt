package app.nice.core.designsystem.component

import androidx.annotation.DrawableRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import app.nice.core.designsystem.R
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme

/** One destination of [NiceBottomBar]. */
@Immutable
data class NiceNavItem(
    @DrawableRes val icon: Int,
    val label: String,
)

/**
 * Bottom navigation of the main screens: thin outline icons with labels; the selected item
 * is drawn in the primary colour, the others in textSecondary. Handles the navigation-bar inset.
 */
@Composable
fun NiceBottomBar(
    items: List<NiceNavItem>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    Column(
        modifier
            .fillMaxWidth()
            .background(colors.surface),
    ) {
        HorizontalDivider(thickness = spacing.hairline, color = colors.outline)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .height(spacing.bottomBarHeight)
                .selectableGroup(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            items.forEachIndexed { index, item ->
                NiceBottomBarItem(
                    item = item,
                    selected = index == selectedIndex,
                    onClick = { onSelect(index) },
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun NiceBottomBarItem(
    item: NiceNavItem,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val tint by animateColorAsState(
        targetValue = if (selected) colors.primary else colors.textSecondary,
        animationSpec = NiceTheme.motion.standardTween(NiceTheme.motion.fadeMillis),
        label = "navItemTint",
    )
    Column(
        modifier = modifier
            .fillMaxHeight()
            .selectable(selected = selected, role = Role.Tab, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(spacing.xs, Alignment.CenterVertically),
    ) {
        Icon(
            painter = painterResource(item.icon),
            contentDescription = null,
            tint = tint,
            modifier = Modifier.size(spacing.iconSize),
        )
        Text(
            text = item.label,
            style = if (selected) NiceTheme.typography.caption.copy(fontWeight = NiceTheme.typography.label.fontWeight) else NiceTheme.typography.caption,
            color = tint,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@NicePreviews
@Composable
private fun NiceBottomBarPreview() {
    NiceTheme(darkTheme = androidx.compose.foundation.isSystemInDarkTheme()) {
        NiceBottomBar(
            items = listOf(
                NiceNavItem(R.drawable.ic_nice_home, stringResource(R.string.ds_preview_nav_home)),
                NiceNavItem(R.drawable.ic_nice_clinic, stringResource(R.string.ds_preview_nav_clinics)),
                NiceNavItem(R.drawable.ic_nice_settings, stringResource(R.string.ds_preview_nav_settings)),
                NiceNavItem(R.drawable.ic_nice_more, stringResource(R.string.ds_preview_nav_more)),
            ),
            selectedIndex = 0,
            onSelect = {},
        )
    }
}
