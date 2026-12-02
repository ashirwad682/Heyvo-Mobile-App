<div align="center">
  <img src="assets/icon.png" alt="HEYVO Logo" width="112" height="112" />
  <h1>HEYVO Mobile</h1>
  <p>
    <strong>Private, End-to-End Encrypted Messaging &amp; Audio/Video Calling for Android and iOS</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Version-2.1.0%20(Build%209)-2B7FFF?style=flat-square" alt="Version 2.1.0 Build 9" />
    <img src="https://img.shields.io/badge/Platforms-Android%20%26%20iOS-0EA5E9?style=flat-square" alt="Android and iOS" />
    <img src="https://img.shields.io/badge/Crypto-X3DH%20%2B%20Double%20Ratchet-10B981?style=flat-square" alt="X3DH and Double Ratchet" />
    <img src="https://img.shields.io/badge/License-Proprietary-1E293B?style=flat-square" alt="Proprietary License" />
  </p>
  <p>
    <a href="#features">Features</a> •
    <a href="#screenshots">Screenshots</a> •
    <a href="#architecture--tech-stack">Architecture</a> •
    <a href="#installation">Installation</a> •
    <a href="#download-statistics">Download Statistics</a> •
    <a href="SECURITY.md">Security</a> •
    <a href="RELEASES.md">Releases</a>
  </p>
</div>

---

## Overview

**HEYVO Mobile** (`com.heyvo.app`) is the native cross-platform mobile client for the HEYVO encrypted communications platform, built with Expo, React Native, TypeScript, and a client-side cryptographic layer (`aevra-x3dh-dr-v1`). Messages and attachments are encrypted on-device before leaving your phone, local databases are sealed with AES-256-GCM under keys protected by the OS Keychain / Android Keystore, and real-time voice and video calls run over WebRTC (`DTLS-SRTP`) with native CallKit and Android Telecom integration.

> [!NOTE]
> **Proprietary Software:** This repository is Copyright © Ashirwad Kumar. All rights reserved. Viewing public source files does not grant a license to copy, modify, redistribute, or deploy this software. See [`LICENSE`](LICENSE) for full terms.

---

## Screenshots

All screenshots below are genuine, unedited captures from HEYVO Mobile test builds containing zero personal account data.

### iOS (`iPhone 16 Pro` Simulator — `v2.0.0` Sapphire Glass UI)

| Welcome & Encryption Overview (`v2.0.0`) |
| :---: |
| <img src="docs/screenshots/ios/welcome.png" alt="HEYVO iOS v2.0.0 Welcome Screen" width="280" /> |

### Android (Pixel Emulator Captures)

| Sign In & Device Enrollment | Contacts Directory Lookup | App Lock & Biometrics Settings |
| :---: | :---: | :---: |
| <img src="docs/screenshots/android/sign-in.png" alt="HEYVO Android Sign In Screen" width="240" /> | <img src="docs/screenshots/android/contacts.png" alt="HEYVO Android Contacts Screen" width="240" /> | <img src="docs/screenshots/android/app-lock-settings.png" alt="HEYVO Android App Lock Settings" width="240" /> |

*Additional logged-in `v2.0.0` screens (Chats list, Chat thread, Active Call HUD, App Lock Vault) are documented in source and [`RELEASE_NOTES_v2.0.0.md`](RELEASE_NOTES_v2.0.0.md) and are omitted here until captured with a dedicated sanitized demo account.*

---

## Features

### Messaging, Contacts & Chat Management
- **End-to-End Encrypted 1:1 Chats:** Client-side `X3DH` + `Double Ratchet` encryption (`aevra-x3dh-dr-v1`) with strict chronological ordering (`sequenceNumber` + timestamp).
- **Live Typing & Receipts:** Animated 3-dot `TypingDots` indicator across chat headers, composer pills, and conversation rows (throttled `typing:start`, debounced `typing:stop`, automatic `5.5s` stale expiration, cleared immediately upon message delivery) alongside monotonic `pending → sending → sent → delivered → read` status ticks.
- **Rich Encrypted Attachments:** Client-side `AES-256-GCM` encryption + `SHA-256` integrity verification for images, videos, voice notes, and documents (`EncryptedAttachmentView`).
- **Chat Controls & Privacy:** Message editing/deletion, message metadata inspection (`MessageInfoModal`), disappearing message timers (`DisappearingSettingsModal`), unread conversation filtering, and bidirectional user blocking.
- **Privacy-Preserving Discovery:** Exact `@username` and `+country` mobile number search plus an optional single-contact native address book picker (`expo-contacts`) without bulk contact uploading.

