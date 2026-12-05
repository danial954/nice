# Nice

Nice is an Android app for the Iranian market. It shows a realistic, live preview of a
cosmetic procedure on the user's own face and connects users with licensed clinics.
The MVP covers rhinoplasty.

- Product and technical spec: phases and acceptance criteria are tracked in [PROGRESS.md](PROGRESS.md).
- Architecture, modules and how to add a procedure: [ARCHITECTURE.md](ARCHITECTURE.md).

## Download the APK to your phone

### Latest development build (GitHub Actions)

1. Open the repository on GitHub → **Actions** → **Android CI**.
2. Open the most recent green run on `main`.
3. Under **Artifacts**, download `nice-debug-<number>` (a zip). Unzip it to get the `.apk`.
4. Copy the APK to the phone (or download directly on the phone while signed in to GitHub),
   open it, and allow "install unknown apps" for your browser/file manager when asked.

The debug build installs as **Nice** with package `app.nice.debug`, next to any release build.

### Releases

Signed release APKs are published on the repository's **Releases** page (works from a phone
browser without signing in for public repositories). A release is built when:

- a tag like `v0.1.0` is pushed: `git tag v0.1.0 && git push origin v0.1.0`, or
- the **Android CI** workflow is run manually (**Actions → Android CI → Run workflow**);
  this creates a pre-release named `build-<number>`.

## راهنمای نصب روی گوشی (فارسی)

۱. در گیت‌هاب به بخش **Actions** و بعد **Android CI** بروید.
۲. آخرین اجرای سبز (موفق) را باز کنید.
۳. در پایین صفحه، از بخش **Artifacts** فایل `nice-debug-…` را دانلود و از حالت zip خارج کنید.
۴. فایل `.apk` را روی گوشی باز کنید و اجازه‌ی «نصب برنامه‌های ناشناس» را بدهید.

نسخه‌های امضاشده هم در بخش **Releases** مخزن قرار می‌گیرند.

## Build locally (Android Studio)

Requirements: Android Studio (latest stable), JDK 17 (bundled with Android Studio),
Android SDK platform 36.

1. **File → Open** and choose the repository folder. Android Studio syncs Gradle automatically.
2. Select the `app` run configuration and a device, then **Run**.

Command line:

```bash
./gradlew test          # unit tests (all modules)
./gradlew lint          # Android lint
./gradlew :app:assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

## Release signing

The release keystore is never committed. CI reads it from GitHub Secrets
(**Settings → Secrets and variables → Actions**):

| Secret | Value |
|---|---|
| `NICE_KEYSTORE_BASE64` | the `.jks` file, base64-encoded (`base64 -w0 nice-release.jks`) |
| `NICE_KEYSTORE_PASSWORD` | keystore password |
| `NICE_KEY_ALIAS` | key alias |
| `NICE_KEY_PASSWORD` | key password |

Create a keystore once (keep it and its passwords safe — Cafe Bazaar updates need the same key):

```bash
keytool -genkeypair -v -keystore nice-release.jks -alias nice -keyalg RSA -keysize 4096 -validity 10000
```

Locally, release signing uses the same variables, with `NICE_KEYSTORE_PATH` pointing at the file.

## Principles

- Only the operated region changes: no skin smoothing, no colour or lighting changes.
- Face images never leave the device without explicit consent.
- No analytics, ads or crash-reporting SDKs. Open-source dependencies with permissive licences only.
- The app never suggests a procedure or labels a feature as a flaw; the user always chooses.

## Licences

Fonts: Vazirmatn and Inter, both SIL Open Font License 1.1 (see `core/designsystem/licenses/`).
