import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, EncryptedMessageRecord } from '@aevra/shared';

const memoryStore = new Map<string, string>();
const apiGetMock = vi.fn();
const apiPostMock = vi.fn();
const apiDeleteMock = vi.fn();

vi.mock('../crypto/secureStorage', () => ({
  secureStore: {
    getItem: vi.fn(async (k: string) => memoryStore.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => {
      memoryStore.set(k, v);
    }),
    deleteItem: vi.fn(async (k: string) => {
      memoryStore.delete(k);
    }),
  },
}));

vi.mock('../services/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status = 500) {
      super(message);
      this.status = status;
    }
  },
  api: {
    get: (...args: unknown[]) => apiGetMock(...args),
    post: (...args: unknown[]) => apiPostMock(...args),
    delete: (...args: unknown[]) => apiDeleteMock(...args),
  },
}));

vi.mock('../services/pushNotifications', () => ({
  setActiveConversationForPushSuppression: vi.fn(),
}));

vi.mock('../services/localCache', () => ({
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

vi.mock('../crypto/e2eeManager', () => ({
  cacheDecryptedMessage: vi.fn(),
  decryptIncomingMessage: vi.fn().mockResolvedValue({ content: null, identityChanged: null }),
  deleteCachedDecryptedMessage: vi.fn(),
  encryptMessageForConversation: vi.fn(),
  getStoredDeviceId: vi.fn().mockResolvedValue('dev-1'),
  purgeExpiredCachedMessages: vi.fn(),
}));

import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';
import {
  clearHiddenChatsStorage,
  loadHiddenChatsMap,
  shouldHideConversationSummary,
} from '../services/hiddenChatsStorage';

function makeConv(id: string, username: string, lastMessage: EncryptedMessageRecord | null = null): ConversationSummary {
  return {
    id,
    conversationType: 'direct',
    peer: {
      id: `user-${id}`,
      username,
      displayName: username,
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
    updatedAt: lastMessage?.sentAt ?? '2026-12-08T10:00:00Z',
  };
}

function makeRecord(convId: string, sentAt: string): EncryptedMessageRecord {
  return {
    id: `msg-${convId}-${sentAt}`,
    conversationId: convId,
    senderId: `user-${convId}`,
    senderDeviceId: 'dev-peer',
    sequenceNumber: 1,
    clientMessageId: `cm-${convId}`,
    encryptionVersion: 'aevra-x3dh-dr-v1',
    messageType: 'text',
    envelope: null,
    messageMetadata: {},
    createdAt: sentAt,
    sentAt,
    firstViewedAt: null,
    expiresAt: null,
    expiredAt: null,
    expirationStatus: 'none',
    deletedAt: null,
    deliveryStatus: 'delivered',
    deliveredAt: sentAt,
    readAt: null,
  };
}

describe('Chat List Deletion (Single, Multi-Select, and Reappear Persistence)', () => {
  beforeEach(async () => {
    memoryStore.clear();
    apiGetMock.mockReset();
    apiPostMock.mockReset();
    apiDeleteMock.mockReset();
    useChatStore.getState().resetStore();
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: 'me-user-1',
        username: 'ashirwad',
        displayName: 'Ashirwad',
        avatarUrl: null,
        phoneNumber: '+919999999999',
        phoneVerified: true,
      } as ReturnType<typeof useAuthStore.getState>['user'],
    });
    await clearHiddenChatsStorage('me-user-1');
  });

  it('deletes a single chat one by one with scope and persists hidden state across loadConversations', async () => {
    const convA = makeConv('conv-a', 'Riya');
    const convB = makeConv('conv-b', 'Ashir');
    useChatStore.setState({
      conversations: [convA, convB],
      activeConversationId: 'conv-a',
      conversationPreviews: { 'conv-a': 'No messages yet', 'conv-b': 'No messages yet' },
    });
    apiDeleteMock.mockResolvedValue({ ok: true });

    const res = await useChatStore.getState().deleteConversationsFromList(['conv-a'], 'everyone');

    expect(res).toEqual({ deletedCount: 1, failedIds: [] });
    expect(apiDeleteMock).toHaveBeenCalledWith('/conversations/conv-a?scope=everyone');
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(['conv-b']);
    expect(useChatStore.getState().activeConversationId).toBeNull();

    const hiddenMap = await loadHiddenChatsMap('me-user-1');
    expect(hiddenMap['conv-a']).toBeGreaterThan(0);

    // Server still returns empty conv-a row on refresh; mobile keeps it removed from Chats list
    apiGetMock.mockResolvedValueOnce({ conversations: [convA, convB] });
    await useChatStore.getState().loadConversations();
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(['conv-b']);
  });

  it('deletes multiple selected chats while keeping unselected chats intact', async () => {
    const convA = makeConv('conv-a', 'Riya');
    const convB = makeConv('conv-b', 'hate');
    const convC = makeConv('conv-c', 'Ashir');
    useChatStore.setState({
      conversations: [convA, convB, convC],
      conversationPreviews: {
        'conv-a': 'No messages yet',
        'conv-b': 'No messages yet',
        'conv-c': 'Hello',
      },
    });
    apiDeleteMock.mockResolvedValue({ ok: true });

    const res = await useChatStore.getState().deleteConversationsFromList(['conv-a', 'conv-b'], 'me');

    expect(res).toEqual({ deletedCount: 2, failedIds: [] });
    expect(apiDeleteMock).toHaveBeenCalledTimes(2);
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(['conv-c']);
  });

  it('uses bulk-delete when all visible chats are selected and clears the list cleanly', async () => {
    const convA = makeConv('conv-a', 'Riya');
    const convB = makeConv('conv-b', 'Ashir');
    useChatStore.setState({
      conversations: [convA, convB],
    });
    apiPostMock.mockResolvedValue({ count: 2, deletedConversationIds: ['conv-a', 'conv-b'] });

    const res = await useChatStore.getState().deleteConversationsFromList(['conv-a', 'conv-b'], 'me');

    expect(res).toEqual({ deletedCount: 2, failedIds: [] });
    expect(apiPostMock).toHaveBeenCalledWith('/conversations/bulk-delete');
    expect(useChatStore.getState().conversations).toHaveLength(0);
  });

  it('unhides a deleted chat when a newer message arrives or user opens the chat again', async () => {
    const convA = makeConv('conv-a', 'Riya');
    useChatStore.setState({ conversations: [convA] });
    apiDeleteMock.mockResolvedValue({ ok: true });

    await useChatStore.getState().deleteConversationsFromList(['conv-a'], 'me');
    expect(useChatStore.getState().conversations).toHaveLength(0);

    // Newer message after deletion unhides automatically on refresh
    const newerMsg = makeRecord('conv-a', new Date(Date.now() + 60_000).toISOString());
    const convAWithNewMsg = makeConv('conv-a', 'Riya', newerMsg);
    apiGetMock.mockResolvedValueOnce({ conversations: [convAWithNewMsg] });
    await useChatStore.getState().loadConversations();
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(['conv-a']);

    // Delete again, then reopen manually via openOrCreateConversation
    await useChatStore.getState().deleteConversationsFromList(['conv-a'], 'me');
    expect(useChatStore.getState().conversations).toHaveLength(0);

    apiPostMock.mockResolvedValueOnce({ conversation: convA });
    await useChatStore.getState().openOrCreateConversation('user-conv-a');
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(['conv-a']);
  });

  it('shouldHideConversationSummary compares deletion timestamp accurately', () => {
    const hiddenAt = Date.parse('2026-12-08T17:00:00Z');
    const emptyConv = makeConv('c1', 'u1', null);
    const olderConv = makeConv('c2', 'u2', makeRecord('c2', '2026-12-08T16:55:00Z'));
    const newerConv = makeConv('c3', 'u3', makeRecord('c3', '2026-12-08T17:00:05Z'));

    expect(shouldHideConversationSummary(emptyConv, undefined)).toBe(false);
    expect(shouldHideConversationSummary(emptyConv, hiddenAt)).toBe(true);
    expect(shouldHideConversationSummary(olderConv, hiddenAt)).toBe(true);
    expect(shouldHideConversationSummary(newerConv, hiddenAt)).toBe(false);
  });

  it('clears only chat message history via clearConversationsHistory while keeping all chats in the list', async () => {
    const convA = makeConv('conv-a', 'Riya', makeRecord('conv-a', '2026-12-08T16:00:00Z'));
    const convB = makeConv('conv-b', 'Ashir', makeRecord('conv-b', '2026-12-08T16:05:00Z'));
    useChatStore.setState({
      conversations: [convA, convB],
      conversationPreviews: { 'conv-a': 'Hi Riya', 'conv-b': 'Hi Ashir' },
      messagesByConversation: {
        'conv-a': [{ record: convA.lastMessage!, decrypted: 'Hi Riya', decryptionFailed: false } as any],
        'conv-b': [{ record: convB.lastMessage!, decrypted: 'Hi Ashir', decryptionFailed: false } as any],
      },
    });
    apiDeleteMock.mockResolvedValue({ ok: true });

    const res = await useChatStore.getState().clearConversationsHistory(['conv-a'], 'me');

    expect(res).toEqual({ clearedCount: 1, failedIds: [] });
    expect(apiDeleteMock).toHaveBeenCalledWith('/conversations/conv-a?scope=me');
    // Both users remain visible in the Chats list!
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(['conv-a', 'conv-b']);
    expect(useChatStore.getState().conversations[0]?.lastMessage).toBeNull();
    expect(useChatStore.getState().conversationPreviews['conv-a']).toBe('No messages yet');
    expect(useChatStore.getState().messagesByConversation['conv-a']).toEqual([]);

    const hiddenMap = await loadHiddenChatsMap('me-user-1');
    expect(hiddenMap['conv-a']).toBeUndefined();

    apiGetMock.mockResolvedValueOnce({
      conversations: [makeConv('conv-a', 'Riya', null), convB],
    });
    await useChatStore.getState().loadConversations();
    expect(useChatStore.getState().conversations.map((c) => c.id)).toEqual(['conv-a', 'conv-b']);
  });
});
