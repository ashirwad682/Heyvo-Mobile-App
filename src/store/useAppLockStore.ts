/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { create } from 'zustand';
import type { AppStateStatus } from 'react-native';
import {
  authenticateNativeBiometric,
  getAppLockConfig,
  getAppLockPinLength,
  getBiometricCapabilities,
  getLastNativeBiometricFinishedAt,
  getLastUnlockTimestamp,
  getRateLimitStatus,
  isNativeBiometricAuthActive,
  saveAppLockConfig,
  setAppLockPin,
  shouldLockOnResume,
  verifyAppLockPin,
  type AppLockMethod,
  type AppLockTimeoutPolicy,
  type BiometricCapabilities,
  type RateLimitStatus,
} from '../services/appLockService';
import { useCallStore } from './useCallStore';

interface AppLockState {
  isLocked: boolean;
  isSetupComplete: boolean;
  isInitializing: boolean;
  method: AppLockMethod;
  timeoutPolicy: AppLockTimeoutPolicy;
  capabilities: BiometricCapabilities | null;
  lastActiveTimestamp: number;
  lastUnlockTimestamp: number;
  wasBackgrounded: boolean;
  isPrivacyCurtainVisible: boolean;
  rateLimit: RateLimitStatus;
  pinLength: number;

  initializeLockState: () => Promise<void>;
  promptUnlock: (options?: { forceNativePrompt?: boolean }) => Promise<boolean>;
  verifyPin: (pin: string) => Promise<boolean>;
  resetPin: (newPin: string) => Promise<void>;
  setPinLength: (pinLength: number) => void;
  setupMethod: (method: AppLockMethod, pin?: string) => Promise<void>;
  updateMethod: (method: AppLockMethod) => Promise<void>;
  updateTimeoutPolicy: (policy: AppLockTimeoutPolicy) => Promise<void>;
  lock: () => void;
  unlock: () => void;
  setPrivacyCurtain: (visible: boolean) => void;
  handleAppStateChange: (nextState: AppStateStatus) => Promise<void>;
}

let inFlightPromptUnlockPromise: Promise<boolean> | null = null;

