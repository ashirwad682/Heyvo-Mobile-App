import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationSummary } from '@aevra/shared';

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
  cacheDecryptedMessage: vi.fn(),
  decryptIncomingMessage: vi.fn(),
  deleteCachedDecryptedMessage: vi.fn(),
  encryptMessageForConversation: vi.fn(),
  getStoredDeviceId: vi.fn().mockResolvedValue('dev-1'),
  purgeExpiredCachedMessages: vi.fn(),
}));

import { useChatStore } from '../store/useChatStore';
import { getAtHandle, getAvatarInitials, getPrimaryDisplayName } from '../utils/profile';

function makeConversation(overrides?: Partial<ConversationSummary>): ConversationSummary {
  return {
    id: 'conv-1',
    conversationType: 'direct',
    peer: {
      id: 'user-peer',
      username: 'shreen1',
      displayName: null,
      avatarUrl: null,
      phoneVerified: false,
      isOnline: true,
    },
    unreadCount: 3,
    disappearingSettings: {
      conversationId: 'conv-1',
      disappearingEnabled: false,
      mode: 'off',
      durationHours: null,
      afterViewingSeconds: 30,
      updatedByUserId: null,
      updatedByUsername: null,
      updatedAt: '2026-11-28T10:00:00Z',
      effectiveFrom: '2026-11-28T10:00:00Z',
    },
    lastMessage: null,
    updatedAt: '2026-11-28T10:00:00Z',
    ...overrides,
  };
}

describe('Profiles, Display Initials, and Chat Clear Preservation Parity', () => {
  beforeEach(() => {
    useChatStore.getState().resetStore();
  });

  it('formats primary display names, @handles, and initials cleanly', () => {
    expect(getPrimaryDisplayName({ username: 'ashirwad', displayName: null })).toBe('ashirwad');
    expect(getPrimaryDisplayName({ username: 'ashirwad', displayName: 'Ashirwad Kumar' })).toBe(
      'Ashirwad Kumar',
    );
    expect(getAtHandle({ username: '@ashirwad' })).toBe('@ashirwad');
    expect(getAvatarInitials({ username: 'ashirwad', displayName: 'Ashirwad Kumar' })).toBe('AK');
    expect(getAvatarInitials({ username: 'shreen', displayName: null })).toBe('SH');
  });

  it('syncs peer displayName and avatarUrl in real time inside conversation state', () => {
    useChatStore.setState({
      conversations: [makeConversation()],
    });

    useChatStore.getState().handleProfileUpdate({
      userId: 'user-peer',
      displayName: 'Shreen Official',
      avatarUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });

    const conv = useChatStore.getState().conversations[0];
    expect(conv?.peer.displayName).toBe('Shreen Official');
    expect(conv?.peer.avatarUrl).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  it('preserves conversation row with cleared messages, unread=0, and preview after chat:deleted', async () => {
    useChatStore.setState({
      conversations: [makeConversation()],
      conversationPreviews: { 'conv-1': 'Hello encrypted' },
      messagesByConversation: {
        'conv-1': [
          {
            record: {
              id: 'm1',
              conversationId: 'conv-1',
              senderId: 'user-peer',
              senderDeviceId: 'dev-1',
              sequenceNumber: 1,
              clientMessageId: 'cm-1',
              encryptionVersion: 'aevra-x3dh-dr-v1',
              messageType: 'text',
              envelope: null,
              messageMetadata: {},
              createdAt: '2026-11-28T10:00:00Z',
              sentAt: '2026-11-28T10:00:00Z',
              firstViewedAt: null,
              expiresAt: null,
              expiredAt: null,
              expirationStatus: 'none',
              deletedAt: null,
              deliveryStatus: 'delivered',
              deliveredAt: '2026-11-28T10:00:01Z',
              readAt: null,
            },
            decrypted: { text: 'Hello encrypted', clientTimestamp: '2026-11-28T10:00:00Z', nonce: 'n' },
          },
        ],
      },
    });

    await useChatStore.getState().handleChatDeleted({ conversationId: 'conv-1' });

    const state = useChatStore.getState();
    expect(state.conversations).toHaveLength(1);
    expect(state.conversations[0]?.id).toBe('conv-1');
    expect(state.conversations[0]?.unreadCount).toBe(0);
    expect(state.conversations[0]?.lastMessage).toBeNull();
    expect(state.messagesByConversation['conv-1']).toEqual([]);
    expect(state.conversationPreviews['conv-1']).toBe('No messages yet');
  });
});
