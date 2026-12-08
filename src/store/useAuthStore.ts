/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type {
  PushNotificationPreferences,
  UserPrivacySettings,
  UserSelfProfile,
} from '@aevra/shared';
import { create } from 'zustand';
import {
  bindDeviceIdToLocalState,
  checkAndReplenishPreKeys,
  createPendingDeviceKeys,
  getLocalDeviceState,
} from '../crypto/e2eeManager';
import { clearAllKeystoreData, getMeta, setMeta } from '../crypto/keystore';
import { generateRecoveryKey } from '../crypto/protocol';
import {
  api,
  ApiError,
  bumpMobileAuthEpoch,
  clearPersistedAuthTokens,
  getAccessToken,
  hydrateAuthTokens,
  persistAuthTokens,
  refreshAuthSession,
  setApiUnauthorizedHandler,
} from '../services/api';
import { clearAllMediaUriCache } from '../crypto/mediaCrypto';
import { runMobileSessionCleanups } from '../services/sessionCleanup';

function runAllSessionCleanups(): void {
  clearAllMediaUriCache();
  runMobileSessionCleanups();
}
import { loadRuntimeServerUrlOverride } from '../services/config';
import { clearAllOfflineCache } from '../services/localCache';
import {
  fetchPushPreferences,
  registerDevicePushTokens,
  savePushPreferences,
  unregisterPushTokensOnLogout,
} from '../services/pushNotifications';
import { connectSocket, disconnectSocket, getSocket, updateSocketAuthToken } from '../services/socket';
import { useOnboardingStore } from './useOnboardingStore';
import { useThemeStore } from './useThemeStore';

const CACHED_SELF_PROFILE_KEY = 'cached_self_profile_v1';

interface AuthState {
  user: UserSelfProfile | null;
  deviceId: string | null;
  isHydrated: boolean;
  isAuthenticated: boolean;
  isOfflineSession: boolean;
  pushPreferences: PushNotificationPreferences;
  pendingRecoveryKey: string | null;
  bootstrapSession: () => Promise<void>;
  checkPhone: (countryCode: string, phoneNumber: string) => Promise<{
    exists: boolean;
    normalizedPhone: string;
    otpEnabled: boolean;
  }>;
  registerAccount: (params: {
    countryCode: string;
    phoneNumber: string;
    username: string;
    password: string;
    deviceName?: string;
  }) => Promise<{ user: UserSelfProfile; recoveryKey: string }>;
  clearPendingRecoveryKey: () => void;
  loginAccount: (params: {
    identifier: string;
    password: string;
    deviceName?: string;
  }) => Promise<UserSelfProfile>;
  refreshProfile: () => Promise<void>;
  updateProfile: (patch: {
    displayName?: string | null;
    avatarUrl?: string | null;
  }) => Promise<{ displayName: string | null; avatarUrl: string | null }>;
  applyRemoteProfileUpdate: (payload: {
    displayName?: string | null;
    avatarUrl?: string | null;
  }) => void;
  updatePrivacySettings: (patch: Partial<UserPrivacySettings>) => Promise<UserPrivacySettings>;
  loadPushPreferences: () => Promise<void>;
  updatePushPreferences: (
    patch: Partial<PushNotificationPreferences>,
  ) => Promise<PushNotificationPreferences>;
  logout: () => Promise<void>;
  forceClearSession: (reason?: string) => Promise<void>;
  ensureSocketConnected: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  deviceId: null,
  isHydrated: false,
  isAuthenticated: false,
  isOfflineSession: false,
  pushPreferences: {
    notificationsEnabled: true,
    callNotificationsEnabled: true,
    showMessagePreview: false,
  },
  pendingRecoveryKey: null,

