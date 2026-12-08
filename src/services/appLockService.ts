/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import * as LocalAuthentication from 'expo-local-authentication';
import { sha256 } from '@noble/hashes/sha256';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';
import { secureStore } from '../crypto/secureStorage';

export type AppLockMethod = 'biometric' | 'device_credential' | 'pin';
export type AppLockTimeoutPolicy = 'immediate' | 'after_30s' | 'after_1m';

export interface BiometricCapabilities {
  hasHardware: boolean;
  isEnrolled: boolean;
  biometricType: 'face' | 'fingerprint' | 'iris' | 'none';
  biometricLabel: string;
  supportsDeviceCredentials: boolean;
  securityLevel: LocalAuthentication.SecurityLevel;
}

export interface RateLimitStatus {
  isLockedOut: boolean;
  remainingSeconds: number;
  failedAttempts: number;
}

const APP_LOCK_CONFIGURED_KEY = 'heyvo_app_lock_configured_v1';
const APP_LOCK_METHOD_KEY = 'heyvo_app_lock_method_v1';
const APP_LOCK_TIMEOUT_KEY = 'heyvo_app_lock_timeout_v1';
const APP_LOCK_PIN_HASH_KEY = 'heyvo_app_lock_pin_hash_v1';
const APP_LOCK_PIN_SALT_KEY = 'heyvo_app_lock_pin_salt_v1';
const APP_LOCK_PIN_LENGTH_KEY = 'heyvo_app_lock_pin_length_v1';
const APP_LOCK_FAILED_ATTEMPTS_KEY = 'heyvo_app_lock_failed_attempts_v1';
const APP_LOCK_LOCKOUT_UNTIL_KEY = 'heyvo_app_lock_lockout_until_v1';
const APP_LOCK_LAST_UNLOCK_KEY = 'heyvo_app_lock_last_unlock_v1';

const PBKDF2_ITERATIONS = 10_000;

/**
 * Detect device hardware capabilities for biometric and device credential authentication.
 */
export async function getBiometricCapabilities(): Promise<BiometricCapabilities> {
  try {
    const [hasHardware, isEnrolled, supportedTypes, securityLevel] = await Promise.all([
      LocalAuthentication.hasHardwareAsync().catch(() => false),
      LocalAuthentication.isEnrolledAsync().catch(() => false),
      LocalAuthentication.supportedAuthenticationTypesAsync().catch(() => []),
      LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE),
    ]);

    let biometricType: 'face' | 'fingerprint' | 'iris' | 'none' = 'none';
    let biometricLabel = 'Biometrics';

    const typesList = supportedTypes as number[];
    if (typesList.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      biometricType = 'face';
      biometricLabel = 'Face ID / Facial Recognition';
    } else if (typesList.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      biometricType = 'fingerprint';
      biometricLabel = 'Fingerprint / Touch ID';
    } else if (typesList.includes(LocalAuthentication.AuthenticationType.IRIS)) {
      biometricType = 'iris';
      biometricLabel = 'Iris Recognition';
    }

    const levelMap = LocalAuthentication.SecurityLevel as unknown as Record<string, number | undefined>;
    const supportsDeviceCredentials =
      securityLevel === LocalAuthentication.SecurityLevel.SECRET ||
      (typeof levelMap.BIOMETRIC_STRONG === 'number' &&
        securityLevel === levelMap.BIOMETRIC_STRONG) ||
      (typeof levelMap.BIOMETRIC_WEAK === 'number' &&
        securityLevel === levelMap.BIOMETRIC_WEAK) ||
      securityLevel === 2 ||
      securityLevel === 3;

    return {
      hasHardware,
      isEnrolled,
      biometricType,
      biometricLabel,
      supportsDeviceCredentials,
      securityLevel,
    };
  } catch {
    return {
      hasHardware: false,
      isEnrolled: false,
      biometricType: 'none',
      biometricLabel: 'Unavailable',
      supportsDeviceCredentials: false,
      securityLevel: LocalAuthentication.SecurityLevel.NONE,
    };
  }
}

/**
 * Hash a numeric or alphanumeric PIN with cryptographically secure random salt using PBKDF2-HMAC-SHA256.
 */
function computePinHash(pin: string, salt: Uint8Array): string {
  const pinBytes = new TextEncoder().encode(pin.trim());
  const derived = pbkdf2(sha256, pinBytes, salt, { c: PBKDF2_ITERATIONS, dkLen: 32 });
  return bytesToHex(derived);
}

/**
 * Configure an app-specific PIN fallback. Stores salted PBKDF2 hash in secure storage.
 */
