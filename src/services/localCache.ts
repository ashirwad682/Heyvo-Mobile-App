/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type { ConversationSummary, DecryptedMessageContent, EncryptedMessageRecord } from '@aevra/shared';
import { decryptLocalBlob, encryptLocalBlob } from '../crypto/keystore';

export interface CachedChatMessage {
  record: EncryptedMessageRecord;
  decrypted: DecryptedMessageContent | null;
  decryptError?: string;
}

export interface OfflineQueuedMessage {
  clientMessageId: string;
  conversationId: string;
  peerUserId: string;
  content: DecryptedMessageContent;
  mediaIds?: string[];
  queuedAt: string;
  attempts: number;
  lastAttemptAt?: string;
  status: 'pending' | 'sending' | 'failed';
  errorReason?: string;
}

const CACHE_DB_NAME = 'heyvo_cache_v1.db';

interface SqliteDbLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: unknown[]): Promise<unknown>;
  getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]>;
  withTransactionAsync?(task: () => Promise<void>): Promise<void>;
}

async function runInSqliteTransaction(db: SqliteDbLike, task: () => Promise<void>): Promise<void> {
  if (typeof db.withTransactionAsync === 'function') {
    await db.withTransactionAsync(task);
    return;
  }
  await db.execAsync('BEGIN IMMEDIATE;');
  try {
    await task();
    await db.execAsync('COMMIT;');
  } catch (err) {
    await db.execAsync('ROLLBACK;').catch(() => undefined);
    throw err;
  }
}

async function decryptBatchInChunks<T>(
  items: T[],
  decryptFn: (item: T) => Promise<unknown>,
  chunkSize = 20,
): Promise<unknown[]> {
  const results: unknown[] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const chunkOut = await Promise.all(chunk.map(decryptFn));
    results.push(...chunkOut);
  }
  return results;
}

const memConversations = new Map<string, string>();
const memMessages = new Map<string, { conversationId: string; seq: number; cipher: string }>();
const memQueue = new Map<string, { createdAt: number; cipher: string }>();

let dbPromise: Promise<SqliteDbLike | null> | null = null;
let sqliteUnavailable = false;

