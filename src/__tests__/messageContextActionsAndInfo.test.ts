import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncryptedMessageRecord } from '@aevra/shared';

vi.mock('../services/pushNotifications', () => ({
  setActiveConversationForPushSuppression: vi.fn(),
}));
vi.mock('../services/localCache', () => ({
  deleteCachedConversationData: vi.fn().mockResolvedValue(undefined),
  deleteCachedMessagesByIds: vi.fn().mockResolvedValue(undefined),
  enqueueOfflineMessage: vi.fn().mockResolvedValue(undefined),
  loadCachedConversations: vi.fn().mockResolvedValue([]),
  loadCachedMessages: vi.fn().mockResolvedValue([]),
  loadOfflineQueue: vi.fn().mockResolvedValue([]),
  removeOfflineQueuedMessage: vi.fn().mockResolvedValue(undefined),
  saveCachedConversations: vi.fn().mockResolvedValue(undefined),
  upsertCachedMessages: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../crypto/e2eeManager', () => ({
  cacheDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  decryptIncomingMessage: vi.fn().mockResolvedValue({
    content: { text: 'Updated across devices', clientTimestamp: '2026-12-02T17:00:00.000Z', nonce: 'n1' },
    identityChanged: null,
  }),
  deleteCachedDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  encryptMessageForConversation: vi.fn(),
  getStoredDeviceId: vi.fn().mockResolvedValue('dev-2'),
  purgeExpiredCachedMessages: vi.fn().mockResolvedValue(undefined),
}));

import { useChatStore } from '../store/useChatStore';
import { useAuthStore } from '../store/useAuthStore';
import { api } from '../services/api';
import { removeOfflineQueuedMessage, upsertCachedMessages } from '../services/localCache';
import { decryptIncomingMessage } from '../crypto/e2eeManager';

function makeRecord(overrides?: Partial<EncryptedMessageRecord>): EncryptedMessageRecord {
  return {
    id: 'msg-1',
    conversationId: 'conv-1',
    senderId: 'user-me',
    senderDeviceId: 'dev-1',
    sequenceNumber: 1,
    clientMessageId: 'client-1',
    encryptionVersion: 'aevra-x3dh-dr-v1',
    envelope: null,
    messageType: 'text',
    deliveryStatus: 'sent',
    deliveredAt: null,
    readAt: null,
    deletedAt: null,
    firstViewedAt: null,
    expiresAt: null,
    expiredAt: null,
    expirationStatus: 'none',
    messageMetadata: {},
    createdAt: '2026-12-02T17:00:00.000Z',
    sentAt: '2026-12-02T17:00:00.000Z',
    ...overrides,
  };
}

