/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ioSocketsCreated: Array<{
  auth: Record<string, unknown>;
  opts: Record<string, unknown>;
  connected: boolean;
  handlers: Map<string, Array<(...args: unknown[]) => void>>;
  on: (evt: string, fn: (...args: unknown[]) => void) => void;
  off: (evt: string, fn?: (...args: unknown[]) => void) => void;
  emit: (evt: string, ...args: unknown[]) => void;
  connect: () => void;
  disconnect: () => void;
  removeAllListeners: () => void;
  trigger: (evt: string, ...args: unknown[]) => Promise<void>;
}> = [];

vi.mock('socket.io-client', () => ({
  io: vi.fn((_url: string, opts: Record<string, unknown>) => {
    const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
    const sock = {
      auth: { ...(opts.auth as Record<string, unknown>) },
      opts,
      connected: false,
      handlers,
      on(evt: string, fn: (...args: unknown[]) => void) {
        const list = handlers.get(evt) ?? [];
        list.push(fn);
        handlers.set(evt, list);
      },
      off(evt: string, fn?: (...args: unknown[]) => void) {
        if (!fn) {
          handlers.delete(evt);
          return;
        }
        handlers.set(
          evt,
          (handlers.get(evt) ?? []).filter((h) => h !== fn),
        );
      },
      emit: vi.fn(),
      connect: vi.fn(() => {
        sock.connected = true;
      }),
      disconnect: vi.fn(() => {
        sock.connected = false;
      }),
      removeAllListeners() {
        handlers.clear();
      },
      async trigger(evt: string, ...args: unknown[]) {
        for (const fn of [...(handlers.get(evt) ?? [])]) {
          await fn(...args);
        }
      },
    };
    ioSocketsCreated.push(sock);
    return sock;
  }),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Appearance: {
    getColorScheme: () => 'light',
    addChangeListener: () => ({ remove: vi.fn() }),
  },
  AppState: {
    currentState: 'active',
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: vi.fn(() => vi.fn()),
    fetch: vi.fn(async () => ({ isConnected: true, isInternetReachable: true, type: 'wifi' })),
  },
}));

vi.mock('expo-notifications', () => ({
  addNotificationReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
}));

vi.mock('../services/nativeCallBridge', () => ({
  setupNativeCallKeep: vi.fn(async () => undefined),
}));

vi.mock('../services/webrtcCallService', () => ({
  prefetchIceServers: vi.fn(async () => undefined),
}));

vi.mock('../crypto/e2eeManager', () => ({
  checkAndReplenishPreKeys: vi.fn(async () => undefined),
  getLocalDeviceState: vi.fn(async () => null),
  getStoredDeviceId: vi.fn(async () => 'dev-1'),
  decryptIncomingMessage: vi.fn(),
  encryptMessageForConversation: vi.fn(),
  cacheDecryptedMessage: vi.fn(),
  deleteCachedDecryptedMessage: vi.fn(),
  purgeExpiredCachedMessages: vi.fn(),
}));

const refreshMock = vi.fn();
let currentMockToken = 'initial-access-token';
let tokenRefreshCb: ((tok: string) => void) | null = null;

vi.mock('../services/api', () => ({
  ApiError: class extends Error {},
  api: { get: vi.fn(), post: vi.fn() },
  getAccessToken: () => currentMockToken,
  refreshAuthSession: async () => {
    const ok = await refreshMock();
    if (ok) tokenRefreshCb?.(currentMockToken);
    return ok;
  },
  setOnTokensRefreshedHandler: (cb: ((tok: string) => void) | null) => {
    tokenRefreshCb = cb;
  },
  setApiUnauthorizedHandler: vi.fn(),
  hydrateAuthTokens: vi.fn(async () => ({ accessToken: currentMockToken, refreshToken: 'rt-1' })),
  persistAuthTokens: vi.fn(),
  clearPersistedAuthTokens: vi.fn(),
}));

import { bindRealtimeEvents } from '../services/realtimeSync';
import { connectSocket, disconnectSocket } from '../services/socket';
import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';

describe('HEYVO Mobile Socket Lifecycle, Re-binding & Token Refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ioSocketsCreated.length = 0;
    currentMockToken = 'initial-access-token';
    disconnectSocket();
    useAuthStore.setState({ isAuthenticated: true, isHydrated: true });
  });

  it('re-attaches all realtime event listeners whenever connectSocket recreates a socket instance', async () => {
    const handleMsgSpy = vi.spyOn(useChatStore.getState(), 'handleMessageReceived').mockResolvedValue();
    const handleDeliveredSpy = vi.spyOn(useChatStore.getState(), 'handleMessageDelivered').mockImplementation(() => undefined);

    const s1 = connectSocket('token-1');
    const unbind = bindRealtimeEvents(() => undefined);

    expect(ioSocketsCreated).toHaveLength(1);
    expect(ioSocketsCreated[0]?.handlers.has('message:received')).toBe(true);
    expect(ioSocketsCreated[0]?.opts.transports).toEqual(['polling', 'websocket']);

    // Recreate socket with refreshed token without unbinding/rebinding layout effect
    const s2 = connectSocket('token-2');
    expect(s2).not.toBe(s1);
    expect(ioSocketsCreated).toHaveLength(2);
    expect(ioSocketsCreated[1]?.handlers.has('message:received')).toBe(true);
    expect(ioSocketsCreated[1]?.handlers.has('message:delivered')).toBe(true);
    expect(ioSocketsCreated[1]?.handlers.has('message:read')).toBe(true);

    // Trigger events on the NEW socket and verify handlers execute
    await ioSocketsCreated[1]!.trigger('message:delivered', { messageId: 'm-99', conversationId: 'c-1' });
    expect(handleDeliveredSpy).toHaveBeenCalledWith({ messageId: 'm-99', conversationId: 'c-1' });

    await ioSocketsCreated[1]!.trigger('message:received', { id: 'm-100', conversationId: 'c-1' });
    expect(handleMsgSpy).toHaveBeenCalled();

    unbind();
  });

  it('automatically refreshes expired JWT access token on Socket.IO connect_error and reconnects', async () => {
    refreshMock.mockImplementation(async () => {
      currentMockToken = 'fresh-refreshed-token';
      return true;
    });

    const unbind = bindRealtimeEvents(() => undefined);
    const activeSock = connectSocket('expired-token') as unknown as (typeof ioSocketsCreated)[number];

    await activeSock.trigger('connect_error', new Error('SESSION_INVALID'));

    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(activeSock.auth.token).toBe('fresh-refreshed-token');
    expect(activeSock.connect).toHaveBeenCalled();

    unbind();
  });
});
