/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllOfflineCache,
  enqueueOfflineMessage,
  getOfflineQueuedMessage,
  loadOfflineQueue,
  loadOfflineQueueForConversation,
  removeOfflineQueuedMessage,
  updateOfflineQueuedMessage,
} from '../services/localCache';
import { useChatStore } from '../store/useChatStore';
import { useAuthStore } from '../store/useAuthStore';
import {
  resetNetworkDriverForTests,
  setNetworkStateForTests,
  useNetworkStore,
} from '../store/useNetworkStore';

vi.mock('../crypto/e2eeManager', () => ({
  encryptMessageForConversation: vi.fn().mockResolvedValue({
    envelopes: [
      {
        targetUserId: 'peer-user-1',
        targetDeviceId: 'peer-device-1',
        ciphertext: 'cipher-test',
        iv: 'iv-test',
        senderDeviceId: 'test-device-id',
        senderSigningPublicKey: 'pub-test',
        senderIdentityPublicKey: 'pub-test',
        encryptionVersion: 'aevra-x3dh-dr-v1',
      },
    ],
    identityAlerts: [],
  }),
  decryptIncomingMessage: vi.fn().mockResolvedValue({
    content: { text: 'Decrypted server text' },
    identityChanged: null,
  }),
  getStoredDeviceId: vi.fn().mockResolvedValue('test-device-id'),
  cacheDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  deleteCachedDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  purgeExpiredCachedMessages: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({ messages: [] }),
    post: vi.fn().mockImplementation(async (url, body) => {
      if (url === '/messages') {
        return {
          message: {
            id: 'server-msg-' + (body.clientMessageId || '123'),
            conversationId: body.conversationId,
            senderId: 'user-me-1',
            senderDeviceId: 'test-device-id',
            sequenceNumber: 2,
            clientMessageId: body.clientMessageId,
            encryptionVersion: 'aevra-x3dh-dr-v1',
            messageType: 'text',
            envelope: null,
            messageMetadata: {
              replyToMessageId: null,
              clientTimestamp: new Date().toISOString(),
              isDeletedForEveryone: false,
            },
            createdAt: new Date().toISOString(),
            sentAt: new Date().toISOString(),
            firstViewedAt: null,
            expiresAt: null,
            expiredAt: null,
            expirationStatus: 'none',
            mediaIds: [],
            deletedAt: null,
            deliveryStatus: 'sent',
            deliveredAt: null,
            readAt: null,
          },
        };
      }
      return {};
    }),
  },
}));

vi.mock('../services/socket', () => ({
  getSocket: vi.fn(() => ({
    connected: false,
    emit: vi.fn(),
  })),
  emitSocketWithAck: vi.fn(),
}));

