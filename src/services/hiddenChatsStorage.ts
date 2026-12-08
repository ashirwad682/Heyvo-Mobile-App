/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type { ConversationSummary } from '@aevra/shared';
import { secureStore } from '../crypto/secureStorage';

const STORAGE_PREFIX = 'heyvo_hidden_chats_v1_';

function storageKey(userId?: string | null): string {
  const safeId = userId ? userId.replace(/[^a-zA-Z0-9._-]/g, '_') : 'default';
  return `${STORAGE_PREFIX}${safeId}`;
}

function parseHiddenMap(raw: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, number> = {};
    for (const [id, ts] of Object.entries(parsed)) {
      if (typeof id === 'string' && typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
        clean[id] = ts;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

async function saveHiddenChatsMap(
  userId: string | null | undefined,
  map: Record<string, number>,
): Promise<void> {
  const key = storageKey(userId);
  if (Object.keys(map).length === 0) {
    await secureStore.deleteItem(key).catch(() => undefined);
    return;
  }
  await secureStore.setItem(key, JSON.stringify(map));
}

export async function loadHiddenChatsMap(
  userId?: string | null,
): Promise<Record<string, number>> {
  try {
    const raw = await secureStore.getItem(storageKey(userId));
    return parseHiddenMap(raw);
  } catch {
    return {};
  }
}

export async function markConversationsHidden(
  userId: string | null | undefined,
  conversationIds: string[],
  deletedAtMs = Date.now(),
): Promise<Record<string, number>> {
  if (conversationIds.length === 0) {
    return loadHiddenChatsMap(userId);
  }
  const current = await loadHiddenChatsMap(userId);
  const next: Record<string, number> = { ...current };
  for (const id of conversationIds) {
    if (!id) continue;
    next[id] = Math.max(next[id] ?? 0, deletedAtMs);
  }
  await saveHiddenChatsMap(userId, next);
  return next;
}

export async function unhideConversations(
  userId: string | null | undefined,
  conversationIds: string[],
): Promise<Record<string, number>> {
  if (conversationIds.length === 0) {
    return loadHiddenChatsMap(userId);
  }
  const current = await loadHiddenChatsMap(userId);
  let changed = false;
  const next: Record<string, number> = { ...current };
  for (const id of conversationIds) {
    if (id in next) {
      delete next[id];
      changed = true;
    }
  }
  if (changed) {
    await saveHiddenChatsMap(userId, next);
  }
  return next;
}

export async function clearHiddenChatsStorage(userId?: string | null): Promise<void> {
  await secureStore.deleteItem(storageKey(userId)).catch(() => undefined);
}

/**
 * Returns true if the conversation was deleted from the user's chat list and has
 * not received newer message activity since deletion.
 */
export function shouldHideConversationSummary(
  conv: ConversationSummary,
  hiddenAtMs: number | undefined,
): boolean {
  if (!hiddenAtMs || !Number.isFinite(hiddenAtMs)) return false;
  const lastMsgTimeStr = conv.lastMessage?.sentAt ?? conv.lastMessage?.createdAt;
  if (!lastMsgTimeStr) return true;
  const lastMsgMs = new Date(lastMsgTimeStr).getTime();
  if (!Number.isFinite(lastMsgMs)) return true;
  return lastMsgMs <= hiddenAtMs;
}
