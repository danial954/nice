package app.nice.core.designsystem

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.nice.core.designsystem.component.DisclaimerBanner
import app.nice.core.designsystem.component.NiceBottomBar
import app.nice.core.designsystem.component.NiceBrandTopBar
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceButtonStyle
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceEmptyState
import app.nice.core.designsystem.component.NiceIconButton
import app.nice.core.designsystem.component.NiceNavItem
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.NiceWordmark
import app.nice.core.designsystem.component.PresetSegmentedControl
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.component.StatusPill
import app.nice.core.designsystem.component.niceBackdrop
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.core.testing.NiceScreenshot
import app.nice.core.testing.captureNiceScreen
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** One sheet with the main components, rendered RTL and LTR, dark and light. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ComponentsScreenshotTest {
    @Test
    @Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_RTL)
    fun componentsRtl() = captureNiceScreen("components_rtl") { ComponentSheet() }

    @Test
    @Config(sdk = [NiceScreenshot.SDK], qualifiers = NiceScreenshot.PHONE_LTR)
    fun componentsLtr() = captureNiceScreen("components_ltr") { ComponentSheet() }
}

@Composable
private fun ComponentSheet() {
    val spacing = NiceTheme.spacing
    Column(Modifier.niceBackdrop()) {
        NiceBrandTopBar {
            NiceIconButton(R.drawable.ic_nice_bell, stringResource(R.string.ds_cd_info), {})
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.screenPadding),
            verticalArrangement = Arrangement.spacedBy(spacing.m),
        ) {
            NiceWordmark()
            NiceTopBar(title = stringResource(R.string.ds_preview_card_title), onBack = {})
            NiceButton(stringResource(R.string.ds_preview_button_primary), {}, Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(spacing.s)) {
                NiceButton(
                    stringResource(R.string.ds_preview_button_cta),
                    {},
                    compact = true,
                    trailingIcon = R.drawable.ic_nice_arrow_forward,
                )
                NiceButton(stringResource(R.string.ds_preview_button_secondary), {}, style = NiceButtonStyle.Secondary, compact = true)
                NiceButton(stringResource(R.string.ds_preview_button_ghost), {}, style = NiceButtonStyle.Ghost, compact = true)
            }
            PresetSegmentedControl(
                options = listOf(
                    stringResource(R.string.ds_preview_preset_natural),
                    stringResource(R.string.ds_preview_preset_moderate),
                    stringResource(R.string.ds_preview_preset_pronounced),
                ),
                selectedIndex = 1,
                onSelect = {},
            )
            SectionHeader(stringResource(R.string.ds_preview_section))
            NiceCard(Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.ds_preview_card_title), style = NiceTheme.typography.title)
                Text(stringResource(R.string.ds_preview_card_body), color = NiceTheme.colors.textSecondary)
                Row(horizontalArrangement = Arrangement.spacedBy(spacing.s)) {
                    StatusPill(stringResource(R.string.ds_preview_chip))
                    StatusPill(stringResource(R.string.ds_preview_chip), highlighted = true)
                }
            }
            DisclaimerBanner(stringResource(R.string.ds_preview_disclaimer))
            NiceEmptyState(
                icon = R.drawable.ic_nice_clinic,
                title = stringResource(R.string.ds_preview_empty_title),
                body = stringResource(R.string.ds_preview_empty_body),
                modifier = Modifier.fillMaxWidth(),
            )
        }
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
