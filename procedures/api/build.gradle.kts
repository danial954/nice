// The Procedure plugin contract. Pure Kotlin: depends only on :face:geometry.
plugins {
    id("nice.jvm.library")
    id("org.jetbrains.kotlin.plugin.serialization")
}

dependencies {
    api(projects.face.geometry)
    implementation(libs.javax.inject)
    implementation(libs.kotlinx.serialization.json)
}
