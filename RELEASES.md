# HEYVO Release History & Semantic Versioning

HEYVO adheres strictly to [Semantic Versioning (SemVer 2.0.0)](https://semver.org/):
`MAJOR.MINOR.PATCH`

- **MAJOR**: Incompatible API or breaking protocol changes (e.g. 2.0.0).
- **MINOR**: Backward-compatible new features and major system improvements (e.g. 1.1.0).
- **PATCH**: Backward-compatible bug fixes and stability enhancements (e.g. 1.0.1).

---

## Release Matrix

| Platform | Latest Stable Version | Build Number / Version Code | Release Date | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Android** | `2.8.0` | `16` | December 9, 2026 | Release Build (`debug.keystore` fallback unless CI secrets provided) |
| **iOS** | `2.7.0` | `15` | December 9, 2026 | Unsigned `arm64` IPA (Signed with Apple Distribution secrets) |
| **Website** | `1.2.2` | `7` | December 2, 2026 | Active Stable Production |

---

## Release Notes

### [2.8.0] — 2026-12-09 (Android Calling Overhaul · Build 16)

**Classification**: Minor Release (Android Calling, Audio Routing, Active-Call Foreground Service, Notification/Ringtone & WebRTC Video Reliability — iOS untouched)

#### New Features & Fixes
- **Active-Call Foreground Service (`HeyvoCallForegroundService`)**:
  - Keeps Android microphone capture, camera (video calls when permitted), partial CPU wake lock, and low-latency Wi-Fi lock active during backgrounding and screen lock, with quick-return and **End Call** notification actions.
- **Android Audio Focus, Bluetooth & Route Stabilization (`HeyvoAudioRouterPackage`)**:
  - Restores `MODE_IN_COMMUNICATION` and selected output route on `AUDIOFOCUS_GAIN`, filters API 31+ `setCommunicationDevice` candidates to duplex Bluetooth devices (avoiding A2DP traps), and adds a `450ms` route stabilizer after WebRTC audio track startup.
- **Incoming Call Notifications, Ringtone Recursion Fix & FCM Deduplication**:
  - Fixed a `StackOverflowError` in `HeyvoIncomingCallModule.stopIncomingRingtone()`, upgraded incoming call notification channel to `heyvo_incoming_calls_v3` (silent channel so looping `MediaPlayer` + `Vibrator` never overlap), and suppressed duplicate Expo foreground call banners on Android (`HeyvoFirebaseMessagingService` + `pushNotifications.ts`).
- **Android WebRTC Video Track Updates (`SurfaceViewRenderer`)**:
  - Keyed Android `<RtcView>` components with track IDs and `remoteVideoRevision` so newly attached or replaced video tracks render reliably without staying black on reused `MediaStream` URLs.

---

### [2.7.0] — 2026-12-09 (Build 15)

**Classification**: Minor Release (Cross-Platform Calling Sync, Socket.IO Polling+WebSocket Fallback & Always-On-Top Incoming Overlay)

- Added continuous `1.8s` caller status polling (`startOutgoingStatusPolling`), `AppState` resume session sync, multi-step SDP offer retries, Socket.IO `['polling', 'websocket']` transport upgrade, foreground `2.5s` incoming-call watchdog, and modal-free `IncomingCallOverlay`.

---

### [2.6.0] — 2026-12-09

**Classification**: Minor Release (WebRTC Audio/ICE & CallKit Reliability, Premium Redesigned Profile UI, Borderless Settings Header, Split Chats History-Clear vs List-Deletion Actions)

#### New Features & Enhancements
- **Redesigned Premium Profile Screen (`AccountProfileView`)**:
  - Replaced the legacy stacked profile form with a gradient hero cover card (`palette.outBubbleGradient`), `End-to-End Encrypted` pill badge, overlapping elevated avatar with quick camera action, tap-to-copy `@username` handle chip, photo quick actions (`Gallery Crop`, `Camera`, `Remove Photo`), 3-column summary bar (`Chats`, `Presence`, `Identity`), live `0/64` display name editor, icon-led **Identity & Device Record**, collapsible **Change Password** drawer, and direct **App Lock** / **Linked Devices** shortcuts.
- **Settings Top Header Consistency (`ScreenHeader`)**:
  - Updated `ScreenHeader` to a borderless transparent header over `SettingsAmbientBackground` with an elevated circular back button and auto-fitted per-page title across Settings sub-pages, Help Center, and My Account.
- **Chats Header Split Action Controls**:
  - **Select (`ListChecks`) icon**: Multi-select or one-by-one chat selection to delete conversations from the Chats list (`deleteConversationsFromList`).
  - **Delete (`Trash2`) icon**: Select one or more conversations (`Select All` supported) to clear only chat message history (`clearConversationsHistory`) while keeping every user row in the Chats list.
- **WebRTC Media, ICE Buffering, iOS `RTCAudioSession` & Android `AudioFocus`**:
  - Synchronized iOS `RTCAudioSession` manual audio activation with CallKit and `HeyvoAudioRouter`, added Android `AudioFocusRequest` (`USAGE_VOICE_COMMUNICATION`) + mic unmute and isolated `CallKeep` to iOS only, preserved a single stable remote `MediaStream` across `ontrack`/renegotiation, added idempotent duplicate-offer caching and early ICE candidate buffering, stabilized `<RtcView>` keys, and surfaced live ICE + `TURN` vs `STUN` state in the in-call HUD.

#### Known Issues
- **Android Keystore Signing**: Local release builds use `debug.keystore` fallback unless production `ANDROID_KEYSTORE_*` secrets are supplied.
- **iOS Code Signing**: Local builds without an `Apple Distribution` certificate and matching `com.heyvo.app` provisioning profile produce an unsigned `arm64` IPA (`HEYVO-iOS-v2.6.0-unsigned.ipa`) requiring distribution signing before TestFlight or sideload distribution.
- **Backend TURN Relay**: Cross-NAT/cellular calls require `TURN_URLS` configured in the deployed server environment.

---

### [2.5.0] — 2026-12-08

**Classification**: Minor Release (Real-Time Calling & WebRTC Mobile↔Website Audio Overhaul, PushKit/CallKit & FCM Parity, App Lock Calling Safety, Multi-Select Chat List Deletion, Fast Stale-While-Revalidate Boot & UI Polish)

#### New Features & Enhancements
- **WhatsApp-Style Calling, Ringtone & Android ↔ iOS Native Parity**:
  - Added native outgoing ringback audio (`AudioTrack` via `HeyvoAudioRouterPackage` on Android; `AVAudioPlayer` via `HeyvoAudioRouter.swift` on iOS) playing strictly on `call:ringing` and stopping immediately on answer, decline, cancel, end, or timeout.
  - Added Android `HeyvoFirebaseMessagingService` foreground suppression, `endedCallTimestamps` deduplication, `heyvo_incoming_calls_v2` priority channel, native `POST /calls/ringing` & `POST /calls/reject` (`goAsync()`), `phoneCall|microphone` foreground service configuration on `VoiceConnectionService`, `mipmap-*` notification icons, and Full-Screen Intent diagnostics.
  - Added iOS `AppDelegate` PushKit VoIP token sync (`HeyvoVoipTokenUpdated`), `UserDefaults` auth context sync (`syncAuthContext`), native `POST /calls/ringing` on PushKit wake, CallKit cancellation on `call_ended` (PushKit & APNs silent notifications), and `handleNativeEndCallAction` direct Decline synchronization.
  - Added honest reachability feedback (`"Waiting for recipient device…"` after `6s`), `NormalizedCallStatus` coverage (`idle`, `inviting`, `unreachable`), and Device Call Delivery Diagnostics in Settings.
- **Mobile ↔ Website WebRTC Audio & Connection Reliability**:
  - Removed restrictive Android `MediaConstraints.mandatory` traps and invalid bitrate/priority parameters while keeping `encodings[0].active = true`.
  - Forwarded iOS CallKit `didActivateAudioSession` / `didDeactivateAudioSession` to `WebRTCModule`, updated Bluetooth routing to `.allowBluetooth` (duplex HFP), prevented `expo-audio` from overriding voice chat sessions, normalized ICE server URLs, and added a `3.2s` HTTP `POST /calls/offer` fallback when signaling answers lag.
- **App Lock Call Safety & Biometric/Passcode Parity**:
  - Allowed incoming call prompts and active call routes to render smoothly over App Lock while keeping Chats and Settings protected (`shouldRenderAppLockOverlay`), enabled native device PIN/Pattern/Passcode unlock when biometrics are not enrolled (`shouldUseNativeLockPrompt`), and aligned OS biometric labels (`Face ID` / `Touch ID` vs `Face Unlock` / `Fingerprint`).
- **Chat List Deletion (One-by-One, Multi-Select & Bulk Clear)**:
  - Added long-press & header **Select** multi-select mode (`Select All`, floating `Delete (N)` bar, single-chat `Delete for Me` / `Delete for Everyone`, and header **Delete All**), backed by `deleteConversationsFromList` and per-user persisted `hiddenChatsStorage` so cleared chats stay removed across refreshes until new activity or manual chat reopen.
- **Fast Stale-While-Revalidate Boot, Parallel Sync & UI Polish**:
  - Hydrated cached user profile and encrypted conversations immediately during `bootstrapSession` without blocking app launch on cold-start network round-trips, switched conversation and message decryption to parallel batches (`mapInParallelBatches`) with non-blocking SQLite writes and `finally` spinner guards, separated manual `refreshing` and `loadingMore` states in `useCallLogStore`, added the user's circular Profile avatar/monogram to the bottom Profile tab button, refined frosted Chats cards, and fixed `ChatThreadView` window-measured keyboard avoidance + active-call top safe-area alignment.

#### Known Issues
- **Android Keystore Signing**: Local release builds use `debug.keystore` fallback unless production `ANDROID_KEYSTORE_*` secrets are supplied.
- **iOS Code Signing**: Local builds without an `Apple Distribution` certificate and matching `com.heyvo.app` provisioning profile produce an unsigned `arm64` IPA (`HEYVO-iOS-v2.5.0-unsigned.ipa`) requiring distribution signing before TestFlight or sideload distribution.

---

### [2.4.0] — 2026-12-08

**Classification**: Minor Release (Website Parity Completion: Multi-Media Preview & Zoom Lightbox, Drafts, Forwarding, Unread Divider, Interactive Onboarding Tour & Cross-Platform Call/Mute/Notification Sync)

#### New Features & Enhancements
- **Media Sending Preview & Zoomable Photo Lightbox**:
  - Added `PhotoSendingPreviewModal` with multi-select photo/video picking (up to 5 items), thumbnail strip management, caption input, and E2EE encryption/upload only on confirmation.
  - Added `PhotoLightboxModal` with `1x`–`4x` zoom controls, double-tap & native pinch zoom, 90° rotation, file info header, and OS Share / Preview export for decrypted images.
- **Drafts, Message Forwarding, Unread Separator & Jump-to-Latest**:
  - Added per-conversation persistent message drafts (`draftsByConversation` + keystore persistence), E2EE text message forwarding with searchable recipient modal (`forwardMessage`), `Unread Messages` divider anchor (`findFirstUnreadMessageId`), and floating `"Jump to latest"` button (`chat-jump-latest-btn`).
- **Interactive Onboarding Tour & Cross-Device Sync**:
  - Added 5-step Sapphire-Glass `OnboardingTourModal` (`useOnboardingStore`) synced with `PATCH /users/me/onboarding` and Socket.IO `user:onboarding-updated`, plus a replay trigger in Help Center.
- **Calling Mute/Camera Sync, Permission Guard & Notification Dismissal**:
  - Added visible peer muted and camera-off badges across full-screen calls, audio calls, compact HUD, and dual-video PiP, blocked false mute toggles when mic permission/hardware is unavailable (`micUnavailableReason`), re-emitted `call:mute_state` on call connect/reconnect/state sync, and dismissed matching incoming-call notifications on answer/reject/cancel/end.
- **Android Biometric SecurityLevel Fix**:
  - Replaced deprecated `LocalAuthentication.SecurityLevel.BIOMETRIC` access in `appLockService.ts` with `BIOMETRIC_STRONG` / `BIOMETRIC_WEAK` / numeric level checks.

#### Known Issues
- **Android Keystore Signing**: Local release builds use `debug.keystore` fallback unless production `ANDROID_KEYSTORE_*` secrets are supplied.
- **iOS Code Signing**: Local builds without an `Apple Distribution` certificate and matching `com.heyvo.app` provisioning profile produce an unsigned `arm64` IPA (`HEYVO-iOS-v2.4.0-unsigned.ipa`) requiring distribution signing before sideload or TestFlight upload.

---

### [2.3.0] — 2026-12-04

**Classification**: Minor Release (Incoming Call State & Timer Synchronization, Native FCM Calling Delivery, 60 FPS Thread Architecture, E2EE/SQLite Transactions & Stability Overhaul)

#### New Features & Enhancements
- **Incoming Call Status, Acceptance & Synchronized Call Timer Overhaul**:
  - Added `HeyvoFirebaseMessagingService` and hardened native Android/iOS (`HeyvoIncomingCallPackage`, `MainActivity`, CallKeep/PushKit) incoming-call wakeups and overlays so incoming calls display accurate caller metadata, Accept/Decline controls, and never show `"Calling..."` on the receiver device.
  - Enforced monotonic backend-synchronized call states (`INITIATING` → `RINGING` → `ACCEPTED` → `CONNECTING` → `CONNECTED` → terminal states) preventing stale events and duplicate acceptance races.
  - Added server-authoritative `connectedAt` timer synchronization with clock-offset compensation (`serverClockOffsetMs`), ensuring caller and receiver timers start only after media connection succeeds and remain accurate across screen locks/navigation.
- **Video Call UI, PiP Swap, Bluetooth Routing & Screen Sharing Refinements**:
  - Preserved and hardened the full-screen video call UI redesign, `2×3` audio call dock, tap-to-swap primary/PiP streams, 4-corner corner-snapping floating video window (`ActiveCallBanner`), native Bluetooth/wired/speaker audio routing (`HeyvoAudioRouter`), and Android/iOS screen sharing (`MediaProjection` / `ReplayKit`).
- **60 FPS Thread Performance & Real-Time Messaging Reliability**:
  - Isolated `ChatComposer`, `ExpiryCountdownBadge`, and memoized `TimelineRowItem` from `ChatThreadView` `FlatList`, keeping typing and live voice-note recording metering (250ms) off the message list render path.
  - Added request token guards (`openConvRequestTokens`) for stale `openConversationMessages` loads, fixed non-local `beforeSeq` pagination, guarded empty `clientMessageId` deduplication, synchronized `conversations[i].lastMessage` on edits/deletions/expiries, wrapped SQLite batch operations in transactions (`localCache.ts`), and added `local_device_state` locking in `e2eeManager.ts`.
  - Skipped offline retry backoff sleeps in `api.ts` and debounced foreground push-triggered resyncs in `realtimeSync.ts`.
- **Navigation, Auth & Contacts Stability**:
  - Added root `RootErrorBoundary` in `_layout.tsx` and guarded post-call redirects.
  - Fixed capability-aware default auth method selection in `FirstTimeSecuritySetupModal`, added scrollable KeyboardAvoiding recovery in `AppLockOverlay`, fixed phone split-pane row highlight and dynamic phone country defaults in `chats.tsx`, converted `calls.tsx` to granular Zustand selectors, and added paginated searchable device contact lookup (up to 2,000 contacts) in `contacts.tsx`.

#### Known Issues
- **Android Keystore Signing**: Local release builds use `debug.keystore` fallback unless production `ANDROID_KEYSTORE_*` secrets are supplied.
- **iOS Code Signing**: Local/CI builds without an `Apple Distribution` certificate and matching `com.heyvo.app` provisioning profile produce an unsigned `arm64` IPA requiring signing before device sideload/TestFlight distribution.

---

### [2.2.0] — 2026-12-03

**Classification**: Minor Release (Full-Screen Video & `2×3` Audio Call Redesigns, Native Bluetooth Audio Router, Audio-to-Video Switching, Interactive PiP Swap & Home Chat Ambient UI)

#### New Features & Enhancements
- **Full-Screen WhatsApp-Style Video Call & `2×3` Audio Call UIs**: Edge-to-edge video capture layout with top/bottom gradient scrims, `contain` default uncropped scaling + Fit/Fill toggle, stacked top-right controls, borderless floating local PiP (`124×192`), and frosted `2×3` Audio Call dock (`Speaker`, `Video`, `Mute`, `More`, `End`, `Share`) over light/dark atmospheric `ChatDoodleBackground`.
- **Consent-Based Audio-to-Video Switching & Screen Sharing**: Peer-consented real-time Audio-to-Video upgrade (`Accept` / `Decline` prompt in call screen & minimized banner) via glare-safe WebRTC renegotiation without interrupting audio/Bluetooth, plus Screen Share directly from Audio Calls.
- **Interactive Video Swapping & Floating PiP Streamlining**: Tap-to-swap remote and local streams across both full-screen calls and minimized dual-video PiP (`ActiveCallBanner`) with clamped 4-corner drag snapping and removed redundant PiP bars.
- **Native Bluetooth Audio Router**: Added `HeyvoAudioRouterPackage` (Android) and `HeyvoAudioRouter.swift` (iOS) for dynamic Bluetooth, wired headset, earpiece, and speaker detection & manual route switching.
- **Home Chat Surface, Navigation Stability & Call Log Polish**: Applied `SettingsAmbientBackground` to `Chats`, hardened bottom navigation & `MessageInfoModal` (`Info`), improved `HeyvoIncomingCallPackage` / PushKit incoming delivery, removed `"0s talked"` labels from call logs in chats, and shifted minimized compact call banners in-flow.

---

### [2.1.0] — 2026-12-02

**Classification**: Minor Release (Floating Video Call PiP, Screen Sharing, Calling Reliability, Chat Talk Time & Animated Conversation UI)

#### New Features & Enhancements
- **Floating Picture-in-Picture (PiP) Video Calls**: Draggable, corner-snapping, 3-size, minimizable dual-video PiP window across chats, contacts, and settings (`ActiveCallBanner` + `floatingPipUtils`) plus Android OS Picture-in-Picture (`HeyvoPictureInPictureModule` / `MainActivity` `API 26+` / `31+`).
- **Cross-Platform Screen Sharing**: Android `MediaProjection` foreground service and iOS `ReplayKit` `HEYVOBroadcastExtension` (`com.heyvo.app.BroadcastExtension` + App Group `group.com.heyvo.app`).
- **In-Chat Talk Time Tracking**: Added cumulative `Talked together` banner and per-call duration cards inside `ChatThreadView`.
- **Animated Chat Doodle Canvas & Translucent UI**: Full-canvas `Animated.loop` SVG doodle wallpaper (`ChatDoodleTileSvg` / `ChatDoodleBackground`) with frosted transparent header controls, `+` circle, floating `"Message"` pill, and translucent blue Send button inside `ChatThreadView`.
- **Calling Fixes & Performance**: Server-authoritative Calling (`initiating`) vs Ringing (`ringing` only after recipient ack), `call:busy`, Perfect Negotiation offer-glare handling, automatic ICE restart, adaptive bitrates, and Bluetooth/wired audio route recovery.

---

### [2.0.0] — 2026-12-02

**Classification**: Major Release (Complete Mobile UI Redesign, Skeleton Loading, Live Typing & In-Call Messaging)

#### Major Upgrades
- **Complete UI/UX & App Lock Vault Redesign**: Replaced the legacy App Lock screen and updated all mobile screens (`Welcome`, `Login`, `Register`, `Recovery`, `Chats`, `Calls`, `Contacts`, `Settings`, `Account`, `Help`, `Call Details`, and modals) with a unified Sapphire-Indigo glass design system, native-driver circular keypad, animated error shake, `ScanFace` / `Fingerprint` biometric unlock, and consistent `ScreenHeader` navigation.
- **Cross-Screen Skeleton Loading & Error Recovery**: Added battery- & Reduce-Motion-aware `SkeletonPrimitives` across App Boot, Chats, Directory Lookup, Chat Threads, Encrypted Attachments, Call History, Call Details, Settings sections, and Modals with `SkeletonErrorState` retry cards.
- **Live Typing & Next-Gen Calling + In-Call Messaging**: Added 3-dot animated `TypingDots` in chat threads and Chats rows with throttled `typing:start` and `5.5s` stale auto-expiration, WebRTC quality telemetry HUD (RTT, packet loss, jitter, kbps, video FPS, ICE UDP/TCP transport), Low-Data toggle, floating translucent `ActiveCallBanner`, and In-Call Chat / Minimize controls.

---

### [1.2.2] — 2026-12-02

**Classification**: Patch Release (iOS & Android Full Feature Parity & Native PushKit/Camera Sync)

#### Platform Parity & Native Fixes
- Wired native iOS PushKit VoIP token sync (`UserDefaults` / `heyvo_apns_voip_token` -> `/api/push/register`) inside `pushNotifications.ts` (`syncPendingIosVoipToken`, `readStoredIosVoipToken`) and `realtimeSync.ts` so iOS CallKit VoIP wakeups register reliably after login, session restore, and foreground sync.
- Updated iOS video call permission checks in `webrtcCallService.ts` to request live camera authorization via `expo-camera` first before starting WebRTC local capture.
- Enabled explicit native iOS edge-swipe back navigation (`gestureEnabled: true`) in root stack navigation (`app/_layout.tsx`) matching Android Back behavior across all screens, and updated `NSLocalNetworkUsageDescription` in `ios/HEYVO/Info.plist`.

---

### [1.2.1] — 2026-12-02

**Classification**: Patch Release (Security & Backend Configuration Isolation)

#### Security & Privacy Hardening
- Removed all exposed API URLs, server endpoint configuration forms, internal health/database metrics, and client-side admin key inputs from Welcome, Login, Register, Settings, and Help screens.
- Replaced technical monitoring panels with seamless authenticated Connection & Sync status (`GET /users/me/connection-status` & `POST /users/me/connection-sync`), keeping all backend routing and infrastructure details hidden.
- Enforced build-managed internal backend resolution in `config.ts` and sanitized network/timeout error messages.

---

### [1.2.0] — 2026-12-02

**Classification**: Minor Release (Full App Reliability, Responsiveness & Performance Optimization)

#### New Features & Enhancements
- **Interaction Reliability & Duplicate-Tap Protection**:
  - Added module-level re-entrancy locks (`initiatingCall`, `acceptingCallId`, `endingCall`, `restartingIce`) in `useCallStore` and UI busy locks across call buttons, incoming call accept/decline overlay, account registration, password recovery, profile updates, and message/media sending.
  - Added immediate search clear actions and keyboard `returnKeyType="search"` submit handling on contacts & call logs.
  - Added delivery status ticks (`DeliveryTickIcon`) directly inside outgoing conversation preview rows on Chats tab.
- **Performance & Responsiveness Optimization**:
  - Debounced Call Log search queries (`260ms`) with request sequence guards to eliminate race conditions and redundant API traffic while keeping cleared search instantaneous.
  - Added pagination ID deduplication in `useCallLogStore` and React `memo`-ized list rows (`ConversationRow`, `CallLogRow`, `BubbleBody`, `EncryptedAttachmentView`) plus Android `removeClippedSubviews` windowing for 60 FPS scrolling.
- **UI, Keyboard & Error Handling Audit**:
  - Standardized `ServerConfigModal` on the Welcome screen with live state reset and `KeyboardAvoidingView`.
  - Fixed UI Back step navigation, password reveal toggles, and clipboard confirmation feedback on Account Recovery & Account Settings.
  - Added `KeyboardAvoidingView`, visible error/retry panels (Privacy, Linked Devices), `reconnectSocket()` on server override changes, unmount-safe media decryption, and document preview fallbacks across all modals and settings sections.

#### Known Issues
- Push notifications on Android require active Google Play Services; devices without Play Services rely on WebSocket foreground delivery.

---

### [1.1.1] — 2026-12-02

**Classification**: Patch Release (Critical Real-Time Messaging, Receipt & Sync Fixes)

#### Bug Fixes & Real-Time Messaging Reliability
- **Socket.IO Connection & Listener Lifecycle**:
  - Replaced fragile `boundSocketId` guard with instance-scoped listener attachment (`WeakSet` + socket-creation callback) so recreated sockets after token refresh or reconnect always receive real-time events (`message:received`, `message:delivered`, `message:read`, `conversation:created`).
  - Added automatic JWT access token refresh inside Socket.IO `connect_error` (`UNAUTHENTICATED` / `SESSION_INVALID`) and synced refreshed REST tokens back to active sockets.
  - Switched Socket.IO transport order to `['polling', 'websocket']` for reliable connections across cellular networks and reverse proxies, and deferred background pause disconnects to prevent drops during transient Android dialogs/pickers.
- **Cross-Platform Synchronization (Android <-> Website <-> Android)**:
  - Fixed backend `formatConversationSummary` so `lastMessage.deliveryStatus` accurately aggregates peer `delivered`/`read` receipts instead of defaulting to `'sent'`.
  - Added Socket.IO conversation room membership (`conversation:${conversationId}`), `conversation:join` / `conversation:leave` authorization events, and automatic undelivered message catch-up push on reconnect.
  - Fixed Website REST read-receipt fallback endpoint (`/messages/receipt`) and synced conversation `lastMessage` status in real time.
- **Receipt Status & Message History**:
  - Added early server receipt buffering, monotonic `pending -> sending -> sent -> delivered -> read` progression, and SQLite persistence for updated delivery statuses.
  - Enforced strict chronological message ordering (`sequenceNumber` + timestamp tiebreaker), contiguous history preservation across reconnect catch-ups, and automatic loading of newly created website conversations when opening or receiving messages.
  - Fixed `failed` status visibility in the offline outbox instead of masking failures as `sending`.

#### Known Issues
- Push notifications on Android require active Google Play Services; devices without Play Services rely on WebSocket foreground delivery.

---

### [1.1.0] — 2026-11-29

**Classification**: Minor Release (Backward-Compatible Features & Production Parity)

#### New Features
- **Persistent Offline Message Queue & Auto-Sync**:
  - Local-first durable outbox powered by SQLite. Outgoing messages survive force-stops and reboots.
  - Automatic network reconnection detection and batch delivery in exact original order.
  - End-to-end encryption preserved locally (no plaintext stored in outbox logs).
- **Mandatory Biometric / PIN App Lock**:
  - Support for Face ID, Fingerprint / Touch ID, Device Credentials, and App-specific PIN fallback.
  - Dynamic selector for 4-digit or 6-digit PIN length.
  - Privacy curtain overlay in recent-apps switcher.
  - Real-time 30s / 5m lockout countdown timer.
- **Forgot PIN Reset & Account Password Verification**:
  - In-app forgot PIN recovery flow with account password verification.
  - Resilient credential check with inline error messaging.
- **Server Connection & Cloud Diagnostics**:
  - Configurable server URL with live connectivity latency testing.
  - Render / Railway cold-start auto-retry with exponential backoff and user guidance.

#### Improvements & Performance
- **Thermal & Background CPU Optimization**:
  - Single managed Socket.IO connection per app session with idle dormancy.
  - Eliminated background event listener leaks and unnecessary re-renders.
  - Memory-safe memoization of SVG vectors and brand icons.
  - WebRTC media track and hardware camera/mic release on call termination.
- **Responsive Layout & Accessibility**:
  - Full Android 14+ edge-to-edge support with `react-native-safe-area-context`.
  - Tablet/foldable split-pane gating (requires `isTablet && width >= 768`).
  - Minimum 48dp touch targets across all keypad buttons and actions.

#### Bug Fixes
- Fixed 6-digit PIN input inadvertently validating after 4 digits.
- Fixed false "Invalid Credentials" error during Forgot PIN account password reset.
- Resolved Prisma transaction retry timeouts on server authentication routes (`resetPassword`, `changePassword`, `logout`, `revokeSessionOrDevice`).
- Fixed device identity preservation across session expiry (retaining cryptographic keys).
- Fixed stale device and orphaned pre-key cleanup scheduler.

#### Known Issues
- Push notifications on Android require active Google Play Services; devices without Play Services rely on WebSocket foreground delivery.

---

### [1.0.1] — 2026-11-29

**Classification**: Patch Release (Bug Fixes & Thermal Stabilization)

#### Improvements & Fixes
- Addressed mobile overheating through Socket.IO background throttling.
- Added server connection modal for testing network reachability.
- Resolved cold-start timeouts when server is waking up.
- Fixed WebRTC offer/activeCall race condition.

---

### [1.0.0] — 2026-11-28

**Classification**: Initial Major Release

#### Features
- Dual-ratchet end-to-end encrypted messaging with Signal protocol (X3DH + Double Ratchet).
- Audio and video calling powered by WebRTC with DTLS-SRTP encryption.
- Multi-device cryptographic synchronization.
- Initial Android and iOS native builds.