### Audio & Video Calling & In-Call Messaging
- **Native WebRTC Calling:** High-clarity audio and video calls encrypted via **DTLS-SRTP** (`react-native-webrtc`, `bundlePolicy: 'max-bundle'`, `rtcpMuxPolicy: 'require'`).
- **OS Call Integration:** Native iOS **CallKit** + **PushKit** VoIP wakeups (`ios/`) and Android **Telecom ConnectionService** (`react-native-callkeep`) with duplicate-tap signaling guards.
- **Live Quality HUD & Low-Data Mode:** Real-time telemetry (RTT, packet loss %, jitter, bitrate in kbps, video FPS, ICE UDP/TCP transport protocol, and candidate type `host`/`srflx`/`prflx`/`relay`) with an interactive **Low-Data Mode** (`350 kbps` / `15 fps`).
- **Call Continuity & Controls:** 15-second ICE restart network handoff grace period, Bluetooth / Wired Headset / Earpiece / Speakerphone audio routing, speaking halo animation, tappable self-view PiP corners, **In-Call Chat ("Chat While Talking")**, call minimization (`ActiveCallBanner`), pulsing incoming overlay (`IncomingCallOverlay`), and searchable Call History + Call Details (`app/calls/[callLogId].tsx`).

### Security, Privacy & Biometric App Lock
- **Cryptographic Stack:** Audited `@noble/curves` (`X25519`, `Ed25519`), `@noble/ciphers` (`AES-256-GCM`), and `@noble/hashes` (`HKDF-SHA256`, `HMAC-SHA256`, `PBKDF2-HMAC-SHA256`, `SHA-256`).
- **60-Digit Safety Numbers:** Contact key verification (`SafetyVerificationModal`) with local key pinning and identity-change alerts.
- **Hardware-Backed Keychain / Keystore:** Session JWT tokens, database master key, and App Lock secrets stored in `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, Android Auto Backup disabled).
- **Mandatory App Lock Vault (`v2.0.0` Redesign):** Face ID, Fingerprint / Touch ID, Iris, and OS Device Credentials (`expo-local-authentication`), plus a 4–8 digit PIN hashed with a 32-byte random salt via `PBKDF2-HMAC-SHA256` (`10,000` iterations), escalating failed-attempt lockouts (`30s` / `5m`), Forgot-PIN account password reset, and a recent-apps **Privacy Curtain Overlay**.
- **Account Recovery:** Offline **256-bit Recovery Key** with client-derived verification and optional revocation of other linked devices, plus Bloom-filter username availability checks (`bloomFilter.ts`).

### Offline Messaging & Automatic Synchronization
- **Durable SQLite Outbox & Cache:** Outgoing messages and conversation/message caches persist locally in AES-256-GCM encrypted SQLite (`heyvo_cache_v1.db`), surviving app restarts and network drops.
- **Automatic Catch-Up Sync:** `@react-native-community/netinfo` connectivity monitoring and `Socket.IO` reconnect catch-up flush pending messages in original queue order, backed by explicit `conversationsError` / `messagesErrorByConversation` retry UI (`SkeletonErrorState`).

### UI/UX, Notifications, Account & Settings
- **Sapphire Glass Theme & Skeletons (`v2.0.0`):** Crisp Light, Midnight Dark, and System theme modes paired with layout-matched `SkeletonPrimitives` shimmer loaders that pause under OS Reduce Motion or thermal/battery throttling (`useThermalStore`).
- **Push Notifications & VoIP Wakeups:** `expo-notifications`, Firebase Cloud Messaging (Android), and APNs / PushKit (iOS).
- **Account & Settings Suite (`9` Sections):** Display profile & 1:1 cropped avatar uploads (`app/account.tsx`), password management, Linked Devices & Pairing, Connection & Sync diagnostics, Privacy & Blocked Users, Storage & Encrypted Cache management, Searchable Help Center (`app/help.tsx`), and an automated in-app SemVer updater (`appUpdateService.ts`).

---

## Architecture & Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Framework & Routing** | React Native `0.88.1`, React `19.3.1`, Expo `~58.1.0`, Expo Router `~58.0.33`, TypeScript `^5.7.3` |
| **State & Performance** | Zustand `^5.0.3`, `@shopify/flash-list` `2.3.3`, React Native Reanimated `~4.8.0` |
| **Cryptography & Storage** | `@noble/curves` `^1.8.1`, `@noble/ciphers` `^2.4.0`, `@noble/hashes` `^1.7.1`, `expo-secure-store`, `expo-sqlite`, `expo-local-authentication` |
| **Realtime & Calling** | `socket.io-client` `^4.8.1`, `react-native-webrtc` `^155.0.1`, `react-native-callkeep` `^4.6.1`, `@react-native-community/netinfo` |
| **Media & Device** | `expo-camera`, `expo-audio`, `expo-video`, `expo-image-picker`, `expo-document-picker`, `expo-contacts`, `expo-notifications` |
| **Testing** | Vitest `^3.0.7` (`18` test suites, `80` automated tests), TypeScript strict check (`tsc --noEmit`) |

```text
Heyvo-Mobile-App/
├── app/                     # Expo Router screens: (auth), (tabs), call/, calls/, chat/, settings/
├── assets/                  # App icons, adaptive icons, notification & splash assets
├── docs/screenshots/        # Sanitized Android & iOS screenshots
├── ios/ & android/          # Native iOS (CallKit/PushKit) and Android (Telecom/Gradle) projects
├── plugins/                 # Custom Expo config plugin (withHeyvoNativeCalling.js)
├── scripts/                 # Apple-signed IPA export & verification script (ios-export-signed.sh)
├── src/
│   ├── components/          # UI primitives, GlassPrimitives, SkeletonPrimitives, AppLockOverlay, Call HUDs
│   ├── crypto/              # X3DH + Double Ratchet (protocol.ts), e2eeManager, mediaCrypto, keystore
│   ├── services/            # REST API, Socket.IO, WebRTC calling, App Lock, local cache, SemVer updater
│   ├── store/               # Zustand stores (auth, chat, call, callLog, appLock, network, theme, thermal)
│   ├── theme/               # Design tokens and tablet/foldable responsive helpers
│   └── __tests__/           # Vitest unit & security configuration suites
├── .env.example             # Safe local development placeholder configuration
├── SECURITY.md              # Detailed security architecture & vulnerability disclosure policy
├── RELEASES.md              # Full semantic version history
└── LICENSE                  # Proprietary All-Rights-Reserved license
```

---

## Installation

Download release binaries strictly from the verified [**GitHub Releases**](https://github.com/ashirwad682/Heyvo-Mobile-App/releases) page.

### Android (`com.heyvo.app`)
1. Download `HEYVO-Android-v2.1.0.apk` and `HEYVO-Android-v2.1.0.apk.sha256` from the latest release.
2. Verify file integrity before installing:
   ```bash
   shasum -a 256 -c HEYVO-Android-v2.1.0.apk.sha256
   ```
3. Transfer or open the `.apk` on your Android device (Android `7.0` / API `24` or newer) and allow installation from your trusted source when prompted.
   *(Note: Community release builds fall back to `debug.keystore` unless built with a production `release.keystore` CI secret.)*

### iOS (`com.heyvo.app`)
- **Current GitHub Release (`v2.1.0` Build 9):** Published as `HEYVO-iOS-v2.1.0-unsigned.ipa` (`iphoneos`, `arm64`) alongside `HEYVO-iOS-v2.1.0-unsigned.ipa.sha256` and `HEYVO-iOS-v2.1.0.zip`.
- Installing an unsigned `.ipa` on an iOS device (`iOS 16.4` or newer) requires signing it with your own Apple Developer certificate or sideloading tool (such as AltStore, Sideloadly, or Xcode).
- When Apple Distribution secrets are configured in CI (`scripts/ios-export-signed.sh`), signed builds are exported strictly as `HEYVO-iOS-v<VERSION>.ipa` with `codesign --verify --deep --strict` validation.

---

## Development & Build Instructions

### Prerequisites
- Node.js `20+` and npm
- **Android:** Java `17`, Android SDK (`compileSdkVersion 37`, `targetSdkVersion 37`, `minSdkVersion 24`)
- **iOS:** macOS with Xcode and CocoaPods (`pod install` inside `ios/`)

### Environment Configuration
Copy [`.env.example`](.env.example) to `.env` for local development (loopback / emulator URLs only). Production and preview builds must supply encrypted HTTPS and WSS endpoints via build environment variables (`EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL`) — **never commit `.env` or private secrets**.

```bash
cp .env.example .env
```

### Run, Typecheck & Test
```bash
npm start
npx tsc --noEmit
npx vitest run
```

### Build Release Binaries Locally
- **Android (APK & App Bundle):**
  ```bash
  cd android && ./gradlew assembleRelease bundleRelease
  ```
- **iOS (Signed Release Archive with Apple Distribution credentials):**
  ```bash
  ./scripts/ios-export-signed.sh 2.1.0
  ```

---

## Download Statistics

Android and iOS metrics are tracked independently. Raw **GitHub Releases asset downloads** reflect binary file requests from GitHub and **do not represent unique active users, verified installations, or App Store / Play Store installs**.

### Android Statistics (`com.heyvo.app`)

| Metric | Value | Source & Verification |
| :--- | :--- | :--- |
| **Latest Android Version** | `2.1.0` (`versionCode 9`) | Verified (`package.json`, `android/app/build.gradle`) |
| **Google Play Console Installs / Acquisitions** | `Statistics unavailable` | Google Play Console API / store listing not connected |
| **GitHub `v2.1.0` Android Asset Downloads** | `0` (`APK: 0`, `AAB: 0`) | Live GitHub Releases API (New Release) |
| **GitHub Historical Android Asset Downloads (`v1.0.0`–`v2.0.0`)** | `8` (`v2.0.0`: `0`, `v1.2.2`: `1`, `v1.2.1`: `1`, `v1.2.0`: `1`, `v1.1.1`: `1`, `v1.1.0`: `2`, `v1.0.0`: `2`) | Live GitHub Releases API (`.apk` binaries only; `.sha256` excluded) |
| **Total GitHub Android Binary Downloads** | **`8`** | Raw binary downloads across `v1.0.0`–`v2.1.0` |

### iOS Statistics (`com.heyvo.app`)

| Metric | Value | Source & Verification |
| :--- | :--- | :--- |
| **Latest iOS Version** | `2.1.0` (`CFBundleVersion 9`) | Verified (`package.json`, `ios/HEYVO/Info.plist`) |
| **App Store Connect / First-Time Downloads** | `Statistics unavailable` | App Store Connect API / TestFlight listing not connected |
| **GitHub `v2.1.0` iOS Asset Downloads** | `0` (`Unsigned IPA: 0`, `ZIP: 0`) | Live GitHub Releases API (New Release) |
| **GitHub Historical iOS Asset Downloads (`v1.0.0`–`v2.0.0`)** | `4` (`v2.0.0`: `0`, `v1.2.2` IPA+ZIP: `2`, `v1.1.0` ZIP: `1`, `v1.0.0` IPA: `1`) | Live GitHub Releases API (`.ipa`/`.zip` binaries only; `.sha256` excluded) |
| **Total GitHub iOS Binary Downloads** | **`4`** | Raw binary downloads across `v1.0.0`–`v2.1.0` |

**Last Statistics Update:** `2026-12-02T16:05:19Z` (`2026-12-02 21:42 IST`) via `gh api repos/ashirwad682/Heyvo-Mobile-App/releases`.

*Connecting verified store analytics:* To enable Play Store or App Store statistics later without exposing credentials, add read-only Google Play Reporting / App Store Connect API credentials strictly inside private server-side reporting or encrypted CI secrets and publish aggregated summaries here.

---

## Releases & Known Limitations

- **Latest Release (`v2.1.0` · Build `9` · December 2, 2026):** Floating dual-video PiP calls during chat navigation + Android native OS Picture-in-Picture (`API 26+`/`31+`), encrypted screen sharing (`MediaProjection` on Android & `ReplayKit` `HEYVOBroadcastExtension` on iOS), server-authoritative Calling/Ringing/Busy & ICE-restart calling reliability, in-chat Total Talk Time summary & call durations, and animated SVG doodle conversation UI with translucent controls. See [`RELEASE_NOTES_v2.1.0.md`](RELEASE_NOTES_v2.1.0.md) and [`RELEASES.md`](RELEASES.md) for full details.
- **Known Limitations & Platform Differences:**
  - **iOS Distribution:** `v2.1.0` is currently distributed as an unsigned `.ipa` / `.zip` on GitHub Releases until an Apple Distribution certificate and provisioning profiles for `com.heyvo.app` and `com.heyvo.app.BroadcastExtension` are connected; iOS OS background PiP is limited by Apple's dual-camera multitasking restrictions (full floating PiP works across all in-app HEYVO screens).
  - **Android Signing:** Community release builds fall back to `debug.keystore` unless a production `release.keystore` is configured in CI secrets; devices without Google Play Services rely on active WebSocket foreground delivery rather than FCM push wakeups.
  - **Package Workspace Dependency:** [`package.json`](package.json) declares `@aevra/shared` as `workspace:*` when built inside the HEYVO monorepo.

---

## Support & Issue Reporting

- **Bug Reports & Platform Issues:** Open an issue in [**GitHub Issues**](https://github.com/ashirwad682/Heyvo-Mobile-App/issues) with your platform (`Android` / `iOS`), app version (`2.1.0`), build number (`9`), and reproduction steps. Never post tokens, keys, phone numbers, or personal messages in issues.
- **Security Vulnerabilities:** Please follow [`SECURITY.md`](SECURITY.md) and report privately through GitHub Security Advisories instead of opening a public issue.