describe('Mobile Message Context Menu, Confirmation, Edit, and Message Info', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.getState().resetStore();
    useAuthStore.setState({
      user: {
        id: 'user-me',
        username: 'ashirwad',
        displayName: 'Ashirwad',
        avatarUrl: null,
        phoneVerified: true,
        phoneNumber: '+919999999999',
        accountStatus: 'active',
        createdAt: '2026-12-01T00:00:00.000Z',
        privacySettings: {
          readReceiptsEnabled: true,
          onlineStatusVisibility: 'everyone',
          lastSeenVisibility: 'everyone',
        },
      },
    });
  });

  it('syncs multi-device message edits even when sent from another device of the same user', async () => {
    useChatStore.setState({
      messagesByConversation: {
        'conv-1': [
          {
            record: makeRecord({ id: 'msg-1' }),
            decrypted: { text: 'Original', clientTimestamp: '2026-12-02T17:00:00.000Z', nonce: 'n1' },
          },
        ],
      },
    });

    await useChatStore.getState().handleMessageEdited({
      messageId: 'msg-1',
      conversationId: 'conv-1',
      senderId: 'user-me',
      senderDeviceId: 'dev-1',
      isEdited: true,
      editedAt: '2026-12-02T17:02:00.000Z',
      editCount: 1,
      envelopesByDevice: {
        'dev-2': {
          encryptionVersion: 'aevra-x3dh-dr-v1',
          targetUserId: 'user-me',
          targetDeviceId: 'dev-2',
          senderDeviceId: 'dev-1',
          senderIdentityPublicKey: 'id-pub',
          senderSigningPublicKey: 'sig-pub',
          ratchetHeader: {
            dhPublicKey: 'dh-pub',
            previousChainLength: 0,
            messageNumber: 1,
          },
          ciphertext: 'cipher',
          iv: 'iv',
        },
      },
    });

    expect(decryptIncomingMessage).toHaveBeenCalledTimes(1);
    const updated = useChatStore.getState().messagesByConversation['conv-1']?.[0];
    expect(updated?.decrypted?.text).toBe('Updated across devices');
    expect(updated?.record.isEdited).toBe(true);
    expect(useChatStore.getState().conversationPreviews['conv-1']).toBe('Updated across devices');
  });

  it('handles local unsent deletion cleanly and syncs delete-for-me / delete-for-everyone tombstones', async () => {
    const deleteSpy = vi.spyOn(api, 'delete');

    useChatStore.setState({
      messagesByConversation: {
        'conv-1': [
          {
            record: makeRecord({ id: 'msg-1', sequenceNumber: 1 }),
            decrypted: { text: 'First', clientTimestamp: '2026-12-02T17:00:00.000Z', nonce: 'n1' },
          },
          {
            record: makeRecord({ id: 'msg-2', clientMessageId: 'c2', sequenceNumber: 2 }),
            decrypted: { text: 'Second', clientTimestamp: '2026-12-02T17:01:00.000Z', nonce: 'n2' },
          },
          {
            record: makeRecord({
              id: 'local-offline-3',
              clientMessageId: 'offline-3',
              sequenceNumber: 3,
              deliveryStatus: 'failed' as EncryptedMessageRecord['deliveryStatus'],
            }),
            decrypted: { text: 'Unsent', clientTimestamp: '2026-12-02T17:02:00.000Z', nonce: 'n3' },
          },
        ],
      },
    });

    await useChatStore.getState().deleteMessageForMe('conv-1', 'local-offline-3');
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(removeOfflineQueuedMessage).toHaveBeenCalledWith('offline-3');

    await useChatStore.getState().handleSyncDeletions({
      expiredMessages: [],
      deletedForMeMessages: [{ messageId: 'msg-1', conversationId: 'conv-1' }],
      deletedForEveryoneMessages: [
        { messageId: 'msg-2', conversationId: 'conv-1', deletedAt: '2026-12-02T17:05:00.000Z' },
      ],
    });

    const items = useChatStore.getState().messagesByConversation['conv-1'] ?? [];
    expect(items).toHaveLength(1);
    expect(items[0]?.record.id).toBe('msg-2');
    expect(items[0]?.record.messageMetadata?.isDeletedForEveryone).toBe(true);
    expect(upsertCachedMessages).toHaveBeenCalled();
    expect(useChatStore.getState().conversationPreviews['conv-1']).toBe('Message deleted');
  });

  it('implements reliable long-press context menu, copy toast, delete confirmation, and live MessageInfoModal', () => {
    const mobileRoot = path.resolve(__dirname, '../..');
    const chatSrc = fs.readFileSync(path.join(mobileRoot, 'src/components/ChatThreadView.tsx'), 'utf8');
    const infoSrc = fs.readFileSync(path.join(mobileRoot, 'src/components/MessageInfoModal.tsx'), 'utf8');

    // Text inside Pressable bubbles must not keep `selectable` so Android/iOS long-press fires reliably
    expect(chatSrc).not.toMatch(/<Text\s+selectable\b/);
    expect(chatSrc).toContain('delayLongPress={280}');
    expect(chatSrc).toContain('accessibilityActions={[{ name: \'longpress\', label: \'Message actions\' }]}');
    expect(chatSrc).toContain('Copied to clipboard');
    expect(chatSrc).toContain('deleteConfirmItem');
    expect(chatSrc).toContain('Delete Message?');
    expect(chatSrc).toContain('Delete for Everyone');
    expect(chatSrc).toContain('Delete for Me');

    // MessageInfoModal wording, native Lucide import (never web DOM lucide-react), and live Socket.IO listeners
    expect(infoSrc).toContain("from 'lucide-react-native'");
    expect(infoSrc).not.toMatch(/from\s+['"]lucide-react['"]/);
    expect(infoSrc).toContain('Not read yet');
    expect(infoSrc).toContain('Pending delivery');
    expect(infoSrc).toContain('PARTICIPANTS');
    expect(infoSrc).toContain("sock.on('message:delivered'");
    expect(infoSrc).toContain("sock.on('message:seen'");
  });
});
