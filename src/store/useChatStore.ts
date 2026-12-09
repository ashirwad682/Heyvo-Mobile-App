/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type {
  ConversationSummary,
  DecryptedMessageContent,
  DeliveryStatus,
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
import { api, ApiError } from '../services/api';
import {
  deleteCachedConversationData,
  deleteCachedMessagesByIds,
  enqueueOfflineMessage,
  getOfflineQueuedMessage,
  loadCachedConversations,
  loadCachedMessages,
  loadOfflineQueue,
  loadOfflineQueueForConversation,
  removeOfflineQueuedMessage,
  saveCachedConversations,
  updateOfflineQueuedMessage,
  upsertCachedMessages,
  type OfflineQueuedMessage,
} from '../services/localCache';
import {
  loadHiddenChatsMap,
  markConversationsHidden,
  shouldHideConversationSummary,
  unhideConversations,
} from '../services/hiddenChatsStorage';
import { setActiveConversationForPushSuppression } from '../services/pushNotifications';
import { emitSocketWithAck, getSocket } from '../services/socket';
import { canEditMessage } from '../utils/time';
import { registerMobileSessionCleanup } from '../services/sessionCleanup';
import { useAuthStore } from './useAuthStore';
import { useNetworkStore } from './useNetworkStore';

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
  messagesErrorByConversation: Record<string, string | null>;
  typingByConversation: Record<string, boolean>;
  presenceByUser: Record<string, { isOnline: boolean; lastSeenAt: string | null }>;
  draftsByConversation: Record<string, string>;
  offlineQueueCount: number;
  filterTab: 'all' | 'unread';
  loadingConversations: boolean;
  refreshingConversations: boolean;
  conversationsError: string | null;
  identityAlerts: IdentityChangeAlert[];
  hiddenConversationAt: Record<string, number>;

  setFilterTab: (tab: 'all' | 'unread') => void;
  setDraft: (conversationId: string, text: string) => void;
  clearDraft: (conversationId: string) => void;
  forwardMessage: (params: {
    sourceMessage: ChatMessageItem;
    targetPeerUserId: string;
  }) => Promise<string>;
  setActiveConversation: (conversationId: string | null) => void;
  dismissIdentityAlerts: () => void;
  hydrateOfflineCache: () => Promise<void>;
  loadConversations: (options?: { manual?: boolean }) => Promise<void>;
  fetchConversationById: (conversationId: string) => Promise<ConversationSummary | null>;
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
  deleteConversationsFromList: (
    conversationIds: string[],
    scope?: 'me' | 'everyone',
  ) => Promise<{ deletedCount: number; failedIds: string[] }>;
  clearConversationsHistory: (
    conversationIds: string[],
    scope?: 'me' | 'everyone',
  ) => Promise<{ clearedCount: number; failedIds: string[] }>;
  flushOfflineQueue: () => Promise<void>;
  retryOfflineMessage: (clientMessageId: string) => Promise<void>;
  transmitMessagePayload: (queued: OfflineQueuedMessage) => Promise<EncryptedMessageRecord>;
  purgeExpiredLocally: () => void;
  resetStore: () => void;

  // Socket handlers
  handleConversationCreated: (conv: ConversationSummary) => void;
  handleConversationActivity: (conversationId: string, messageId?: string) => Promise<void>;
  handleMessageReceived: (record: EncryptedMessageRecord) => Promise<void>;
  handleMessageDelivered: (payload: {
    messageId: string;
    conversationId?: string;
    deliveredAt?: string;
  }) => void;
  handleMessageRead: (payload: {
    messageId: string;
    conversationId?: string;
    deliveredAt?: string;
    seenAt?: string | null;
    timestamp?: string;
  }) => void;
  handleMessageEdited: (payload: {
    messageId: string;
    conversationId: string;
    senderId: string;
    senderDeviceId?: string;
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
    expiredMessages?: Array<{ messageId: string; conversationId: string }>;
    deletedForMeMessages?: Array<{ messageId: string; conversationId: string; deletedAt?: string }>;
    deletedForEveryoneMessages?: Array<{ messageId: string; conversationId: string; deletedAt?: string }>;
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

let isFlushingOutbox = false;
const openConvRequestTokens = new Map<string, number>();

const pendingReceiptsByMsgId = new Map<
  string,
  { deliveryStatus: 'delivered' | 'read'; deliveredAt?: string; readAt?: string }
>();

const TYPING_STALE_EXPIRY_MS = 5500;
const typingExpiryTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTypingExpiryTimer(conversationId: string): void {
  const existing = typingExpiryTimers.get(conversationId);
  if (existing) {
    clearTimeout(existing);
    typingExpiryTimers.delete(conversationId);
  }
}

function clearAllTypingExpiryTimers(): void {
  for (const timer of typingExpiryTimers.values()) {
    clearTimeout(timer);
  }
  typingExpiryTimers.clear();
}

function isLocalOptimisticId(id: string | undefined): boolean {
  return Boolean(id && id.startsWith('local-'));
}

async function runConversationDeleteBatch(
  uniqueIds: string[],
  scope: 'me' | 'everyone',
  useBulkDelete: boolean,
): Promise<{ succeededIds: string[]; failedIds: string[] }> {
  const succeededIds: string[] = [];
  const failedIds: string[] = [];
  let firstError: unknown = null;

  if (useBulkDelete) {
    await api.post<{ count: number; deletedConversationIds: string[] }>(
      '/conversations/bulk-delete',
    );
    succeededIds.push(...uniqueIds);
  } else {
    const BATCH_SIZE = 4;
    for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
      const batch = uniqueIds.slice(i, i + BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map((id) => api.delete(`/conversations/${id}?scope=${scope}`)),
      );
      results.forEach((result, idx) => {
        const targetId = batch[idx]!;
        if (result.status === 'fulfilled') {
          succeededIds.push(targetId);
        } else {
          failedIds.push(targetId);
          if (!firstError) firstError = result.reason;
        }
      });
    }
  }

  if (succeededIds.length === 0) {
    throw firstError instanceof Error
      ? firstError
      : new Error('Unable to update selected conversations.');
  }

  return { succeededIds, failedIds };
}

function sortMessageItems(items: ChatMessageItem[]): ChatMessageItem[] {
  return [...items].sort((a, b) => {
    const aLocal = isLocalOptimisticId(a.record.id);
    const bLocal = isLocalOptimisticId(b.record.id);
    if (aLocal !== bLocal) return aLocal ? 1 : -1;
    if (!aLocal && a.record.sequenceNumber !== b.record.sequenceNumber) {
      return a.record.sequenceNumber - b.record.sequenceNumber;
    }
    const aTs = new Date(a.record.sentAt || a.record.createdAt).getTime();
    const bTs = new Date(b.record.sentAt || b.record.createdAt).getTime();
    return aTs - bTs;
  });
}

function statusRank(status: string | undefined): number {
  if (status === 'read' || status === 'seen') return 3;
  if (status === 'delivered') return 2;
  if (status === 'sent') return 1;
  return 0;
}

async function mapInParallelBatches<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  batchSize = 10,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const out = await Promise.all(chunk.map(fn));
    results.push(...out);
  }
  return results;
}

let inFlightLoadConversations: Promise<void> | null = null;

