// Repositories, DataStore (settings), capture sets on disk and — from later phases — Room and networking.
plugins {
    id("nice.android.library")
    id("nice.android.hilt")
    id("org.jetbrains.kotlin.plugin.serialization")
}

android {
    namespace = "app.nice.core.data"
}

dependencies {
    api(projects.core.common)
    implementation(libs.androidx.dataStore.preferences)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)

    testImplementation(libs.kotlinx.coroutines.test)
}
