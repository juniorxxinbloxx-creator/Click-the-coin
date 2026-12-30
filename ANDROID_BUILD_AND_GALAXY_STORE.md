# Click the Coin — Android & Samsung Galaxy Store Guide

This project packages the **existing Click the Coin website** (`https://click-the-coin.ai.studio`) into a native Capacitor 7 Android application ready for **Samsung Galaxy Store**.

## App Identity
- **App Name:** Click the Coin
- **Package ID:** `com.juniorxx.clickthecoin` (`com.juniorxx.clickthecoin.debug` for debug builds)
- **Live Website URL:** `https://click-the-coin.ai.studio`
- **Minimum Android:** Android 7.0 (API 24)
- **Target / Compile SDK:** Android 15 (API 35)
- **64-bit ABIs:** `arm64-v8a`, `armeabi-v7a`, `x86_64`
- **Galaxy Store Icon (512×512 PNG):** `android-assets/galaxy-store-icon-512x512.png`

---

## What Is Included
- Full Android Studio / Gradle project in `/android`
- Capacitor 7 config in `/capacitor.config.json` with HTTPS-only networking (`cleartext: false`)
- Branded loading screen (`android-www/index.html`) and offline/connection-error screen with Retry (`android-www/offline.html`)
- Immersive fullscreen mode (edge-to-edge, transient system bars on swipe, punch-hole cutout support)
- Native Android back button (`OnBackPressedCallback`: navigates WebView history first, then double-press to exit)
- Safe popup WebView support for Firebase `signInWithPopup` and PATA checkout widgets
- Strict HTTPS `network_security_config.xml` (`cleartextTrafficPermitted="false"`) and minimal permissions (`INTERNET`, `ACCESS_NETWORK_STATE`)
- Complete mipmap launcher icons (`mdpi`–`xxxhdpi`), round icons, adaptive icons (`mipmap-anydpi-v26`), and portrait/landscape splash screens (`drawable-*`)
- Release signing template at `android/keystore.properties.example` (zero secrets committed)

---

## Prerequisites (On Your Build Machine)
1. **Android Studio** (Ladybug or newer) with **Android SDK 35** and **Build Tools 35.x**
2. **JDK 17 or 21** (bundled with Android Studio)
3. **Node.js 20+** and `npm install`

> Note: This AI Studio container does not include Java JDK or the Android SDK, so APK/AAB compilation must be run locally in Android Studio or via Gradle on a machine with the Android SDK installed.

---

## Build Instructions

### 1. Sync Capacitor (after editing `capacitor.config.json` or `android-www/`)
```bash
npm run cap:sync
```

### 2. Build a Debug APK (for phone testing)
Via command line:
```bash
cd android
./gradlew assembleDebug
```
Output:
- `android/app/build/outputs/apk/debug/app-debug.apk`

Via Android Studio:
1. Run `npm run cap:open` (or open the `android/` folder in Android Studio).
2. Let Gradle sync finish.
3. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

### 3. Generate Your Release Signing Keystore (One Time Only)
Store this file **safely and privately** — never commit it to Git!
```bash
keytool -genkeypair -v \
  -keystore android/app/click-the-coin-release.jks \
  -alias click-the-coin \
  -keyalg RSA -keysize 2048 -validity 10000
```
Copy `android/keystore.properties.example` to `android/keystore.properties` and fill in your real keystore path, alias, and passwords. (`android/keystore.properties` and `*.jks` are already gitignored.)

### 4. Build Signed Release APK & AAB
```bash
cd android
./gradlew assembleRelease bundleRelease
```
Outputs:
- **Release APK:** `android/app/build/outputs/apk/release/app-release.apk` (direct Galaxy Store APK upload)
- **Release AAB:** `android/app/build/outputs/bundle/release/app-release.aab` (Android App Bundle upload)

---

## Firebase Authentication & Google Sign-In Verification
1. Open **Firebase Console → Authentication → Settings → Authorized domains** and confirm `click-the-coin.ai.studio` is listed.
2. **Important Google OAuth WebView note:** Google periodically restricts OAuth sign-in inside embedded Android WebViews (`disallowed_useragent`). Email/Password sign-in always works natively inside the app. Before publishing, test **Google Sign-In** on a real Samsung device:
   - If Google blocks the popup inside WebView, add Chrome Custom Tabs / native Credential Manager Google Sign-In (e.g. `@codetrix-studio/capacitor-google-auth` or `@capacitor-firebase/authentication`) using your Android package ID (`com.juniorxx.clickthecoin`) and your release keystore SHA-1/SHA-256 fingerprints in Firebase Console.

---

## Samsung Galaxy Store Publishing Checklist
- [ ] **Samsung Seller Portal account** created & verified at `https://seller.samsungapps.com`
- [ ] **App Binary:** Signed **64-bit** release APK (or AAB if enabled on your Seller Portal listing) with `targetSdkVersion 35`, `versionCode 1` (increment on every update), `versionName "1.0.0"`
- [ ] **Icon:** Upload `android-assets/galaxy-store-icon-512x512.png` (512×512 PNG, no alpha clutter)
- [ ] **Screenshots:** Capture at least 4 high-resolution screenshots (phone portrait, plus optional Galaxy Tab/Fold screenshots) showing Home, Coins, Shop/Wheel, and Leaderboard
- [ ] **Description & Privacy Policy:** Add an HTTPS Privacy Policy URL covering player accounts, Firebase Auth, Firestore saves, and (when enabled) PATA payments
- [ ] **Age Rating / Content Rating:** Complete Galaxy Store's content rating questionnaire honestly
- [ ] **Device Testing:** Test on a physical Samsung Galaxy phone:
  - Cold launch splash screen (no white flash)
  - Fullscreen layout with camera punch-hole cutout
  - Back button (navigates back, double-press exits cleanly)
  - Airplane mode / offline launch shows `offline.html` and Retry reconnects smoothly
  - Sign in, click coin, equip coin, buy upgrade, rebirth, 10-second autosave, close & reopen preserves progress
  - Leaderboard, New Year's event, achievements, and owner Admin tab work identically to web
  - PATA payment widget displays safely in its current configured state (disabled until merchant approval)
- [ ] **Billing & Security Check:** No secrets, service-account keys, or debuggable flags in the release APK (`debuggable` is `true` only for `debug` buildType)
