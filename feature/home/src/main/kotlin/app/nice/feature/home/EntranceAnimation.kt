package app.nice.feature.home

import androidx.compose.animation.core.Animatable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import app.nice.core.designsystem.theme.NiceTheme
import kotlinx.coroutines.delay

/**
 * Calm, staggered fade-and-rise for home sections. Plays once per screen instance and is
 * skipped entirely when the system "remove animations" setting is on.
 */
@Composable
internal fun Modifier.staggeredEntrance(index: Int): Modifier {
    val motion = NiceTheme.motion
    val played = rememberSaveable { booleanArrayOf(false) }
    val progress = remember { Animatable(if (motion.reduced || played[0]) 1f else 0f) }
    val rise = with(LocalDensity.current) { NiceTheme.spacing.m.toPx() }
    LaunchedEffect(Unit) {
        if (progress.value < 1f) {
            delay(motion.staggerMillis.toLong() * index)
            progress.animateTo(1f, motion.standardSpring())
        }
        played[0] = true
    }
    return graphicsLayer {
        alpha = progress.value
        translationY = (1f - progress.value) * rise
    }
}
