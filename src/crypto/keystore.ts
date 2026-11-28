/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { fromBase64, toBase64, utf8ToBytes } from './encoding';
import { randomBytes } from './random';
import { secureStore } from './secureStorage';

export interface TrustedIdentityRecord {
  key: string; // `${userId}:${deviceId}`
  userId: string;
  deviceId: string;
  identityKeyPublic: string;
  signingKeyPublic: string;
  fingerprint: string;
  verified: boolean;
  updatedAt: string;
}

const MASTER_KEY_STORE_NAME = 'heyvo_sqlite_master_key_v1';
const DB_NAME = 'heyvo_secure_v1.db';

interface SqliteDbLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: unknown[]): Promise<unknown>;
  getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]>;
}

const memSecrets = new Map<string, string>();
const memTrusted = new Map<string, TrustedIdentityRecord>();
const memMeta = new Map<string, string>();

let dbPromise: Promise<SqliteDbLike | null> | null = null;
let cachedMasterKey: Uint8Array | null = null;
let sqliteUnavailable = false;

export function resetKeystoreMemoryForTests(): void {
  memSecrets.clear();
  memTrusted.clear();
  memMeta.clear();
  cachedMasterKey = null;
}

async function getDb(): Promise<SqliteDbLike | null> {
  if (sqliteUnavailable) return null;
  if (!dbPromise) {
    dbPromise = (async () => {
      try {
        const SQLite = await import('expo-sqlite');
        if (typeof SQLite.openDatabaseAsync !== 'function') {
          sqliteUnavailable = true;
          return null;
        }
        const db = (await SQLite.openDatabaseAsync(DB_NAME)) as unknown as SqliteDbLike;
        await db.execAsync(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE IF NOT EXISTS e2ee_secrets (
            key TEXT PRIMARY KEY NOT NULL,
            ciphertext_b64 TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          );
          CREATE TABLE IF NOT EXISTS trusted_identities (
            key TEXT PRIMARY KEY NOT NULL,
            user_id TEXT NOT NULL,
            device_id TEXT NOT NULL,
            identity_key_public TEXT NOT NULL,
            signing_key_public TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            verified INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS e2ee_meta (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL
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

async function getOrCreateMasterKey(): Promise<Uint8Array> {
  if (cachedMasterKey) return cachedMasterKey;
  const existing = await secureStore.getItem(MASTER_KEY_STORE_NAME);
  if (existing) {
    const decoded = fromBase64(existing);
    if (decoded.length === 32) {
      cachedMasterKey = decoded;
      return decoded;
    }
  }
  const fresh = randomBytes(32);
  await secureStore.setItem(MASTER_KEY_STORE_NAME, toBase64(fresh));
  cachedMasterKey = fresh;
  return fresh;
}

export async function encryptLocalBlob<T>(aadLabel: string, value: T): Promise<string> {
  const key = await getOrCreateMasterKey();
  const iv = randomBytes(12);
  const aad = utf8ToBytes(`HEYVO_SQLITE_V1|${aadLabel}`);
  const plaintext = utf8ToBytes(JSON.stringify(value));
  const sealed = gcm(key, iv, aad).encrypt(plaintext);
  const combined = new Uint8Array(12 + sealed.length);
  combined.set(iv, 0);
  combined.set(sealed, 12);
  return toBase64(combined);
}

export async function decryptLocalBlob<T>(aadLabel: string, encodedB64: string): Promise<T | null> {
  try {
    const key = await getOrCreateMasterKey();
    const combined = fromBase64(encodedB64);
    if (combined.length < 28) return null;
    const iv = combined.subarray(0, 12);
    const sealed = combined.subarray(12);
    const aad = utf8ToBytes(`HEYVO_SQLITE_V1|${aadLabel}`);
    const plain = gcm(key, iv, aad).decrypt(sealed);
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    return null;
  }
}

export async function putEncryptedSecret<T>(key: string, value: T): Promise<void> {
  const sealedB64 = await encryptLocalBlob(`secret:${key}`, value);
  const db = await getDb();
  if (!db) {
    memSecrets.set(key, sealedB64);
    return;
  }
  await db.runAsync(
    'INSERT OR REPLACE INTO e2ee_secrets (key, ciphertext_b64, updated_at) VALUES (?, ?, ?)',
    key,
    sealedB64,
    Date.now(),
  );
}

export async function getEncryptedSecret<T>(key: string): Promise<T | null> {
  const db = await getDb();
  let sealedB64: string | null = null;
  if (!db) {
    sealedB64 = memSecrets.get(key) ?? null;
  } else {
    const row = await db.getFirstAsync<{ ciphertext_b64: string }>(
      'SELECT ciphertext_b64 FROM e2ee_secrets WHERE key = ?',
      key,
    );
    sealedB64 = row?.ciphertext_b64 ?? null;
  }
  if (!sealedB64) return null;
  return decryptLocalBlob<T>(`secret:${key}`, sealedB64);
}

export async function deleteEncryptedSecret(key: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    memSecrets.delete(key);
    return;
  }
  await db.runAsync('DELETE FROM e2ee_secrets WHERE key = ?', key);
}

export async function saveTrustedIdentity(record: TrustedIdentityRecord): Promise<void> {
  const db = await getDb();
  if (!db) {
    memTrusted.set(record.key, record);
    return;
  }
  await db.runAsync(
    `INSERT OR REPLACE INTO trusted_identities
      (key, user_id, device_id, identity_key_public, signing_key_public, fingerprint, verified, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    record.key,
    record.userId,
    record.deviceId,
    record.identityKeyPublic,
    record.signingKeyPublic,
    record.fingerprint,
    record.verified ? 1 : 0,
    record.updatedAt,
  );
}

export async function getTrustedIdentity(
  userId: string,
  deviceId: string,
): Promise<TrustedIdentityRecord | null> {
  const composite = `${userId}:${deviceId}`;
  const db = await getDb();
  if (!db) {
    return memTrusted.get(composite) ?? null;
  }
  const row = await db.getFirstAsync<{
    key: string;
    user_id: string;
    device_id: string;
    identity_key_public: string;
    signing_key_public: string;
    fingerprint: string;
    verified: number;
    updated_at: string;
  }>('SELECT * FROM trusted_identities WHERE key = ?', composite);

  if (!row) return null;
  return {
    key: row.key,
    userId: row.user_id,
    deviceId: row.device_id,
    identityKeyPublic: row.identity_key_public,
    signingKeyPublic: row.signing_key_public,
    fingerprint: row.fingerprint,
    verified: row.verified === 1,
    updatedAt: row.updated_at,
  };
}

export async function listTrustedIdentitiesForUser(userId: string): Promise<TrustedIdentityRecord[]> {
  const db = await getDb();
  if (!db) {
    return Array.from(memTrusted.values()).filter((r) => r.userId === userId);
  }
  const rows = await db.getAllAsync<{
    key: string;
    user_id: string;
    device_id: string;
    identity_key_public: string;
    signing_key_public: string;
    fingerprint: string;
    verified: number;
    updated_at: string;
  }>('SELECT * FROM trusted_identities WHERE user_id = ?', userId);

  return rows.map((row) => ({
    key: row.key,
    userId: row.user_id,
    deviceId: row.device_id,
    identityKeyPublic: row.identity_key_public,
    signingKeyPublic: row.signing_key_public,
    fingerprint: row.fingerprint,
    verified: row.verified === 1,
    updatedAt: row.updated_at,
  }));
}

export async function setMeta(key: string, value: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    memMeta.set(key, value);
    return;
  }
  await db.runAsync('INSERT OR REPLACE INTO e2ee_meta (key, value) VALUES (?, ?)', key, value);
}

export async function getMeta(key: string): Promise<string | null> {
  const db = await getDb();
  if (!db) {
    return memMeta.get(key) ?? null;
  }
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM e2ee_meta WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

export async function clearAllKeystoreData(): Promise<void> {
  const db = await getDb();
  if (!db) {
    memSecrets.clear();
    memTrusted.clear();
    memMeta.clear();
    return;
  }
  await db.execAsync(`
    DELETE FROM e2ee_secrets;
    DELETE FROM trusted_identities;
    DELETE FROM e2ee_meta;
  `);
}

export async function clearOtherAccountSecrets(preserveKey: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    for (const k of Array.from(memSecrets.keys())) {
      if (k !== preserveKey) memSecrets.delete(k);
    }
    memTrusted.clear();
    return;
  }
  await db.runAsync('DELETE FROM e2ee_secrets WHERE key != ?', preserveKey);
  await db.execAsync('DELETE FROM trusted_identities;');
}
