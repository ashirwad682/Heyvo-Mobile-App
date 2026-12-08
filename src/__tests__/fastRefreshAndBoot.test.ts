import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, EncryptedMessageRecord, UserSelfProfile } from '@aevra/shared';

const metaMemory = new Map<string, string>();
const secureMemory = new Map<string, string>();
const apiGetMock = vi.fn();
const decryptIncomingMock = vi.fn();

vi.mock('../crypto/secureStorage', () => ({
  secureStore: {
    getItem: vi.fn(async (k: string) => secureMemory.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => {
      secureMemory.set(k, v);
    }),
    deleteItem: vi.fn(async (k: string) => {
      secureMemory.delete(k);
    }),
  },
}));

vi.mock('../crypto/keystore', () => ({
  getMeta: vi.fn(async (k: string) => metaMemory.get(k) ?? null),
  setMeta: vi.fn(async (k: string, v: string) => {
    metaMemory.set(k, v);
  }),
  clearAllKeystoreData: vi.fn().mockResolvedValue(undefined),
  decryptLocalBlob: vi.fn(),
  encryptLocalBlob: vi.fn(),
}));

vi.mock('../crypto/e2eeManager', () => ({
  bindDeviceIdToLocalState: vi.fn().mockResolvedValue(undefined),
  cacheDecryptedMessage: vi.fn(),
  checkAndReplenishPreKeys: vi.fn().mockResolvedValue(undefined),
  createPendingDeviceKeys: vi.fn(),
  decryptIncomingMessage: (...args: unknown[]) => decryptIncomingMock(...args),
  deleteCachedDecryptedMessage: vi.fn(),
  encryptMessageForConversation: vi.fn(),
  getLocalDeviceState: vi.fn().mockResolvedValue({ deviceId: 'dev-local-1' }),
  getStoredDeviceId: vi.fn().mockResolvedValue('dev-local-1'),
  purgeExpiredCachedMessages: vi.fn(),
}));

vi.mock('../services/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  api: {
    get: (...args: unknown[]) => apiGetMock(...args),
    post: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
  },
  bumpMobileAuthEpoch: vi.fn(),
  clearPersistedAuthTokens: vi.fn().mockResolvedValue(undefined),
  getAccessToken: vi.fn(() => secureMemory.get('access') ?? null),
  hydrateAuthTokens: vi.fn(async () => ({
    accessToken: secureMemory.get('access') ?? null,
    refreshToken: secureMemory.get('refresh') ?? null,
  })),
  persistAuthTokens: vi.fn().mockResolvedValue(undefined),
  refreshAuthSession: vi.fn().mockResolvedValue(false),
  setApiUnauthorizedHandler: vi.fn(),
}));

vi.mock('../services/localCache', () => ({
  clearAllOfflineCache: vi.fn().mockResolvedValue(undefined),
  deleteCachedConversationData: vi.fn().mockResolvedValue(undefined),
  deleteCachedMessagesByIds: vi.fn().mockResolvedValue(undefined),
  enqueueOfflineMessage: vi.fn().mockResolvedValue(undefined),
  getOfflineQueuedMessage: vi.fn().mockResolvedValue(null),
  loadCachedConversations: vi.fn().mockResolvedValue([]),
  loadCachedMessages: vi.fn().mockResolvedValue([]),
  loadOfflineQueue: vi.fn().mockResolvedValue([]),
  loadOfflineQueueForConversation: vi.fn().mockResolvedValue([]),
  removeOfflineQueuedMessage: vi.fn().mockResolvedValue(undefined),
  saveCachedConversations: vi.fn().mockResolvedValue(undefined),
  updateOfflineQueuedMessage: vi.fn().mockResolvedValue(undefined),
  upsertCachedMessages: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/pushNotifications', () => ({
  fetchPushPreferences: vi.fn().mockResolvedValue({}),
  registerDevicePushTokens: vi.fn().mockResolvedValue(undefined),
  savePushPreferences: vi.fn().mockResolvedValue({}),
  setActiveConversationForPushSuppression: vi.fn(),
  unregisterPushTokensOnLogout: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/socket', () => ({
  connectSocket: vi.fn(),
  disconnectSocket: vi.fn(),
  emitSocketWithAck: vi.fn(),
  getSocket: vi.fn(() => null),
  updateSocketAuthToken: vi.fn(),
}));

