package app.nice.core.common.model

/** The user's appearance choice. Dark is the default, hero experience. */
enum class ThemeMode {
    SYSTEM,
    DARK,
    LIGHT,
    ;

    companion object {
        val Default = DARK
    }
}