export const useAppLockStore = create<AppLockState>((set, get) => ({
  isLocked: true,
  isSetupComplete: false,
  isInitializing: true,
  method: 'biometric',
  timeoutPolicy: 'immediate',
  capabilities: null,
  lastActiveTimestamp: Date.now(),
  lastUnlockTimestamp: 0,
  wasBackgrounded: false,
  isPrivacyCurtainVisible: false,
  pinLength: 6,
  rateLimit: {
    isLockedOut: false,
    remainingSeconds: 0,
    failedAttempts: 0,
  },

  initializeLockState: async () => {
    try {
      const [capabilities, config, lastUnlock, rateLimit, storedPinLength] = await Promise.all([
        getBiometricCapabilities(),
        getAppLockConfig(),
        getLastUnlockTimestamp(),
        getRateLimitStatus(),
        getAppLockPinLength(),
      ]);

      let chosenMethod = config.method;
      // If biometric was selected but device has no enrolled biometrics, fallback to device credential or PIN
      if (chosenMethod === 'biometric' && !capabilities.isEnrolled) {
        chosenMethod = capabilities.supportsDeviceCredentials ? 'device_credential' : 'pin';
      }

      set({
        capabilities,
        isSetupComplete: config.isConfigured,
        method: chosenMethod,
        timeoutPolicy: config.timeoutPolicy,
        lastUnlockTimestamp: lastUnlock,
        rateLimit,
        pinLength: storedPinLength || 6,
        isInitializing: false,
        // If configured, start locked by default until authenticated
        isLocked: config.isConfigured,
      });
    } catch {
      set({ isInitializing: false, isLocked: false });
    }
  },

  promptUnlock: async (options) => {
    if (inFlightPromptUnlockPromise) {
      return inFlightPromptUnlockPromise;
    }

    inFlightPromptUnlockPromise = (async () => {
      const { method, capabilities, rateLimit } = get();

      if (rateLimit.isLockedOut) {
        const freshRateLimit = await getRateLimitStatus();
        set({ rateLimit: freshRateLimit });
        if (freshRateLimit.isLockedOut) {
          return false;
        }
      }

      // For biometrics or native device credentials:
      if (method === 'biometric' || method === 'device_credential' || options?.forceNativePrompt) {
        const promptLabel =
          capabilities?.biometricType === 'face'
            ? 'Authenticate with Face ID'
            : capabilities?.biometricType === 'fingerprint'
              ? 'Authenticate with Fingerprint'
              : 'Unlock HEYVO';

        const res = await authenticateNativeBiometric({
          promptMessage: promptLabel,
          fallbackLabel: 'Use App PIN',
          disableDeviceFallback: method === 'biometric',
        });

        if (res.success) {
          get().unlock();
          return true;
        }
      }

      const updatedLimit = await getRateLimitStatus();
      set({ rateLimit: updatedLimit });
      return false;
    })().finally(() => {
      inFlightPromptUnlockPromise = null;
    });

    return inFlightPromptUnlockPromise;
  },

  verifyPin: async (pin: string) => {
    try {
      const valid = await verifyAppLockPin(pin);
      if (valid) {
        set({ pinLength: pin.length });
        get().unlock();
        return true;
      }
      const updatedLimit = await getRateLimitStatus();
      set({ rateLimit: updatedLimit });
      return false;
    } catch (err) {
      const updatedLimit = await getRateLimitStatus();
      set({ rateLimit: updatedLimit });
      throw err;
    }
  },

  resetPin: async (newPin: string) => {
    await setAppLockPin(newPin);
    await saveAppLockConfig({ method: 'pin' });
    set({
      method: 'pin',
      pinLength: newPin.length,
      isSetupComplete: true,
      isLocked: false,
      lastUnlockTimestamp: Date.now(),
      rateLimit: { isLockedOut: false, remainingSeconds: 0, failedAttempts: 0 },
    });
  },

  setPinLength: (pinLength: number) => {
    set({ pinLength });
  },

  setupMethod: async (method, pin) => {
    let pinLen = get().pinLength;
    if (method === 'pin') {
      if (!pin) throw new Error('PIN is required.');
      await setAppLockPin(pin);
      pinLen = pin.length;
    }
    await saveAppLockConfig({ method });
    const caps = await getBiometricCapabilities();
    set({
      method,
      capabilities: caps,
      pinLength: pinLen,
      isSetupComplete: true,
      isLocked: false,
      wasBackgrounded: false,
      isPrivacyCurtainVisible: false,
      lastUnlockTimestamp: Date.now(),
    });
  },

  updateMethod: async (method) => {
    await saveAppLockConfig({ method });
    set({ method });
  },

  updateTimeoutPolicy: async (timeoutPolicy) => {
    await saveAppLockConfig({ timeoutPolicy });
    set({ timeoutPolicy });
  },

  lock: () => {
    set({ isLocked: true });
  },

  unlock: () => {
    set({
      isLocked: false,
      wasBackgrounded: false,
      isPrivacyCurtainVisible: false,
      lastUnlockTimestamp: Date.now(),
      rateLimit: { isLockedOut: false, remainingSeconds: 0, failedAttempts: 0 },
    });
  },

  setPrivacyCurtain: (visible) => {
    set({ isPrivacyCurtainVisible: visible });
  },

  handleAppStateChange: async (nextState) => {
    const { isSetupComplete, timeoutPolicy } = get();
    const callState = useCallStore.getState();
    const isCallActive = Boolean(callState.activeCall || callState.incomingCall);
    const nativeAuthActive = isNativeBiometricAuthActive();

    if (nextState === 'background') {
      if (nativeAuthActive) {
        return;
      }
      set({
        isPrivacyCurtainVisible: true,
        lastActiveTimestamp: Date.now(),
        wasBackgrounded: true,
      });

      // Lock immediately on actual backgrounding when policy is immediate (preserving active calls)
      if (isSetupComplete && timeoutPolicy === 'immediate' && !isCallActive) {
        set({ isLocked: true });
      }
    } else if (nextState === 'inactive') {
      // System modals on iOS (Face ID sheet, permission prompts, alerts) emit 'inactive'
      // without ever backgrounding the app; only show the switcher curtain when not inside biometric auth.
      if (!nativeAuthActive) {
        set({ isPrivacyCurtainVisible: true });
      }
    } else if (nextState === 'active') {
      const { wasBackgrounded, lastActiveTimestamp, lastUnlockTimestamp } = get();
      set({ isPrivacyCurtainVisible: false, wasBackgrounded: false });

      if (!isSetupComplete || !wasBackgrounded) {
        return;
      }

      const now = Date.now();
      const recentlyFinishedNativeAuth = now - getLastNativeBiometricFinishedAt() < 1500;
      const recentlyUnlocked = now - lastUnlockTimestamp < 2000;
      if (nativeAuthActive || recentlyFinishedNativeAuth || recentlyUnlocked) {
        return;
      }

      const mustLock = shouldLockOnResume({
        lastActiveTimestamp,
        policy: timeoutPolicy,
        isCallActive,
      });

      if (mustLock) {
        set({ isLocked: true });
        // Automatically prompt for biometrics once on genuine background resume
        const { method, capabilities } = get();
        if (
          (method === 'biometric' && capabilities?.isEnrolled) ||
          method === 'device_credential'
        ) {
          await get().promptUnlock();
        }
      }
    }
  },
}));
