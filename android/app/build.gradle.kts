import java.util.Properties

plugins {
    id("com.android.application")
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
    rootProject.file(releaseKeystorePath).isFile &&
    !releaseKeystorePassword.isNullOrBlank() &&
    !releaseKeyAlias.isNullOrBlank() &&
    !releaseKeyPassword.isNullOrBlank()

val testSigning = providers.gradleProperty("drizzleTestSigning").orNull == "true"
if (!testSigning && !hasReleaseSigning) {
    val requireSigning = tasks.register("requireReleaseSigning") {
        doLast {
            throw GradleException("Configure the Android upload key for release builds. Use -PdrizzleTestSigning=true for local test APKs only.")
        }
    }
    tasks.configureEach {
        if (name in setOf("packageRelease", "packageReleaseBundle", "assembleRelease", "bundleRelease")) {
            dependsOn(requireSigning)
        }
    }
}

android {
    sourceSets.getByName("main").assets.setSrcDirs(listOf("src/main/globe"))
    namespace = "com.drizzle.app"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }
    buildToolsVersion = "37.0.0"

    defaultConfig {
        applicationId = "com.drizzle.app"
        minSdk = 24
        targetSdk = 37
        // versionCode tracks the sequential build count N (the integer part of
        // CFBundleVersion's N.WAIS scheme; see .github/copilot-instructions.md).
        versionCode = 29
        versionName = "3.1.0"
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
            signingConfig = signingConfigs.getByName(if (testSigning) "debug" else "release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

dependencies {
    implementation("androidx.activity:activity:1.13.1")
    implementation("androidx.core:core:1.20.0")
}
