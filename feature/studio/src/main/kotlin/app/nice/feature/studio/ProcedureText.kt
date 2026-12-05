package app.nice.feature.studio

import android.annotation.SuppressLint
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource

/**
 * Text for a localisation key from a procedure's JSON. Procedure modules ship the strings; the
 * studio only knows their names, so they are looked up by name. Unknown keys show the key itself.
 */
@SuppressLint("DiscouragedApi") // the key comes from the procedure config by design
@Composable
internal fun procedureText(key: String): String {
    val context = LocalContext.current
    val id = remember(key) { context.resources.getIdentifier(key, "string", context.packageName) }
    return if (id != 0) stringResource(id) else key
}
