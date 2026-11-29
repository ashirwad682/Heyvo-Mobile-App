/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type {
  ConversationSummary,
  DecryptedMessageContent,
  DisappearingPresetMode,
  DisappearingSettings,
  DisappearingSystemEvent,
  EncryptedDeviceEnvelope,
  EncryptedMediaAttachment,
  EncryptedMessageRecord,
} from '@aevra/shared';
import { create } from 'zustand';
import {
  cacheDecryptedMessage,
  decryptIncomingMessage,
  deleteCachedDecryptedMessage,
  encryptMessageForConversation,
  getStoredDeviceId,
  purgeExpiredCachedMessages,
  type IdentityChangeAlert,
} from '../crypto/e2eeManager';
import { randomUuid } from '../crypto/random';
import { api } from '../services/api';
import {
  deleteCachedConversationData,
  deleteCachedMessagesByIds,
  enqueueOfflineMessage,
  loadCachedConversations,
  loadCachedMessages,
  loadOfflineQueue,
  removeOfflineQueuedMessage,
  saveCachedConversations,
  upsertCachedMessages,
} from '../services/localCache';
import { setActiveConversationForPushSuppression } from '../services/pushNotifications';
import { emitSocketWithAck, getSocket } from '../services/socket';
import { canEditMessage } from '../utils/time';
import { useAuthStore } from './useAuthStore';

export interface ChatMessageItem {
  record: EncryptedMessageRecord;
  decrypted: DecryptedMessageContent | null;
  decryptError?: string;
}

interface ChatStoreState {
  conversations: ConversationSummary[];
  conversationPreviews: Record<string, string>;
  activeConversationId: string | null;
  messagesByConversation: Record<string, ChatMessageItem[]>;
  systemEventsByConversation: Record<string, DisappearingSystemEvent[]>;
  hasMoreByConversation: Record<string, boolean>;
  loadingMessagesByConversation: Record<string, boolean>;
  typingByConversation: Record<string, boolean>;
  presenceByUser: Record<string, { isOnline: boolean; lastSeenAt: string | null }>;
  offlineQueueCount: number;
  filterTab: 'all' | 'unread';
  loadingConversations: boolean;
  identityAlerts: IdentityChangeAlert[];

  setFilterTab: (tab: 'all' | 'unread') => void;
  setActiveConversation: (conversationId: string | null) => void;
  dismissIdentityAlerts: () => void;
  hydrateOfflineCache: () => Promise<void>;
  loadConversations: () => Promise<void>;
  openOrCreateConversation: (peerUserId: string) => Promise<ConversationSummary>;
  openConversationMessages: (conversationId: string) => Promise<void>;
  loadOlderMessages: (conversationId: string) => Promise<void>;
  sendMessage: (params: {
    conversationId: string;
    peerUserId: string;
    text: string;
    replyTo?: DecryptedMessageContent['replyTo'];
    attachments?: EncryptedMediaAttachment[];
    mediaIds?: string[];
  }) => Promise<void>;
  editMessage: (params: {
    conversationId: string;
    peerUserId: string;
    messageId: string;
    newText: string;
  }) => Promise<void>;
  deleteMessageForMe: (conversationId: string, messageId: string) => Promise<void>;
  deleteMessageForEveryone: (conversationId: string, messageId: string) => Promise<void>;
  updateDisappearingSettings: (
    conversationId: string,
    mode: DisappearingPresetMode,
    customHours?: number,
  ) => Promise<DisappearingSettings>;
  getDeletionPreview: (conversationId?: string) => Promise<{
    conversationCount: number;
    messageCount: number;
  }>;
  deleteConversation: (conversationId: string, scope?: 'me' | 'everyone') => Promise<void>;
  deleteConversationWithPeer: (peerUserId: string, scope?: 'me' | 'everyone') => Promise<void>;
  deleteAllConversations: () => Promise<number>;
  flushOfflineQueue: () => Promise<void>;
  retryOfflineMessage: (clientMessageId: string) => Promise<void>;
  purgeExpiredLocally: () => void;
  resetStore: () => void;

  // Socket handlers
  handleConversationCreated: (conv: ConversationSummary) => void;
  handleMessageReceived: (record: EncryptedMessageRecord) => Promise<void>;
  handleMessageDelivered: (payload: {
    messageId: string;
    conversationId: string;
    deliveredAt?: string;
  }) => void;
  handleMessageRead: (payload: {
    messageId: string;
    conversationId: string;
    deliveredAt?: string;
    seenAt?: string | null;
    timestamp?: string;
  }) => void;
  handleMessageEdited: (payload: {
    messageId: string;
    conversationId: string;
    senderId: string;
    isEdited: boolean;
    editedAt: string;
    editCount: number;
    envelopesByDevice: Record<string, EncryptedDeviceEnvelope>;
  }) => Promise<void>;
  handleMessageDeleted: (payload: {
    messageId: string;
    conversationId: string;
    deletedAt: string;
    scope: 'me' | 'everyone';
  }) => Promise<void>;
  handleMessageExpirationStarted: (payload: {
    messageId: string;
    conversationId: string;
    firstViewedAt: string;
    expiresAt: string;
  }) => void;
  handleMessageExpired: (payload: { messageId: string; conversationId: string }) => Promise<void>;
  handleSyncDeletions: (payload: {
    expiredMessages: Array<{ messageId: string; conversationId: string }>;
  }) => Promise<void>;
  handleDisappearingUpdated: (payload: {
    conversationId: string;
    settings: DisappearingSettings;
    systemEvent?: DisappearingSystemEvent;
  }) => void;
  handleChatDeleted: (payload: { conversationId: string }) => Promise<void>;
  handleChatBulkDeleted: (payload: { conversationIds: string[] }) => Promise<void>;
  handleTyping: (conversationId: string, active: boolean) => void;
  handleUserPresence: (userId: string, isOnline: boolean, lastSeenAt?: string | null) => void;
  handleProfileUpdate: (payload: {
    userId: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  }) => void;
}

