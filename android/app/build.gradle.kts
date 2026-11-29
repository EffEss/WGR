import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystoreProperties = Properties().apply {
    val propertiesFile = rootProject.file("keystore.properties")
    if (propertiesFile.exists()) {
        propertiesFile.inputStream().use { load(it) }
    }
}

fun readSecret(name: String): String? {
    val envValue = System.getenv(name)
    if (!envValue.isNullOrBlank()) return envValue
    val propValue = keystoreProperties.getProperty(name)
    return if (propValue.isNullOrBlank()) null else propValue
}

val releaseKeystorePath = readSecret("ANDROID_KEYSTORE_PATH")
val releaseKeystorePassword = readSecret("ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = readSecret("ANDROID_KEY_ALIAS")
val releaseKeyPassword = readSecret("ANDROID_KEY_PASSWORD")

val hasReleaseSigning =
    !releaseKeystorePath.isNullOrBlank() &&
    rootProject.file(releaseKeystorePath).exists() &&
    !releaseKeystorePassword.isNullOrBlank() &&
    !releaseKeyAlias.isNullOrBlank() &&
    !releaseKeyPassword.isNullOrBlank()

val worldwidePreview = providers.gradleProperty("drizzleWorldwide").map { it == "true" }.orElse(false).get()

android {
    namespace = "com.drizzle.app"
    compileSdk = 36

    defaultConfig {
        applicationId = if (worldwidePreview) "com.drizzle.mrww" else "com.drizzle.app"
        manifestPlaceholders["drizzleAppName"] = if (worldwidePreview) "Drizzle Worldwide" else "Drizzle"
        minSdk = 24
        targetSdk = 36
        // versionCode tracks the sequential build count N (the integer part of
        // CFBundleVersion's N.WAIS scheme; see .github/copilot-instructions.md).
        versionCode = 21
        versionName = "2.3.8"
    }

    signingConfigs {
        create("release") {
            if (hasReleaseSigning) {
                storeFile = rootProject.file(releaseKeystorePath!!)
                storePassword = releaseKeystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else {
                // Fallback for local side-loading without Play signing secrets
                signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    kotlinOptions {
        jvmTarget = "21"
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.webkit:webkit:1.13.0")
}
