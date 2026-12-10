package app.nice.feature.home

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Icon
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import app.nice.core.designsystem.component.NiceBrandTopBar
import app.nice.core.designsystem.component.NiceButton
import app.nice.core.designsystem.component.NiceCard
import app.nice.core.designsystem.component.NiceIconButton
import app.nice.core.designsystem.component.NiceSnackbarHost
import app.nice.core.designsystem.component.SectionHeader
import app.nice.core.designsystem.component.dashedOutline
import app.nice.core.designsystem.component.niceBackdrop
import app.nice.core.designsystem.preview.NicePreviews
import app.nice.core.designsystem.theme.NiceTheme
import kotlinx.coroutines.launch
import androidx.compose.foundation.isSystemInDarkTheme
import app.nice.core.designsystem.R as DsR

/**
 * Home: hero procedure card, "My looks", and entries to clinics and procedure info.
 *
 * The hero card is static rhinoplasty; its call to action opens the live studio. From phase 3 the catalogue is built from
 * ProcedureRegistry and remote config; nothing lists procedures by hand.
 */
@Composable
internal fun HomeScreen(
    onOpenClinics: () -> Unit,
    onOpenStudio: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val comingSoon = stringResource(R.string.home_coming_soon)
    val noNotifications = stringResource(R.string.home_no_notifications)
    val showMessage: (String) -> Unit = { message ->
        scope.launch {
            snackbarHostState.currentSnackbarData?.dismiss()
            snackbarHostState.showSnackbar(message)
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .niceBackdrop(),
    ) {
        Column(Modifier.fillMaxSize()) {
            NiceBrandTopBar {
                NiceIconButton(
                    icon = DsR.drawable.ic_nice_bell,
                    contentDescription = stringResource(R.string.home_cd_notifications),
                    onClick = { showMessage(noNotifications) },
                )
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    start = spacing.screenPadding,
                    end = spacing.screenPadding,
                    top = spacing.s,
                    bottom = spacing.l,
                ),
                verticalArrangement = Arrangement.spacedBy(spacing.l),
            ) {
                item {
                    HeroCard(
                        onCta = onOpenStudio,
                        modifier = Modifier.staggeredEntrance(0),
                    )
                }
                item { MyLooksSection(Modifier.staggeredEntrance(1)) }
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .staggeredEntrance(2),
                        horizontalArrangement = Arrangement.spacedBy(spacing.s + spacing.xs),
                    ) {
                        EntryTile(
                            icon = DsR.drawable.ic_nice_clinic,
                            title = stringResource(R.string.home_tile_clinics),
                            onClick = onOpenClinics,
                            modifier = Modifier.weight(1f),
                        )
                        EntryTile(
                            icon = DsR.drawable.ic_nice_info,
                            title = stringResource(R.string.home_tile_info),
                            onClick = { showMessage(comingSoon) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                item {
                    PrivacyNote(
                        Modifier
                            .staggeredEntrance(3)
                            .navigationBarsPadding(),
                    )
                }
            }
        }
        NiceSnackbarHost(snackbarHostState, Modifier.align(Alignment.BottomCenter))
    }
}

/** The hero of the brand design: the portrait, the promise, and the way into the simulation. */
@Composable
private fun HeroCard(
    onCta: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val shape = NiceTheme.shapes.card
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(spacing.m)) {
        Image(
            painter = painterResource(R.drawable.home_hero),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(HERO_ASPECT)
                .clip(shape)
                .border(spacing.hairline, colors.outline, shape),
        )
        Column(verticalArrangement = Arrangement.spacedBy(spacing.xs)) {
            Text(
                text = stringResource(R.string.home_hero_title),
                style = NiceTheme.typography.titleStrong,
                color = colors.textPrimary,
                modifier = Modifier.semantics { heading() },
            )
            Text(
                text = stringResource(R.string.home_hero_subtitle),
                style = NiceTheme.typography.label,
                color = colors.textSecondary,
            )
        }
        NiceButton(
            text = stringResource(R.string.home_hero_cta),
            onClick = onCta,
            leadingIcon = DsR.drawable.ic_nice_camera,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

/** "My looks": saved simulations arrive in phase 5; until then three empty slots. */
@Composable
private fun MyLooksSection(modifier: Modifier = Modifier) {
    val colors = NiceTheme.colors
    val spacing = NiceTheme.spacing
    val slotShape = NiceTheme.shapes.medium
    Column(modifier, verticalArrangement = Arrangement.spacedBy(spacing.s + spacing.xs)) {
        SectionHeader(
            title = stringResource(R.string.home_section_looks),
            emphasized = true,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(spacing.s + spacing.xs)) {
            repeat(LOOK_SLOTS) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .aspectRatio(1f)
                        .clip(slotShape)
                        .background(colors.surface)
                        .dashedOutline(slotShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Image(
                        painter = painterResource(DsR.drawable.ill_nice_portrait),
                        contentDescription = null,
                        colorFilter = ColorFilter.tint(colors.outline),
                        modifier = Modifier.fillMaxSize(SLOT_ART_FRACTION),
                    )
                }
            }
        }
        Text(
            text = stringResource(R.string.home_looks_empty),
            style = NiceTheme.typography.caption,
            color = colors.textSecondary,
        )
    }
}

@Composable
private fun EntryTile(
    @DrawableRes icon: Int,
    title: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val spacing = NiceTheme.spacing
    NiceCard(
        modifier = modifier,
        onClick = onClick,
        contentPadding = PaddingValues(vertical = spacing.l, horizontal = spacing.m),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(spacing.s + spacing.xs),
        ) {
            Icon(
                painter = painterResource(icon),
                contentDescription = null,
                tint = NiceTheme.colors.primary,
                modifier = Modifier.size(spacing.iconSizeLarge),
            )
            Text(
                text = title,
                style = NiceTheme.typography.label,
                color = NiceTheme.colors.textPrimary,
                textAlign = TextAlign.Center,
            )
        }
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

/** Width : height of the hero photo. */
private const val HERO_ASPECT = 1.35f

/** Number of look slots shown on Home (the studio saves up to three looks). */
private const val LOOK_SLOTS = 3

/** Size of the faint portrait inside an empty look slot. */
private const val SLOT_ART_FRACTION = 0.7f

@NicePreviews
@Composable
private fun HomeScreenPreview() {
    NiceTheme(darkTheme = isSystemInDarkTheme()) {
        HomeScreen(onOpenClinics = {}, onOpenStudio = {})
    }
}