function summarizePreview(content: DecryptedMessageContent | null, record: EncryptedMessageRecord | null): string {
  if (!record) return 'No messages yet';
  if (record.deletedAt || record.messageMetadata?.isDeletedForEveryone) {
    return 'Message deleted';
  }
  if (record.expiredAt || record.expirationStatus === 'expired') {
    return 'Message expired';
  }
  if (!content) {
    return 'Encrypted message';
  }
  if (content.text && content.text.trim()) {
    return content.text.trim();
  }
  if (content.attachments && content.attachments.length > 0) {
    const first = content.attachments[0];
    if (first.mimeType.startsWith('image/')) return 'Photo';
    if (first.mimeType.startsWith('video/')) return 'Video';
    if (first.mimeType.startsWith('audio/')) return 'Audio message';
    return first.fileName || 'Attachment';
  }
  return 'Encrypted message';
}

export const useChatStore = create<ChatStoreState>((set, get) => ({
  conversations: [],
  conversationPreviews: {},
  activeConversationId: null,
  messagesByConversation: {},
  systemEventsByConversation: {},
  hasMoreByConversation: {},
  loadingMessagesByConversation: {},
  typingByConversation: {},
  presenceByUser: {},
  offlineQueueCount: 0,
  filterTab: 'all',
  loadingConversations: false,
  identityAlerts: [],

  setFilterTab: (tab) => set({ filterTab: tab }),

  setActiveConversation: (conversationId) => {
    set({ activeConversationId: conversationId });
    setActiveConversationForPushSuppression(conversationId);
  },

  dismissIdentityAlerts: () => set({ identityAlerts: [] }),

  hydrateOfflineCache: async () => {
    const [cachedConvs, queue] = await Promise.all([loadCachedConversations(), loadOfflineQueue()]);
    const myUserId = useAuthStore.getState().user?.id;
    const previews: Record<string, string> = {};
    for (const c of cachedConvs) {
      if (c.lastMessage) {
        const res = await decryptIncomingMessage(c.lastMessage, myUserId);
        previews[c.id] = summarizePreview(res.content, c.lastMessage);
      } else {
        previews[c.id] = 'No messages yet';
      }
    }
    set({
      conversations: cachedConvs,
      conversationPreviews: previews,
      offlineQueueCount: queue.length,
    });
  },

  loadConversations: async () => {
    if (get().conversations.length === 0) {
      await get().hydrateOfflineCache();
    }
    set({ loadingConversations: true });
    try {
      const res = await api.get<{ conversations: ConversationSummary[] }>('/conversations');
      const myUserId = useAuthStore.getState().user?.id;
      const previews: Record<string, string> = {};
      const presenceUpdates: Record<string, { isOnline: boolean; lastSeenAt: string | null }> = {
        ...get().presenceByUser,
      };
      const alerts: IdentityChangeAlert[] = [];

      for (const c of res.conversations) {
        presenceUpdates[c.peer.id] = {
          isOnline: Boolean(c.peer.isOnline),
          lastSeenAt: c.peer.lastSeenAt ?? null,
        };
        if (c.lastMessage) {
          const dec = await decryptIncomingMessage(c.lastMessage, myUserId);
          if (dec.identityChanged) alerts.push(dec.identityChanged);
          previews[c.id] = summarizePreview(dec.content, c.lastMessage);
        } else {
          previews[c.id] = 'No messages yet';
        }
      }

      await saveCachedConversations(res.conversations);
      set((s) => ({
        conversations: res.conversations,
        conversationPreviews: { ...s.conversationPreviews, ...previews },
        presenceByUser: presenceUpdates,
        loadingConversations: false,
        identityAlerts: alerts.length > 0 ? [...s.identityAlerts, ...alerts] : s.identityAlerts,
      }));
    } catch {
      set({ loadingConversations: false });
    }
  },

  openOrCreateConversation: async (peerUserId) => {
    const res = await api.post<{ conversation: ConversationSummary }>('/conversations', {
      participantUserId: peerUserId,
    });
    const conv = res.conversation;
    set((s) => {
      const exists = s.conversations.some((c) => c.id === conv.id);
      return {
        conversations: exists
          ? s.conversations.map((c) => (c.id === conv.id ? conv : c))
          : [conv, ...s.conversations],
      };
    });
    return conv;
  },

  openConversationMessages: async (conversationId) => {
    get().setActiveConversation(conversationId);
    const cached = await loadCachedMessages(conversationId, 80);
    if (cached.length > 0 && !(get().messagesByConversation[conversationId]?.length)) {
      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: cached,
        },
      }));
    }

    set((s) => ({
      loadingMessagesByConversation: { ...s.loadingMessagesByConversation, [conversationId]: true },
    }));

    try {
      const res = await api.get<{
        messages: EncryptedMessageRecord[];
        systemEvents?: DisappearingSystemEvent[];
        expiredMessageIds?: string[];
      }>(`/messages/${conversationId}?limit=50`);

      if (res.expiredMessageIds && res.expiredMessageIds.length > 0) {
        await purgeExpiredCachedMessages(res.expiredMessageIds);
        await deleteCachedMessagesByIds(res.expiredMessageIds);
      }

      const myUserId = useAuthStore.getState().user?.id;
      const items: ChatMessageItem[] = [];
      const newAlerts: IdentityChangeAlert[] = [];

      for (const msg of res.messages) {
        const dec = await decryptIncomingMessage(msg, myUserId);
        if (dec.identityChanged) newAlerts.push(dec.identityChanged);
        items.push({
          record: msg,
          decrypted: dec.content,
          decryptError: dec.error,
        });
      }

      // Preserve any locally queued unsent items not yet confirmed by server
      const existing = get().messagesByConversation[conversationId] ?? [];
      const unsent = existing.filter(
        (item) =>
          item.record.deliveryStatus === 'sending' &&
          !items.some((srv) => srv.record.clientMessageId === item.record.clientMessageId),
      );

      const merged = [...items, ...unsent];
      await upsertCachedMessages(conversationId, items);

      // Mark unread incoming messages as read/viewed cleanly
      const unreadIncoming = items.filter(
        (m) =>
          m.record.senderId !== myUserId &&
          m.record.deliveryStatus !== 'read' &&
          m.record.deliveryStatus !== 'seen' &&
          !m.record.deletedAt,
      );

      const awaitingViewIncoming = items.filter(
        (m) =>
          m.record.senderId !== myUserId &&
          m.record.expirationStatus === 'awaiting_view' &&
          !m.record.firstViewedAt &&
          !m.record.deletedAt,
      );

      const sock = getSocket();
      for (const unread of unreadIncoming) {
        if (sock?.connected) {
          sock.emit('message:read', { messageId: unread.record.id });
        } else {
          void api
            .post('/messages/receipt', { messageId: unread.record.id, status: 'read' })
            .catch(() => undefined);
        }
      }
      for (const viewTarget of awaitingViewIncoming) {
        if (sock?.connected) {
          sock.emit('message:view', { messageId: viewTarget.record.id });
        } else {
          void api.post(`/messages/${viewTarget.record.id}/view`).catch(() => undefined);
        }
      }

      const lastItem = merged[merged.length - 1] ?? null;
      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: merged,
        },
        systemEventsByConversation: {
          ...s.systemEventsByConversation,
          [conversationId]: res.systemEvents ?? s.systemEventsByConversation[conversationId] ?? [],
        },
        hasMoreByConversation: {
          ...s.hasMoreByConversation,
          [conversationId]: res.messages.length >= 50,
        },
        loadingMessagesByConversation: {
          ...s.loadingMessagesByConversation,
          [conversationId]: false,
        },
        conversations: s.conversations.map((c) =>
          c.id === conversationId ? { ...c, unreadCount: 0 } : c,
        ),
        conversationPreviews: lastItem
          ? {
              ...s.conversationPreviews,
              [conversationId]: summarizePreview(lastItem.decrypted, lastItem.record),
            }
          : s.conversationPreviews,
        identityAlerts: newAlerts.length > 0 ? [...s.identityAlerts, ...newAlerts] : s.identityAlerts,
      }));
    } catch {
      set((s) => ({
        loadingMessagesByConversation: {
          ...s.loadingMessagesByConversation,
          [conversationId]: false,
        },
      }));
    }
  },

  loadOlderMessages: async (conversationId) => {
    const current = get().messagesByConversation[conversationId] ?? [];
    if (current.length === 0 || get().loadingMessagesByConversation[conversationId]) return;
    if (get().hasMoreByConversation[conversationId] === false) return;

    const earliestSeq = current[0]?.record.sequenceNumber;
    if (!earliestSeq || earliestSeq <= 1) {
      set((s) => ({
        hasMoreByConversation: { ...s.hasMoreByConversation, [conversationId]: false },
      }));
      return;
    }

    set((s) => ({
      loadingMessagesByConversation: { ...s.loadingMessagesByConversation, [conversationId]: true },
    }));

    try {
      const res = await api.get<{ messages: EncryptedMessageRecord[] }>(
        `/messages/${conversationId}?beforeSeq=${earliestSeq}&limit=50`,
      );
      const myUserId = useAuthStore.getState().user?.id;
      const older: ChatMessageItem[] = [];
      for (const m of res.messages) {
        const dec = await decryptIncomingMessage(m, myUserId);
        older.push({ record: m, decrypted: dec.content, decryptError: dec.error });
      }
      await upsertCachedMessages(conversationId, older);

      const seenIds = new Set(current.map((c) => c.record.id));
      const dedupedOlder = older.filter((o) => !seenIds.has(o.record.id));

      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: [...dedupedOlder, ...(s.messagesByConversation[conversationId] ?? [])],
        },
        hasMoreByConversation: {
          ...s.hasMoreByConversation,
          [conversationId]: res.messages.length >= 50,
        },
        loadingMessagesByConversation: {
          ...s.loadingMessagesByConversation,
          [conversationId]: false,
        },
      }));
    } catch {
      set((s) => ({
        loadingMessagesByConversation: {
          ...s.loadingMessagesByConversation,
          [conversationId]: false,
        },
      }));
    }
  },

  sendMessage: async ({ conversationId, peerUserId, text, replyTo, attachments, mediaIds }) => {
    const user = useAuthStore.getState().user;
    if (!user) throw new Error('Not authenticated.');
    const myDeviceId = (await getStoredDeviceId()) ?? 'pending-device';
    const clientMessageId = randomUuid();
    const nowIso = new Date().toISOString();

    const content: DecryptedMessageContent = {
      text,
      ...(replyTo ? { replyTo } : {}),
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
      clientTimestamp: nowIso,
      nonce: randomUuid(),
    };

    const existingList = get().messagesByConversation[conversationId] ?? [];
    const nextSeq =
      existingList.length > 0
        ? existingList[existingList.length - 1].record.sequenceNumber + 1
        : 1;

    const optimisticRecord: EncryptedMessageRecord = {
      id: `local-${clientMessageId}`,
      conversationId,
      senderId: user.id,
      senderDeviceId: myDeviceId,
      sequenceNumber: nextSeq,
      clientMessageId,
      encryptionVersion: 'aevra-x3dh-dr-v1',
      messageType: mediaIds && mediaIds.length > 0 ? 'media' : 'text',
      envelope: null,
      messageMetadata: {
        replyToMessageId: replyTo?.messageId ?? null,
        clientTimestamp: nowIso,
        isDeletedForEveryone: false,
      },
      createdAt: nowIso,
      sentAt: nowIso,
      firstViewedAt: null,
      expiresAt: null,
      expiredAt: null,
      expirationStatus: 'none',
      mediaIds,
      deletedAt: null,
      deliveryStatus: 'sending',
      deliveredAt: null,
      readAt: null,
    };

    const optimisticItem: ChatMessageItem = { record: optimisticRecord, decrypted: content };

    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: [...(s.messagesByConversation[conversationId] ?? []), optimisticItem],
      },
      conversationPreviews: {
        ...s.conversationPreviews,
        [conversationId]: summarizePreview(content, optimisticRecord),
      },
    }));

    const transmitPayload = async () => {
      const { envelopes, identityAlerts } = await encryptMessageForConversation({
        myUserId: user.id,
        peerUserId,
        content,
      });

      if (identityAlerts.length > 0) {
        set((s) => ({ identityAlerts: [...s.identityAlerts, ...identityAlerts] }));
      }

      const payload = {
        conversationId,
        clientMessageId,
        envelopes,
        mediaIds: mediaIds ?? [],
        messageMetadata: {
          replyToMessageId: replyTo?.messageId ?? null,
          clientTimestamp: nowIso,
        },
      };

      const sock = getSocket();
      let serverMsg: EncryptedMessageRecord;
      if (sock?.connected) {
        try {
          const ack = await emitSocketWithAck<{ ok?: boolean; message?: EncryptedMessageRecord; error?: string }>(
            'message:send',
            payload,
            5000,
          );
          if (!ack || !ack.ok || !ack.message) {
            throw new Error(ack?.error || 'Socket send failed to acknowledge message delivery');
          }
          serverMsg = ack.message;
        } catch (sockErr) {
          console.warn('[ChatStore] Socket emit failed, attempting direct HTTP fallback:', sockErr);
          const res = await api.post<{ message: EncryptedMessageRecord }>('/messages', payload);
          serverMsg = res.message;
        }
      } else {
        const res = await api.post<{ message: EncryptedMessageRecord }>('/messages', payload);
        serverMsg = res.message;
      }

      await cacheDecryptedMessage(serverMsg.id, content);
      const savedItem: ChatMessageItem = { record: serverMsg, decrypted: content };
      await upsertCachedMessages(conversationId, [savedItem]);

      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: (s.messagesByConversation[conversationId] ?? []).map((item) =>
            item.record.clientMessageId === clientMessageId ? savedItem : item,
          ),
        },
        conversations: s.conversations
          .map((c) =>
            c.id === conversationId
              ? { ...c, lastMessage: serverMsg, updatedAt: serverMsg.sentAt }
              : c,
          )
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
      }));
    };

    try {
      await transmitPayload();
    } catch (sendErr) {
      console.warn('[ChatStore] Send message failed, enqueuing offline message:', sendErr);
      // Queue durably in encrypted SQLite for automatic flush when connectivity resumes
      await enqueueOfflineMessage({
        clientMessageId,
        conversationId,
        peerUserId,
        content,
        mediaIds,
        queuedAt: nowIso,
        attempts: 1,
      });
      const q = await loadOfflineQueue();
      set({ offlineQueueCount: q.length });
    }
  },

  flushOfflineQueue: async () => {
    const user = useAuthStore.getState().user;
    if (!user) return;
    const queue = await loadOfflineQueue();
    if (queue.length === 0) return;

    for (const queued of queue) {
      try {
        await get().retryOfflineMessage(queued.clientMessageId);
      } catch {
        // Stop flushing further items if still offline / unreachable
        break;
      }
    }

    const remaining = await loadOfflineQueue();
    set({ offlineQueueCount: remaining.length });
  },

  retryOfflineMessage: async (clientMessageId) => {
    const user = useAuthStore.getState().user;
    if (!user) throw new Error('Not authenticated.');

    const queue = await loadOfflineQueue();
    const queued = queue.find((item) => item.clientMessageId === clientMessageId);
    if (!queued) return;

    const { envelopes } = await encryptMessageForConversation({
      myUserId: user.id,
      peerUserId: queued.peerUserId,
      content: queued.content,
    });
    const payload = {
      conversationId: queued.conversationId,
      clientMessageId: queued.clientMessageId,
      envelopes,
      mediaIds: queued.mediaIds ?? [],
      messageMetadata: {
        replyToMessageId: queued.content.replyTo?.messageId ?? null,
        clientTimestamp: queued.queuedAt,
      },
    };
    let serverMsg: EncryptedMessageRecord;
    const sock = getSocket();
    if (sock?.connected) {
      try {
        const ack = await emitSocketWithAck<{ ok?: boolean; message?: EncryptedMessageRecord; error?: string }>(
          'message:send',
          payload,
          5000,
        );
        if (!ack || !ack.ok || !ack.message) {
          throw new Error(ack?.error || 'Socket retry failed to acknowledge message delivery');
        }
        serverMsg = ack.message;
      } catch {
        const res = await api.post<{ message: EncryptedMessageRecord }>('/messages', payload);
        serverMsg = res.message;
      }
    } else {
      const res = await api.post<{ message: EncryptedMessageRecord }>('/messages', payload);
      serverMsg = res.message;
    }
    await cacheDecryptedMessage(serverMsg.id, queued.content);
    await upsertCachedMessages(queued.conversationId, [
      { record: serverMsg, decrypted: queued.content },
    ]);
    await removeOfflineQueuedMessage(queued.clientMessageId);
    const remaining = await loadOfflineQueue();

    set((s) => ({
      offlineQueueCount: remaining.length,
      messagesByConversation: {
        ...s.messagesByConversation,
        [queued.conversationId]: (s.messagesByConversation[queued.conversationId] ?? []).map(
          (item) =>
            item.record.clientMessageId === queued.clientMessageId
              ? { record: serverMsg, decrypted: queued.content }
              : item,
        ),
      },
      conversations: s.conversations
        .map((c) =>
          c.id === queued.conversationId
            ? { ...c, lastMessage: serverMsg, updatedAt: serverMsg.sentAt }
            : c,
        )
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    }));
  },

  editMessage: async ({ conversationId, peerUserId, messageId, newText }) => {
    const user = useAuthStore.getState().user;
    if (!user) throw new Error('Not authenticated.');

    const items = get().messagesByConversation[conversationId] ?? [];
    const target = items.find((m) => m.record.id === messageId);
    if (!target) throw new Error('Message not found.');

    if (
      !canEditMessage({
        senderId: target.record.senderId,
        myUserId: user.id,
        sentAt: target.record.sentAt,
        deletedAt: target.record.deletedAt,
        expiredAt: target.record.expiredAt,
        isDeletedForEveryone: target.record.messageMetadata?.isDeletedForEveryone,
      })
    ) {
      throw new Error('Messages can only be edited within 5 minutes of sending.');
    }

    const nextContent: DecryptedMessageContent = {
      text: newText,
      replyTo: target.decrypted?.replyTo,
      attachments: target.decrypted?.attachments,
      clientTimestamp: target.decrypted?.clientTimestamp ?? target.record.sentAt,
      nonce: randomUuid(),
    };

    const { envelopes } = await encryptMessageForConversation({
      myUserId: user.id,
      peerUserId,
      content: nextContent,
    });

    const res = await api.post<{
      ok: boolean;
      messageId: string;
      conversationId: string;
      isEdited: boolean;
      editedAt: string;
      editCount: number;
    }>(`/messages/${messageId}/edit`, {
      envelopes,
      clientTimestamp: new Date().toISOString(),
    });

    await cacheDecryptedMessage(messageId, nextContent, res.editedAt);

    set((s) => {
      const updatedList = (s.messagesByConversation[conversationId] ?? []).map((item) => {
        if (item.record.id !== messageId) return item;
        const nextRecord: EncryptedMessageRecord = {
          ...item.record,
          isEdited: true,
          editedAt: res.editedAt,
          editCount: res.editCount,
          messageMetadata: {
            ...item.record.messageMetadata,
            isEdited: true,
            editedAt: res.editedAt,
            editCount: res.editCount,
          },
        };
        return { ...item, record: nextRecord, decrypted: nextContent };
      });
      const updatedItem = updatedList.find((x) => x.record.id === messageId);
      if (updatedItem) {
        void upsertCachedMessages(conversationId, [updatedItem]);
      }
      const isLatest =
        updatedList.length > 0 && updatedList[updatedList.length - 1]?.record.id === messageId;
      return {
        messagesByConversation: { ...s.messagesByConversation, [conversationId]: updatedList },
        ...(isLatest
          ? {
              conversationPreviews: {
                ...s.conversationPreviews,
                [conversationId]: summarizePreview(nextContent, updatedItem?.record ?? null),
              },
            }
          : {}),
      };
    });
  },

  deleteMessageForMe: async (conversationId, messageId) => {
    await api.delete(`/messages/${messageId}`);
    await deleteCachedDecryptedMessage(messageId);
    await deleteCachedMessagesByIds([messageId]);
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: (s.messagesByConversation[conversationId] ?? []).filter(
          (m) => m.record.id !== messageId,
        ),
      },
    }));
  },

  deleteMessageForEveryone: async (conversationId, messageId) => {
    await api.post(`/messages/${messageId}/delete-for-everyone`);
    await deleteCachedDecryptedMessage(messageId);
    const nowIso = new Date().toISOString();
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: (s.messagesByConversation[conversationId] ?? []).map((m) =>
          m.record.id === messageId
            ? {
                ...m,
                decrypted: null,
                record: {
                  ...m.record,
                  envelope: null,
                  deletedAt: nowIso,
                  messageMetadata: {
                    ...m.record.messageMetadata,
                    isDeletedForEveryone: true,
                  },
                },
              }
            : m,
        ),
      },
    }));
  },

  updateDisappearingSettings: async (conversationId, mode, customHours) => {
    const res = await api.patch<{
      settings: DisappearingSettings;
      systemEvent?: DisappearingSystemEvent;
    }>(`/conversations/${conversationId}/disappearing-settings`, {
      mode,
      ...(customHours !== undefined ? { customHours } : {}),
    });

    set((s) => ({
      conversations: s.conversations.map((c) =>
        c.id === conversationId ? { ...c, disappearingSettings: res.settings } : c,
      ),
      ...(res.systemEvent
        ? {
            systemEventsByConversation: {
              ...s.systemEventsByConversation,
              [conversationId]: [
                ...(s.systemEventsByConversation[conversationId] ?? []).filter(
                  (e) => e.id !== res.systemEvent!.id,
                ),
                res.systemEvent,
              ],
            },
          }
        : {}),
    }));

    return res.settings;
  },

  getDeletionPreview: async (conversationId) => {
    const query = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : '';
    return api.get<{ conversationCount: number; messageCount: number }>(
      `/conversations/deletion-preview${query}`,
    );
  },

  deleteConversation: async (conversationId, scope = 'me') => {
    await api.delete(`/conversations/${conversationId}?scope=${scope}`);
    await deleteCachedConversationData(conversationId);
    set((s) => ({
      conversations: s.conversations.map((c) =>
        c.id === conversationId ? { ...c, lastMessage: null, unreadCount: 0 } : c,
      ),
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: [],
      },
      systemEventsByConversation: {
        ...s.systemEventsByConversation,
        [conversationId]: [],
      },
      conversationPreviews: {
        ...s.conversationPreviews,
        [conversationId]: 'No messages yet',
      },
    }));
  },

  deleteConversationWithPeer: async (peerUserId, scope = 'me') => {
    const res = await api.delete<{ conversationId?: string }>(
      `/conversations/with/${peerUserId}?scope=${scope}`,
    );
    if (res.conversationId) {
      const convId = res.conversationId;
      await deleteCachedConversationData(convId);
      set((s) => ({
        conversations: s.conversations.map((c) =>
          c.id === convId ? { ...c, lastMessage: null, unreadCount: 0 } : c,
        ),
        messagesByConversation: {
          ...s.messagesByConversation,
          [convId]: [],
        },
        systemEventsByConversation: {
          ...s.systemEventsByConversation,
          [convId]: [],
        },
        conversationPreviews: {
          ...s.conversationPreviews,
          [convId]: 'No messages yet',
        },
      }));
    }
  },

  deleteAllConversations: async () => {
    const res = await api.post<{ count: number; deletedConversationIds: string[] }>(
      '/conversations/bulk-delete',
    );
    const clearedSet = new Set(res.deletedConversationIds);
    for (const id of res.deletedConversationIds) {
      await deleteCachedConversationData(id);
    }
    set((s) => {
      const nextMsgs = { ...s.messagesByConversation };
      const nextSys = { ...s.systemEventsByConversation };
      const nextPreviews = { ...s.conversationPreviews };
      for (const id of res.deletedConversationIds) {
        nextMsgs[id] = [];
        nextSys[id] = [];
        nextPreviews[id] = 'No messages yet';
      }
      return {
        conversations: s.conversations.map((c) =>
          clearedSet.has(c.id) ? { ...c, lastMessage: null, unreadCount: 0 } : c,
        ),
        conversationPreviews: nextPreviews,
        messagesByConversation: nextMsgs,
        systemEventsByConversation: nextSys,
      };
    });
    return res.count;
  },

  purgeExpiredLocally: () => {
    const nowMs = Date.now();
    const state = get();
    let changed = false;
    const nextByConv: Record<string, ChatMessageItem[]> = {};
    const expiredIds: string[] = [];

    for (const [convId, items] of Object.entries(state.messagesByConversation)) {
      const filtered = items.filter((item) => {
        const expIso = item.record.expiresAt;
        if (expIso && new Date(expIso).getTime() <= nowMs) {
          changed = true;
          expiredIds.push(item.record.id);
          return false;
        }
        return true;
      });
      nextByConv[convId] = filtered;
    }

    if (changed) {
      void purgeExpiredCachedMessages(expiredIds);
      void deleteCachedMessagesByIds(expiredIds);
      set({ messagesByConversation: nextByConv });
    }
  },

  resetStore: () => {
    setActiveConversationForPushSuppression(null);
    set({
      conversations: [],
      conversationPreviews: {},
      activeConversationId: null,
      messagesByConversation: {},
      systemEventsByConversation: {},
      hasMoreByConversation: {},
      loadingMessagesByConversation: {},
      typingByConversation: {},
      presenceByUser: {},
      offlineQueueCount: 0,
      identityAlerts: [],
    });
  },

  handleConversationCreated: (conv) => {
    set((s) => {
      const exists = s.conversations.some((c) => c.id === conv.id);
      if (exists) return s;
      return {
        conversations: [conv, ...s.conversations],
        conversationPreviews: {
          ...s.conversationPreviews,
          [conv.id]: 'No messages yet',
        },
      };
    });
  },

  handleMessageReceived: async (record) => {
    const myUserId = useAuthStore.getState().user?.id;
    const dec = await decryptIncomingMessage(record, myUserId);
    const item: ChatMessageItem = {
      record,
      decrypted: dec.content,
      decryptError: dec.error,
    };

    await upsertCachedMessages(record.conversationId, [item]);

    const isActive = get().activeConversationId === record.conversationId;
    const isFromPeer = Boolean(myUserId && record.senderId !== myUserId);
    const sock = getSocket();

    if (isFromPeer) {
      if (sock?.connected) {
        sock.emit('message:delivered', { messageId: record.id });
        if (isActive) {
          sock.emit('message:read', { messageId: record.id });
          if (record.expirationStatus === 'awaiting_view' && !record.firstViewedAt) {
            sock.emit('message:view', { messageId: record.id });
          }
        }
      } else {
        void api
          .post('/messages/receipt', {
            messageId: record.id,
            status: isActive ? 'read' : 'delivered',
          })
          .catch(() => undefined);
        if (isActive && record.expirationStatus === 'awaiting_view' && !record.firstViewedAt) {
          void api.post(`/messages/${record.id}/view`).catch(() => undefined);
        }
      }
    }

    set((s) => {
      const currentList = s.messagesByConversation[record.conversationId] ?? [];
      const existsIdx = currentList.findIndex(
        (m) => m.record.id === record.id || m.record.clientMessageId === record.clientMessageId,
      );
      const nextList =
        existsIdx >= 0
          ? currentList.map((m, idx) => (idx === existsIdx ? item : m))
          : [...currentList, item];

      const hasConv = s.conversations.some((c) => c.id === record.conversationId);
      const nextConvs = hasConv
        ? s.conversations
            .map((c) =>
              c.id === record.conversationId
                ? {
                    ...c,
                    lastMessage: record,
                    updatedAt: record.sentAt,
                    unreadCount: isFromPeer && !isActive ? c.unreadCount + 1 : isActive ? 0 : c.unreadCount,
                  }
                : c,
            )
            .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        : s.conversations;

      if (!hasConv) {
        void get().loadConversations();
      }

      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [record.conversationId]: nextList,
        },
        conversations: nextConvs,
        conversationPreviews: {
          ...s.conversationPreviews,
          [record.conversationId]: summarizePreview(dec.content, record),
        },
        ...(dec.identityChanged
          ? { identityAlerts: [...s.identityAlerts, dec.identityChanged] }
          : {}),
      };
    });
  },

  handleMessageDelivered: ({ messageId, conversationId, deliveredAt }) => {
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: (s.messagesByConversation[conversationId] ?? []).map((item) => {
          if (item.record.id !== messageId) return item;
          const status = item.record.deliveryStatus === 'read' ? 'read' : 'delivered';
          return {
            ...item,
            record: {
              ...item.record,
              deliveryStatus: status,
              deliveredAt: item.record.deliveredAt ?? deliveredAt ?? new Date().toISOString(),
            },
          };
        }),
      },
    }));
  },

  handleMessageRead: ({ messageId, conversationId, deliveredAt, seenAt, timestamp }) => {
    const readIso = seenAt || timestamp || new Date().toISOString();
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: (s.messagesByConversation[conversationId] ?? []).map((item) =>
          item.record.id === messageId
            ? {
                ...item,
                record: {
                  ...item.record,
                  deliveryStatus: 'read',
                  deliveredAt: item.record.deliveredAt ?? deliveredAt ?? readIso,
                  readAt: item.record.readAt ?? readIso,
                  seenAt: item.record.seenAt ?? readIso,
                },
              }
            : item,
        ),
      },
    }));
  },

  handleMessageEdited: async (payload) => {
    const myUserId = useAuthStore.getState().user?.id;
    const myDeviceId = await getStoredDeviceId();
    const list = get().messagesByConversation[payload.conversationId] ?? [];
    const existing = list.find((m) => m.record.id === payload.messageId);
    if (!existing) return;

    await deleteCachedDecryptedMessage(payload.messageId);
    const updatedRecord: EncryptedMessageRecord = {
      ...existing.record,
      envelope: myDeviceId ? (payload.envelopesByDevice[myDeviceId] ?? existing.record.envelope) : existing.record.envelope,
      isEdited: true,
      editedAt: payload.editedAt,
      editCount: payload.editCount,
      messageMetadata: {
        ...existing.record.messageMetadata,
        isEdited: true,
        editedAt: payload.editedAt,
        editCount: payload.editCount,
      },
    };

    let nextDecrypted = existing.decrypted;
    let nextErr = existing.decryptError;

    if (payload.senderId !== myUserId && updatedRecord.envelope) {
      const dec = await decryptIncomingMessage(updatedRecord, myUserId);
      nextDecrypted = dec.content;
      nextErr = dec.error;
    } else if (nextDecrypted) {
      await cacheDecryptedMessage(payload.messageId, nextDecrypted, payload.editedAt);
    }

    const updatedItem: ChatMessageItem = {
      record: updatedRecord,
      decrypted: nextDecrypted,
      decryptError: nextErr,
    };
    await upsertCachedMessages(payload.conversationId, [updatedItem]);

    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [payload.conversationId]: (s.messagesByConversation[payload.conversationId] ?? []).map((m) =>
          m.record.id === payload.messageId ? updatedItem : m,
        ),
      },
    }));
  },

  handleMessageDeleted: async ({ messageId, conversationId, deletedAt, scope }) => {
    await deleteCachedDecryptedMessage(messageId);
    if (scope === 'me') {
      await deleteCachedMessagesByIds([messageId]);
      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: (s.messagesByConversation[conversationId] ?? []).filter(
            (m) => m.record.id !== messageId,
          ),
        },
      }));
      return;
    }
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: (s.messagesByConversation[conversationId] ?? []).map((m) =>
          m.record.id === messageId
            ? {
                ...m,
                decrypted: null,
                record: {
                  ...m.record,
                  envelope: null,
                  deletedAt,
                  messageMetadata: {
                    ...m.record.messageMetadata,
                    isDeletedForEveryone: true,
                  },
                },
              }
            : m,
        ),
      },
    }));
  },

  handleMessageExpirationStarted: ({ messageId, conversationId, firstViewedAt, expiresAt }) => {
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: (s.messagesByConversation[conversationId] ?? []).map((m) =>
          m.record.id === messageId
            ? {
                ...m,
                record: {
                  ...m.record,
                  firstViewedAt,
                  expiresAt,
                  expirationStatus: 'scheduled',
                },
              }
            : m,
        ),
      },
    }));
  },

  handleMessageExpired: async ({ messageId, conversationId }) => {
    await deleteCachedDecryptedMessage(messageId);
    await deleteCachedMessagesByIds([messageId]);
    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: (s.messagesByConversation[conversationId] ?? []).filter(
          (m) => m.record.id !== messageId,
        ),
      },
    }));
  },

  handleSyncDeletions: async ({ expiredMessages }) => {
    const ids = expiredMessages.map((e) => e.messageId);
    if (ids.length === 0) return;
    await purgeExpiredCachedMessages(ids);
    await deleteCachedMessagesByIds(ids);
    const idSet = new Set(ids);
    set((s) => {
      const next: Record<string, ChatMessageItem[]> = {};
      for (const [convId, items] of Object.entries(s.messagesByConversation)) {
        next[convId] = items.filter((m) => !idSet.has(m.record.id));
      }
      return { messagesByConversation: next };
    });
  },

  handleDisappearingUpdated: ({ conversationId, settings, systemEvent }) => {
    set((s) => ({
      conversations: s.conversations.map((c) =>
        c.id === conversationId ? { ...c, disappearingSettings: settings } : c,
      ),
      ...(systemEvent
        ? {
            systemEventsByConversation: {
              ...s.systemEventsByConversation,
              [conversationId]: [
                ...(s.systemEventsByConversation[conversationId] ?? []).filter(
                  (e) => e.id !== systemEvent.id,
                ),
                systemEvent,
              ],
            },
          }
        : {}),
    }));
  },

  handleChatDeleted: async ({ conversationId }) => {
    await deleteCachedConversationData(conversationId);
    set((s) => ({
      conversations: s.conversations.map((c) =>
        c.id === conversationId ? { ...c, lastMessage: null, unreadCount: 0 } : c,
      ),
      messagesByConversation: {
        ...s.messagesByConversation,
        [conversationId]: [],
      },
      systemEventsByConversation: {
        ...s.systemEventsByConversation,
        [conversationId]: [],
      },
      conversationPreviews: {
        ...s.conversationPreviews,
        [conversationId]: 'No messages yet',
      },
    }));
  },

  handleChatBulkDeleted: async ({ conversationIds }) => {
    const setIds = new Set(conversationIds);
    for (const id of conversationIds) {
      await deleteCachedConversationData(id);
    }
    set((s) => {
      const nextMsgs = { ...s.messagesByConversation };
      const nextPreviews = { ...s.conversationPreviews };
      for (const id of conversationIds) {
        nextMsgs[id] = [];
        nextPreviews[id] = 'No messages yet';
      }
      return {
        conversations: s.conversations.map((c) =>
          setIds.has(c.id) ? { ...c, lastMessage: null, unreadCount: 0 } : c,
        ),
        messagesByConversation: nextMsgs,
        conversationPreviews: nextPreviews,
      };
    });
  },

  handleProfileUpdate: ({ userId, displayName, avatarUrl }) => {
    set((s) => ({
      conversations: s.conversations.map((c) =>
        c.peer.id === userId
          ? {
              ...c,
              peer: {
                ...c.peer,
                displayName: displayName ?? null,
                avatarUrl: avatarUrl ?? null,
              },
            }
          : c,
      ),
    }));
  },

  handleTyping: (conversationId, active) => {
    set((s) => ({
      typingByConversation: { ...s.typingByConversation, [conversationId]: active },
    }));
  },

  handleUserPresence: (userId, isOnline, lastSeenAt) => {
    set((s) => ({
      presenceByUser: {
        ...s.presenceByUser,
        [userId]: {
          isOnline,
          lastSeenAt: lastSeenAt ?? s.presenceByUser[userId]?.lastSeenAt ?? null,
        },
      },
    }));
  },
}));
