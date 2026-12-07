plugins {
    id("nice.android.feature")
    id("nice.android.screenshot")
}

android {
    namespace = "app.nice.feature.studio"
}

dependencies {
    implementation(projects.face.engine)
    implementation(projects.core.data)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.ktx)
    // Screenshot tests show the real rhinoplasty sliders (config + labels) and warp.
    testImplementation(projects.procedures.rhinoplasty)
}