vi.mock('../services/config', () => ({
  loadRuntimeServerUrlOverride: vi.fn().mockResolvedValue(null),
}));

import { useAuthStore } from '../store/useAuthStore';
import { useCallLogStore } from '../store/useCallLogStore';
import { useChatStore } from '../store/useChatStore';

function makeUser(displayName = 'Cached Ashirwad'): UserSelfProfile {
  return {
    id: 'user-self-1',
    phoneNumber: '+919999999999',
    phoneVerified: true,
    username: 'ashirwad',
    displayName,
    avatarUrl: null,
    accountStatus: 'active',
    createdAt: '2026-12-08T10:00:00Z',
    privacySettings: {
      onlineStatusVisibility: 'everyone',
      lastSeenVisibility: 'everyone',
      readReceiptsEnabled: true,
    },
  };
}

function makeMessage(convId: string, id: string): EncryptedMessageRecord {
  return {
    id,
    conversationId: convId,
    senderId: 'peer-1',
    senderDeviceId: 'dev-peer',
    sequenceNumber: 1,
    clientMessageId: `cm-${id}`,
    encryptionVersion: 'aevra-x3dh-dr-v1',
    messageType: 'text',
    envelope: null,
    messageMetadata: {},
    createdAt: '2026-12-08T10:00:00Z',
    sentAt: '2026-12-08T10:00:00Z',
    firstViewedAt: null,
    expiresAt: null,
    expiredAt: null,
    expirationStatus: 'none',
    deletedAt: null,
    deliveryStatus: 'delivered',
    deliveredAt: '2026-12-08T10:00:01Z',
    readAt: null,
  };
}

function makeConv(id: string, lastMessage: EncryptedMessageRecord | null = null): ConversationSummary {
  return {
    id,
    conversationType: 'direct',
    peer: {
      id: `peer-${id}`,
      username: `user_${id}`,
      displayName: `User ${id}`,
      avatarUrl: null,
      phoneVerified: true,
      isOnline: false,
    },
    unreadCount: 0,
    disappearingSettings: {
      conversationId: id,
      disappearingEnabled: false,
      mode: 'off',
      durationHours: null,
      afterViewingSeconds: 30,
      updatedByUserId: null,
      updatedByUsername: null,
      updatedAt: '2026-12-08T10:00:00Z',
      effectiveFrom: '2026-12-08T10:00:00Z',
    },
    lastMessage,
    updatedAt: '2026-12-08T10:00:00Z',
  };
}

