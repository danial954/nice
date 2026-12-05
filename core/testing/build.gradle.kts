// Shared helpers for screenshot tests (Roborazzi + Robolectric). Test-only: never a
// dependency of production code.
plugins {
    id("nice.android.library.compose")
}

android {
    namespace = "app.nice.core.testing"
}

dependencies {
    api(projects.core.designsystem)
    api(platform(libs.androidx.compose.bom))
    api(libs.androidx.compose.ui.test.junit4)
    api(libs.junit4)
    api(libs.robolectric)
    api(libs.roborazzi)
    api(libs.roborazzi.compose)
}
