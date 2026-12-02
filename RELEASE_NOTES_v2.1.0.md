# HEYVO Mobile v2.1.0 (Build 9) — Release Notes & Classification

<!-- HEYVO_MIN_VERSION: 1.2.0 -->

## Release Classification

- **Version**: `2.1.0` (`versionCode 9` Android / `CFBundleVersion 9` iOS)
- **Release Tier**: Minor Feature, Calling Reliability, Screen Sharing & UI Update (`Minor`)
- **Platform Scope**: Android (`com.heyvo.app`) & iOS (`com.heyvo.app`, `com.heyvo.app.BroadcastExtension`)
- **Backend Compatibility**: Shared HEYVO PostgreSQL, Socket.IO, E2EE (`aevra-x3dh-dr-v1`), and WebRTC ICE/TURN infrastructure (Web + Android + iOS)
- **Data Preservation**: In-place upgrade preserving user sessions, local encrypted SQLite history, E2EE device keys, App Lock PIN, and preferences

---

## Android Release Notes (`com.heyvo.app` · `2.1.0` · `versionCode 9`)

### New Features & Enhancements
- **Floating Picture-in-Picture (PiP) Video Calls Across Chat Navigation**:
  - Navigating away from a video call or screen share now keeps both participants' live video streams active inside a draggable, corner-snapping, 3-size (`compact` / `standard` / `large`), minimizable translucent PiP window (`ActiveCallBanner` + `floatingPipUtils`).
  - Controls directly in the floating window: expand to full screen (button or double-tap), minimize/restore pill, mute/unmute mic, camera on/off, front/rear camera switch, open chat, and end call.
- **Native Android System Picture-in-Picture (`API 26+` / Auto-Enter `API 31+`)**:
  - Added `HeyvoPictureInPictureModule`, `HeyvoPictureInPicturePackage`, `MainActivity` `onUserLeaveHint` / `onPictureInPictureModeChanged` lifecycle handling, and `android:supportsPictureInPicture="true"`.
  - Automatically suppresses `PrivacyCurtainOverlay` during active OS PiP while rendering edge-to-edge remote + compact local video.
- **Screen Sharing via Android `MediaProjection`**:
  - Enabled `WebRTCModuleOptions.enableMediaProjectionService = true`, `FOREGROUND_SERVICE_MEDIA_PROJECTION` permission, and live screen-share signaling (`call:screen_share_state`) with contain-fit remote viewing.
- **In-Chat Talk Time Summary & Per-Call Durations (`feat/chat-call-talk-time`)**:
  - Displays cumulative `Talked together` banner and per-call duration details directly inside conversation timelines.
- **Animated Doodle Wallpaper & Translucent Conversation UI**:
  - Upgraded `ChatDoodleTileSvg` and `ChatDoodleBackground` with an `Animated.loop` drifting line-art canvas across [ChatThreadView](src/components/ChatThreadView.tsx), transparent/frosted header controls, floating `+` circular button, translucent `"Message"` pill, and translucent soft-blue Send button.

### Calling Fixes & Performance
- Fixed caller state vs receiver delivery signaling: **Calling…** stays until receiver signaling acknowledgement arrives (`call:ringing_ack`), eliminating false **Ringing…** states when offline/unreachable.
- Added `call:busy` handling, Perfect Negotiation glare handling, automatic ICE restart across Wi-Fi ↔ cellular switches, adaptive audio/video bitrates, hardware audio routing (Bluetooth, wired headset, speaker, earpiece), and clean track teardown.

### Android Known Limitations & Signing
- **Signing Status**: Local `HEYVO-Android-v2.1.0.apk` and `HEYVO-Android-v2.1.0.aab` in this release are built in `Release` mode (ProGuard/R8 + Metro Hermes bundle) and signed with `debug.keystore` because no production `release.keystore` / `ANDROID_KEYSTORE_PASSWORD` is configured in this repository or CI secrets. For Play Store or production-keyed upgrades, rebuild with `ANDROID_KEYSTORE_BASE64` + `ANDROID_KEYSTORE_PASSWORD` configured.

---

## iOS Release Notes (`com.heyvo.app` · `2.1.0` · `CFBundleVersion 9`)

### New Features & Enhancements
- **In-App Floating Dual-Video PiP During Chat Navigation**:
  - Persistent root-mounted floating dual-camera PiP window allows users to chat, browse Contacts, or open Settings while seeing both remote and local live video feeds with drag, corner snapping, resize, minimize/restore, mic, camera, flip, and end controls.
- **iOS Screen Sharing via ReplayKit Broadcast Upload Extension**:
  - Added `HEYVOBroadcastExtension` (`com.heyvo.app.BroadcastExtension`) paired with App Group `group.com.heyvo.app`, `RTCScreenSharingExtension`, and `ScreenCapturePickerViewManager` for in-call screen sharing.
- **In-Chat Talk Time Summary, Animated Doodle Canvas & Calling Fixes**:
  - Includes the full `Talked together` conversation banner, animated SVG doodle chat canvas with translucent floating controls, server-authoritative Calling/Ringing states, `call:busy`, Perfect Negotiation, adaptive bitrates, and ICE restart parity.

### iOS Known Limitations & Signing
- **OS Background Picture-in-Picture**: In-app dual-video PiP works across all HEYVO screens while the app is open. System-wide OS PiP for dual camera calls upon backgrounding is not enabled because Apple restricts background camera multitasking without specialized VoIP/sample-buffer entitlements.
- **Signing Status**: Published as `HEYVO-iOS-v2.1.0-unsigned.ipa`, `HEYVO-iOS-v2.1.0-unsigned.ipa.sha256`, and `HEYVO-iOS-v2.1.0.zip` (`iphoneos`, `arm64` Release build). No Apple Distribution certificate or provisioning profiles for `com.heyvo.app` and `com.heyvo.app.BroadcastExtension` are configured locally or in CI secrets; installing on a physical iPhone requires re-signing with your Apple Developer account or configuring `APPLE_BUILD_CERTIFICATE_BASE64` + `APPLE_PROVISIONING_PROFILE_BASE64` via `scripts/ios-export-signed.sh`.
