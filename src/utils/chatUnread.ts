/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type { ChatMessageItem } from '../store/useChatStore';

export function findFirstUnreadMessageId(
  messages: ChatMessageItem[],
  myUserId: string | undefined,
  unreadCountHint: number,
): { firstUnreadId: string | null; displayCount: number } {
  if (!messages || messages.length === 0) {
    return { firstUnreadId: null, displayCount: 0 };
  }
  const incoming = messages.filter(
    (m) =>
      m.record.senderId !== myUserId &&
      !m.record.deletedAt &&
      !m.record.messageMetadata?.isDeletedForEveryone,
  );
  if (incoming.length === 0) {
    return { firstUnreadId: null, displayCount: 0 };
  }
  if (unreadCountHint > 0) {
    const clampedCount = Math.min(unreadCountHint, incoming.length);
    const target = incoming[incoming.length - clampedCount];
    return {
      firstUnreadId: target?.record.id ?? null,
      displayCount: unreadCountHint,
    };
  }
  const firstStatusUnread = incoming.find(
    (m) => m.record.deliveryStatus !== 'read' && m.record.deliveryStatus !== 'seen',
  );
  if (firstStatusUnread) {
    const idx = incoming.indexOf(firstStatusUnread);
    return {
      firstUnreadId: firstStatusUnread.record.id,
      displayCount: incoming.length - idx,
    };
  }
  return { firstUnreadId: null, displayCount: 0 };
}