export async function setAppLockPin(pin: string): Promise<void> {
  if (!pin || pin.length < 4 || pin.length > 8) {
    throw new Error('PIN must be between 4 and 8 digits.');
  }
  const salt = randomBytes(32);
  const hash = computePinHash(pin, salt);

  await Promise.all([
    secureStore.setItem(APP_LOCK_PIN_HASH_KEY, hash),
    secureStore.setItem(APP_LOCK_PIN_SALT_KEY, bytesToHex(salt)),
    secureStore.setItem(APP_LOCK_PIN_LENGTH_KEY, String(pin.length)),
  ]);
}

/**
 * Get the stored PIN length (default 6 if not explicitly saved).
 */
export async function getAppLockPinLength(): Promise<number> {
  const raw = await secureStore.getItem(APP_LOCK_PIN_LENGTH_KEY);
  if (raw) {
    const parsed = parseInt(raw, 10);
    if (!isNaN(parsed) && parsed >= 4 && parsed <= 8) {
      return parsed;
    }
  }
  return 6;
}

/**
 * Verify whether an app-specific PIN has been established.
 */
export async function hasAppLockPin(): Promise<boolean> {
  const hash = await secureStore.getItem(APP_LOCK_PIN_HASH_KEY);
  return Boolean(hash);
}

/**
 * Verify rate limit status for app lock attempts.
 */
export async function getRateLimitStatus(): Promise<RateLimitStatus> {
  const [attemptsRaw, lockoutUntilRaw] = await Promise.all([
    secureStore.getItem(APP_LOCK_FAILED_ATTEMPTS_KEY),
    secureStore.getItem(APP_LOCK_LOCKOUT_UNTIL_KEY),
  ]);

  const failedAttempts = attemptsRaw ? parseInt(attemptsRaw, 10) || 0 : 0;
  const lockoutUntil = lockoutUntilRaw ? parseInt(lockoutUntilRaw, 10) || 0 : 0;
  const now = Date.now();

  if (lockoutUntil > now) {
    const remainingSeconds = Math.ceil((lockoutUntil - now) / 1000);
    return { isLockedOut: true, remainingSeconds, failedAttempts };
  }

  return { isLockedOut: false, remainingSeconds: 0, failedAttempts };
}

/**
 * Record a failed unlock attempt. Enforces progressive lockout delays.
 */
export async function recordFailedAttempt(): Promise<RateLimitStatus> {
  const current = await getRateLimitStatus();
  const nextAttempts = current.failedAttempts + 1;
  await secureStore.setItem(APP_LOCK_FAILED_ATTEMPTS_KEY, String(nextAttempts));

  let lockoutMs = 0;
  if (nextAttempts >= 10) {
    lockoutMs = 300_000; // 5 minutes
  } else if (nextAttempts >= 5) {
    lockoutMs = 30_000; // 30 seconds
  }

  if (lockoutMs > 0) {
    const lockoutUntil = Date.now() + lockoutMs;
    await secureStore.setItem(APP_LOCK_LOCKOUT_UNTIL_KEY, String(lockoutUntil));
    return {
      isLockedOut: true,
      remainingSeconds: Math.ceil(lockoutMs / 1000),
      failedAttempts: nextAttempts,
    };
  }

  return {
    isLockedOut: false,
    remainingSeconds: 0,
    failedAttempts: nextAttempts,
  };
}

/**
 * Reset failed unlock counter upon successful authentication.
 */
export async function resetFailedAttempts(): Promise<void> {
  await Promise.all([
    secureStore.deleteItem(APP_LOCK_FAILED_ATTEMPTS_KEY),
    secureStore.deleteItem(APP_LOCK_LOCKOUT_UNTIL_KEY),
  ]);
}

/**
 * Verify app-specific PIN against stored PBKDF2 hash.
 */
export async function verifyAppLockPin(pin: string): Promise<boolean> {
  const rateLimit = await getRateLimitStatus();
  if (rateLimit.isLockedOut) {
    throw new Error(`Too many incorrect attempts. Please wait ${rateLimit.remainingSeconds} seconds.`);
  }

  const [storedHash, storedSaltHex] = await Promise.all([
    secureStore.getItem(APP_LOCK_PIN_HASH_KEY),
    secureStore.getItem(APP_LOCK_PIN_SALT_KEY),
  ]);

  if (!storedHash || !storedSaltHex) {
    throw new Error('No App PIN configured on this device.');
  }

  const salt = hexToBytes(storedSaltHex);
  const computedHash = computePinHash(pin, salt);

  if (computedHash === storedHash) {
    await Promise.all([
      resetFailedAttempts(),
      recordUnlockSuccess(),
      secureStore.setItem(APP_LOCK_PIN_LENGTH_KEY, String(pin.length)),
    ]);
    return true;
  }

  await recordFailedAttempt();
  return false;
}

let nativeBiometricPromptDepth = 0;
let lastNativeBiometricFinishedAt = 0;

/**
 * Returns true while an OS-level biometric / device-credential prompt is open.
 * Used to ignore transient iOS AppState inactive/active transitions caused by Face ID sheets.
 */
