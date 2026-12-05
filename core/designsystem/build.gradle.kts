// Nice design system: theme tokens (colours, type, spacing, motion), fonts and components.
plugins {
    id("nice.android.library.compose")
    id("nice.android.screenshot")
}

android {
    namespace = "app.nice.core.designsystem"
}

dependencies {
    api(projects.core.common)
    api(libs.androidx.compose.animation)
    api(libs.androidx.compose.foundation)
    api(libs.androidx.compose.material3)
    api(libs.androidx.compose.runtime)
    implementation(libs.androidx.core.ktx)
}