async function getCacheDb(): Promise<SqliteDbLike | null> {
  if (sqliteUnavailable) return null;
  if (!dbPromise) {
    dbPromise = (async () => {
      try {
        const SQLite = await import('expo-sqlite');
        if (typeof SQLite.openDatabaseAsync !== 'function') {
          sqliteUnavailable = true;
          return null;
        }
        const db = (await SQLite.openDatabaseAsync(CACHE_DB_NAME)) as unknown as SqliteDbLike;
        await db.execAsync(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE IF NOT EXISTS cached_conversations (
            id TEXT PRIMARY KEY NOT NULL,
            updated_at TEXT NOT NULL,
            ciphertext_b64 TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS cached_messages (
            id TEXT PRIMARY KEY NOT NULL,
            conversation_id TEXT NOT NULL,
            sequence_number INTEGER NOT NULL,
            ciphertext_b64 TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_cached_messages_conv_seq
            ON cached_messages (conversation_id, sequence_number DESC);
          CREATE TABLE IF NOT EXISTS offline_outbound_queue (
            client_message_id TEXT PRIMARY KEY NOT NULL,
            created_at INTEGER NOT NULL,
            ciphertext_b64 TEXT NOT NULL
          );
        `);
        return db;
      } catch {
        sqliteUnavailable = true;
        return null;
      }
    })();
  }
  return dbPromise;
}

export async function saveCachedConversations(list: ConversationSummary[]): Promise<void> {
  const db = await getCacheDb();
  const entries = await Promise.all(
    list.map(async (conv) => ({
      id: conv.id,
      updatedAt: conv.updatedAt,
      cipher: await encryptLocalBlob(`conv:${conv.id}`, conv),
    })),
  );
  if (!db) {
    memConversations.clear();
    for (const e of entries) memConversations.set(e.id, e.cipher);
    return;
  }
  await runInSqliteTransaction(db, async () => {
    await db.execAsync('DELETE FROM cached_conversations;');
    for (const e of entries) {
      await db.runAsync(
        'INSERT OR REPLACE INTO cached_conversations (id, updated_at, ciphertext_b64) VALUES (?, ?, ?)',
        e.id,
        e.updatedAt,
        e.cipher,
      );
    }
  });
}

export async function loadCachedConversations(): Promise<ConversationSummary[]> {
  const db = await getCacheDb();
  if (!db) {
    const entries = Array.from(memConversations.entries());
    const decrypted = (await decryptBatchInChunks(entries, ([id, cipher]) =>
      decryptLocalBlob<ConversationSummary>(`conv:${id}`, cipher),
    )) as Array<ConversationSummary | null>;
    return decrypted
      .filter((dec): dec is ConversationSummary => Boolean(dec))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }
  const rows = await db.getAllAsync<{ id: string; ciphertext_b64: string }>(
    'SELECT id, ciphertext_b64 FROM cached_conversations ORDER BY updated_at DESC',
  );
  const decrypted = (await decryptBatchInChunks(rows, (row) =>
    decryptLocalBlob<ConversationSummary>(`conv:${row.id}`, row.ciphertext_b64),
  )) as Array<ConversationSummary | null>;
  return decrypted.filter((dec): dec is ConversationSummary => Boolean(dec));
}

export async function upsertCachedMessages(
  conversationId: string,
  items: CachedChatMessage[],
): Promise<void> {
  if (items.length === 0) return;
  const db = await getCacheDb();
  const prepared = await Promise.all(
    items.map(async (item) => ({
      id: item.record.id,
      seq: item.record.sequenceNumber,
      cipher: await encryptLocalBlob(`msg:${item.record.id}`, item),
    })),
  );
  if (!db) {
    for (const p of prepared) {
      memMessages.set(p.id, {
        conversationId,
        seq: p.seq,
        cipher: p.cipher,
      });
    }
    return;
  }
  await runInSqliteTransaction(db, async () => {
    for (const p of prepared) {
      await db.runAsync(
        `INSERT OR REPLACE INTO cached_messages (id, conversation_id, sequence_number, ciphertext_b64)
         VALUES (?, ?, ?, ?)`,
        p.id,
        conversationId,
        p.seq,
        p.cipher,
      );
    }
  });
}

export async function loadCachedMessages(conversationId: string, limit = 100): Promise<CachedChatMessage[]> {
  const db = await getCacheDb();
  if (!db) {
    const entries = Array.from(memMessages.entries())
      .filter(([, v]) => v.conversationId === conversationId)
      .sort((a, b) => a[1].seq - b[1].seq)
      .slice(-limit);
    const decrypted = (await decryptBatchInChunks(entries, ([id, val]) =>
      decryptLocalBlob<CachedChatMessage>(`msg:${id}`, val.cipher),
    )) as Array<CachedChatMessage | null>;
    return decrypted.filter((dec): dec is CachedChatMessage => Boolean(dec));
  }
  const rows = await db.getAllAsync<{ id: string; ciphertext_b64: string }>(
    `SELECT id, ciphertext_b64 FROM cached_messages
     WHERE conversation_id = ?
     ORDER BY sequence_number DESC LIMIT ?`,
    conversationId,
    limit,
  );
  const decrypted = (await decryptBatchInChunks(rows.reverse(), (r) =>
    decryptLocalBlob<CachedChatMessage>(`msg:${r.id}`, r.ciphertext_b64),
  )) as Array<CachedChatMessage | null>;
  return decrypted.filter((dec): dec is CachedChatMessage => Boolean(dec));
}

export async function deleteCachedMessagesByIds(messageIds: string[]): Promise<void> {
  if (messageIds.length === 0) return;
  const db = await getCacheDb();
  if (!db) {
    for (const id of messageIds) memMessages.delete(id);
    return;
  }
  await runInSqliteTransaction(db, async () => {
    for (const id of messageIds) {
      await db.runAsync('DELETE FROM cached_messages WHERE id = ?', id);
    }
  });
}

export async function deleteCachedConversationData(conversationId: string): Promise<void> {
  const db = await getCacheDb();
  if (!db) {
    memConversations.delete(conversationId);
    for (const [id, v] of Array.from(memMessages.entries())) {
      if (v.conversationId === conversationId) memMessages.delete(id);
    }
    return;
  }
  await runInSqliteTransaction(db, async () => {
    await db.runAsync('DELETE FROM cached_conversations WHERE id = ?', conversationId);
    await db.runAsync('DELETE FROM cached_messages WHERE conversation_id = ?', conversationId);
  });
}

export async function enqueueOfflineMessage(item: OfflineQueuedMessage): Promise<void> {
  const cipher = await encryptLocalBlob(`queue:${item.clientMessageId}`, item);
  const db = await getCacheDb();
  if (!db) {
    memQueue.set(item.clientMessageId, {
      createdAt: new Date(item.queuedAt).getTime(),
      cipher,
    });
    return;
  }
  await db.runAsync(
    `INSERT OR REPLACE INTO offline_outbound_queue (client_message_id, created_at, ciphertext_b64)
     VALUES (?, ?, ?)`,
    item.clientMessageId,
    new Date(item.queuedAt).getTime(),
    cipher,
  );
}

export async function loadOfflineQueue(): Promise<OfflineQueuedMessage[]> {
  const db = await getCacheDb();
  if (!db) {
    const entries = Array.from(memQueue.entries()).sort((a, b) => a[1].createdAt - b[1].createdAt);
    const out: OfflineQueuedMessage[] = [];
    for (const [id, v] of entries) {
      const dec = await decryptLocalBlob<OfflineQueuedMessage>(`queue:${id}`, v.cipher);
      if (dec) out.push(dec);
    }
    return out;
  }
  const rows = await db.getAllAsync<{ client_message_id: string; ciphertext_b64: string }>(
    'SELECT client_message_id, ciphertext_b64 FROM offline_outbound_queue ORDER BY created_at ASC',
  );
  const out: OfflineQueuedMessage[] = [];
  for (const r of rows) {
    const dec = await decryptLocalBlob<OfflineQueuedMessage>(`queue:${r.client_message_id}`, r.ciphertext_b64);
    if (dec) out.push(dec);
  }
  return out;
}

export async function removeOfflineQueuedMessage(clientMessageId: string): Promise<void> {
  const db = await getCacheDb();
  if (!db) {
    memQueue.delete(clientMessageId);
    return;
  }
  await db.runAsync('DELETE FROM offline_outbound_queue WHERE client_message_id = ?', clientMessageId);
}

export async function getOfflineQueuedMessage(clientMessageId: string): Promise<OfflineQueuedMessage | null> {
  const list = await loadOfflineQueue();
  return list.find((m) => m.clientMessageId === clientMessageId) ?? null;
}

export async function updateOfflineQueuedMessage(
  clientMessageId: string,
  updates: Partial<Omit<OfflineQueuedMessage, 'clientMessageId'>>,
): Promise<void> {
  const existing = await getOfflineQueuedMessage(clientMessageId);
  if (!existing) return;
  const merged: OfflineQueuedMessage = {
    ...existing,
    ...updates,
    status: updates.status ?? existing.status ?? 'pending',
    attempts: updates.attempts ?? existing.attempts ?? 0,
  };
  await enqueueOfflineMessage(merged);
}

export async function loadOfflineQueueForConversation(conversationId: string): Promise<OfflineQueuedMessage[]> {
  const list = await loadOfflineQueue();
  return list.filter((m) => m.conversationId === conversationId);
}

export async function getCacheStats(): Promise<{
  conversationCount: number;
  messageCount: number;
  queuedCount: number;
}> {
  const db = await getCacheDb();
  if (!db) {
    return {
      conversationCount: memConversations.size,
      messageCount: memMessages.size,
      queuedCount: memQueue.size,
    };
  }
  const [c, m, q] = await Promise.all([
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM cached_conversations'),
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM cached_messages'),
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM offline_outbound_queue'),
  ]);
  return {
    conversationCount: c?.n ?? 0,
    messageCount: m?.n ?? 0,
    queuedCount: q?.n ?? 0,
  };
}

export async function clearAllOfflineCache(): Promise<void> {
  const db = await getCacheDb();
  if (!db) {
    memConversations.clear();
    memMessages.clear();
    memQueue.clear();
    return;
  }
  await db.execAsync(`
    DELETE FROM cached_conversations;
    DELETE FROM cached_messages;
    DELETE FROM offline_outbound_queue;
  `);
}
