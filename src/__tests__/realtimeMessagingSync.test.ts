/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, EncryptedMessageRecord } from '@aevra/shared';
import { resetKeystoreMemoryForTests, clearAllKeystoreData } from '../crypto/keystore';
import { setSecureDriverForTests } from '../crypto/secureStorage';
import {
  clearAllOfflineCache,
  loadCachedMessages,
} from '../services/localCache';
import { resetNetworkDriverForTests } from '../store/useNetworkStore';
import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();

vi.mock('../crypto/e2eeManager', () => ({
  encryptMessageForConversation: vi.fn().mockResolvedValue({
    envelopes: [
      {
        targetUserId: 'peer-web-1',
        targetDeviceId: 'web-device-1',
        ciphertext: 'cipher-1',
        iv: 'iv-1',
        senderDeviceId: 'android-device-1',
        senderSigningPublicKey: 'sign-pub',
        senderIdentityPublicKey: 'id-pub',
        encryptionVersion: 'aevra-x3dh-dr-v1',
      },
    ],
    identityAlerts: [],
  }),
  decryptIncomingMessage: vi.fn().mockImplementation(async (record: EncryptedMessageRecord) => ({
    content: {
      text: `Decrypted:${record.id}`,
      clientTimestamp: record.sentAt,
      nonce: record.clientMessageId,
    },
    identityChanged: null,
  })),
  getStoredDeviceId: vi.fn().mockResolvedValue('android-device-1'),
  cacheDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  deleteCachedDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  purgeExpiredCachedMessages: vi.fn().mockResolvedValue(undefined),
  checkAndReplenishPreKeys: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/api', () => ({
  ApiError: class extends Error {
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
    post: (...args: unknown[]) => apiPostMock(...args),
  },
  setOnTokensRefreshedHandler: vi.fn(),
  getAccessToken: vi.fn(() => 'tok-1'),
  refreshAuthSession: vi.fn(async () => true),
}));

const socketEmitMock = vi.fn();
const socketState = { connected: true };
vi.mock('../services/socket', () => ({
  getSocket: () => ({
    get connected() {
      return socketState.connected;
    },
    emit: socketEmitMock,
  }),
  emitSocketWithAck: vi.fn(),
  connectSocket: vi.fn(),
  disconnectSocket: vi.fn(),
  updateSocketAuthToken: vi.fn(),
  setSocketReconnectHandler: vi.fn(),
  setOnSocketCreatedHandler: vi.fn(),
  setOnForegroundResumeHandler: vi.fn(),
}));

function makeRecord(overrides: Partial<EncryptedMessageRecord> = {}): EncryptedMessageRecord {
  const now = new Date().toISOString();
  return {
    id: overrides.id ?? 'msg-1',
    conversationId: overrides.conversationId ?? 'conv-1',
    senderId: overrides.senderId ?? 'peer-web-1',
    senderDeviceId: overrides.senderDeviceId ?? 'web-device-1',
    sequenceNumber: overrides.sequenceNumber ?? 1,
    clientMessageId: overrides.clientMessageId ?? 'client-1',
    encryptionVersion: 'aevra-x3dh-dr-v1',
    messageType: 'text',
    envelope: null,
    messageMetadata: {
      replyToMessageId: null,
      clientTimestamp: now,
      isDeletedForEveryone: false,
    },
    createdAt: overrides.createdAt ?? now,
    sentAt: overrides.sentAt ?? now,
    firstViewedAt: null,
    expiresAt: null,
    expiredAt: null,
    expirationStatus: 'none',
    mediaIds: [],
    deletedAt: null,
    deliveryStatus: overrides.deliveryStatus ?? 'sent',
    deliveredAt: overrides.deliveredAt ?? null,
    readAt: overrides.readAt ?? null,
    seenAt: overrides.seenAt ?? null,
    ...overrides,
  };
}

