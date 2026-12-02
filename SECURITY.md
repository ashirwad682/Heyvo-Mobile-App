# Security Policy — HEYVO Mobile (`com.heyvo.app`)

Copyright © Ashirwad Kumar. All rights reserved.

HEYVO Mobile is designed for private, real-time encrypted messaging and audio/video communication on Android and iOS. This document describes the security controls actually implemented in this repository, known platform constraints, supported versions, and how to report vulnerabilities responsibly.

---

## Supported Versions

| Version | Build | Status | Notes |
| :--- | :--- | :--- | :--- |
| **`2.0.x`** | `8` | **Supported** | Active release receiving security and reliability updates |
| `1.2.x` | `5`–`7` | Limited / Transitional | Baseline minimum compatibility (`HEYVO_MIN_VERSION: 1.2.0`) |
| `< 1.2.0` | `1`–`4` | Unsupported | End of support; in-app updater prompts upgrade |

---

## Security Architecture & Implemented Protections

### 1. End-to-End Encrypted Messaging (`aevra-x3dh-dr-v1`)
Implemented client-side in [`src/crypto/protocol.ts`](src/crypto/protocol.ts), [`src/crypto/e2eeManager.ts`](src/crypto/e2eeManager.ts), and [`src/crypto/mediaCrypto.ts`](src/crypto/mediaCrypto.ts) using `@noble/curves`, `@noble/ciphers`, and `@noble/hashes`:
- **Device Identity & Pre-Keys:** Each enrolled device generates an `X25519` Identity Key, an `Ed25519` Signing Key, a Signed Pre-Key rotated on a 7-day cycle, and an initial batch of 20 One-Time Pre-Keys (automatically replenished via `/keys/upload-prekeys`).
- **Session Establishment & Forward Secrecy:** Initial key agreement uses `X3DH` (`HKDF-SHA256`, domain info `AEVRA_X3DH_V1`) followed by a **Double Ratchet** (`AEVRA_DR_ROOT_V1` with `HMAC-SHA256` symmetric chain advancement and per-message `AES-256-GCM` AEAD encryption, bounding skipped message keys to `100`).
- **Encrypted Attachments:** Photos, videos, audio clips, and files are encrypted on-device with a fresh random 256-bit key and 12-byte IV (`AES-256-GCM`), accompanied by a lowercase **SHA-256** digest verified in `decryptMediaBytes` prior to decryption.
- **Safety Number Verification & Identity Pinning:** Contacts expose a deterministic **60-digit Safety Number** (`computeSafetyNumber`) and per-device key pinning in local `trusted_identities`, alerting users if a contact's device identity key changes.

### 2. Real-Time Audio & Video Calling (`WebRTC` / `DTLS-SRTP`)
- Call signaling messages and ICE configurations are exchanged over TLS-protected API and Socket.IO channels (`src/services/webrtcCallService.ts`).
- Live voice and video media streams are negotiated via WebRTC with **DTLS-SRTP** encryption (`bundlePolicy: 'max-bundle'`, `rtcpMuxPolicy: 'require'`).
- *Scope note:* Call media relies on WebRTC DTLS-SRTP transport encryption between ICE peers/relays; standalone per-frame Insertable Streams E2EE above DTLS-SRTP is not claimed.

### 3. Authentication, Sessions & Recovery
- **Bearer Tokens:** Short-lived access tokens and refresh tokens (`heyvo_access_token_v1`, `heyvo_refresh_token_v1` in `src/services/api.ts`) are persisted inside OS-backed `expo-secure-store` and automatically rotated on `UNAUTHENTICATED` / `401` responses.
- **Account Recovery:** Accounts are protected by user passwords plus a client-generated offline **256-bit Recovery Key** (`deriveRecoveryVerifier`), enabling password recovery (`app/(auth)/recovery.tsx`) with optional revocation of other active device sessions.
- **Username Lookup Privacy:** Registration integrates a local Bloom filter (`src/crypto/bloomFilter.ts`) to check username availability before hitting backend directory endpoints.

### 4. Local Storage & Platform Key Protection
- **Hardware-Backed Keychain / Keystore (`src/crypto/secureStorage.ts`):** Sensitive items are stored via `expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` accessibility (`keychainAccessible`).
- **Android Cloud Backup Disabled:** `app.config.ts` configures `expo-secure-store` with `configureAndroidBackup: false` so device key material is excluded from unencrypted Android cloud backups.
- **Encrypted SQLite Persistence (`src/crypto/keystore.ts`, `src/services/localCache.ts`):** Both cryptographic state (`heyvo_secure_v1.db`) and offline message/outbox cache (`heyvo_cache_v1.db`) encrypt payloads client-side using **AES-256-GCM** with authenticated associated data (`HEYVO_SQLITE_V1|<label>`) under a random 256-bit master key stored in `expo-secure-store`.

### 5. App Lock, Biometrics & Screen Privacy
- **Mandatory App Lock (`src/services/appLockService.ts`, `src/components/AppLockOverlay.tsx`):** Supports hardware biometrics (**Face ID**, **Fingerprint / Touch ID**, **Iris**, or **OS Device Credentials** via `expo-local-authentication`) paired with a 4- to 8-digit app-specific PIN.
- **PIN Key Derivation & Lockouts:** App Lock PINs are salted with 32 random bytes and derived using **PBKDF2-HMAC-SHA256 (`10,000` iterations)**. Persistent failed-attempt tracking enforces escalating lockout delays (`30s` and `5m` tiers).
- **Privacy Curtain:** `PrivacyCurtainOverlay` masks sensitive conversation screens when moving the application into the background or OS task switcher.

### 6. Transport & Binary Release Integrity
- **HTTPS / WSS Enforcement:** `validateServerUrl` (`src/services/config.ts`) enforces `https://` endpoints on remote production builds and rejects remote cleartext HTTP origins.
- **Trusted Update Origins:** In-app update discovery (`src/services/appUpdateService.ts`) validates external download targets against a strict HTTPS allowlist (`GitHub Releases`, `Apple App Store`, `TestFlight`) and ships `.sha256` checksum files alongside binaries.
- **Release Signing Transparency:**
  - *iOS:* Official Apple-signed `.ipa` exports require Apple Distribution certificates and provisioning profiles (`scripts/ios-export-signed.sh`, verifying `codesign --verify --deep --strict` and rejecting adhoc exports). Builds published without Apple signing secrets are explicitly named `*-unsigned.ipa`.
  - *Android:* Release builds without a configured production `release.keystore` CI secret fall back to `debug.keystore` (`android/app/build.gradle`) and should only be used for evaluation/sideloading, not Play Store distribution.

---

## Reporting a Vulnerability

**Do NOT report security vulnerabilities via public GitHub Issues or Pull Requests.**

To report a suspected vulnerability safely:
1. Open the repository's **Security -> Advisories -> Report a vulnerability** workflow on GitHub (`https://github.com/ashirwad682/Heyvo-Mobile-App/security/advisories/new`).
2. Include the affected version/build (`2.0.0`, Build `8`), platform (`Android` or `iOS`), reproduction steps, potential impact, and any proof-of-concept details (excluding real user data or secrets).

### Out of Scope / Non-Vulnerabilities
- Vulnerabilities requiring physical unlocked access after disabling OS lock controls.
- Absence of third-party store distribution on unsigned / debug-fallback community artifacts (these are documented explicitly in release notes).
- Social engineering, phishing, or compromised user devices/OS environments.
