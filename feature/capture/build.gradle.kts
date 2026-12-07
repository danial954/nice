plugins {
    id("nice.android.feature")
    id("nice.android.screenshot")
}

android {
    namespace = "app.nice.feature.capture"
}

dependencies {
    implementation(projects.face.engine)
    implementation(projects.core.data)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.ktx)
}
