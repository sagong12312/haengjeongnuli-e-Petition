# 전자민원 안드로이드 앱 (구글 플레이)

전자민원 누리집을 **주소창 없이 전체 화면**으로 여는 앱입니다 (Trusted Web Activity).
화면·로그인·민원은 모두 누리집 그대로라서, 누리집을 고치면 앱도 바로 바뀝니다. 앱을 다시 올릴 필요가 없습니다.
앱 안에 민원 정보를 저장하지 않고, 백업·기기 이전으로도 아무것도 옮기지 않습니다.
휴대폰에 크롬 등 TWA를 지원하는 브라우저가 없으면 앱 안의 웹 화면(WebView)으로 엽니다.

| 항목 | 값 |
|---|---|
| 대상 API | 36 (Android 16) — 구글 플레이: 2026. 8. 31.부터 새 앱·업데이트는 API 36 이상 |
| 최소 지원 | Android 7.0 (API 24) |
| 권한 | 인터넷만 |
| 빌드 | GitHub Actions (`.github/workflows/android.yml`) — 안드로이드 SDK 를 PC에 깔 필요 없음 |

## 1. 처음 한 번: 정할 값

`android/gradle.properties` 를 고치거나, GitHub 저장소 **Settings → Secrets and variables → Actions → Variables** 에 넣습니다.

| 이름 | 뜻 | 예 |
|---|---|---|
| `EP_HOST` | 전자민원 주소 (https, 이름만) | `minwon.example.go.kr` |
| `EP_PACKAGE` | 앱 고유 이름. **플레이에 한 번 올리면 못 바꿉니다** | `kr.go.example.minwon` |
| `EP_APP_NAME` | 홈 화면 앱 이름 | `○○시 전자민원` |

## 2. 처음 한 번: 업로드 키 만들기 (Windows PowerShell)

업로드 키는 플레이에 앱을 올릴 때 "내가 올렸다"를 증명하는 열쇠입니다. **잃어버리거나 남에게 주지 마세요** (잃어버리면 플레이 콘솔에서 재설정 요청).

```powershell
$kt = (Get-Command keytool -ErrorAction SilentlyContinue).Source
if (-not $kt) { $kt = (Get-ChildItem 'C:\Program Files\*\jdk*\bin\keytool.exe', 'C:\Program Files\Java\*\bin\keytool.exe', 'C:\Program Files\Eclipse Adoptium\*\bin\keytool.exe' -ErrorAction SilentlyContinue | Select-Object -First 1).FullName }
& $kt -genkeypair -v -keystore "$env:USERPROFILE\epetition-upload.jks" -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

GitHub 비밀(**Secrets**)에 넣을 값 (키 파일을 글자로 바꿔 클립보드에 복사):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\epetition-upload.jks")) | Set-Clipboard
```

| Secrets 이름 | 값 |
|---|---|
| `EP_KEYSTORE_BASE64` | 위에서 복사한 글자 |
| `EP_KEYSTORE_PASSWORD` | 키 저장소 비밀번호 |
| `EP_KEY_ALIAS` | `upload` |
| `EP_KEY_PASSWORD` | 키 비밀번호 (따로 안 정했으면 저장소 비밀번호와 같음) |

## 3. 빌드

GitHub 저장소 → **Actions → 안드로이드 앱 빌드 → Run workflow**.
끝나면 실행 화면 아래 **Artifacts** 에서 내려받습니다.

- `app-release.aab` — 플레이 콘솔에 올리는 파일 (비밀이 없으면 서명 안 된 파일이라 올릴 수 없음)
- `app-debug.apk` — 휴대폰에 바로 깔아 보는 시험용 (주소창이 보일 수 있음: 사이트 확인 전이라서)

판 번호(versionCode)는 Actions 실행 번호로 자동으로 올라갑니다.

## 4. 누리집에 '우리 앱' 알리기 (주소창 없애기)

앱이 주소창 없이 열리려면, 전자민원 누리집이 `https://주소/.well-known/assetlinks.json` 으로 앱을 알려야 합니다.
전자민원 서버 환경 변수에 넣고 다시 켭니다.

```
EP_ANDROID_PACKAGE=kr.go.example.minwon
EP_ANDROID_CERT_SHA256=플레이 앱 서명 키 지문,업로드 키 지문
```

- **플레이 앱 서명 키 지문**: 플레이 콘솔 → 앱 → **테스트 및 출시 → 설정 → 앱 서명** 의 "앱 서명 키 인증서" SHA-256.
  플레이에서 받은 앱은 구글이 이 키로 다시 서명하므로 **이 값이 꼭 있어야** 합니다.
- **업로드 키 지문**: Actions 실행 요약(Summary)에 `SHA256:` 으로 나옵니다. 직접 받은 .aab·.apk 시험용.

확인: 휴대폰·PC 브라우저로 `https://주소/.well-known/assetlinks.json` 을 열어 패키지·지문이 보이면 됩니다.

## 5. 구글 플레이 콘솔에 올리기

1. 개발자 계정: 가입비 25달러(한 번).
   - **개인 계정**(2023. 11. 13. 이후 만든 것)은 정식 출시 전에 **시험 참여자 12명 이상이 14일 동안 계속** 비공개 테스트를 해야 출시 신청이 됩니다.
   - **기관(조직) 계정**은 D-U-N-S 번호가 필요합니다 (발급에 시간이 걸림).
2. 앱 만들기 → `app-release.aab` 를 **비공개 테스트** 트랙에 올림 → 시험 참여자 초대.
3. 스토어 등록 정보에 필요한 것:
   - 앱 아이콘 512×512: `android/store/play-icon-512.png`
   - 그래픽 이미지 1024×500, 휴대폰 화면 캡처 2장 이상
   - **개인정보처리방침 주소**: `https://주소/privacy` (전자민원에 이미 있음)
   - **데이터 보안** 설문: 앱 자체는 데이터를 모으지 않지만, 누리집에서 이름·연락처·민원 내용을 받으므로 그대로 적습니다 (전송 암호화: 예, https).
   - **앱 액세스**: 심사자가 로그인 화면을 넘어갈 수 있게 시험용 회원 아이디·비밀번호를 적습니다 (비회원 민원 신청·조회도 된다고 안내).
4. 14일 뒤 **프로덕션 액세스 신청** → 심사 → 출시.

## 6. 공공기관이라면 함께 확인

행정안전부 「모바일 전자정부 서비스 관리 지침」은 대민 모바일 서비스를 반응형 웹 기본으로 하고, 앱으로 만들면 보안취약점 점검·소스코드 보안성 검증을 거치도록 합니다.
이 앱은 누리집을 감싸기만 하고(권한: 인터넷만, 저장 없음) 기능은 누리집에 있지만, **출시 전에 기관 정보보호 담당과 절차를 확인**하세요.