export const useChatStore = create<ChatStoreState>((set, get) => ({
  conversations: [],
  conversationPreviews: {},
  activeConversationId: null,
  messagesByConversation: {},
  systemEventsByConversation: {},
  hasMoreByConversation: {},
  loadingMessagesByConversation: {},
  messagesErrorByConversation: {},
  typingByConversation: {},
  presenceByUser: {},
  draftsByConversation: {},
  offlineQueueCount: 0,
  filterTab: 'all',
  loadingConversations: false,
  refreshingConversations: false,
  conversationsError: null,
  identityAlerts: [],
  hiddenConversationAt: {},

  setFilterTab: (tab) => set({ filterTab: tab }),

  setDraft: (conversationId, text) =>
    set((s) => {
      if (!conversationId) return s;
      if (!text) {
        if (!(conversationId in s.draftsByConversation)) return s;
        const next = { ...s.draftsByConversation };
        delete next[conversationId];
        return { draftsByConversation: next };
      }
      return {
        draftsByConversation: {
          ...s.draftsByConversation,
          [conversationId]: text,
        },
      };
    }),

  clearDraft: (conversationId) =>
    set((s) => {
      if (!conversationId || !(conversationId in s.draftsByConversation)) return s;
      const next = { ...s.draftsByConversation };
      delete next[conversationId];
      return { draftsByConversation: next };
    }),

  forwardMessage: async ({ sourceMessage, targetPeerUserId }) => {
    if (
      sourceMessage.record.deletedAt ||
      sourceMessage.record.messageMetadata?.isDeletedForEveryone ||
      sourceMessage.record.expirationStatus === 'expired'
    ) {
      throw new Error('Expired or deleted messages cannot be forwarded.');
    }
    const text = sourceMessage.decrypted?.text?.trim() ?? '';
    if (!text) {
      throw new Error('Only text messages can be forwarded securely.');
    }
    const targetConv = await get().openOrCreateConversation(targetPeerUserId);
    await get().sendMessage({
      conversationId: targetConv.id,
      peerUserId: targetPeerUserId,
      text,
    });
    return targetConv.id;
  },

  setActiveConversation: (conversationId) => {
    const prevConvId = get().activeConversationId;
    const sock = getSocket();
    if (sock?.connected) {
      if (prevConvId && prevConvId !== conversationId) {
        sock.emit('conversation:leave', { conversationId: prevConvId });
      }
      if (conversationId && conversationId !== prevConvId) {
        sock.emit('conversation:join', { conversationId });
      }
    }
    set({ activeConversationId: conversationId });
    setActiveConversationForPushSuppression(conversationId);
  },

  dismissIdentityAlerts: () => set({ identityAlerts: [] }),

  hydrateOfflineCache: async () => {
    const myUserId = useAuthStore.getState().user?.id;
    const [cachedConvs, queue, hiddenMap] = await Promise.all([
      loadCachedConversations(),
      loadOfflineQueue(),
      loadHiddenChatsMap(myUserId),
    ]);
    const visibleConvs = cachedConvs.filter(
      (c) => !shouldHideConversationSummary(c, hiddenMap[c.id]),
    );
    const previewEntries = await mapInParallelBatches(visibleConvs, async (c) => {
      if (!c.lastMessage) return [c.id, 'No messages yet'] as const;
      const res = await decryptIncomingMessage(c.lastMessage, myUserId);
      return [c.id, summarizePreview(res.content, c.lastMessage)] as const;
    });
    const previews = Object.fromEntries(previewEntries);
    set({
      conversations: visibleConvs,
      conversationPreviews: previews,
      offlineQueueCount: queue.length,
      hiddenConversationAt: hiddenMap,
    });
  },

  loadConversations: async (options) => {
    const isManual = Boolean(options?.manual);
    if (!isManual && inFlightLoadConversations) {
      return inFlightLoadConversations;
    }

    const run = async () => {
      if (get().conversations.length === 0) {
        await get().hydrateOfflineCache();
      }
      const hadVisible = get().conversations.length > 0;
      set({
        loadingConversations: !hadVisible,
        refreshingConversations: isManual,
        conversationsError: null,
      });
      try {
        const res = await api.get<{ conversations: ConversationSummary[] }>('/conversations');
        if (!useAuthStore.getState().isAuthenticated) return;
        const myUserId = useAuthStore.getState().user?.id;
        const initialHiddenMap = await loadHiddenChatsMap(myUserId);
        const idsToUnhide: string[] = [];
        for (const c of res.conversations) {
          if (c.id in initialHiddenMap && !shouldHideConversationSummary(c, initialHiddenMap[c.id])) {
            idsToUnhide.push(c.id);
          }
        }
        const nextHiddenMap =
          idsToUnhide.length > 0
            ? await unhideConversations(myUserId, idsToUnhide)
            : initialHiddenMap;
        const visibleConversations = res.conversations.filter(
          (c) => !shouldHideConversationSummary(c, nextHiddenMap[c.id]),
        );

        const prevByConvId = new Map(get().conversations.map((c) => [c.id, c]));
        const prevPreviews = get().conversationPreviews;
        const presenceUpdates: Record<string, { isOnline: boolean; lastSeenAt: string | null }> = {
          ...get().presenceByUser,
        };
        const alerts: IdentityChangeAlert[] = [];

        const previewEntries = await mapInParallelBatches(visibleConversations, async (c) => {
          presenceUpdates[c.peer.id] = {
            isOnline: Boolean(c.peer.isOnline),
            lastSeenAt: c.peer.lastSeenAt ?? null,
          };
          if (!c.lastMessage) {
            return [c.id, 'No messages yet'] as const;
          }
          const prevConv = prevByConvId.get(c.id);
          const existingPreview = prevPreviews[c.id];
          if (
            prevConv?.lastMessage?.id === c.lastMessage.id &&
            !c.lastMessage.editedAt &&
            existingPreview &&
            existingPreview !== 'No messages yet'
          ) {
            return [c.id, existingPreview] as const;
          }
          const dec = await decryptIncomingMessage(c.lastMessage, myUserId);
          if (dec.identityChanged) alerts.push(dec.identityChanged);
          return [c.id, summarizePreview(dec.content, c.lastMessage)] as const;
        });

        const previews = Object.fromEntries(previewEntries);
        set((s) => ({
          conversations: visibleConversations,
          conversationPreviews: { ...s.conversationPreviews, ...previews },
          presenceByUser: presenceUpdates,
          hiddenConversationAt: nextHiddenMap,
          loadingConversations: false,
          refreshingConversations: false,
          conversationsError: null,
          identityAlerts: alerts.length > 0 ? [...s.identityAlerts, ...alerts] : s.identityAlerts,
        }));
        void saveCachedConversations(visibleConversations).catch(() => undefined);
      } catch (err) {
        set({
          loadingConversations: false,
          refreshingConversations: false,
          conversationsError:
            err instanceof Error ? err.message : 'Unable to load conversations. Check your connection.',
        });
      } finally {
        set((s) =>
          s.loadingConversations || s.refreshingConversations
            ? { loadingConversations: false, refreshingConversations: false }
            : s,
        );
      }
    };

    const promise = run().finally(() => {
      if (inFlightLoadConversations === promise) {
        inFlightLoadConversations = null;
      }
    });
    if (!isManual) {
      inFlightLoadConversations = promise;
    }
    return promise;
  },

  openOrCreateConversation: async (peerUserId) => {
    const res = await api.post<{ conversation: ConversationSummary }>('/conversations', {
      participantUserId: peerUserId,
    });
    const conv = res.conversation;
    const myUserId = useAuthStore.getState().user?.id;
    const nextHiddenMap = await unhideConversations(myUserId, [conv.id]);
    let preview: string | undefined;
    if (conv.lastMessage) {
      const dec = await decryptIncomingMessage(conv.lastMessage, myUserId);
      preview = summarizePreview(dec.content, conv.lastMessage);
    }
    set((s) => {
      const exists = s.conversations.some((c) => c.id === conv.id);
      return {
        conversations: exists
          ? s.conversations.map((c) => (c.id === conv.id ? conv : c))
          : [conv, ...s.conversations],
        hiddenConversationAt: nextHiddenMap,
        ...(preview
          ? {
              conversationPreviews: {
                ...s.conversationPreviews,
                [conv.id]: preview,
              },
            }
          : {}),
      };
    });
    return conv;
  },

  fetchConversationById: async (conversationId) => {
    try {
      const res = await api.get<{ conversation: ConversationSummary }>(
        `/conversations/${conversationId}`,
      );
      const conv = res.conversation;
      const myUserId = useAuthStore.getState().user?.id;
      const currentHiddenAt = get().hiddenConversationAt[conv.id];
      const shouldKeepHidden = shouldHideConversationSummary(conv, currentHiddenAt);
      let nextHiddenMap = get().hiddenConversationAt;
      if (conv.id in nextHiddenMap && !shouldKeepHidden) {
        nextHiddenMap = await unhideConversations(myUserId, [conv.id]);
      }
      let preview = 'No messages yet';
      let alert: IdentityChangeAlert | null = null;
      if (conv.lastMessage) {
        const dec = await decryptIncomingMessage(conv.lastMessage, myUserId);
        if (dec.identityChanged) alert = dec.identityChanged;
        preview = summarizePreview(dec.content, conv.lastMessage);
      }

      set((s) => {
        const exists = s.conversations.some((c) => c.id === conv.id);
        const nextConvs =
          shouldKeepHidden && !exists
            ? s.conversations
            : (
                exists
                  ? s.conversations.map((c) => (c.id === conv.id ? conv : c))
                  : [conv, ...s.conversations]
              ).sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        return {
          conversations: nextConvs,
          hiddenConversationAt: nextHiddenMap,
          conversationPreviews: {
            ...s.conversationPreviews,
            [conv.id]: preview,
          },
          presenceByUser: {
            ...s.presenceByUser,
            [conv.peer.id]: {
              isOnline: Boolean(conv.peer.isOnline),
              lastSeenAt: conv.peer.lastSeenAt ?? null,
            },
          },
          ...(alert ? { identityAlerts: [...s.identityAlerts, alert] } : {}),
        };
      });
      return conv;
    } catch {
      return null;
    }
  },

  openConversationMessages: async (conversationId) => {
    const requestToken = (openConvRequestTokens.get(conversationId) ?? 0) + 1;
    openConvRequestTokens.set(conversationId, requestToken);

    get().setActiveConversation(conversationId);
    const cached = await loadCachedMessages(conversationId, 80);
    const queuedItems = await loadOfflineQueueForConversation(conversationId);
    if (openConvRequestTokens.get(conversationId) !== requestToken) return;
    const myUserId = useAuthStore.getState().user?.id ?? '';
    const myDeviceId = (await getStoredDeviceId()) ?? 'local-device';

    // Build items for offline queued messages so they appear immediately even if app restarted while offline
    const pendingItems: ChatMessageItem[] = queuedItems.map((q) => ({
      record: {
        id: `local-${q.clientMessageId}`,
        conversationId: q.conversationId,
        senderId: myUserId,
        senderDeviceId: myDeviceId,
        sequenceNumber: Number.MAX_SAFE_INTEGER - 100000 + new Date(q.queuedAt).getTime() % 100000,
        clientMessageId: q.clientMessageId,
        encryptionVersion: 'aevra-x3dh-dr-v1',
        messageType: q.mediaIds && q.mediaIds.length > 0 ? 'media' : 'text',
        envelope: null,
        messageMetadata: {
          replyToMessageId: q.content.replyTo?.messageId ?? null,
          clientTimestamp: q.queuedAt,
          isDeletedForEveryone: false,
        },
        createdAt: q.queuedAt,
        sentAt: q.queuedAt,
        firstViewedAt: null,
        expiresAt: null,
        expiredAt: null,
        expirationStatus: 'none',
        mediaIds: q.mediaIds,
        deletedAt: null,
        deliveryStatus: q.status as DeliveryStatus,
        deliveredAt: null,
        readAt: null,
      },
      decrypted: q.content,
    }));

    const initialMerged = sortMessageItems([
      ...cached,
      ...pendingItems.filter(
        (p) =>
          !cached.some(
            (m) =>
              Boolean(p.record.clientMessageId) &&
              m.record.clientMessageId === p.record.clientMessageId,
          ),
      ),
    ]);

    if (initialMerged.length > 0 && !(get().messagesByConversation[conversationId]?.length)) {
      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: initialMerged,
        },
      }));
    }

    const hasExistingBeforeSync =
      (get().messagesByConversation[conversationId]?.length ?? 0) > 0 || initialMerged.length > 0;

    set((s) => ({
      loadingMessagesByConversation: {
        ...s.loadingMessagesByConversation,
        [conversationId]: !hasExistingBeforeSync,
      },
      messagesErrorByConversation: { ...s.messagesErrorByConversation, [conversationId]: null },
    }));

    try {
      const res = await api.get<{
        messages: EncryptedMessageRecord[];
        systemEvents?: DisappearingSystemEvent[];
        expiredMessageIds?: string[];
        deletedForMeIds?: string[];
        deletedForEveryoneIds?: string[];
      }>(`/messages/${conversationId}?limit=50`);
      if (!useAuthStore.getState().isAuthenticated) return;
      if (openConvRequestTokens.get(conversationId) !== requestToken) return;

      const purgeIds = [
        ...(res.expiredMessageIds ?? []),
        ...(res.deletedForMeIds ?? []),
      ];
      if (purgeIds.length > 0) {
        await purgeExpiredCachedMessages(purgeIds);
        await deleteCachedMessagesByIds(purgeIds);
      }
      if (res.deletedForEveryoneIds && res.deletedForEveryoneIds.length > 0) {
        await purgeExpiredCachedMessages(res.deletedForEveryoneIds);
      }
      const expiredSet = new Set(res.expiredMessageIds ?? []);
      const deletedForMeSet = new Set(res.deletedForMeIds ?? []);
      const deletedForEveryoneSet = new Set(res.deletedForEveryoneIds ?? []);

      const existing = get().messagesByConversation[conversationId] ?? [];
      const existingMap = new Map<string, ChatMessageItem>();
      for (const ex of existing) {
        if (ex.record.id) existingMap.set(ex.record.id, ex);
        if (ex.record.clientMessageId) existingMap.set(ex.record.clientMessageId, ex);
      }

      const visibleServerMsgs = res.messages.filter(
        (msg) => !expiredSet.has(msg.id) && !deletedForMeSet.has(msg.id),
      );
      const newAlerts: IdentityChangeAlert[] = [];
      const items = await mapInParallelBatches(visibleServerMsgs, async (msg): Promise<ChatMessageItem> => {
        const earlyReceipt = pendingReceiptsByMsgId.get(msg.id);
        let finalMsg = msg;
        if (earlyReceipt && statusRank(earlyReceipt.deliveryStatus) > statusRank(msg.deliveryStatus)) {
          finalMsg = {
            ...msg,
            deliveryStatus: earlyReceipt.deliveryStatus,
            deliveredAt: msg.deliveredAt ?? earlyReceipt.deliveredAt ?? null,
            readAt: msg.readAt ?? earlyReceipt.readAt ?? null,
          };
        }

        const cachedItem =
          existingMap.get(finalMsg.id) ||
          (finalMsg.clientMessageId ? existingMap.get(finalMsg.clientMessageId) : undefined);
        if (cachedItem?.decrypted && !finalMsg.editedAt) {
          return {
            record: finalMsg,
            decrypted: cachedItem.decrypted,
            decryptError: undefined,
          };
        }

        const dec = await decryptIncomingMessage(finalMsg, myUserId);
        if (dec.identityChanged) newAlerts.push(dec.identityChanged);
        return {
          record: finalMsg,
          decrypted: dec.content ?? cachedItem?.decrypted ?? null,
          decryptError: dec.content ? undefined : (cachedItem?.decrypted ? undefined : dec.error),
        };
      });

      // Preserve older already-loaded server messages if there is no sequence gap
      const minFetchedSeq = items.length > 0 ? Math.min(...items.map((i) => i.record.sequenceNumber)) : 0;
      const existingServerMsgs = existing
        .filter(
          (m) =>
            !isLocalOptimisticId(m.record.id) &&
            !expiredSet.has(m.record.id) &&
            !deletedForMeSet.has(m.record.id) &&
            m.record.expirationStatus !== 'expired',
        )
        .map((m) =>
          deletedForEveryoneSet.has(m.record.id)
            ? {
                ...m,
                decrypted: null,
                record: {
                  ...m.record,
                  envelope: null,
                  deletedAt: m.record.deletedAt ?? new Date().toISOString(),
                  messageMetadata: {
                    ...m.record.messageMetadata,
                    isDeletedForEveryone: true,
                  },
                },
              }
            : m,
        );
      const maxExistingServerSeq =
        existingServerMsgs.length > 0
          ? Math.max(...existingServerMsgs.map((m) => m.record.sequenceNumber))
          : 0;
      const olderPreserved =
        items.length > 0 && maxExistingServerSeq >= minFetchedSeq - 1
          ? existingServerMsgs.filter(
              (m) =>
                m.record.sequenceNumber < minFetchedSeq &&
                !items.some((srv) => srv.record.id === m.record.id),
            )
          : [];

      // Preserve any locally queued unsent items not yet confirmed by server
      const unsent = existing.filter(
        (item) =>
          isLocalOptimisticId(item.record.id) &&
          ((item.record.deliveryStatus as string) === 'pending' ||
            (item.record.deliveryStatus as string) === 'sending' ||
            (item.record.deliveryStatus as string) === 'failed') &&
          !items.some(
            (srv) =>
              Boolean(item.record.clientMessageId) &&
              srv.record.clientMessageId === item.record.clientMessageId,
          ),
      );
      // Include pendingItems from SQLite outbox that weren't in memory yet
      for (const p of pendingItems) {
        if (
          !items.some(
            (srv) =>
              Boolean(p.record.clientMessageId) &&
              srv.record.clientMessageId === p.record.clientMessageId,
          ) &&
          !unsent.some(
            (u) =>
              Boolean(p.record.clientMessageId) &&
              u.record.clientMessageId === p.record.clientMessageId,
          )
        ) {
          unsent.push(p);
        }
      }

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
      const markedReadIds = new Set<string>();
      for (const unread of unreadIncoming) {
        markedReadIds.add(unread.record.id);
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

      const nowIso = new Date().toISOString();
      const updatedItems = items.map((m) =>
        markedReadIds.has(m.record.id)
          ? {
              ...m,
              record: {
                ...m.record,
                deliveryStatus: 'read' as DeliveryStatus,
                readAt: m.record.readAt ?? nowIso,
              },
            }
          : m,
      );

      if (openConvRequestTokens.get(conversationId) !== requestToken) return;
      const merged = sortMessageItems([...olderPreserved, ...updatedItems, ...unsent]);
      void upsertCachedMessages(conversationId, updatedItems).catch(() => undefined);

      const minLoadedSeq =
        merged.length > 0
          ? merged
              .filter((m) => !isLocalOptimisticId(m.record.id) && m.record.sequenceNumber > 0)
              .reduce((min, m) => Math.min(min, m.record.sequenceNumber), Number.MAX_SAFE_INTEGER)
          : 0;
      const canHaveMore =
        minLoadedSeq > 1 &&
        (olderPreserved.length > 0
          ? (get().hasMoreByConversation[conversationId] ?? true)
          : res.messages.length >= 50);

      const lastServerItem = updatedItems[updatedItems.length - 1] ?? null;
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
          [conversationId]: canHaveMore,
        },
        loadingMessagesByConversation: {
          ...s.loadingMessagesByConversation,
          [conversationId]: false,
        },
        messagesErrorByConversation: {
          ...s.messagesErrorByConversation,
          [conversationId]: null,
        },
        conversations: s.conversations.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                unreadCount: 0,
                ...(lastServerItem ? { lastMessage: lastServerItem.record } : {}),
              }
            : c,
        ),
        conversationPreviews: lastItem
          ? {
              ...s.conversationPreviews,
              [conversationId]: summarizePreview(lastItem.decrypted, lastItem.record),
            }
          : s.conversationPreviews,
        identityAlerts: newAlerts.length > 0 ? [...s.identityAlerts, ...newAlerts] : s.identityAlerts,
      }));
    } catch (err) {
      if (openConvRequestTokens.get(conversationId) !== requestToken) return;
      const current = get().messagesByConversation[conversationId] ?? [];
      if (current.length === 0 && initialMerged.length > 0) {
        set((s) => ({
          messagesByConversation: {
            ...s.messagesByConversation,
            [conversationId]: initialMerged,
          },
        }));
      }
      set((s) => ({
        loadingMessagesByConversation: {
          ...s.loadingMessagesByConversation,
          [conversationId]: false,
        },
        messagesErrorByConversation: {
          ...s.messagesErrorByConversation,
          [conversationId]:
            err instanceof Error ? err.message : 'Unable to load conversation messages.',
        },
      }));
    } finally {
      if (
        openConvRequestTokens.get(conversationId) === requestToken ||
        !useAuthStore.getState().isAuthenticated
      ) {
        set((s) =>
          s.loadingMessagesByConversation[conversationId]
            ? {
                loadingMessagesByConversation: {
                  ...s.loadingMessagesByConversation,
                  [conversationId]: false,
                },
              }
            : s,
        );
      }
    }
  },

  loadOlderMessages: async (conversationId) => {
    const current = get().messagesByConversation[conversationId] ?? [];
    if (current.length === 0 || get().loadingMessagesByConversation[conversationId]) return;
    if (get().hasMoreByConversation[conversationId] === false) return;

    let earliestSeq = 0;
    for (const m of current) {
      if (!isLocalOptimisticId(m.record.id) && m.record.sequenceNumber > 0) {
        earliestSeq =
          earliestSeq === 0 ? m.record.sequenceNumber : Math.min(earliestSeq, m.record.sequenceNumber);
      }
    }
    if (!earliestSeq || earliestSeq <= 1) {
      set((s) => ({
        hasMoreByConversation: { ...s.hasMoreByConversation, [conversationId]: false },
      }));
      return;
    }

    set((s) => ({
      loadingMessagesByConversation: { ...s.loadingMessagesByConversation, [conversationId]: true },
      messagesErrorByConversation: { ...s.messagesErrorByConversation, [conversationId]: null },
    }));

    try {
      const res = await api.get<{
        messages: EncryptedMessageRecord[];
        expiredMessageIds?: string[];
        deletedForMeIds?: string[];
      }>(
        `/messages/${conversationId}?beforeSeq=${earliestSeq}&limit=50`,
      );
      const skipIds = [...(res.expiredMessageIds ?? []), ...(res.deletedForMeIds ?? [])];
      if (skipIds.length > 0) {
        await purgeExpiredCachedMessages(skipIds);
        await deleteCachedMessagesByIds(skipIds);
      }
      const skipSet = new Set(skipIds);
      const myUserId = useAuthStore.getState().user?.id;
      const currentMap = new Map<string, ChatMessageItem>();
      for (const cur of current) {
        if (cur.record.id) currentMap.set(cur.record.id, cur);
      }
      const visibleOlder = res.messages.filter((m) => !skipSet.has(m.id));
      const older = await mapInParallelBatches(visibleOlder, async (m): Promise<ChatMessageItem> => {
        const existing = currentMap.get(m.id);
        if (existing?.decrypted && !m.editedAt) {
          return { record: m, decrypted: existing.decrypted, decryptError: undefined };
        }
        const dec = await decryptIncomingMessage(m, myUserId);
        return {
          record: m,
          decrypted: dec.content ?? existing?.decrypted ?? null,
          decryptError: dec.content ? undefined : (existing?.decrypted ? undefined : dec.error),
        };
      });
      void upsertCachedMessages(conversationId, older).catch(() => undefined);

      const seenIds = new Set(current.map((c) => c.record.id));
      const dedupedOlder = older.filter((o) => !seenIds.has(o.record.id));
      const minFetchedOlderSeq =
        res.messages.length > 0
          ? Math.min(...res.messages.map((m) => m.sequenceNumber))
          : earliestSeq;

      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: sortMessageItems([
            ...dedupedOlder,
            ...(s.messagesByConversation[conversationId] ?? []).filter(
              (m) => !skipSet.has(m.record.id),
            ),
          ]),
        },
        hasMoreByConversation: {
          ...s.hasMoreByConversation,
          [conversationId]: res.messages.length >= 50 && minFetchedOlderSeq > 1,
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

  transmitMessagePayload: async (queued: OfflineQueuedMessage): Promise<EncryptedMessageRecord> => {
    const user = useAuthStore.getState().user;
    if (!user) throw new Error('Not authenticated.');

    const { envelopes, identityAlerts } = await encryptMessageForConversation({
      myUserId: user.id,
      peerUserId: queued.peerUserId,
      content: queued.content,
    });

    if (identityAlerts.length > 0) {
      set((s) => ({ identityAlerts: [...s.identityAlerts, ...identityAlerts] }));
    }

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
    const trySend = async (currentPayload: typeof payload): Promise<EncryptedMessageRecord> => {
      if (sock?.connected) {
        try {
          const ack = await emitSocketWithAck<{ ok?: boolean; message?: EncryptedMessageRecord; error?: string }>(
            'message:send',
            currentPayload,
            6000,
          );
          if (ack?.ok && ack.message) {
            return ack.message;
          }
        } catch {
          // Socket failed or timed out, fall back to REST
        }
      }
      const res = await api.post<{ message: EncryptedMessageRecord }>('/messages', currentPayload);
      return res.message;
    };

    try {
      serverMsg = await trySend(payload);
    } catch (err: unknown) {
      const staleErr =
        (err instanceof ApiError &&
          (err.code === 'DEVICE_KEYS_STALE' || err.code === 'DEVICE_NOT_ACTIVE')) ||
        (err instanceof Error && err.message.includes('keys have changed'));
      if (staleErr) {
        // Re-encrypt once if recipient active devices changed
        const fresh = await encryptMessageForConversation({
          myUserId: user.id,
          peerUserId: queued.peerUserId,
          content: queued.content,
        });
        payload.envelopes = fresh.envelopes;
        serverMsg = await trySend(payload);
      } else {
        throw err;
      }
    }

    const earlyReceipt = pendingReceiptsByMsgId.get(serverMsg.id);
    if (earlyReceipt) {
      pendingReceiptsByMsgId.delete(serverMsg.id);
      if (statusRank(earlyReceipt.deliveryStatus) > statusRank(serverMsg.deliveryStatus)) {
        serverMsg = {
          ...serverMsg,
          deliveryStatus: earlyReceipt.deliveryStatus,
          deliveredAt: serverMsg.deliveredAt ?? earlyReceipt.deliveredAt ?? null,
          readAt: serverMsg.readAt ?? earlyReceipt.readAt ?? null,
        };
      }
    }

    await cacheDecryptedMessage(serverMsg.id, queued.content);
    const savedItem: ChatMessageItem = { record: serverMsg, decrypted: queued.content };
    await upsertCachedMessages(queued.conversationId, [savedItem]);
    await deleteCachedMessagesByIds([`local-${queued.clientMessageId}`]);
    await removeOfflineQueuedMessage(queued.clientMessageId);
    const remaining = await loadOfflineQueue();

    set((s) => {
      const currentList = s.messagesByConversation[queued.conversationId] ?? [];
      const hasMatch = currentList.some(
        (item) => item.record.clientMessageId === queued.clientMessageId || item.record.id === serverMsg.id,
      );
      const nextList = sortMessageItems(
        hasMatch
          ? currentList.map((item) =>
              item.record.clientMessageId === queued.clientMessageId || item.record.id === serverMsg.id
                ? savedItem
                : item,
            )
          : [...currentList, savedItem],
      );
      return {
        offlineQueueCount: remaining.length,
        messagesByConversation: {
          ...s.messagesByConversation,
          [queued.conversationId]: nextList,
        },
        conversations: s.conversations
          .map((c) =>
            c.id === queued.conversationId
              ? { ...c, lastMessage: serverMsg, updatedAt: serverMsg.sentAt }
              : c,
          )
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
        conversationPreviews: {
          ...s.conversationPreviews,
          [queued.conversationId]: summarizePreview(queued.content, serverMsg),
        },
      };
    });

    return serverMsg;
  },

  sendMessage: async ({ conversationId, peerUserId, text, replyTo, attachments, mediaIds }) => {
    const user = useAuthStore.getState().user;
    if (!user) throw new Error('Not authenticated.');
    const myDeviceId = (await getStoredDeviceId()) ?? 'pending-device';
    const clientMessageId = randomUuid();
    const nowIso = new Date().toISOString();
    const isOnline = useNetworkStore.getState().isConnected;
    const initialDeliveryStatus = isOnline ? 'sending' : 'pending';

    const content: DecryptedMessageContent = {
      text,
      ...(replyTo ? { replyTo } : {}),
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
      clientTimestamp: nowIso,
      nonce: randomUuid(),
    };

    const existingList = get().messagesByConversation[conversationId] ?? [];
    const maxServerSeq = existingList
      .filter((m) => !isLocalOptimisticId(m.record.id))
      .reduce((max, m) => Math.max(max, m.record.sequenceNumber), 0);
    const nextSeq = Math.max(maxServerSeq + 1000, Number.MAX_SAFE_INTEGER - 100000 + (Date.now() % 100000));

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
      deliveryStatus: (initialDeliveryStatus as any) as DeliveryStatus,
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

    // Save durably into persistent encrypted SQLite outbox immediately
    const queuedItem: OfflineQueuedMessage = {
      clientMessageId,
      conversationId,
      peerUserId,
      content,
      mediaIds,
      queuedAt: nowIso,
      attempts: 0,
      status: initialDeliveryStatus,
    };
    await enqueueOfflineMessage(queuedItem);
    await upsertCachedMessages(conversationId, [optimisticItem]);
    const q = await loadOfflineQueue();
    set({ offlineQueueCount: q.length });

    // If offline, preserve message in queue with 'pending' status; automatic sync will send it once network resumes
    if (!isOnline) {
      return;
    }

    try {
      await get().transmitMessagePayload(queuedItem);
    } catch (sendErr) {
      console.warn('[ChatStore] Immediate transmit failed, keeping in offline outbox:', sendErr);
      await updateOfflineQueuedMessage(clientMessageId, {
        status: 'pending',
        attempts: 1,
        lastAttemptAt: new Date().toISOString(),
      });
      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: (s.messagesByConversation[conversationId] ?? []).map((m) =>
            m.record.clientMessageId === clientMessageId
              ? { ...m, record: { ...m.record, deliveryStatus: 'pending' as any as DeliveryStatus } }
              : m,
          ),
        },
      }));
    }
  },

  flushOfflineQueue: async () => {
    const user = useAuthStore.getState().user;
    if (!user) return;
    if (isFlushingOutbox) return;
    isFlushingOutbox = true;

    try {
      const queue = await loadOfflineQueue();
      if (queue.length === 0) {
        set({ offlineQueueCount: 0 });
        return;
      }

      if (!useNetworkStore.getState().isConnected) {
        return;
      }

      for (const queued of queue) {
        if (queued.status === 'failed') continue;

        try {
          set((s) => ({
            messagesByConversation: {
              ...s.messagesByConversation,
              [queued.conversationId]: (s.messagesByConversation[queued.conversationId] ?? []).map((m) =>
                m.record.clientMessageId === queued.clientMessageId
                  ? { ...m, record: { ...m.record, deliveryStatus: 'sending' } }
                  : m,
              ),
            },
          }));

          await get().transmitMessagePayload(queued);
        } catch (err: unknown) {
          console.warn('[ChatStore] Error flushing queued message:', queued.clientMessageId, err);
          const isPermanent =
            err instanceof Error &&
            (err.message.includes('BLOCKED') ||
              err.message.includes('Forbidden') ||
              err.message.includes('403') ||
              err.message.includes('NOT_FOUND'));

          if (isPermanent) {
            await updateOfflineQueuedMessage(queued.clientMessageId, {
              status: 'failed',
              errorReason: err instanceof Error ? err.message : 'Transmission failed',
              attempts: (queued.attempts || 0) + 1,
              lastAttemptAt: new Date().toISOString(),
            });
            set((s) => ({
              messagesByConversation: {
                ...s.messagesByConversation,
                [queued.conversationId]: (s.messagesByConversation[queued.conversationId] ?? []).map((m) =>
                  m.record.clientMessageId === queued.clientMessageId
                    ? { ...m, record: { ...m.record, deliveryStatus: 'failed' as any as DeliveryStatus } }
                    : m,
                ),
              },
            }));
          } else {
            await updateOfflineQueuedMessage(queued.clientMessageId, {
              status: 'pending',
              attempts: (queued.attempts || 0) + 1,
              lastAttemptAt: new Date().toISOString(),
            });
            set((s) => ({
              messagesByConversation: {
                ...s.messagesByConversation,
                [queued.conversationId]: (s.messagesByConversation[queued.conversationId] ?? []).map((m) =>
                  m.record.clientMessageId === queued.clientMessageId
                    ? { ...m, record: { ...m.record, deliveryStatus: 'pending' as any as DeliveryStatus } }
                    : m,
                ),
              },
            }));
            break;
          }
        }
      }

      const remaining = await loadOfflineQueue();
      set({ offlineQueueCount: remaining.length });
    } finally {
      isFlushingOutbox = false;
    }
  },

  retryOfflineMessage: async (clientMessageId) => {
    const user = useAuthStore.getState().user;
    if (!user) throw new Error('Not authenticated.');

    const queued = await getOfflineQueuedMessage(clientMessageId);
    if (!queued) return;

    set((s) => ({
      messagesByConversation: {
        ...s.messagesByConversation,
        [queued.conversationId]: (s.messagesByConversation[queued.conversationId] ?? []).map((m) =>
          m.record.clientMessageId === clientMessageId
            ? { ...m, record: { ...m.record, deliveryStatus: 'sending' } }
            : m,
        ),
      },
    }));

    try {
      await get().transmitMessagePayload(queued);
    } catch (err: unknown) {
      console.warn('[ChatStore] Manual retry failed:', err);
      const isPermanent =
        err instanceof Error &&
        (err.message.includes('BLOCKED') || err.message.includes('Forbidden') || err.message.includes('403'));
      const newStatus = isPermanent ? 'failed' : 'pending';
      await updateOfflineQueuedMessage(clientMessageId, {
        status: newStatus,
        errorReason: err instanceof Error ? err.message : 'Transmission failed',
        attempts: (queued.attempts || 0) + 1,
        lastAttemptAt: new Date().toISOString(),
      });
      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [queued.conversationId]: (s.messagesByConversation[queued.conversationId] ?? []).map((m) =>
            m.record.clientMessageId === clientMessageId
              ? { ...m, record: { ...m.record, deliveryStatus: newStatus as DeliveryStatus } }
              : m,
          ),
        },
      }));
      throw err;
    }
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
        conversations: s.conversations.map((c) =>
          c.id === conversationId && c.lastMessage?.id === messageId && updatedItem
            ? { ...c, lastMessage: updatedItem.record }
            : c,
        ),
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
    const isLocalMsg = isLocalOptimisticId(messageId);
    const current = get().messagesByConversation[conversationId] ?? [];
    const targetMsg = current.find((m) => m.record.id === messageId);

    if (!isLocalMsg) {
      await api.delete(`/messages/${messageId}`);
      await deleteCachedDecryptedMessage(messageId);
    } else if (targetMsg?.record.clientMessageId) {
      await removeOfflineQueuedMessage(targetMsg.record.clientMessageId);
    }
    await deleteCachedMessagesByIds([messageId]);

    set((s) => {
      const remaining = (s.messagesByConversation[conversationId] ?? []).filter(
        (m) => m.record.id !== messageId,
      );
      const last = remaining[remaining.length - 1] ?? null;
      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: remaining,
        },
        conversations: s.conversations.map((c) =>
          c.id === conversationId &&
          (c.lastMessage?.id === messageId || c.lastMessage?.clientMessageId === targetMsg?.record.clientMessageId)
            ? { ...c, lastMessage: last?.record ?? null }
            : c,
        ),
        conversationPreviews: {
          ...s.conversationPreviews,
          [conversationId]: last ? summarizePreview(last.decrypted, last.record) : 'No messages yet',
        },
      };
    });
  },

  deleteMessageForEveryone: async (conversationId, messageId) => {
    await api.post(`/messages/${messageId}/delete-for-everyone`);
    await deleteCachedDecryptedMessage(messageId);
    const nowIso = new Date().toISOString();
    let updatedTombstoneItem: ChatMessageItem | null = null;
    set((s) => {
      const nextList = (s.messagesByConversation[conversationId] ?? []).map((m) => {
        if (m.record.id !== messageId) return m;
        updatedTombstoneItem = {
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
        };
        return updatedTombstoneItem;
      });
      const last = nextList[nextList.length - 1] ?? null;
      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: nextList,
        },
        conversations: s.conversations.map((c) => {
          if (c.id !== conversationId || c.lastMessage?.id !== messageId) return c;
          return {
            ...c,
            lastMessage: {
              ...c.lastMessage,
              envelope: null,
              deletedAt: nowIso,
              messageMetadata: {
                ...c.lastMessage.messageMetadata,
                isDeletedForEveryone: true,
              },
            },
          };
        }),
        ...(last?.record.id === messageId
          ? {
              conversationPreviews: {
                ...s.conversationPreviews,
                [conversationId]: 'Message deleted',
              },
            }
          : {}),
      };
    });
    if (updatedTombstoneItem) {
      await upsertCachedMessages(conversationId, [updatedTombstoneItem]);
    }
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

  deleteConversationsFromList: async (conversationIds, scope = 'me') => {
    const uniqueIds = Array.from(new Set(conversationIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return { deletedCount: 0, failedIds: [] };
    }

    const myUserId = useAuthStore.getState().user?.id;
    const currentVisibleIds = get().conversations.map((c) => c.id);
    const deletingAllVisible =
      scope === 'me' &&
      uniqueIds.length > 1 &&
      currentVisibleIds.length > 0 &&
      currentVisibleIds.every((id) => uniqueIds.includes(id));

    const { succeededIds, failedIds } = await runConversationDeleteBatch(
      uniqueIds,
      scope,
      deletingAllVisible,
    );

    const deletedAtMs = Date.now();
    for (const id of succeededIds) {
      await deleteCachedConversationData(id);
    }
    const nextHiddenMap = await markConversationsHidden(myUserId, succeededIds, deletedAtMs);
    const succeededSet = new Set(succeededIds);
    const remainingConvs = get().conversations.filter((c) => !succeededSet.has(c.id));
    await saveCachedConversations(remainingConvs);

    set((s) => {
      const nextMsgs = { ...s.messagesByConversation };
      const nextSys = { ...s.systemEventsByConversation };
      const nextPreviews = { ...s.conversationPreviews };
      const nextTyping = { ...s.typingByConversation };
      const nextDrafts = { ...s.draftsByConversation };
      for (const id of succeededIds) {
        delete nextMsgs[id];
        delete nextSys[id];
        delete nextPreviews[id];
        delete nextTyping[id];
        delete nextDrafts[id];
      }
      const nextActiveId =
        s.activeConversationId && succeededSet.has(s.activeConversationId)
          ? null
          : s.activeConversationId;
      if (s.activeConversationId && !nextActiveId) {
        setActiveConversationForPushSuppression(null);
      }
      return {
        conversations: s.conversations.filter((c) => !succeededSet.has(c.id)),
        activeConversationId: nextActiveId,
        hiddenConversationAt: nextHiddenMap,
        messagesByConversation: nextMsgs,
        systemEventsByConversation: nextSys,
        conversationPreviews: nextPreviews,
        typingByConversation: nextTyping,
        draftsByConversation: nextDrafts,
      };
    });

    return { deletedCount: succeededIds.length, failedIds };
  },

  clearConversationsHistory: async (conversationIds, scope = 'me') => {
    const uniqueIds = Array.from(new Set(conversationIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return { clearedCount: 0, failedIds: [] };
    }

    const currentVisibleIds = get().conversations.map((c) => c.id);
    const clearingAllVisible =
      scope === 'me' &&
      uniqueIds.length > 1 &&
      currentVisibleIds.length > 0 &&
      currentVisibleIds.every((id) => uniqueIds.includes(id));

    const { succeededIds, failedIds } = await runConversationDeleteBatch(
      uniqueIds,
      scope,
      clearingAllVisible,
    );

    for (const id of succeededIds) {
      await deleteCachedConversationData(id);
    }

    const succeededSet = new Set(succeededIds);
    const nextConvs = get().conversations.map((c) =>
      succeededSet.has(c.id) ? { ...c, lastMessage: null, unreadCount: 0 } : c,
    );
    await saveCachedConversations(nextConvs);

    set((s) => {
      const nextMsgs = { ...s.messagesByConversation };
      const nextSys = { ...s.systemEventsByConversation };
      const nextPreviews = { ...s.conversationPreviews };
      const nextDrafts = { ...s.draftsByConversation };
      for (const id of succeededIds) {
        nextMsgs[id] = [];
        nextSys[id] = [];
        nextPreviews[id] = 'No messages yet';
        nextDrafts[id] = '';
      }
      return {
        conversations: s.conversations.map((c) =>
          succeededSet.has(c.id) ? { ...c, lastMessage: null, unreadCount: 0 } : c,
        ),
        messagesByConversation: nextMsgs,
        systemEventsByConversation: nextSys,
        conversationPreviews: nextPreviews,
        draftsByConversation: nextDrafts,
      };
    });

    return { clearedCount: succeededIds.length, failedIds };
  },

  purgeExpiredLocally: () => {
    const nowMs = Date.now();
    const state = get();
    let changed = false;
    const nextByConv: Record<string, ChatMessageItem[]> = {};
    const expiredIds: string[] = [];
    const expiredSet = new Set<string>();
    const nextPreviews = { ...state.conversationPreviews };

    for (const [convId, items] of Object.entries(state.messagesByConversation)) {
      const filtered = items.filter((item) => {
        const expIso = item.record.expiresAt;
        if (expIso && new Date(expIso).getTime() <= nowMs) {
          changed = true;
          expiredIds.push(item.record.id);
          expiredSet.add(item.record.id);
          return false;
        }
        return true;
      });
      nextByConv[convId] = filtered;
      if (filtered.length !== items.length) {
        const last = filtered[filtered.length - 1] ?? null;
        nextPreviews[convId] = last ? summarizePreview(last.decrypted, last.record) : 'No messages yet';
      }
    }

    if (changed) {
      void purgeExpiredCachedMessages(expiredIds);
      void deleteCachedMessagesByIds(expiredIds);
      set((s) => ({
        messagesByConversation: nextByConv,
        conversationPreviews: nextPreviews,
        conversations: s.conversations.map((c) => {
          if (!c.lastMessage || !expiredSet.has(c.lastMessage.id)) return c;
          const remaining = nextByConv[c.id] ?? [];
          const last = remaining[remaining.length - 1] ?? null;
          return { ...c, lastMessage: last?.record ?? null };
        }),
      }));
    }
  },

  resetStore: () => {
    pendingReceiptsByMsgId.clear();
    openConvRequestTokens.clear();
    clearAllTypingExpiryTimers();
    setActiveConversationForPushSuppression(null);
    set({
      conversations: [],
      conversationPreviews: {},
      activeConversationId: null,
      messagesByConversation: {},
      systemEventsByConversation: {},
      hasMoreByConversation: {},
      loadingMessagesByConversation: {},
      messagesErrorByConversation: {},
      typingByConversation: {},
      presenceByUser: {},
      draftsByConversation: {},
      offlineQueueCount: 0,
      loadingConversations: false,
      refreshingConversations: false,
      conversationsError: null,
      identityAlerts: [],
      hiddenConversationAt: {},
    });
  },

  handleConversationCreated: (conv) => {
    const hiddenAt = get().hiddenConversationAt[conv.id];
    if (shouldHideConversationSummary(conv, hiddenAt)) {
      return;
    }
    const sock = getSocket();
    if (sock?.connected) {
      sock.emit('conversation:join', { conversationId: conv.id });
    }
    set((s) => {
      const exists = s.conversations.some((c) => c.id === conv.id);
      if (exists) return s;
      return {
        conversations: [conv, ...s.conversations].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        ),
        conversationPreviews: {
          ...s.conversationPreviews,
          [conv.id]: s.conversationPreviews[conv.id] ?? 'No messages yet',
        },
      };
    });
    if (conv.lastMessage) {
      void decryptIncomingMessage(conv.lastMessage, useAuthStore.getState().user?.id).then((dec) => {
        set((s) => ({
          conversationPreviews: {
            ...s.conversationPreviews,
            [conv.id]: summarizePreview(dec.content, conv.lastMessage),
          },
        }));
      });
    }
  },

  handleConversationActivity: async (conversationId, messageId) => {
    const list = get().messagesByConversation[conversationId] ?? [];
    if (messageId && list.some((m) => m.record.id === messageId)) {
      return;
    }
    if (get().activeConversationId === conversationId) {
      await get().openConversationMessages(conversationId);
    } else {
      await get().loadConversations();
    }
  },

  handleMessageReceived: async (record) => {
    const myUserId = useAuthStore.getState().user?.id;
    if (record.senderId !== myUserId) {
      clearTypingExpiryTimer(record.conversationId);
      if (get().typingByConversation[record.conversationId]) {
        set((s) => ({
          typingByConversation: { ...s.typingByConversation, [record.conversationId]: false },
        }));
      }
    }
    const currentList = get().messagesByConversation[record.conversationId] ?? [];
    const existing = currentList.find(
      (m) => m.record.id === record.id || (record.clientMessageId && m.record.clientMessageId === record.clientMessageId),
    );

    let finalDecrypted = existing?.decrypted ?? null;
    let finalError = existing?.decryptError;
    let identityAlert: IdentityChangeAlert | null = null;

    if (!finalDecrypted || record.editedAt) {
      const dec = await decryptIncomingMessage(record, myUserId);
      finalDecrypted = dec.content ?? existing?.decrypted ?? null;
      finalError = finalDecrypted ? undefined : dec.error;
      identityAlert = dec.identityChanged ?? null;
    }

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

    const effectiveRecord: EncryptedMessageRecord =
      isFromPeer && isActive && statusRank(record.deliveryStatus) < statusRank('read')
        ? {
            ...record,
            deliveryStatus: 'read',
            deliveredAt: record.deliveredAt ?? new Date().toISOString(),
            readAt: record.readAt ?? new Date().toISOString(),
          }
        : record;

    const item: ChatMessageItem = {
      record: effectiveRecord,
      decrypted: finalDecrypted,
      decryptError: finalError,
    };

    await upsertCachedMessages(record.conversationId, [item]);

    const hasConv = get().conversations.some((c) => c.id === record.conversationId);
    if (!hasConv || record.conversationId in get().hiddenConversationAt) {
      const nextHidden = await unhideConversations(myUserId, [record.conversationId]);
      set({ hiddenConversationAt: nextHidden });
      if (!hasConv) {
        void get().fetchConversationById(record.conversationId);
      }
    }

    set((s) => {
      const list = s.messagesByConversation[record.conversationId] ?? [];
      const existsIdx = list.findIndex(
        (m) =>
          m.record.id === record.id ||
          (Boolean(record.clientMessageId) && m.record.clientMessageId === record.clientMessageId),
      );
      const nextList = sortMessageItems(
        existsIdx >= 0
          ? list.map((m, idx) => (idx === existsIdx ? item : m))
          : [...list, item],
      );

      const nextConvs = s.conversations
        .map((c) => {
          if (c.id !== record.conversationId) return c;
          const isAlreadyCounted = existsIdx >= 0;
          return {
            ...c,
            lastMessage: effectiveRecord,
            updatedAt: effectiveRecord.sentAt,
            unreadCount: isFromPeer && !isActive && !isAlreadyCounted
              ? c.unreadCount + 1
              : isActive
                ? 0
                : c.unreadCount,
          };
        })
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [record.conversationId]: nextList,
        },
        conversations: nextConvs,
        conversationPreviews: {
          ...s.conversationPreviews,
          [record.conversationId]: summarizePreview(finalDecrypted, effectiveRecord),
        },
        ...(identityAlert
          ? { identityAlerts: [...s.identityAlerts, identityAlert] }
          : {}),
      };
    });
  },

  handleMessageDelivered: ({ messageId, conversationId, deliveredAt }) => {
    const deliveredIso = deliveredAt ?? new Date().toISOString();
    const existingPending = pendingReceiptsByMsgId.get(messageId);
    if (!existingPending || statusRank(existingPending.deliveryStatus) < statusRank('delivered')) {
      pendingReceiptsByMsgId.set(messageId, {
        deliveryStatus: 'delivered',
        deliveredAt: deliveredIso,
      });
    }

    let resolvedConvId = conversationId;
    if (!resolvedConvId) {
      for (const [cid, list] of Object.entries(get().messagesByConversation)) {
        if (list.some((item) => item.record.id === messageId)) {
          resolvedConvId = cid;
          break;
        }
      }
    }

    let updatedItemToCache: ChatMessageItem | null = null;
    set((s) => {
      const targetConvId =
        resolvedConvId ||
        s.conversations.find((c) => c.lastMessage?.id === messageId)?.id;

      const nextMessagesByConv = targetConvId
        ? {
            ...s.messagesByConversation,
            [targetConvId]: (s.messagesByConversation[targetConvId] ?? []).map((item) => {
              if (item.record.id !== messageId) return item;
              const status = statusRank(item.record.deliveryStatus) >= statusRank('read')
                ? item.record.deliveryStatus
                : 'delivered';
              const nextItem: ChatMessageItem = {
                ...item,
                record: {
                  ...item.record,
                  deliveryStatus: status,
                  deliveredAt: item.record.deliveredAt ?? deliveredIso,
                },
              };
              updatedItemToCache = nextItem;
              return nextItem;
            }),
          }
        : s.messagesByConversation;

      const nextConvs = s.conversations.map((c) => {
        if (c.lastMessage?.id !== messageId) return c;
        const status = statusRank(c.lastMessage.deliveryStatus) >= statusRank('read')
          ? c.lastMessage.deliveryStatus
          : 'delivered';
        return {
          ...c,
          lastMessage: {
            ...c.lastMessage,
            deliveryStatus: status,
            deliveredAt: c.lastMessage.deliveredAt ?? deliveredIso,
          },
        };
      });

      return {
        messagesByConversation: nextMessagesByConv,
        conversations: nextConvs,
      };
    });

    if (updatedItemToCache && resolvedConvId) {
      void upsertCachedMessages(resolvedConvId, [updatedItemToCache]);
    }
  },

  handleMessageRead: ({ messageId, conversationId, deliveredAt, seenAt, timestamp }) => {
    const readIso = seenAt || timestamp || new Date().toISOString();
    pendingReceiptsByMsgId.set(messageId, {
      deliveryStatus: 'read',
      deliveredAt: deliveredAt ?? readIso,
      readAt: readIso,
    });

    let resolvedConvId = conversationId;
    if (!resolvedConvId) {
      for (const [cid, list] of Object.entries(get().messagesByConversation)) {
        if (list.some((item) => item.record.id === messageId)) {
          resolvedConvId = cid;
          break;
        }
      }
    }

    let updatedItemToCache: ChatMessageItem | null = null;
    set((s) => {
      const targetConvId =
        resolvedConvId ||
        s.conversations.find((c) => c.lastMessage?.id === messageId)?.id;

      const nextMessagesByConv = targetConvId
        ? {
            ...s.messagesByConversation,
            [targetConvId]: (s.messagesByConversation[targetConvId] ?? []).map((item) => {
              if (item.record.id !== messageId) return item;
              const nextItem: ChatMessageItem = {
                ...item,
                record: {
                  ...item.record,
                  deliveryStatus: 'read',
                  deliveredAt: item.record.deliveredAt ?? deliveredAt ?? readIso,
                  readAt: item.record.readAt ?? readIso,
                  seenAt: item.record.seenAt ?? readIso,
                },
              };
              updatedItemToCache = nextItem;
              return nextItem;
            }),
          }
        : s.messagesByConversation;

      const nextConvs = s.conversations.map((c) => {
        if (c.lastMessage?.id !== messageId) return c;
        return {
          ...c,
          lastMessage: {
            ...c.lastMessage,
            deliveryStatus: 'read' as const,
            deliveredAt: c.lastMessage.deliveredAt ?? deliveredAt ?? readIso,
            readAt: c.lastMessage.readAt ?? readIso,
            seenAt: c.lastMessage.seenAt ?? readIso,
          },
        };
      });

      return {
        messagesByConversation: nextMessagesByConv,
        conversations: nextConvs,
      };
    });

    if (updatedItemToCache && resolvedConvId) {
      void upsertCachedMessages(resolvedConvId, [updatedItemToCache]);
    }
  },

  handleMessageEdited: async (payload) => {
    const myUserId = useAuthStore.getState().user?.id;
    const myDeviceId = await getStoredDeviceId();
    const list = get().messagesByConversation[payload.conversationId] ?? [];
    const existing = list.find((m) => m.record.id === payload.messageId);
    if (!existing) return;

    const targetEnvelope = myDeviceId ? (payload.envelopesByDevice[myDeviceId] ?? null) : null;
    const isFromOtherDevice =
      Boolean(targetEnvelope) &&
      (!payload.senderDeviceId || payload.senderDeviceId !== myDeviceId);

    if (isFromOtherDevice) {
      await deleteCachedDecryptedMessage(payload.messageId);
    }

    const updatedRecord: EncryptedMessageRecord = {
      ...existing.record,
      envelope: targetEnvelope ?? existing.record.envelope,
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

    if (isFromOtherDevice && updatedRecord.envelope) {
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

    set((s) => {
      const nextList = (s.messagesByConversation[payload.conversationId] ?? []).map((m) =>
        m.record.id === payload.messageId ? updatedItem : m,
      );
      const isLatest = nextList[nextList.length - 1]?.record.id === payload.messageId;
      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [payload.conversationId]: nextList,
        },
        conversations: s.conversations.map((c) =>
          c.id === payload.conversationId && c.lastMessage?.id === payload.messageId
            ? { ...c, lastMessage: updatedItem.record }
            : c,
        ),
        ...(isLatest
          ? {
              conversationPreviews: {
                ...s.conversationPreviews,
                [payload.conversationId]: summarizePreview(updatedItem.decrypted, updatedItem.record),
              },
            }
          : {}),
      };
    });
  },

  handleMessageDeleted: async ({ messageId, conversationId, deletedAt, scope }) => {
    await deleteCachedDecryptedMessage(messageId);
    if (scope === 'me') {
      await deleteCachedMessagesByIds([messageId]);
      set((s) => {
        const remaining = (s.messagesByConversation[conversationId] ?? []).filter(
          (m) => m.record.id !== messageId,
        );
        const last = remaining[remaining.length - 1] ?? null;
        return {
          messagesByConversation: {
            ...s.messagesByConversation,
            [conversationId]: remaining,
          },
          conversations: s.conversations.map((c) =>
            c.id === conversationId && c.lastMessage?.id === messageId
              ? { ...c, lastMessage: last?.record ?? null }
              : c,
          ),
          conversationPreviews: {
            ...s.conversationPreviews,
            [conversationId]: last ? summarizePreview(last.decrypted, last.record) : 'No messages yet',
          },
        };
      });
      return;
    }
    let updatedTombstoneItem: ChatMessageItem | null = null;
    set((s) => {
      const nextList = (s.messagesByConversation[conversationId] ?? []).map((m) => {
        if (m.record.id !== messageId) return m;
        updatedTombstoneItem = {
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
        };
        return updatedTombstoneItem;
      });
      const isLatest = nextList[nextList.length - 1]?.record.id === messageId;
      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: nextList,
        },
        conversations: s.conversations.map((c) => {
          if (c.id !== conversationId || c.lastMessage?.id !== messageId) return c;
          return {
            ...c,
            lastMessage: {
              ...c.lastMessage,
              envelope: null,
              deletedAt,
              messageMetadata: {
                ...c.lastMessage.messageMetadata,
                isDeletedForEveryone: true,
              },
            },
          };
        }),
        ...(isLatest
          ? {
              conversationPreviews: {
                ...s.conversationPreviews,
                [conversationId]: 'Message deleted',
              },
            }
          : {}),
      };
    });
    if (updatedTombstoneItem) {
      await upsertCachedMessages(conversationId, [updatedTombstoneItem]);
    }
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
    set((s) => {
      const remaining = (s.messagesByConversation[conversationId] ?? []).filter(
        (m) => m.record.id !== messageId,
      );
      const last = remaining[remaining.length - 1] ?? null;
      return {
        messagesByConversation: {
          ...s.messagesByConversation,
          [conversationId]: remaining,
        },
        conversations: s.conversations.map((c) =>
          c.id === conversationId && c.lastMessage?.id === messageId
            ? { ...c, lastMessage: last?.record ?? null }
            : c,
        ),
        conversationPreviews: {
          ...s.conversationPreviews,
          [conversationId]: last ? summarizePreview(last.decrypted, last.record) : 'No messages yet',
        },
      };
    });
  },

  handleSyncDeletions: async ({
    expiredMessages = [],
    deletedForMeMessages = [],
    deletedForEveryoneMessages = [],
  }) => {
    const removeIds = [
      ...expiredMessages.map((e) => e.messageId),
      ...deletedForMeMessages.map((e) => e.messageId),
    ];
    const everyoneIds = deletedForEveryoneMessages.map((e) => e.messageId);
    const allPurgeIds = [...removeIds, ...everyoneIds];
    if (allPurgeIds.length === 0) return;

    await purgeExpiredCachedMessages(allPurgeIds);
    if (removeIds.length > 0) {
      await deleteCachedMessagesByIds(removeIds);
    }

    const removeSet = new Set(removeIds);
    const everyoneMap = new Map(
      deletedForEveryoneMessages.map((e) => [e.messageId, e.deletedAt ?? new Date().toISOString()]),
    );

    const updatedTombstones: Array<{ convId: string; item: ChatMessageItem }> = [];
    set((s) => {
      const next: Record<string, ChatMessageItem[]> = {};
      const nextPreviews = { ...s.conversationPreviews };
      for (const [convId, items] of Object.entries(s.messagesByConversation)) {
        const filtered = items
          .filter((m) => !removeSet.has(m.record.id))
          .map((m) => {
            const delAt = everyoneMap.get(m.record.id);
            if (!delAt) return m;
            const tombItem: ChatMessageItem = {
              ...m,
              decrypted: null,
              record: {
                ...m.record,
                envelope: null,
                deletedAt: delAt,
                messageMetadata: {
                  ...m.record.messageMetadata,
                  isDeletedForEveryone: true,
                },
              },
            };
            updatedTombstones.push({ convId, item: tombItem });
            return tombItem;
          });
        next[convId] = filtered;
        const last = filtered[filtered.length - 1] ?? null;
        nextPreviews[convId] = last ? summarizePreview(last.decrypted, last.record) : 'No messages yet';
      }
      const nextConvs = s.conversations.map((c) => {
        if (!c.lastMessage) return c;
        if (removeSet.has(c.lastMessage.id)) {
          const remaining = next[c.id] ?? [];
          const last = remaining[remaining.length - 1] ?? null;
          return { ...c, lastMessage: last?.record ?? null };
        }
        const delAt = everyoneMap.get(c.lastMessage.id);
        if (delAt) {
          return {
            ...c,
            lastMessage: {
              ...c.lastMessage,
              envelope: null,
              deletedAt: delAt,
              messageMetadata: {
                ...c.lastMessage.messageMetadata,
                isDeletedForEveryone: true,
              },
            },
          };
        }
        return c;
      });
      return { messagesByConversation: next, conversationPreviews: nextPreviews, conversations: nextConvs };
    });

    for (const entry of updatedTombstones) {
      await upsertCachedMessages(entry.convId, [entry.item]);
    }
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
    clearTypingExpiryTimer(conversationId);
    if (active) {
      typingExpiryTimers.set(
        conversationId,
        setTimeout(() => {
          typingExpiryTimers.delete(conversationId);
          set((s) =>
            s.typingByConversation[conversationId]
              ? { typingByConversation: { ...s.typingByConversation, [conversationId]: false } }
              : s,
          );
        }, TYPING_STALE_EXPIRY_MS),
      );
    }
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

registerMobileSessionCleanup(() => {
  pendingReceiptsByMsgId.clear();
  openConvRequestTokens.clear();
  for (const timer of typingExpiryTimers.values()) {
    clearTimeout(timer);
  }
  typingExpiryTimers.clear();
  useChatStore.setState({
    conversations: [],
    conversationPreviews: {},
    activeConversationId: null,
    messagesByConversation: {},
    systemEventsByConversation: {},
    hasMoreByConversation: {},
    loadingMessagesByConversation: {},
    messagesErrorByConversation: {},
    typingByConversation: {},
    presenceByUser: {},
    draftsByConversation: {},
    identityAlerts: [],
    loadingConversations: false,
    refreshingConversations: false,
    offlineQueueCount: 0,
    hiddenConversationAt: {},
  });
});
