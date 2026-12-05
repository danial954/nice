package app.nice.core.config

/**
 * Feature flags. New features ship behind a flag; values come from the self-hosted remote
 * config JSON (phase 7), cached locally, with bundled defaults so the app works offline.
 */
interface FeatureFlags {
    fun isEnabled(flag: FeatureFlag): Boolean
}

/** A flag key as it appears in the remote config JSON, with its bundled default. */
@JvmInline
value class FeatureFlag(val key: String) {
    companion object {
        val GenerativePreview = FeatureFlag("generative_preview")
        val ClinicConsultMode = FeatureFlag("clinic_consult_mode")
        val LipFiller = FeatureFlag("lip_filler")
    }
}

/** Phase 1 placeholder: every flag off until remote config lands. */
class BundledFeatureFlags(private val enabled: Set<FeatureFlag> = emptySet()) : FeatureFlags {
    override fun isEnabled(flag: FeatureFlag): Boolean = flag in enabled
}
