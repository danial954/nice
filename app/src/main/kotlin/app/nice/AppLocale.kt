package app.nice

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/**
 * Persian is the only shipped language in the MVP. The UI is forced to Persian (and therefore
 * RTL) regardless of the device language, so an English-language phone still gets a correct,
 * fully Persian RTL layout. When English ships, this becomes a user setting.
 */
internal object AppLocale {
    private const val LANGUAGE_TAG = "fa"

    fun wrap(base: Context): Context {
        val locale = Locale.forLanguageTag(LANGUAGE_TAG)
        Locale.setDefault(locale)
        val configuration = Configuration(base.resources.configuration)
        configuration.setLocale(locale)
        configuration.setLayoutDirection(locale)
        return base.createConfigurationContext(configuration)
    }
}
