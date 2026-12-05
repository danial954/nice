// The Procedure plugin contract. Pure Kotlin: depends only on :face:geometry.
plugins {
    id("nice.jvm.library")
}

dependencies {
    api(projects.face.geometry)
    implementation(libs.javax.inject)
}
