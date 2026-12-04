/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, EncryptedMessageRecord } from '@aevra/shared';
import { clearAllKeystoreData, resetKeystoreMemoryForTests } from '../crypto/keystore';
import {
  clearAllOfflineCache,
  loadCachedMessages,
  upsertCachedMessages,
} from '../services/localCache';
import { resetNetworkDriverForTests } from '../store/useNetworkStore';
import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';
import { getDefaultCountryCodeFromPhone } from '../utils/phone';

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();

vi.mock('../crypto/e2eeManager', () => ({
  encryptMessageForConversation: vi.fn().mockResolvedValue({
    envelopes: [
      {
        targetUserId: 'peer-1',
        targetDeviceId: 'peer-dev-1',
        ciphertext: 'cipher',
        iv: 'iv',
        senderDeviceId: 'my-dev-1',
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
  getStoredDeviceId: vi.fn().mockResolvedValue('my-dev-1'),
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

vi.mock('../services/socket', () => ({
  getSocket: () => ({
    connected: true,
    emit: vi.fn(),
  }),
  emitSocketWithAck: vi.fn().mockResolvedValue({
    ok: true,
    editedAt: '2026-12-04T10:15:00.000Z',
    editCount: 1,
  }),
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
    senderId: overrides.senderId ?? 'peer-1',
    senderDeviceId: overrides.senderDeviceId ?? 'peer-dev-1',
    sequenceNumber: overrides.sequenceNumber ?? 1,
    clientMessageId: overrides.clientMessageId !== undefined ? overrides.clientMessageId : 'cmid-1',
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
    deliveryStatus: overrides.deliveryStatus ?? 'sent',
    deliveredAt: null,
    readAt: null,
    deletedAt: overrides.deletedAt ?? null,
    firstViewedAt: null,
    expiresAt: null,
    expiredAt: null,
    expirationStatus: 'none',
    editedAt: null,
    isEdited: false,
    mediaIds: [],
  };
}

function makeConv(lastMessage: EncryptedMessageRecord | null = null): ConversationSummary {
  return {
    id: 'conv-1',
    conversationType: 'direct',
    updatedAt: new Date().toISOString(),
    peer: {
      id: 'peer-1',
      username: 'alice',
      displayName: 'Alice',
      avatarUrl: null,
      phoneVerified: true,
      isOnline: true,
      lastSeenAt: null,
    },
    unreadCount: 0,
    disappearingSettings: {
      conversationId: 'conv-1',
      disappearingEnabled: false,
      mode: 'off',
      durationHours: null,
      afterViewingSeconds: 0,
      updatedByUserId: null,
      updatedByUsername: null,
      updatedAt: new Date().toISOString(),
      effectiveFrom: new Date().toISOString(),
    },
    lastMessage,
  };
}

describe('Mobile Audit Optimizations, Sync & Transaction Regression Suite', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await clearAllKeystoreData();
    resetKeystoreMemoryForTests();
    await clearAllOfflineCache();
    resetNetworkDriverForTests();
    useChatStore.getState().resetStore();
    useAuthStore.setState({
      user: {
        id: 'me-1',
        username: 'ashirwad',
        displayName: 'Ashirwad',
        avatarUrl: null,
        phoneNumber: '+14155550101',
        phoneVerified: true,
      } as never,
      deviceId: 'my-dev-1',
      isAuthenticated: true,
      isHydrated: true,
      isOfflineSession: false,
    });
  });

  afterEach(async () => {
    await clearAllOfflineCache();
    useChatStore.getState().resetStore();
  });

  it('does not drop distinct incoming messages when clientMessageId is empty string', async () => {
    await useChatStore.getState().handleMessageReceived(
      makeRecord({ id: 'srv-a', clientMessageId: '', sequenceNumber: 1 }),
    );
    await useChatStore.getState().handleMessageReceived(
      makeRecord({ id: 'srv-b', clientMessageId: '', sequenceNumber: 2 }),
    );

    const msgs = useChatStore.getState().messagesByConversation['conv-1'] ?? [];
    expect(msgs.map((m) => m.record.id)).toEqual(['srv-a', 'srv-b']);
  });

  it('ignores local optimistic/failed items when choosing beforeSeq in loadOlderMessages', async () => {
    const serverMsg = makeRecord({ id: 'srv-10', sequenceNumber: 10, clientMessageId: 'cm-10' });
    const optimisticZeroSeq = makeRecord({
      id: 'local-optimistic-99',
      senderId: 'me-1',
      sequenceNumber: 0,
      clientMessageId: 'cm-opt-99',
    });

    useChatStore.setState({
      messagesByConversation: {
        'conv-1': [
          {
            record: serverMsg,
            decrypted: { text: 'Server', clientTimestamp: '2026-12-04T00:00:00.000Z', nonce: 'n1' },
          },
          {
            record: optimisticZeroSeq,
            decrypted: { text: 'Queued', clientTimestamp: '2026-12-04T00:00:00.000Z', nonce: 'n2' },
          },
        ],
      },
      hasMoreByConversation: { 'conv-1': true },
    });

    apiGetMock.mockResolvedValue({
      messages: [makeRecord({ id: 'srv-9', sequenceNumber: 9, clientMessageId: 'cm-9' })],
    });

    await useChatStore.getState().loadOlderMessages('conv-1');

    expect(apiGetMock).toHaveBeenCalledWith(
      expect.stringContaining('/messages/conv-1?beforeSeq=10&limit=50'),
    );
    const msgs = useChatStore.getState().messagesByConversation['conv-1'] ?? [];
    expect(msgs.map((m) => m.record.id)).toContain('srv-9');
  });

  it('ignores stale openConversationMessages response when a newer load starts', async () => {
    let resolveFirst!: (val: unknown) => void;
    const firstPromise = new Promise((res) => {
      resolveFirst = res;
    });
    let notifyFirstFetchStarted!: () => void;
    const firstFetchStarted = new Promise<void>((res) => {
      notifyFirstFetchStarted = res;
    });

    let callNum = 0;
    apiGetMock.mockImplementation(() => {
      callNum += 1;
      if (callNum === 1) {
        notifyFirstFetchStarted();
        return firstPromise;
      }
      return Promise.resolve({
        messages: [makeRecord({ id: 'fresh-msg', sequenceNumber: 20, clientMessageId: 'cm-20' })],
      });
    });

    const p1 = useChatStore.getState().openConversationMessages('conv-1');
    await firstFetchStarted;
    const p2 = useChatStore.getState().openConversationMessages('conv-1');
    await p2;

    resolveFirst({
      messages: [makeRecord({ id: 'stale-msg', sequenceNumber: 1, clientMessageId: 'cm-1' })],
    });
    await p1;

    const msgs = useChatStore.getState().messagesByConversation['conv-1'] ?? [];
    expect(msgs.map((m) => m.record.id)).toEqual(['fresh-msg']);
  });

  it('keeps conversations[i].lastMessage synchronized on editMessage and handleMessageDeleted', async () => {
    const latest = makeRecord({
      id: 'srv-last',
      senderId: 'me-1',
      sequenceNumber: 5,
      clientMessageId: 'cm-last',
    });
    useChatStore.setState({
      conversations: [makeConv(latest)],
      messagesByConversation: {
        'conv-1': [
          {
            record: latest,
            decrypted: { text: 'Original', clientTimestamp: '2026-12-04T00:00:00.000Z', nonce: 'n-last' },
          },
        ],
      },
      conversationPreviews: { 'conv-1': 'Original' },
    });

    apiPostMock.mockResolvedValue({
      ok: true,
      messageId: 'srv-last',
      conversationId: 'conv-1',
      isEdited: true,
      editedAt: '2026-12-04T10:15:00.000Z',
      editCount: 1,
    });

    await useChatStore.getState().editMessage({
      conversationId: 'conv-1',
      peerUserId: 'peer-1',
      messageId: 'srv-last',
      newText: 'Edited now',
    });

    let conv = useChatStore.getState().conversations[0];
    expect(conv.lastMessage?.isEdited).toBe(true);
    expect(useChatStore.getState().conversationPreviews['conv-1']).toBe('Edited now');

    await useChatStore.getState().handleMessageDeleted({
      conversationId: 'conv-1',
      messageId: 'srv-last',
      scope: 'everyone',
      deletedAt: '2026-12-04T10:20:00.000Z',
    });

    conv = useChatStore.getState().conversations[0];
    expect(conv.lastMessage?.deletedAt).toBe('2026-12-04T10:20:00.000Z');
    expect(useChatStore.getState().conversationPreviews['conv-1']).toBe('Message deleted');
  });

  it('derives default country calling code cleanly from authenticated user phone', () => {
    expect(getDefaultCountryCodeFromPhone('+14155550199')).toBe('+1');
    expect(getDefaultCountryCodeFromPhone('+447911123456')).toBe('+44');
    expect(getDefaultCountryCodeFromPhone('+916204938005')).toBe('+91');
    expect(getDefaultCountryCodeFromPhone(null)).toBe('+91');
  });

  it('batches localCache upserts and preserves sorted non-duplicate messages', async () => {
    const m1 = makeRecord({ id: 'c1', sequenceNumber: 1 });
    const m2 = makeRecord({ id: 'c2', sequenceNumber: 2 });
    const m2Updated = makeRecord({ id: 'c2', sequenceNumber: 2, deliveryStatus: 'read' });

    await upsertCachedMessages('conv-1', [
      {
        record: m2,
        decrypted: { text: 'Two', clientTimestamp: '2026-12-04T00:00:00.000Z', nonce: 'n2' },
      },
      {
        record: m1,
        decrypted: { text: 'One', clientTimestamp: '2026-12-04T00:00:00.000Z', nonce: 'n1' },
      },
      {
        record: m2Updated,
        decrypted: { text: 'Two updated', clientTimestamp: '2026-12-04T00:00:00.000Z', nonce: 'n2' },
      },
    ]);

    const loaded = await loadCachedMessages('conv-1');
    expect(loaded.map((m) => m.record.id)).toEqual(['c1', 'c2']);
    expect(loaded[1].decrypted?.text).toBe('Two updated');
    expect(loaded[1].record.deliveryStatus).toBe('read');
  });
});
