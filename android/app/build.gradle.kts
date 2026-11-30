plugins {
    id("com.android.application")
}

fun prop(name: String, fallback: String): String = (findProperty(name) as String?)?.takeIf { it.isNotBlank() } ?: fallback

val epHost = prop("epHost", "minwon.example.go.kr")
val epPackage = prop("epPackage", "kr.haengjeongnuli.epetition")
val epAppName = prop("epAppName", "전자민원")
require(Regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$").matches(epHost)) {
    "epHost 는 https 주소의 이름만 적습니다 (예: minwon.example.go.kr): $epHost"
}

android {
    namespace = "kr.haengjeongnuli.epetition.app"
    compileSdk = 36

    defaultConfig {
        applicationId = epPackage
        minSdk = 24
        // 구글 플레이: 2026. 8. 31.부터 새 앱·업데이트는 Android 16(API 36) 이상을 대상으로
        targetSdk = 36
        versionCode = prop("epVersionCode", "1").toInt()
        versionName = prop("epVersionName", "1.0.0")

        manifestPlaceholders["hostName"] = epHost
        manifestPlaceholders["launchUrl"] = "https://$epHost/"
        resValue("string", "app_name", epAppName)
        // 앱 → 사이트 확인 (사이트 쪽은 /.well-known/assetlinks.json)
        resValue(
            "string", "asset_statements",
            """[{\"relation\": [\"delegate_permission/common.handle_all_urls\"], \"target\": {\"namespace\": \"web\", \"site\": \"https://$epHost\"}}]"""
        )
    }

    buildFeatures {
        resValues = true
        buildConfig = false
    }

    // 플레이에 올리는 '업로드 키'. 파일과 비밀번호는 저장소에 넣지 않고 환경 변수로만 받는다
    val keystore = System.getenv("EP_KEYSTORE_FILE")
    signingConfigs {
        if (!keystore.isNullOrBlank()) {
            create("upload") {
                storeFile = file(keystore)
                storePassword = System.getenv("EP_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("EP_KEY_ALIAS") ?: "upload"
                keyPassword = System.getenv("EP_KEY_PASSWORD") ?: System.getenv("EP_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (!keystore.isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("upload")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
}
