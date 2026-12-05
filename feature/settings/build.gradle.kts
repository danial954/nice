plugins {
    id("nice.android.feature")
}

android {
    namespace = "app.nice.feature.settings"
}

dependencies {
    implementation(projects.core.data)
}