describe('HEYVO Offline Messaging and Outbox Sync System', () => {
  beforeEach(async () => {
    resetNetworkDriverForTests();
    await clearAllOfflineCache();
    useChatStore.getState().resetStore();
    useAuthStore.setState({
      user: {
        id: 'user-me-1',
        phoneNumber: '+919876543210',
        phoneVerified: true,
        username: 'ashirwad',
        displayName: 'Ashirwad Kumar',
        avatarUrl: null,
        accountStatus: 'active',
        createdAt: new Date().toISOString(),
        privacySettings: {
          onlineStatusVisibility: 'everyone',
          lastSeenVisibility: 'everyone',
          readReceiptsEnabled: true,
        },
      },
      isAuthenticated: true,
      isHydrated: true,
    });
  });

  afterEach(async () => {
    resetNetworkDriverForTests();
    await clearAllOfflineCache();
  });

  it('preserves messages in durable local outbox with pending status when offline', async () => {
    // 1. Simulate offline network state
    setNetworkStateForTests({ isConnected: false });
    expect(useNetworkStore.getState().isOffline).toBe(true);

    // 2. User sends message while offline
    await useChatStore.getState().sendMessage({
      conversationId: 'conv-offline-1',
      peerUserId: 'peer-user-1',
      text: 'Message composed without internet',
    });

    // 3. Verify message is immediately in memory and visible in conversation
    const messages = useChatStore.getState().messagesByConversation['conv-offline-1'];
    expect(messages).toHaveLength(1);
    expect(messages[0].decrypted?.text).toBe('Message composed without internet');
    expect(messages[0].record.deliveryStatus).toBe('pending');

    // 4. Verify message is durably persisted in SQLite outbox queue
    const queue = await loadOfflineQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].content.text).toBe('Message composed without internet');
    expect(queue[0].status).toBe('pending');
    expect(queue[0].conversationId).toBe('conv-offline-1');
    expect(useChatStore.getState().offlineQueueCount).toBe(1);
  });

  it('restores pending offline messages when reopening conversation while still offline', async () => {
    setNetworkStateForTests({ isConnected: false });

    // Enqueue an offline message in persistent storage
    await enqueueOfflineMessage({
      clientMessageId: 'offline-reopen-id',
      conversationId: 'conv-offline-2',
      peerUserId: 'peer-user-1',
      content: { text: 'Survives app reload', clientTimestamp: new Date().toISOString(), nonce: 'n1' },
      queuedAt: new Date().toISOString(),
      attempts: 0,
      status: 'pending',
    });

    // Reset memory store to simulate app restart
    useChatStore.getState().resetStore();
    expect(useChatStore.getState().messagesByConversation['conv-offline-2']).toBeUndefined();

    // Reopen conversation
    await useChatStore.getState().openConversationMessages('conv-offline-2');

    // Message must be restored from local storage with pending status
    const messages = useChatStore.getState().messagesByConversation['conv-offline-2'];
    expect(messages).toHaveLength(1);
    expect(messages[0].decrypted?.text).toBe('Survives app reload');
    expect(messages[0].record.deliveryStatus).toBe('pending');
  });

  it('automatically transmits queued messages in FIFO order when connectivity returns', async () => {
    setNetworkStateForTests({ isConnected: false });

    // Send two messages offline
    await useChatStore.getState().sendMessage({
      conversationId: 'conv-fifo-1',
      peerUserId: 'peer-user-1',
      text: 'First offline message',
    });

    await useChatStore.getState().sendMessage({
      conversationId: 'conv-fifo-1',
      peerUserId: 'peer-user-1',
      text: 'Second offline message',
    });

    const queueBefore = await loadOfflineQueue();
    expect(queueBefore).toHaveLength(2);
    expect(queueBefore[0].content.text).toBe('First offline message');
    expect(queueBefore[1].content.text).toBe('Second offline message');

    // Connectivity returns
    setNetworkStateForTests({ isConnected: true });
    expect(useNetworkStore.getState().isOffline).toBe(false);

    // Flush the queue
    await useChatStore.getState().flushOfflineQueue();

    // Queue must be empty after successful transmission
    const queueAfter = await loadOfflineQueue();
    expect(queueAfter).toHaveLength(0);
    expect(useChatStore.getState().offlineQueueCount).toBe(0);

    // Both messages must be updated to 'sent' status with server confirmation
    const messages = useChatStore.getState().messagesByConversation['conv-fifo-1'];
    expect(messages).toHaveLength(2);
    expect(messages[0].record.deliveryStatus).toBe('sent');
    expect(messages[1].record.deliveryStatus).toBe('sent');
  });

  it('supports updating status and manual retry for failed items', async () => {
    await enqueueOfflineMessage({
      clientMessageId: 'failed-msg-1',
      conversationId: 'conv-retry-1',
      peerUserId: 'peer-user-1',
      content: { text: 'Needs manual retry', clientTimestamp: new Date().toISOString(), nonce: 'n-retry' },
      queuedAt: new Date().toISOString(),
      attempts: 2,
      status: 'failed',
    });

    const item = await getOfflineQueuedMessage('failed-msg-1');
    expect(item?.status).toBe('failed');

    await updateOfflineQueuedMessage('failed-msg-1', { attempts: 3 });
    const updated = await getOfflineQueuedMessage('failed-msg-1');
    expect(updated?.attempts).toBe(3);

    // Manual retry
    await useChatStore.getState().retryOfflineMessage('failed-msg-1');

    // After retry succeeds, item is removed from queue
    expect(await getOfflineQueuedMessage('failed-msg-1')).toBeNull();
  });
});
