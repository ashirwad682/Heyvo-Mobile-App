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
| **Android** | `1.1.0` | `3` | November 29, 2026 | Active Stable Production |
| **iOS** | `1.1.0` | `3` | November 29, 2026 | Active Stable Production |
| **Website** | `1.1.0` | `3` | November 29, 2026 | Active Stable Production |

---

## Release Notes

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
