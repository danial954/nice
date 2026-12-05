package app.nice.feature.home

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import app.nice.core.designsystem.component.NiceBrandTopBar
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceIconButton
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.component.StatusPill
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme
import androidx.compose.foundation.isSystemInDarkTheme
import app.nice.core.designsystem.R as DsR

/**
 * Home: procedure catalogue, "My looks", and entries to clinics and settings.
 *
 * Phase 1: the catalogue shows a static rhinoplasty card marked "coming soon". From phase 3 the
 * cards are built from ProcedureRegistry and remote config; nothing lists procedures by hand.
 */
@Composable
internal fun HomeScreen(
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    Column(
        modifier = modifier
            .fillMaxSize()
            .background(NiceTheme.colors.background),
    ) {
        NiceBrandTopBar {
            NiceIconButton(
                icon = DsR.drawable.ic_nice_tune,
                contentDescription = stringResource(R.string.home_cd_settings),
                onClick = onOpenSettings,
            )
        }
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = spacing.screenPadding,
                end = spacing.screenPadding,
                top = spacing.m,
                bottom = spacing.xl,
            ),
            verticalArrangement = Arrangement.spacedBy(spacing.l),
        ) {
            item { HomeHeader(Modifier.staggeredEntrance(0)) }
            item {
                Column(Modifier.staggeredEntrance(1), verticalArrangement = Arrangement.spacedBy(spacing.s)) {
                    SectionHeader(stringResource(R.string.home_section_procedures))
                    ProcedureHeroCard()
                }
            }
            item {
                Column(Modifier.staggeredEntrance(2), verticalArrangement = Arrangement.spacedBy(spacing.s)) {
                    SectionHeader(stringResource(R.string.home_section_looks))
                    LooksEmptyState()
                }
            }
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .staggeredEntrance(3),
                    horizontalArrangement = Arrangement.spacedBy(spacing.s + spacing.xs),
                ) {
                    EntryCard(
                        icon = DsR.drawable.ic_nice_location,
                        title = stringResource(R.string.home_clinics_title),
                        body = stringResource(R.string.home_clinics_body),
                        status = stringResource(R.string.home_status_coming_soon),
                        onClick = null,
                        modifier = Modifier.weight(1f),
                    )
                    EntryCard(
                        icon = DsR.drawable.ic_nice_tune,
                        title = stringResource(R.string.home_settings_title),
                        body = stringResource(R.string.home_settings_body),
                        status = null,
                        onClick = onOpenSettings,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            item {
                PrivacyNote(
                    Modifier
                        .staggeredEntrance(4)
                        .navigationBarsPadding(),
                )
            }
        }
    }
}

@Composable
private fun HomeHeader(modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(NiceTheme.spacing.s)) {
        Text(
            text = stringResource(R.string.home_title),
            style = NiceTheme.typography.display,
            color = NiceTheme.colors.textPrimary,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            text = stringResource(R.string.home_subtitle),
            style = NiceTheme.typography.body,
            color = NiceTheme.colors.textSecondary,
        )
    }
}

@Composable
private fun ProcedureHeroCard(modifier: Modifier = Modifier) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    NiceCard(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(spacing.s),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(spacing.illustrationHeight)
                .clip(NiceTheme.shapes.small)
                .background(colors.surfaceElevated),
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.fillMaxHeight().aspectRatio(1f)) {
                Image(
                    painter = painterResource(R.drawable.ill_profile_line),
                    contentDescription = null,
                    colorFilter = ColorFilter.tint(colors.primary),
                    modifier = Modifier.fillMaxSize(),
                )
                Image(
                    painter = painterResource(R.drawable.ill_profile_landmarks),
                    contentDescription = null,
                    colorFilter = ColorFilter.tint(colors.measure),
                    modifier = Modifier.fillMaxSize(),
                )
            }
            StatusPill(
                text = stringResource(R.string.home_status_coming_soon),
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(spacing.s + spacing.xs),
            )
        }
        Column(
            modifier = Modifier.padding(horizontal = spacing.s, vertical = spacing.xs),
            verticalArrangement = Arrangement.spacedBy(spacing.xs),
        ) {
            Text(
                text = stringResource(R.string.home_rhinoplasty_title),
                style = NiceTheme.typography.title,
                color = colors.textPrimary,
            )
            Text(
                text = stringResource(R.string.home_rhinoplasty_body),
                style = NiceTheme.typography.body,
                color = colors.textSecondary,
            )
        }
    }
}

@Composable
private fun LooksEmptyState(modifier: Modifier = Modifier) {
    NiceCard(modifier = modifier.fillMaxWidth()) {
        Text(
            text = stringResource(R.string.home_looks_empty),
            style = NiceTheme.typography.body,
            color = NiceTheme.colors.textSecondary,
        )
    }
}

@Composable
private fun EntryCard(
    @DrawableRes icon: Int,
    title: String,
    body: String,
    status: String?,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    NiceCard(modifier = modifier, onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                painter = painterResource(icon),
                contentDescription = null,
                tint = NiceTheme.colors.primary,
                modifier = Modifier.size(spacing.iconSize),
            )
            Spacer(Modifier.weight(1f))
            if (status != null) StatusPill(status)
        }
        Spacer(Modifier.height(spacing.xs))
        Text(title, style = NiceTheme.typography.bodyStrong, color = NiceTheme.colors.textPrimary)
        Text(body, style = NiceTheme.typography.caption, color = NiceTheme.colors.textSecondary)
    }
}

@Composable
private fun PrivacyNote(modifier: Modifier = Modifier) {
    val spacing = NiceTheme.spacing
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(spacing.s),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            painter = painterResource(DsR.drawable.ic_nice_lock),
            contentDescription = null,
            tint = NiceTheme.colors.textSecondary,
            modifier = Modifier.size(spacing.iconSizeSmall),
        )
        Text(
            text = stringResource(R.string.home_privacy_note),
            style = NiceTheme.typography.caption,
            color = NiceTheme.colors.textSecondary,
        )
    }
}

@NicePreviews
@Composable
private fun HomeScreenPreview() {
    NiceTheme(darkTheme = isSystemInDarkTheme()) {
        HomeScreen(onOpenSettings = {})
    }
}
