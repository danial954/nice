plugins {
    id("nice.android.feature")
    id("nice.android.screenshot")
}

android {
    namespace = "app.nice.feature.settings"
}

dependencies {
    implementation(projects.core.data)
}