  bootstrapSession: async () => {
    setApiUnauthorizedHandler(() => {
      void get().forceClearSession('session_expired');
    });

    const syncSideEffects = (user: UserSelfProfile) => {
      void checkAndReplenishPreKeys();
      void registerDevicePushTokens();
      void get().loadPushPreferences();
      void useOnboardingStore.getState().syncFromUser(user);
    };

    try {
      await useThemeStore.getState().hydrateTheme().catch(() => undefined);
      const [, { accessToken, refreshToken }, localDevice, cachedRaw] = await Promise.all([
        loadRuntimeServerUrlOverride().catch(() => null),
        hydrateAuthTokens().catch(() => ({ accessToken: null, refreshToken: null })),
        getLocalDeviceState().catch(() => null),
        getMeta(CACHED_SELF_PROFILE_KEY).catch(() => null),
      ]);

      if (!accessToken && !refreshToken) {
        set({
          user: null,
          deviceId: localDevice?.deviceId ?? null,
          isHydrated: true,
          isAuthenticated: false,
        });
        return;
      }

      let cachedUser: UserSelfProfile | null = null;
      if (cachedRaw) {
        try {
          cachedUser = JSON.parse(cachedRaw) as UserSelfProfile;
        } catch {
          cachedUser = null;
        }
      }

      // Instant stale-while-revalidate boot: render cached user & encrypted chats right away
      // instead of blocking splash on cloud server cold-start latency.
      if (cachedUser) {
        if (accessToken) {
          connectSocket(accessToken);
        }
        if (cachedUser.themePreference) {
          useThemeStore.getState().applyServerPreference(cachedUser.themePreference);
        }
        set({
          user: cachedUser,
          deviceId: localDevice?.deviceId ?? null,
          isHydrated: true,
          isAuthenticated: true,
          isOfflineSession: false,
        });

        void (async () => {
          try {
            const meRes = await api.get<{ user: UserSelfProfile }>('/users/me');
            const latestToken = (await hydrateAuthTokens().catch(() => ({ accessToken: null }))).accessToken;
            if (latestToken) connectSocket(latestToken);
            if (meRes.user.themePreference) {
              useThemeStore.getState().applyServerPreference(meRes.user.themePreference);
            }
            await setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(meRes.user)).catch(() => undefined);
            set({ user: meRes.user, isOfflineSession: false });
            syncSideEffects(meRes.user);
          } catch (bgErr) {
            const status =
              bgErr && typeof bgErr === 'object' ? (bgErr as { status?: number }).status : undefined;
            if (status === 401 || status === 403) {
              await get().forceClearSession('session_expired');
            } else {
              set({ isOfflineSession: true });
            }
          }
        })();
        return;
      }

      const meRes = await api.get<{ user: UserSelfProfile }>('/users/me');
      const token = (await hydrateAuthTokens().catch(() => ({ accessToken: null }))).accessToken;
      if (token) connectSocket(token);
      if (meRes.user.themePreference) {
        useThemeStore.getState().applyServerPreference(meRes.user.themePreference);
      }
      await setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(meRes.user)).catch(() => undefined);

      set({
        user: meRes.user,
        deviceId: localDevice?.deviceId ?? null,
        isHydrated: true,
        isAuthenticated: true,
        isOfflineSession: false,
      });