export function isNativeBiometricAuthActive(): boolean {
  return nativeBiometricPromptDepth > 0;
}

/**
 * Timestamp (ms) when the most recent native biometric prompt closed.
 */
export function getLastNativeBiometricFinishedAt(): number {
  return lastNativeBiometricFinishedAt;
}

/**
 * Authenticate using native OS biometric prompt or device credential.
 */
export async function authenticateNativeBiometric(params?: {
  promptMessage?: string;
  fallbackLabel?: string;
  disableDeviceFallback?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  nativeBiometricPromptDepth += 1;
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: params?.promptMessage ?? 'Unlock HEYVO',
      cancelLabel: 'Cancel',
      fallbackLabel: params?.fallbackLabel ?? 'Use Passcode',
      disableDeviceFallback: params?.disableDeviceFallback ?? false,
    });

    if (res.success) {
      await Promise.all([resetFailedAttempts(), recordUnlockSuccess()]);
      return { success: true };
    }

    return {
      success: false,
      error: res.error ?? 'Authentication was canceled or not recognized.',
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Biometric authentication failed.',
    };
  } finally {
    nativeBiometricPromptDepth = Math.max(0, nativeBiometricPromptDepth - 1);
    lastNativeBiometricFinishedAt = Date.now();
  }
}

/**
 * Persist unlock timestamp to calculate timeout policy.
 */
export async function recordUnlockSuccess(): Promise<void> {
  await secureStore.setItem(APP_LOCK_LAST_UNLOCK_KEY, String(Date.now()));
}

export async function getLastUnlockTimestamp(): Promise<number> {
  const val = await secureStore.getItem(APP_LOCK_LAST_UNLOCK_KEY);
  return val ? parseInt(val, 10) || 0 : 0;
}

export async function getAppLockConfig(): Promise<{
  isConfigured: boolean;
  method: AppLockMethod;
  timeoutPolicy: AppLockTimeoutPolicy;
}> {
  const [configured, method, timeout] = await Promise.all([
    secureStore.getItem(APP_LOCK_CONFIGURED_KEY),
    secureStore.getItem(APP_LOCK_METHOD_KEY),
    secureStore.getItem(APP_LOCK_TIMEOUT_KEY),
  ]);

  return {
    isConfigured: configured === 'true',
    method: (method as AppLockMethod) || 'biometric',
    timeoutPolicy: (timeout as AppLockTimeoutPolicy) || 'immediate',
  };
}

export async function saveAppLockConfig(config: {
  method?: AppLockMethod;
  timeoutPolicy?: AppLockTimeoutPolicy;
}): Promise<void> {
  const updates: Promise<void>[] = [
    secureStore.setItem(APP_LOCK_CONFIGURED_KEY, 'true'),
  ];
  if (config.method) {
    updates.push(secureStore.setItem(APP_LOCK_METHOD_KEY, config.method));
  }
  if (config.timeoutPolicy) {
    updates.push(secureStore.setItem(APP_LOCK_TIMEOUT_KEY, config.timeoutPolicy));
  }
  await Promise.all(updates);
}

/**
 * Determine if the app must lock based on elapsed time since last active state.
 */
export function shouldLockOnResume(params: {
  lastActiveTimestamp: number;
  policy: AppLockTimeoutPolicy;
  isCallActive?: boolean;
}): boolean {
  if (params.isCallActive) {
    return false;
  }
  const now = Date.now();
  const elapsed = now - params.lastActiveTimestamp;

  switch (params.policy) {
    case 'immediate':
      return true;
    case 'after_30s':
      return elapsed >= 30_000;
    case 'after_1m':
      return elapsed >= 60_000;
    default:
      return true;
  }
}

export function shouldRenderAppLockOverlay(params: {
  isAuthenticated: boolean;
  isLocked: boolean;
  isSetupComplete: boolean;
  hasIncomingCall: boolean;
  hasActiveCall: boolean;
  pathname?: string | null;
}): boolean {
  if (!params.isAuthenticated || !params.isLocked || !params.isSetupComplete) {
    return false;
  }
  // Allow answering incoming calls and viewing the dedicated /call/* screen over App Lock
  // while keeping Chats and Settings protected if the call is minimized.
  if (params.hasIncomingCall) {
    return false;
  }
  if (params.hasActiveCall && String(params.pathname ?? '').startsWith('/call/')) {
    return false;
  }
  return true;
}

export function shouldUseNativeLockPrompt(params: {
  method: AppLockMethod;
  capabilities: BiometricCapabilities | null;
}): boolean {
  if (params.method === 'pin') return false;
  if (params.method === 'device_credential') {
    return Boolean(params.capabilities?.supportsDeviceCredentials);
  }
  return Boolean(params.capabilities?.isEnrolled);
}
