# HEYVO Mobile v2.2.0 (Android & iOS · Build 10)

<!-- HEYVO_MIN_VERSION: 1.2.0 -->

## Summary
HEYVO v2.2.0 introduces a full-screen WhatsApp-inspired Video Call interface, a redesigned frosted `2×3` Audio Call screen, consent-based Audio-to-Video switching, native Bluetooth audio routing, interactive full-screen and floating PiP video swapping, streamlined PiP windows, Home Chat atmospheric parity, and bottom navigation & messaging stability fixes.

---

## Android Release Notes (`com.heyvo.app` · `2.2.0` · `versionCode 10`)

### New Features & UI Improvements
- **Full-Screen Video Call UI Redesign**:
  - Edge-to-edge video stage with smooth top and bottom gradient scrims (`videoTopScrim`, `videoBottomScrim`), vertically stacked top-right Telemetry & In-Call Chat controls, active audio-route pill, and floating 5-button charcoal dock (`More`, `Speaker/Bluetooth`, `Video`, `Mute`, `End`).
  - Defaults main video rendering to aspect-preserving `contain` scaling (with an interactive Fit/Fill toggle in the PiP card) so participant faces, heads, and shared screens remain uncropped across phones, tablets, portrait, and landscape orientations.
- **Redesigned Audio Call Interface (`2×3` Glass Dock)**:
  - Light/Dark atmospheric `ChatDoodleBackground` + gradient backdrop, centered large avatar stage, top Minimize/Telemetry/In-Call Chat controls, and `2×3` frosted control card (`Speaker`, `Video`, `Mute`, `More`, `End`, `Share`).
- **Consent-Based Audio-to-Video Upgrade & Screen Sharing**:
  - Switch an active connected audio call to video after Camera permission check and real-time peer consent (`Accept` / `Decline` prompt in full-screen call and minimized banner) via glare-safe WebRTC renegotiation without interrupting audio, Bluetooth routing, or call duration.
  - Direct Screen Share toggle (`MediaProjection`) accessible inside both Audio and Video calls.
- **Interactive Video Swapping & Floating PiP Refinements**:
  - Borderless floating local camera preview (`124×192` portrait) with stacked camera flip and Fit/Fill toggles; tap anywhere on the preview to swap remote and local feeds instantaneously in both full-screen calls and floating dual-video PiP (`ActiveCallBanner`) without restarting cameras.
  - Clamped 4-corner draggable PiP bounds and removal of extraneous PiP top/bottom bars.
- **Native Bluetooth & Audio Route Engine (`HeyvoAudioRouterPackage`)**:
  - Real-time detection and manual selection across Bluetooth headsets, wired headphones, earpiece, and speakerphone, preserving selected routes across navigation, video upgrades, and screen sharing.
- **Home Chat Surface & Call Log Polish**:
  - Applied `SettingsAmbientBackground` (cool atmospheric diagonal gradient with top-left and bottom-right ambient orbs) to the `Chats` tab, removed `"0s talked"` clutter from chat call-log rows, and kept minimized active-call banners in-flow so chat headers remain unobstructed.

### Stability, Notifications & Bug Fixes
- Fixed bottom navigation tab transitions (`Chats`, `Calls`, `Profile`, `Settings`, and stack `Contacts`) and hardened `MessageInfoModal` (`Info`) against null/unmounted state crashes.
- Improved incoming call delivery (`HeyvoIncomingCallPackage`), preserved WebRTC connections across screen navigation, and ensured immediate authoritative disconnect handling on hangup or session loss.

### Android Known Limitations & Signing
- Signed with fallback `debug.keystore` because no production `release.keystore` / `ANDROID_KEYSTORE_PASSWORD` is configured in this repository or CI secrets. Supports in-place upgrades over existing GitHub-published `v2.1.0` builds preserving E2EE keys, encrypted SQLite history, and active sessions.

---

## iOS Release Notes (`com.heyvo.app` · `2.2.0` · `CFBundleVersion 10`)

### New Features & UI Improvements
- **Full-Screen Video Call & Redesigned `2×3` Audio Call UI**:
  - Edge-to-edge matte charcoal video layout with scrims, stacked top-right controls, uncropped `contain` scaling with Fit/Fill toggle, and frosted light/dark doodle Audio Call view.
- **Interactive Video Swapping & Floating PiP (`ActiveCallBanner`)**:
  - Tap-to-swap remote and local streams repeatedly across full-screen calls and minimized dual-video PiP, with corner dragging and uncluttered video tiles.
- **Consent-Based Audio-to-Video Upgrade & ReplayKit Screen Sharing**:
  - Real-time peer-consented audio-to-video switching (`Accept` / `Decline`) plus `HEYVOBroadcastExtension` screen sharing directly from Audio and Video calls.
- **Native iOS Bluetooth Audio Router (`HeyvoAudioRouter.swift`)**:
  - Dynamic `AVAudioSession` detection and route switching across Bluetooth HFP/A2DP devices, wired headphones, earpiece, and speakerphone.
- **Home Chat Surface, Navigation Stability & PushKit Sync**:
  - Added `SettingsAmbientBackground` to `Chats`, hardened bottom navigation and message `Info` actions, improved PushKit/CallKit incoming call sync, and removed `"0s talked"` from chat call-log cards.

### iOS Known Limitations & Signing
- **Signing & Distribution Status**: Valid `Apple Distribution` credentials and manual distribution provisioning profiles for `com.heyvo.app` and `com.heyvo.app.BroadcastExtension` are not configured in this environment. iOS release artifacts published here are **unsigned (`HEYVO-iOS-v2.2.0-unsigned.ipa` / `.zip`)** and must be re-signed with an Apple Distribution certificate and provisioning profiles (matching `com.heyvo.app` and `com.heyvo.app.BroadcastExtension`) before physical-device installation or TestFlight upload.
- **Testing Scope**: Verified on iOS Simulator (`iPhone 16 Pro` Release build) and automated Vitest/TypeScript suites; physical device Bluetooth routing, ReplayKit broadcast capture, and live two-device calling require hardware testing after signing.

---

## Installation & Upgrade Instructions
- **Android**: Download `HEYVO-Android-v2.2.0.apk`, verify its SHA-256 checksum against `HEYVO-Android-v2.2.0.apk.sha256`, and install over existing `v2.1.0` to retain local encrypted SQLite history, E2EE keys, App Lock PIN, and active login session.
- **iOS**: Re-sign `HEYVO-iOS-v2.2.0-unsigned.ipa` with your Apple Developer / Distribution certificate and provisioning profiles before installing on physical iOS devices or distributing via TestFlight.
