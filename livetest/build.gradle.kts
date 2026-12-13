// Throwaway test app: a WebView around assets/index.html (live 3D nose form on the camera).
plugins {
    id("com.android.application") version "8.10.1"
}

android {
    namespace = "ir.nice.livetest"
    compileSdk = 36
    defaultConfig {
        applicationId = "ir.nice.livetest"
        minSdk = 26
        targetSdk = 36
        versionCode = 6
        versionName = "6-facemesh"
    }
}
