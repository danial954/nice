package app.nice.core.designsystem.theme

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalContext

/**
 * Motion tokens. Functional elements use a medium-low-stiffness spring with no overshoot.
 * When the system "remove animations" setting is on, every spec collapses to an instant snap.
 */
@Immutable
data class NiceMotion(
    val reduced: Boolean = false,
    /** Parameter changes are interpolated over this long, never snapped. */
    val parameterInterpolationMillis: Int = 150,
    /** The landmark "scan" sweep on first face detection. */
    val scanSweepMillis: Int = 900,
    /** Upper bound for the animated splash. */
    val splashMaxMillis: Int = 1200,
    val screenTransitionMillis: Int = 320,
    val fadeMillis: Int = 220,
    /** Delay between consecutive items of a staggered entrance. */
    val staggerMillis: Int = 60,
) {
    fun <T> standardSpring(): FiniteAnimationSpec<T> =
        if (reduced) snap() else spring(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = Spring.StiffnessMediumLow)

    fun <T> standardTween(durationMillis: Int): FiniteAnimationSpec<T> =
        if (reduced) snap() else tween(durationMillis = durationMillis, easing = FastOutSlowInEasing)
}

val LocalNiceMotion = staticCompositionLocalOf { NiceMotion() }

/** True when the user disabled animations (Developer options / Accessibility "Remove animations"). */
@Composable
internal fun rememberReducedMotion(): Boolean {
    val context = LocalContext.current
    return remember(context) { context.animationsDisabled() }
}

private fun Context.animationsDisabled(): Boolean = runCatching {
    Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
}.getOrDefault(false)
