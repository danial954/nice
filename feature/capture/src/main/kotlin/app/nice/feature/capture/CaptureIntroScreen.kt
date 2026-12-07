package app.nice.feature.capture

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.component.StatusPill
import app.nice.core.designsystem.component.niceBackdrop
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.face.capture.CaptureMode
import app.nice.core.designsystem.R as DsR

/**
 * Before the camera: how the sweep works, the two capture modes (helper recommended), gallery
 * import, and a few tips that make the photos usable.
 */
@Composable
internal fun CaptureIntroScreen(
    onBack: () -> Unit,
    onMode: (CaptureMode) -> Unit,
    onGallery: () -> Unit,
) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    Column(
        Modifier
            .fillMaxSize()
            .niceBackdrop()
            .safeDrawingPadding(),
    ) {
        NiceTopBar(title = stringResource(R.string.capture_title), onBack = onBack)
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.screenPadding)
                .padding(bottom = spacing.xl),
            verticalArrangement = Arrangement.spacedBy(spacing.m),
        ) {
            Text(stringResource(R.string.capture_intro_headline), style = NiceTheme.typography.titleStrong, color = colors.textPrimary)
            Text(stringResource(R.string.capture_intro_body), style = NiceTheme.typography.body, color = colors.textSecondary)
            ModeCard(
                icon = DsR.drawable.ic_nice_camera,
                title = stringResource(R.string.capture_mode_helper_title),
                body = stringResource(R.string.capture_mode_helper_body),
                badge = stringResource(R.string.capture_mode_recommended),
                onClick = { onMode(CaptureMode.HELPER) },
            )
            ModeCard(
                icon = DsR.drawable.ic_nice_camera,
                title = stringResource(R.string.capture_mode_alone_title),
                body = stringResource(R.string.capture_mode_alone_body),
                onClick = { onMode(CaptureMode.ALONE) },
            )
            ModeCard(
                icon = DsR.drawable.ic_nice_palette,
                title = stringResource(R.string.capture_mode_gallery_title),
                body = stringResource(R.string.capture_mode_gallery_body),
                onClick = onGallery,
            )
            Spacer(Modifier.size(spacing.xs))
            SectionHeader(stringResource(R.string.capture_tips_title))
            NiceCard(Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(spacing.s)) {
                    listOf(
                        R.string.capture_tip_light,
                        R.string.capture_tip_background,
                        R.string.capture_tip_face,
                        R.string.capture_tip_expression,
                    ).forEach { Tip(stringResource(it)) }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    painterResource(DsR.drawable.ic_nice_lock),
                    contentDescription = null,
                    tint = colors.textSecondary,
                    modifier = Modifier.size(NiceTheme.spacing.iconSizeSmall),
                )
                Spacer(Modifier.width(spacing.s))
                Text(stringResource(R.string.capture_privacy), style = NiceTheme.typography.caption, color = colors.textSecondary)
            }
        }
    }
}

@Composable
private fun ModeCard(
    @DrawableRes icon: Int,
    title: String,
    body: String,
    onClick: () -> Unit,
    badge: String? = null,
) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    NiceCard(Modifier.fillMaxWidth(), onClick = onClick, elevated = badge != null) {
        Row(verticalAlignment = Alignment.Top) {
            Icon(
                painterResource(icon),
                contentDescription = null,
                tint = colors.primary,
                modifier = Modifier.size(NiceTheme.spacing.iconSize),
            )
            Spacer(Modifier.width(spacing.m))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(spacing.xs)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(title, style = NiceTheme.typography.bodyStrong, color = colors.textPrimary, modifier = Modifier.weight(1f))
                    if (badge != null) StatusPill(badge, highlighted = true)
                }
                Text(body, style = NiceTheme.typography.body, color = colors.textSecondary)
            }
            Spacer(Modifier.width(spacing.s))
            Icon(
                painterResource(DsR.drawable.ic_nice_chevron),
                contentDescription = null,
                tint = colors.textSecondary,
                modifier = Modifier
                    .align(Alignment.CenterVertically)
                    .size(NiceTheme.spacing.iconSizeSmall),
            )
        }
    }
}

@Composable
private fun Tip(text: String) {
    val spacing = NiceTheme.spacing
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            painterResource(DsR.drawable.ic_nice_check),
            contentDescription = null,
            tint = NiceTheme.colors.success,
            modifier = Modifier.size(NiceTheme.spacing.iconSizeSmall),
        )
        Spacer(Modifier.width(spacing.s))
        Text(text, style = NiceTheme.typography.body, color = NiceTheme.colors.textPrimary)
    }
}