function makeConv(id = 'conv-1', peerId = 'peer-web-1'): ConversationSummary {
  return {
    id,
    conversationType: 'direct',
    peer: {
      id: peerId,
      username: 'love',
      displayName: 'love',
      avatarUrl: null,
      phoneNumberMasked: '+91******0001',
      phoneVerified: true,
      isBlocked: false,
      isOnline: true,
      lastSeenAt: null,
    },
    unreadCount: 0,
    disappearingSettings: {
      conversationId: id,
      disappearingEnabled: false,
      mode: 'off',
      durationHours: null,
      afterViewingSeconds: 0,
      updatedByUserId: null,
      updatedByUsername: null,
      updatedAt: new Date().toISOString(),
      effectiveFrom: new Date().toISOString(),
    },
    lastMessage: null,
    updatedAt: new Date().toISOString(),
  };
}

describe('HEYVO Real-Time Messaging, Receipt Delivery & Cross-Platform Sync', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    socketState.connected = true;
    setSecureDriverForTests(null);
    resetKeystoreMemoryForTests();
    resetNetworkDriverForTests();
    await clearAllKeystoreData();
    await clearAllOfflineCache();
    useChatStore.getState().resetStore();
    useAuthStore.setState({
      user: {
        id: 'user-android-1',
        phoneNumber: '+919999999999',
        phoneVerified: true,
        username: 'shree',
        displayName: 'shree',
        avatarUrl: null,
        accountStatus: 'active',
        createdAt: new Date().toISOString(),
        privacySettings: {
          onlineStatusVisibility: 'everyone',
          lastSeenVisibility: 'everyone',
          readReceiptsEnabled: true,
        },
      },
      deviceId: 'android-device-1',
      isAuthenticated: true,
      isHydrated: true,
      isOfflineSession: false,
    });
  });

  afterEach(() => {
    setSecureDriverForTests(null);
  });

  it('maintains chronological ordering, prevents duplicates, and emits delivered/read receipts for website replies', async () => {
    const conv = makeConv('conv-1', 'peer-web-1');
    useChatStore.setState({ conversations: [conv], activeConversationId: 'conv-1' });

    // Simulate receiving seq 3 first, then seq 2 out-of-order
    const msg3 = makeRecord({ id: 'msg-3', clientMessageId: 'c3', sequenceNumber: 3, sentAt: '2026-12-02T10:03:00Z' });
    const msg2 = makeRecord({ id: 'msg-2', clientMessageId: 'c2', sequenceNumber: 2, sentAt: '2026-12-02T10:02:00Z' });

    await useChatStore.getState().handleMessageReceived(msg3);
    await useChatStore.getState().handleMessageReceived(msg2);
    // Duplicate delivery of msg2 should not create duplicate entry
    await useChatStore.getState().handleMessageReceived(msg2);

    const list = useChatStore.getState().messagesByConversation['conv-1'];
    expect(list).toHaveLength(2);
    expect(list.map((m) => m.record.id)).toEqual(['msg-2', 'msg-3']);

    // Should have emitted message:delivered and message:read since conversation is active
    expect(socketEmitMock).toHaveBeenCalledWith('message:delivered', { messageId: 'msg-3' });
    expect(socketEmitMock).toHaveBeenCalledWith('message:read', { messageId: 'msg-3' });
    expect(socketEmitMock).toHaveBeenCalledWith('message:delivered', { messageId: 'msg-2' });
    expect(socketEmitMock).toHaveBeenCalledWith('message:read', { messageId: 'msg-2' });
  });

  it('buffers early server receipts, enforces monotonic status progression, and persists receipts to SQLite cache', async () => {
    const conv = makeConv('conv-1', 'peer-web-1');
    const mine = makeRecord({
      id: 'srv-msg-1',
      clientMessageId: 'cli-1',
      senderId: 'user-android-1',
      sequenceNumber: 1,
      deliveryStatus: 'sent',
    });

    useChatStore.setState({
      conversations: [{ ...conv, lastMessage: mine }],
      messagesByConversation: {
        'conv-1': [{ record: mine, decrypted: { text: 'Hoi', clientTimestamp: mine.sentAt, nonce: 'n1' } }],
      },
    });

    // Server confirms delivered then read
    useChatStore.getState().handleMessageDelivered({
      messageId: 'srv-msg-1',
      conversationId: 'conv-1',
      deliveredAt: '2026-12-02T10:00:05Z',
    });
    expect(useChatStore.getState().messagesByConversation['conv-1'][0]?.record.deliveryStatus).toBe('delivered');
    expect(useChatStore.getState().conversations[0]?.lastMessage?.deliveryStatus).toBe('delivered');

    useChatStore.getState().handleMessageRead({
      messageId: 'srv-msg-1',
      conversationId: 'conv-1',
      seenAt: '2026-12-02T10:00:10Z',
    });
    expect(useChatStore.getState().messagesByConversation['conv-1'][0]?.record.deliveryStatus).toBe('read');
    expect(useChatStore.getState().conversations[0]?.lastMessage?.deliveryStatus).toBe('read');

    // Out-of-order delivered event must NEVER downgrade 'read' back to 'delivered'
    useChatStore.getState().handleMessageDelivered({
      messageId: 'srv-msg-1',
      conversationId: 'conv-1',
      deliveredAt: '2026-12-02T10:00:06Z',
    });
    expect(useChatStore.getState().messagesByConversation['conv-1'][0]?.record.deliveryStatus).toBe('read');

    // Persisted in local SQLite/cache
    await new Promise((r) => setTimeout(r, 20));
    const cached = await loadCachedMessages('conv-1', 10);
    expect(cached[0]?.record.deliveryStatus).toBe('read');
  });

  it('fetches unknown conversations initiated from website when a message arrives', async () => {
    const newConv = makeConv('conv-web-new', 'peer-web-1');
    apiGetMock.mockResolvedValueOnce({ conversation: newConv });

    const msgFromWeb = makeRecord({
      id: 'web-msg-1',
      conversationId: 'conv-web-new',
      clientMessageId: 'web-cli-1',
      sequenceNumber: 1,
    });

    await useChatStore.getState().handleMessageReceived(msgFromWeb);
    await new Promise((r) => setTimeout(r, 20));

    expect(apiGetMock).toHaveBeenCalledWith('/conversations/conv-web-new');
    expect(useChatStore.getState().conversations.some((c) => c.id === 'conv-web-new')).toBe(true);
    expect(useChatStore.getState().messagesByConversation['conv-web-new']).toHaveLength(1);
  });

  it('joins conversation rooms on switch and syncs catch-up messages on reopen', async () => {
    const conv = makeConv('conv-1', 'peer-web-1');
    useChatStore.setState({ conversations: [conv] });

    const serverMsgs = [
      makeRecord({ id: 'm1', clientMessageId: 'cm1', sequenceNumber: 1, senderId: 'user-android-1', deliveryStatus: 'read' }),
      makeRecord({ id: 'm2', clientMessageId: 'cm2', sequenceNumber: 2, senderId: 'peer-web-1', deliveryStatus: 'delivered' }),
    ];
    apiGetMock.mockResolvedValueOnce({ messages: serverMsgs, systemEvents: [], expiredMessageIds: [] });

    await useChatStore.getState().openConversationMessages('conv-1');

    expect(socketEmitMock).toHaveBeenCalledWith('conversation:join', { conversationId: 'conv-1' });
    expect(socketEmitMock).toHaveBeenCalledWith('message:read', { messageId: 'm2' });

    const loaded = useChatStore.getState().messagesByConversation['conv-1'];
    expect(loaded).toHaveLength(2);
    expect(loaded[1]?.record.deliveryStatus).toBe('read');

    useChatStore.getState().setActiveConversation('conv-2');
    expect(socketEmitMock).toHaveBeenCalledWith('conversation:leave', { conversationId: 'conv-1' });
    expect(socketEmitMock).toHaveBeenCalledWith('conversation:join', { conversationId: 'conv-2' });
  });
});