describe('Fast Refresh, Non-Stuck Loading, and Instant Boot', () => {
  beforeEach(() => {
    metaMemory.clear();
    secureMemory.clear();
    apiGetMock.mockReset();
    decryptIncomingMock.mockReset();
    decryptIncomingMock.mockResolvedValue({
      content: { text: 'Decrypted hello', clientTimestamp: '2026-12-08T10:00:00Z', nonce: 'n' },
      identityChanged: null,
    });
    useChatStore.getState().resetStore();
    useCallLogStore.setState({
      logs: [],
      total: 0,
      hasMore: false,
      loading: false,
      refreshing: false,
      loadingMore: false,
      error: null,
    });
    useAuthStore.setState({
      user: makeUser(),
      isAuthenticated: true,
      isHydrated: true,
      isOfflineSession: false,
    });
  });

  it('hydrates cached user immediately during bootstrapSession without blocking on /users/me', async () => {
    secureMemory.set('access', 'tok-123');
    metaMemory.set('cached_self_profile_v1', JSON.stringify(makeUser('Cached Fast')));
    useAuthStore.setState({ user: null, isHydrated: false, isAuthenticated: false });

    let resolveMe!: (v: { user: UserSelfProfile }) => void;
    apiGetMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMe = resolve;
        }),
    );

    await useAuthStore.getState().bootstrapSession();

    // Immediately hydrated and authenticated while /users/me is still in-flight
    expect(useAuthStore.getState().isHydrated).toBe(true);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().user?.displayName).toBe('Cached Fast');

    resolveMe({ user: makeUser('Fresh Server Name') });
    await vi.waitFor(() => {
      expect(useAuthStore.getState().user?.displayName).toBe('Fresh Server Name');
    });
  });

  it('deduplicates concurrent background loadConversations, skips redundant preview decryption, and tracks manual refresh separately', async () => {
    const msg = makeMessage('c1', 'msg-1');
    const conv = makeConv('c1', msg);
    useChatStore.setState({
      conversations: [conv],
      conversationPreviews: { c1: 'Decrypted hello' },
    });

    apiGetMock.mockResolvedValue({ conversations: [conv] });

    const p1 = useChatStore.getState().loadConversations();
    const p2 = useChatStore.getState().loadConversations();
    await Promise.all([p1, p2]);

    expect(apiGetMock).toHaveBeenCalledTimes(1);
    expect(decryptIncomingMock).not.toHaveBeenCalled();
    expect(useChatStore.getState().loadingConversations).toBe(false);
    expect(useChatStore.getState().refreshingConversations).toBe(false);

    // Explicit manual refresh resolves cleanly and resets refreshingConversations
    await useChatStore.getState().loadConversations({ manual: true });
    expect(useChatStore.getState().refreshingConversations).toBe(false);
    expect(useChatStore.getState().loadingConversations).toBe(false);
  });

  it('never leaves loadingMessagesByConversation stuck when authentication drops mid-sync', async () => {
    let resolveMessages!: (v: unknown) => void;
    apiGetMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMessages = resolve;
        }),
    );

    const pending = useChatStore.getState().openConversationMessages('c-fast');
    await vi.waitFor(() => {
      expect(apiGetMock).toHaveBeenCalledTimes(1);
      expect(useChatStore.getState().loadingMessagesByConversation['c-fast']).toBe(true);
    });

    useAuthStore.setState({ isAuthenticated: false });
    resolveMessages({ messages: [], systemEvents: [] });
    await pending;

    expect(useChatStore.getState().loadingMessagesByConversation['c-fast']).toBe(false);
  });

  it('keeps manual call-log refresh and pagination loadingMore separate from initial loading', async () => {
    const entry = {
      id: 'log-1',
      callEventId: 'evt-1',
      callId: 'call-1',
      conversationId: 'conv-1',
      userId: 'user-self-1',
      callerId: 'user-self-1',
      receiverId: 'peer-1',
      contactId: 'peer-1',
      direction: 'outgoing' as const,
      callType: 'audio' as const,
      callStatus: 'completed' as const,
      startedAt: '2026-12-08T10:00:00Z',
      answeredAt: '2026-12-08T10:00:01Z',
      endedAt: '2026-12-08T10:01:00Z',
      createdAt: '2026-12-08T10:00:00Z',
      durationSeconds: 59,
      contact: { id: 'peer-1', username: 'alice', displayName: 'Alice', phoneVerified: true },
    };

    useCallLogStore.setState({ logs: [entry], hasMore: true });

    let resolveRefresh!: (v: unknown) => void;
    apiGetMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    const refreshPromise = useCallLogStore.getState().refreshCallLogs();
    expect(useCallLogStore.getState().refreshing).toBe(true);
    expect(useCallLogStore.getState().loadingMore).toBe(false);

    resolveRefresh({
      callLogs: [entry],
      counts: { all: 1, incoming: 0, outgoing: 1, missed: 0, audio: 1, video: 0 },
      missedCount: 0,
      total: 2,
      hasMore: true,
    });
    await refreshPromise;
    expect(useCallLogStore.getState().refreshing).toBe(false);

    let resolveMore!: (v: unknown) => void;
    apiGetMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMore = resolve;
        }),
    );

    const morePromise = useCallLogStore.getState().loadMore();
    expect(useCallLogStore.getState().loadingMore).toBe(true);
    expect(useCallLogStore.getState().refreshing).toBe(false);

    resolveMore({
      callLogs: [{ ...entry, id: 'log-2', callId: 'call-2' }],
      counts: { all: 2, incoming: 0, outgoing: 2, missed: 0, audio: 2, video: 0 },
      missedCount: 0,
      total: 2,
      hasMore: false,
    });
    await morePromise;
    expect(useCallLogStore.getState().loadingMore).toBe(false);
    expect(useCallLogStore.getState().logs).toHaveLength(2);
  });
});