      syncSideEffects(meRes.user);
    } catch (err) {
      const status = err && typeof err === 'object' ? (err as { status?: number }).status : undefined;
      if (status === 401 || status === 403) {
        await clearPersistedAuthTokens().catch(() => undefined);
        // Preserve local device identity so the same device can re-authenticate
        const localDeviceForCleanup = await getLocalDeviceState().catch(() => null);
        set({
          user: null,
          deviceId: localDeviceForCleanup?.deviceId ?? null,
          isHydrated: true,
          isAuthenticated: false,
        });
        return;
      }

      // Network offline: restore cached self profile so encrypted local messages remain readable
      const localDevice = await getLocalDeviceState().catch(() => null);
      const cachedRaw = await getMeta(CACHED_SELF_PROFILE_KEY).catch(() => null);
      if (cachedRaw) {
        try {
          const cachedUser = JSON.parse(cachedRaw) as UserSelfProfile;
          set({
            user: cachedUser,
            deviceId: localDevice?.deviceId ?? null,
            isHydrated: true,
            isAuthenticated: true,
            isOfflineSession: true,
          });
          return;
        } catch {
          // Fall through
        }
      }

      set({
        user: null,
        deviceId: localDevice?.deviceId ?? null,
        isHydrated: true,
        isAuthenticated: false,
      });
    }
  },

  checkPhone: async (countryCode, phoneNumber) => {
    return api.post<{ exists: boolean; normalizedPhone: string; otpEnabled: boolean }>(
      '/auth/check-phone',
      { countryCode, phoneNumber },
      false,
    );
  },

  registerAccount: async ({ countryCode, phoneNumber, username, password, deviceName }) => {
    const { registrationPayload } = await createPendingDeviceKeys(deviceName);
    const { recoveryKey, recoveryVerifier } = generateRecoveryKey();

    const res = await api.post<{
      user: UserSelfProfile;
      device: { id: string };
      accessToken: string;
      refreshToken: string;
    }>(
      '/auth/register',
      {
        countryCode,
        phoneNumber,
        username,
        password,
        recoveryVerifier,
        deviceKeys: registrationPayload,
      },
      false,
    );

    await persistAuthTokens(res.accessToken, res.refreshToken);
    await bindDeviceIdToLocalState(res.device.id, res.user.id);
    await setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(res.user)).catch(() => undefined);
    connectSocket(res.accessToken);

    if (res.user.themePreference) {
      useThemeStore.getState().applyServerPreference(res.user.themePreference);
    }

    set({
      user: res.user,
      deviceId: res.device.id,
      isAuthenticated: true,
      isOfflineSession: false,
      pendingRecoveryKey: recoveryKey,
    });

    void registerDevicePushTokens();
    void useOnboardingStore.getState().syncFromUser(res.user);
    return { user: res.user, recoveryKey };
  },

  clearPendingRecoveryKey: () => set({ pendingRecoveryKey: null }),

  loginAccount: async ({ identifier, password, deviceName }) => {
    const existingLocal = await getLocalDeviceState();
    let existingDeviceId = existingLocal?.deviceId ?? undefined;
    let deviceKeysPayload = undefined;

    if (!existingDeviceId) {
      const generated = await createPendingDeviceKeys(deviceName);
      deviceKeysPayload = generated.registrationPayload;
    }

    let res: {
      user: UserSelfProfile;
      device: { id: string };
      accessToken: string;
      refreshToken: string;
    };

    try {
      res = await api.post(
        '/auth/login',
        {
          identifier,
          password,
          ...(existingDeviceId ? { existingDeviceId } : {}),
          ...(deviceKeysPayload ? { deviceKeys: deviceKeysPayload } : {}),
        },
        false,
      );
    } catch (err) {
      const shouldRetryNewDevice =
        existingDeviceId &&
        err instanceof ApiError &&
        ['DEVICE_REVOKED', 'DEVICE_NOT_ACTIVE', 'DEVICE_NOT_FOUND', 'DEVICE_KEYS_REQUIRED', 'NOT_FOUND'].includes(
          err.code,
        );

      if (shouldRetryNewDevice) {
        const fresh = await createPendingDeviceKeys(deviceName);
        existingDeviceId = undefined;
        res = await api.post(
          '/auth/login',
          {
            identifier,
            password,
            deviceKeys: fresh.registrationPayload,
          },
          false,
        );
      } else {
        throw err;
      }
    }

    await persistAuthTokens(res.accessToken, res.refreshToken);
    await bindDeviceIdToLocalState(res.device.id, res.user.id);
    await setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(res.user)).catch(() => undefined);
    connectSocket(res.accessToken);

    if (res.user.themePreference) {
      useThemeStore.getState().applyServerPreference(res.user.themePreference);
    }

    set({
      user: res.user,
      deviceId: res.device.id,
      isAuthenticated: true,
      isOfflineSession: false,
    });

    void checkAndReplenishPreKeys();
    void registerDevicePushTokens();
    void get().loadPushPreferences();
    void useOnboardingStore.getState().syncFromUser(res.user);
    return res.user;
  },

  refreshProfile: async () => {
    const res = await api.get<{ user: UserSelfProfile }>('/users/me');
    await setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(res.user)).catch(() => undefined);
    set({ user: res.user, isOfflineSession: false });
    void useOnboardingStore.getState().syncFromUser(res.user);
  },

  updatePrivacySettings: async (patch) => {
    const res = await api.patch<{ privacySettings: UserPrivacySettings }>('/users/me/privacy', patch);
    const current = get().user;
    if (current) {
      const next = { ...current, privacySettings: res.privacySettings };
      set({ user: next });
      await setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(next)).catch(() => undefined);
    }
    return res.privacySettings;
  },

  updateProfile: async (patch) => {
    const res = await api.patch<{ displayName: string | null; avatarUrl: string | null }>(
      '/users/me/profile',
      patch,
    );
    const current = get().user;
    if (current) {
      const next = {
        ...current,
        displayName: res.displayName ?? null,
        avatarUrl: res.avatarUrl ?? null,
      };
      set({ user: next });
      await setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(next)).catch(() => undefined);
    }
    return res;
  },

  applyRemoteProfileUpdate: ({ displayName, avatarUrl }) => {
    const current = get().user;
    if (!current) return;
    const next = {
      ...current,
      displayName: displayName ?? null,
      avatarUrl: avatarUrl ?? null,
    };
    set({ user: next });
    void setMeta(CACHED_SELF_PROFILE_KEY, JSON.stringify(next)).catch(() => undefined);
  },

  loadPushPreferences: async () => {
    try {
      const prefs = await fetchPushPreferences();
      set({ pushPreferences: prefs });
    } catch {
      // Non-fatal
    }
  },

  updatePushPreferences: async (patch) => {
    const prefs = await savePushPreferences(patch);
    set({ pushPreferences: prefs });
    return prefs;
  },

  logout: async () => {
    bumpMobileAuthEpoch();
    await unregisterPushTokensOnLogout();
    await api.post('/auth/logout').catch(() => undefined);
    disconnectSocket();
    await clearPersistedAuthTokens();
    await clearAllOfflineCache();
    runAllSessionCleanups();
    // Preserve local device identity so logging back into the same device reuses its cryptographic keys
    set({
      user: null,
      isAuthenticated: false,
      pendingRecoveryKey: null,
      isOfflineSession: false,
    });
  },

  forceClearSession: async () => {
    bumpMobileAuthEpoch();
    disconnectSocket();
    await clearPersistedAuthTokens();
    await clearAllOfflineCache();
    runAllSessionCleanups();
    // Preserve local device identity so logging back into the same device reuses its cryptographic keys
    set({
      user: null,
      isAuthenticated: false,
      pendingRecoveryKey: null,
      isOfflineSession: false,
    });
  },

  ensureSocketConnected: async () => {
    if (!get().isAuthenticated) return;
    const existing = getSocket();
    if (existing?.connected) {
      if (get().isOfflineSession) {
        set({ isOfflineSession: false });
      }
      return;
    }

    let token = getAccessToken();
    if (!token) {
      const hydrated = await hydrateAuthTokens().catch(() => ({ accessToken: null, refreshToken: null }));
      token = hydrated.accessToken;
    }

    if (get().isOfflineSession || !token) {
      const refreshed = await refreshAuthSession().catch(() => false);
      if (refreshed) {
        token = getAccessToken();
      }
    }

    if (!token) return;
    if (get().isOfflineSession) {
      set({ isOfflineSession: false });
    }
    const latestSocket = getSocket();
    if (latestSocket) {
      updateSocketAuthToken(token);
    } else {
      connectSocket(token);
    }
  },
}));
