package app.nice.feature.capture

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.core.content.res.ResourcesCompat
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceButtonStyle
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceTopBar
import app.nice.core.designsystem.component.StatusPill
import app.nice.core.designsystem.component.dashedOutline
import app.nice.core.designsystem.theme.NiceTheme
import app.nice.face.capture.CaptureView
import app.nice.core.designsystem.R as DsR

/**
 * The views of the set, two per row: each with its still (or an empty slot), quality badges and
 * "retake" / "from gallery". Continue needs the set's required views.
 */
@Composable
internal fun CaptureReviewScreen(
    state: CaptureUiState,
    thumbnail: @Composable (ShotUi) -> ImageBitmap?,
    onBack: () -> Unit,
    onRetake: (CaptureView) -> Unit,
    onGallery: (CaptureView) -> Unit,
    onDismissMismatch: () -> Unit,
    onContinue: () -> Unit,
    onRestart: () -> Unit,
) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.background)
            .safeDrawingPadding(),
    ) {
        NiceTopBar(title = stringResource(R.string.capture_review_title), onBack = onBack)
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = spacing.screenPadding),
            verticalArrangement = Arrangement.spacedBy(spacing.m),
        ) {
            state.importMismatch?.let { view ->
                NiceCard(Modifier.fillMaxWidth(), onClick = onDismissMismatch) {
                    Text(
                        stringResource(R.string.capture_review_import_mismatch, stringResource(view.label())),
                        style = NiceTheme.typography.body,
                        color = colors.warning,
                    )
                }
            }
            if (state.importing) {
                Text(stringResource(R.string.capture_review_importing), style = NiceTheme.typography.caption, color = colors.textSecondary)
            }
            state.views.chunked(2).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(spacing.m)) {
                    row.forEach { view ->
                        ShotTile(
                            view = view,
                            shot = state.shots[view],
                            thumbnail = thumbnail,
                            onRetake = { onRetake(view) },
                            onGallery = { onGallery(view) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                    if (row.size == 1) Box(Modifier.weight(1f))
                }
            }
        }
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = spacing.screenPadding, vertical = spacing.m),
            verticalArrangement = Arrangement.spacedBy(spacing.s),
        ) {
            val note = when {
                state.saved -> stringResource(R.string.capture_review_next_phase)
                !state.canContinue -> stringResource(
                    R.string.capture_review_missing,
                    state.missing.map { stringResource(it.label()) }.joinToString(stringResource(R.string.capture_list_separator)),
                )
                else -> null
            }
            if (note != null) Text(note, style = NiceTheme.typography.caption, color = colors.textSecondary)
            NiceButton(
                text = stringResource(if (state.saved) R.string.capture_review_home else R.string.capture_review_continue),
                onClick = onContinue,
                enabled = state.canContinue,
                trailingIcon = DsR.drawable.ic_nice_arrow_forward,
                modifier = Modifier.fillMaxWidth(),
            )
            NiceButton(
                text = stringResource(R.string.capture_review_restart),
                onClick = onRestart,
                style = NiceButtonStyle.Ghost,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun ShotTile(
    view: CaptureView,
    shot: ShotUi?,
    thumbnail: @Composable (ShotUi) -> ImageBitmap?,
    onRetake: () -> Unit,
    onGallery: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    val colors = NiceTheme.colors
    val shape = NiceTheme.shapes.card
    val aspect = ResourcesCompat.getFloat(LocalContext.current.resources, R.dimen.capture_thumb_aspect)
    Column(modifier, verticalArrangement = Arrangement.spacedBy(spacing.xs)) {
        Text(stringResource(view.label()), style = NiceTheme.typography.bodyStrong, color = colors.textPrimary)
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(1f / aspect)
                .clip(shape)
                .then(if (shot == null) Modifier.dashedOutline(shape) else Modifier.background(colors.surface)),
            contentAlignment = Alignment.Center,
        ) {
            val image = shot?.let { thumbnail(it) }
            when {
                image != null -> Image(image, contentDescription = stringResource(view.label()), contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                shot != null -> Image(
                    painterResource(DsR.drawable.ill_nice_portrait),
                    contentDescription = stringResource(view.label()),
                    modifier = Modifier.fillMaxSize().padding(spacing.m),
                )
                else -> Text(stringResource(R.string.capture_review_empty), style = NiceTheme.typography.caption, color = colors.textSecondary)
            }
            if (shot != null) {
                Column(
                    Modifier
                        .align(Alignment.BottomStart)
                        .padding(spacing.xs),
                    verticalArrangement = Arrangement.spacedBy(spacing.xxs),
                ) {
                    if (shot.fromGallery) StatusPill(stringResource(R.string.capture_badge_gallery))
                    if (shot.record.lowQuality) StatusPill(stringResource(R.string.capture_badge_low_quality))
                    if (!shot.record.poseVerified) StatusPill(stringResource(R.string.capture_badge_unverified))
                }
            }
        }
        NiceButton(
            text = stringResource(R.string.capture_review_retake),
            onClick = onRetake,
            style = NiceButtonStyle.Secondary,
            leadingIcon = DsR.drawable.ic_nice_camera,
            compact = true,
            modifier = Modifier.fillMaxWidth(),
        )
        NiceButton(
            text = stringResource(R.string.capture_review_gallery),
            onClick = onGallery,
            style = NiceButtonStyle.Ghost,
            compact = true,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
