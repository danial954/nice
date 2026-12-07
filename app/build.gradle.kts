plugins {
    id("nice.android.application.compose")
    id("nice.android.hilt")
    id("nice.android.screenshot")
    id("org.jetbrains.kotlin.plugin.serialization")
}

android {
    namespace = "app.nice"

    defaultConfig {
        applicationId = "app.nice"
        // Base versionName lives in gradle.properties; CI overrides both for releases.
        versionCode = providers.gradleProperty("nice.versionCode").orNull?.toInt() ?: 1
        versionName = providers.gradleProperty("nice.versionName").get()
        // MediaPipe ships native code; phones only (no x86 emulators) keeps the APK small.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }

    // The MediaPipe models are memory-mapped from the APK, so they must stay uncompressed.
    androidResources {
        noCompress += listOf("task", "tflite")
    }

    buildFeatures {
        buildConfig = true
    }

    // Release signing: keystore comes from GitHub Secrets via environment variables.
    // Keys are never committed. Without them, assembleRelease produces an unsigned APK.
    val keystorePath = System.getenv("NICE_KEYSTORE_PATH")
    val hasReleaseKeystore = !keystorePath.isNullOrBlank() && file(keystorePath).exists()
    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = System.getenv("NICE_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("NICE_KEY_ALIAS")
                keyPassword = System.getenv("NICE_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasReleaseKeystore) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(projects.core.common)
    implementation(projects.core.config)
    implementation(projects.core.data)
    implementation(projects.core.designsystem)
    implementation(projects.face.engine)
    implementation(projects.procedures.rhinoplasty)

    implementation(projects.feature.home)
    implementation(projects.feature.onboarding)
    implementation(projects.feature.capture)
    implementation(projects.feature.studio)
    implementation(projects.feature.compare)
    implementation(projects.feature.info)
    implementation(projects.feature.clinics)
    implementation(projects.feature.settings)

    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.hilt.navigation.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.kotlinx.serialization.json)
}
