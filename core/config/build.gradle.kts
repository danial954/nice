// Remote config and feature flags (implemented in phase 7). Works fully offline with bundled defaults.
plugins {
    id("nice.android.library")
}

android {
    namespace = "app.nice.core.config"
}

dependencies {
    api(projects.core.common)
}
