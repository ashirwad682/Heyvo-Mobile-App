# HEYVO Mobile v2.0.0 (Build 8) — Release Notes & Classification

<!-- HEYVO_MIN_VERSION: 1.2.0 -->

## Release Classification

- **Version**: `2.0.0` (`versionCode 8` Android / `CFBundleVersion 8` iOS)
- **Release Tier**: Major Feature, UI/UX & Real-Time Calling Upgrade (`Major`)
- **Platform Scope**: Android (`com.heyvo.app`) & iOS (`com.heyvo.app`) — Full Feature Parity
- **Backend Compatibility**: Shared HEYVO PostgreSQL, Socket.IO, E2EE (`aevra-x3dh-dr-v1`), and WebRTC ICE/TURN infrastructure (Web + Android + iOS)
- **Data Preservation**: Seamless in-place upgrade preserving user sessions, local encrypted SQLite history, E2EE device keys, App Lock PIN, and preferences

---

## Key Upgrades by Category

### Features & Real-Time Communication
- feat: Real-time animated 3-dot typing indicator (`TypingDots`) inside chat headers, floating composer pills, and Chats conversation rows with throttled `typing:start`, debounced `typing:stop`, stop-on-send/background/unmount, and 5.5s stale auto-expiration.
- feat: In-Call Messaging ("Chat While Talking") with dedicated In-Call Chat & Minimize controls on active audio/video calls plus one-tap return from the redesigned floating translucent `ActiveCallBanner` HUD.
- feat: Next-generation WebRTC call telemetry HUD displaying live RTT, packet loss %, jitter, bitrate (kbps), video FPS, ICE transport protocol (`UDP`/`TCP`), candidate type (`host`/`srflx`/`prflx`/`relay`), and interactive Low-Data video saver mode (`350 kbps` / `15 fps`).

### UI/UX & Skeleton Loading Experience
- feat: Consistent, layout-matched skeleton loading placeholders (`SkeletonPrimitives`) across App Boot, Chats, Directory Lookup, Conversation Threads, Encrypted Attachments, Call History, Call Details, Settings sections, Safety Verification modal, and Message Info modal.
- feat: Accessible (`accessibilityRole="progressbar"`), GPU-composited native opacity shimmer that automatically pauses under OS Reduce Motion and thermal/battery throttling (`shouldThrottleMedia`), paired with unified `SkeletonErrorState` retry cards.
- feat: Upgraded active call audio speaking halo, interactive tappable self-view PiP corner switching, and pulsing caller ring on `IncomingCallOverlay`.

### Fixes & Reliability
- fix: Added explicit `conversationsError`, `messagesErrorByConversation`, and call-log `error` tracking with one-tap retry recovery instead of silent failures or stuck spinners.
- fix: Enforced explicit WebRTC ICE bundling (`iceTransportPolicy: 'all'`, `bundlePolicy: 'max-bundle'`, `rtcpMuxPolicy: 'require'`) and cleared active typing status immediately upon peer message delivery.

### Security, Privacy & Build Signing Pipeline
- security: Maintained strict backend endpoint privacy (zero server URLs or internal infrastructure exposed in mobile UI), E2EE X3DH + Double Ratchet isolation, and iOS PushKit VoIP token synchronization.
- security: Configured strict Apple-signed IPA pipeline (`ios/ExportOptions.plist` + `scripts/ios-export-signed.sh`) verifying `codesign --verify --deep --strict` and rejecting unsigned/adhoc release exports.

---

## Platform Artifacts & Installation Notes

### Android (`com.heyvo.app` · `v2.0.0` · `versionCode 8`)
- `HEYVO-Android-v2.0.0.apk` + `HEYVO-Android-v2.0.0.apk.sha256` (local release APK signed with `debug.keystore` unless built with `release.keystore` / `ANDROID_KEYSTORE_BASE64`).

### iOS (`com.heyvo.app` · `v2.0.0` · `Build 8`)
- `HEYVO-iOS-v2.0.0-unsigned.ipa` + `HEYVO-iOS-v2.0.0-unsigned.ipa.sha256` + `HEYVO-iOS-v2.0.0.zip`: **unsigned** `iphoneos` (`arm64`) Release build — install by re-signing with AltStore, Sideloadly, or your Apple Developer certificate (or configure `APPLE_BUILD_CERTIFICATE_BASE64` + `APPLE_PROVISIONING_PROFILE_BASE64` in CI / `scripts/ios-export-signed.sh` to export an Apple-signed `HEYVO-iOS-v2.0.0.ipa`).
