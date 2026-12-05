plugins {
    id("nice.android.feature")
    id("nice.android.screenshot")
}

android {
    namespace = "app.nice.feature.studio"
}

dependencies {
    implementation(projects.face.engine)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.ktx)
}
