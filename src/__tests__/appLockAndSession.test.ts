/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Security Tests.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as LocalAuthentication from 'expo-local-authentication';
import {
  setAppLockPin,
  getAppLockPinLength,
  verifyAppLockPin,
  getRateLimitStatus,
  recordFailedAttempt,
  resetFailedAttempts,
  shouldLockOnResume,
  shouldRenderAppLockOverlay,
  shouldUseNativeLockPrompt,
  getBiometricCapabilities,
} from '../services/appLockService';
import { setSecureDriverForTests } from '../crypto/secureStorage';
import { useAppLockStore } from '../store/useAppLockStore';

describe('App Lock & Persistent Security Service', () => {
  beforeEach(async () => {
    setSecureDriverForTests(null); // memory driver
    await resetFailedAttempts();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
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

  it('does not loop Face ID on iOS inactive/active transitions caused by the biometric sheet', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));

    await useAppLockStore.getState().setupMethod('biometric');
    expect(useAppLockStore.getState().isLocked).toBe(false);

    // Advance past unlock cooldown before simulating a real background -> resume cycle
    vi.advanceTimersByTime(5000);

    const authSpy = vi.spyOn(LocalAuthentication, 'authenticateAsync').mockImplementation(async () => {
      // Simulate iOS Face ID sheet putting the app into 'inactive' while open
      await useAppLockStore.getState().handleAppStateChange('inactive');
      return { success: true };
    });

    // Real background exit -> locks with immediate policy
    await useAppLockStore.getState().handleAppStateChange('background');
    expect(useAppLockStore.getState().isLocked).toBe(true);

    // Resume triggers biometric prompt once
    await useAppLockStore.getState().handleAppStateChange('active');
    await vi.runAllTimersAsync();

    // iOS fires 'active' after Face ID sheet dismisses — must NOT re-lock or re-prompt
    await useAppLockStore.getState().handleAppStateChange('active');
    await vi.runAllTimersAsync();

    expect(authSpy).toHaveBeenCalledTimes(1);
    expect(useAppLockStore.getState().isLocked).toBe(false);

    // Subsequent system dialog ('inactive' -> 'active' without 'background') stays unlocked
    await useAppLockStore.getState().handleAppStateChange('inactive');
    await useAppLockStore.getState().handleAppStateChange('active');
    expect(authSpy).toHaveBeenCalledTimes(1);
    expect(useAppLockStore.getState().isLocked).toBe(false);
  });

  it('coalesces concurrent promptUnlock calls into a single biometric prompt', async () => {
    await useAppLockStore.getState().setupMethod('biometric');
    useAppLockStore.getState().lock();

    let resolvePrompt!: (val: LocalAuthentication.LocalAuthenticationResult) => void;
    const authSpy = vi.spyOn(LocalAuthentication, 'authenticateAsync').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePrompt = resolve;
        }),
    );

    const p1 = useAppLockStore.getState().promptUnlock({ forceNativePrompt: true });
    const p2 = useAppLockStore.getState().promptUnlock({ forceNativePrompt: true });

    expect(authSpy).toHaveBeenCalledTimes(1);
    resolvePrompt({ success: true });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(true);
    expect(r2).toBe(true);
    expect(useAppLockStore.getState().isLocked).toBe(false);
  });

  it('allows incoming calls and /call/* screen over App Lock while keeping Chats protected when minimized', () => {
    expect(
      shouldRenderAppLockOverlay({
        isAuthenticated: true,
        isLocked: true,
        isSetupComplete: true,
        hasIncomingCall: true,
        hasActiveCall: false,
        pathname: '/(tabs)/chats',
      }),
    ).toBe(false);

    expect(
      shouldRenderAppLockOverlay({
        isAuthenticated: true,
        isLocked: true,
        isSetupComplete: true,
        hasIncomingCall: false,
        hasActiveCall: true,
        pathname: '/call/audio/call-123',
      }),
    ).toBe(false);

    expect(
      shouldRenderAppLockOverlay({
        isAuthenticated: true,
        isLocked: true,
        isSetupComplete: true,
        hasIncomingCall: false,
        hasActiveCall: true,
        pathname: '/(tabs)/chats',
      }),
    ).toBe(true);
  });

  it('uses native lock prompt for device_credential (pattern/PIN/passcode) even without biometrics enrolled', () => {
    const deviceCredentialOnlyCaps = {
      hasHardware: false,
      isEnrolled: false,
      biometricType: 'none' as const,
      biometricLabel: 'Unavailable',
      supportsDeviceCredentials: true,
      securityLevel: 1 as any,
    };

    expect(
      shouldUseNativeLockPrompt({
        method: 'device_credential',
        capabilities: deviceCredentialOnlyCaps,
      }),
    ).toBe(true);
    expect(
      shouldUseNativeLockPrompt({
        method: 'biometric',
        capabilities: deviceCredentialOnlyCaps,
      }),
    ).toBe(false);
    expect(
      shouldUseNativeLockPrompt({
        method: 'pin',
        capabilities: { ...deviceCredentialOnlyCaps, isEnrolled: true },
      }),
    ).toBe(false);
  });
});
