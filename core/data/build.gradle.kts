// Repositories, DataStore (settings) and — from later phases — Room and networking.
plugins {
    id("nice.android.library")
    id("nice.android.hilt")
}

android {
    namespace = "app.nice.core.data"
}

dependencies {
    api(projects.core.common)
    implementation(libs.androidx.dataStore.preferences)
    implementation(libs.kotlinx.coroutines.android)

    testImplementation(libs.kotlinx.coroutines.test)
}
