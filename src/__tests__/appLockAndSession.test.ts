/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Security Tests.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  setAppLockPin,
  getAppLockPinLength,
  verifyAppLockPin,
  getRateLimitStatus,
  recordFailedAttempt,
  resetFailedAttempts,
  shouldLockOnResume,
  getBiometricCapabilities,
} from '../services/appLockService';
import { setSecureDriverForTests } from '../crypto/secureStorage';
import { useAppLockStore } from '../store/useAppLockStore';

describe('App Lock & Persistent Security Service', () => {
  beforeEach(async () => {
    setSecureDriverForTests(null); // memory driver
    await resetFailedAttempts();
  });

  it('sets and verifies app lock PIN using salted PBKDF2', async () => {
    const pin = '123456';
    await setAppLockPin(pin);

    expect(await getAppLockPinLength()).toBe(6);

    const valid = await verifyAppLockPin('123456');
    expect(valid).toBe(true);

    const wrong = await verifyAppLockPin('654321');
    expect(wrong).toBe(false);
  });

  it('correctly supports 4-digit and 6-digit PIN lengths without truncating', async () => {
    // 4-digit PIN
    await setAppLockPin('4321');
    expect(await getAppLockPinLength()).toBe(4);
    expect(await verifyAppLockPin('4321')).toBe(true);
    expect(await verifyAppLockPin('4322')).toBe(false);

    // 6-digit PIN
    await setAppLockPin('825826');
    expect(await getAppLockPinLength()).toBe(6);
    expect(await verifyAppLockPin('825826')).toBe(true);
    expect(await verifyAppLockPin('8258')).toBe(false);
  });

  it('updates store pinLength and handles resetPin seamlessly', async () => {
    const store = useAppLockStore.getState();

    // Setup 6-digit PIN
    await store.setupMethod('pin', '654321');
    expect(useAppLockStore.getState().pinLength).toBe(6);
    expect(useAppLockStore.getState().isLocked).toBe(false);

    // Verify 6-digit PIN unlocks
    useAppLockStore.getState().lock();
    expect(useAppLockStore.getState().isLocked).toBe(true);
    const ok6 = await store.verifyPin('654321');
    expect(ok6).toBe(true);
    expect(useAppLockStore.getState().isLocked).toBe(false);

    // Reset PIN to 4-digit
    await store.resetPin('9999');
    expect(useAppLockStore.getState().pinLength).toBe(4);
    expect(await getAppLockPinLength()).toBe(4);
    expect(await verifyAppLockPin('9999')).toBe(true);
  });

  it('records failed attempts and triggers lockout threshold', async () => {
    let status = await getRateLimitStatus();
    expect(status.isLockedOut).toBe(false);
    expect(status.failedAttempts).toBe(0);

    for (let i = 1; i <= 4; i++) {
      status = await recordFailedAttempt();
      expect(status.isLockedOut).toBe(false);
      expect(status.failedAttempts).toBe(i);
    }

    // 5th attempt triggers 30s lockout
    status = await recordFailedAttempt();
    expect(status.isLockedOut).toBe(true);
    expect(status.remainingSeconds).toBeGreaterThan(0);

    await resetFailedAttempts();
    status = await getRateLimitStatus();
    expect(status.isLockedOut).toBe(false);
    expect(status.failedAttempts).toBe(0);
  });

  it('determines whether app should lock on resume based on policy and active call status', () => {
    const now = Date.now();

    // Active calls should never be interrupted
    expect(shouldLockOnResume({ lastActiveTimestamp: now - 100_000, policy: 'immediate', isCallActive: true })).toBe(false);

    // Immediate policy
    expect(shouldLockOnResume({ lastActiveTimestamp: now - 500, policy: 'immediate', isCallActive: false })).toBe(true);

    // After 30s policy
    expect(shouldLockOnResume({ lastActiveTimestamp: now - 15_000, policy: 'after_30s', isCallActive: false })).toBe(false);
    expect(shouldLockOnResume({ lastActiveTimestamp: now - 35_000, policy: 'after_30s', isCallActive: false })).toBe(true);

    // After 1m policy
    expect(shouldLockOnResume({ lastActiveTimestamp: now - 45_000, policy: 'after_1m', isCallActive: false })).toBe(false);
    expect(shouldLockOnResume({ lastActiveTimestamp: now - 70_000, policy: 'after_1m', isCallActive: false })).toBe(true);
  });

  it('detects biometric capabilities via mock', async () => {
    const caps = await getBiometricCapabilities();
    expect(caps.hasHardware).toBe(true);
    expect(caps.isEnrolled).toBe(true);
  });
});
