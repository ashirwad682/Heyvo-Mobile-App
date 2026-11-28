/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import {
  BloomFilter,
  normalizeUsername,
  RESERVED_USERNAMES,
  validateUsername,
  type SerializedBloomFilter,
} from '@aevra/shared';
import { getMeta, setMeta } from './keystore';

export interface ServerUsernameFilterPayload {
  version: string;
  bitArray: string;
  expectedCapacity: number;
  insertedCount: number;
  falsePositiveRate: number;
  hashAlgorithm: string;
  hashFunctionsCount: number;
  createdAt: string;
  expiresAt: string;
}

const META_FILTER_KEY = 'username_bloom_snapshot_v1';

let cachedFilter: BloomFilter | null = null;
let cachedVersion = '';

export function getLocalBloomVersion(): string {
  return cachedVersion || 'syncing';
}

function toSerializedSnapshot(raw: ServerUsernameFilterPayload | SerializedBloomFilter): SerializedBloomFilter {
  if ('bitArrayBase64' in raw) return raw;
  const bytes = Math.ceil((raw.bitArray.length * 3) / 4);
  return {
    version: raw.version,
    expectedCapacity: raw.expectedCapacity,
    falsePositiveRate: raw.falsePositiveRate,
    bitCount: bytes * 8,
    byteCount: bytes,
    hashCount: raw.hashFunctionsCount,
    hashAlgorithm: raw.hashAlgorithm,
    insertedCount: raw.insertedCount,
    bitArrayBase64: raw.bitArray,
    createdAt: raw.createdAt,
    expiresAt: raw.expiresAt,
  };
}

export async function loadCachedBloomFilter(): Promise<string> {
  try {
    const raw = await getMeta(META_FILTER_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as SerializedBloomFilter;
    if (parsed && parsed.bitArrayBase64 && parsed.expectedCapacity) {
      cachedFilter = BloomFilter.deserialize(parsed);
      cachedVersion = parsed.version || '';
      return cachedVersion;
    }
  } catch {
    // Re-synced from server
  }
  return '';
}

export async function applyBloomSnapshot(
  payload: ServerUsernameFilterPayload | SerializedBloomFilter,
): Promise<void> {
  const serialized = toSerializedSnapshot(payload);
  cachedFilter = BloomFilter.deserialize(serialized);
  cachedVersion = serialized.version;
  await setMeta(META_FILTER_KEY, JSON.stringify(serialized)).catch(() => undefined);
}

export function checkUsernameLocally(rawUsername: string): {
  normalized: string;
  valid: boolean;
  validationError?: string;
  definitelyUnavailable: boolean;
  mightExistInBloom: boolean;
} {
  const normalized = normalizeUsername(rawUsername);
  const validation = validateUsername(normalized);
  if (!validation.valid) {
    return {
      normalized,
      valid: false,
      validationError: validation.error ?? 'Invalid username format.',
      definitelyUnavailable: true,
      mightExistInBloom: false,
    };
  }

  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      normalized,
      valid: false,
      validationError: 'This username is reserved.',
      definitelyUnavailable: true,
      mightExistInBloom: false,
    };
  }

  const mightExist = cachedFilter ? cachedFilter.has(normalized) : false;
  return {
    normalized,
    valid: true,
    definitelyUnavailable: false,
    mightExistInBloom: mightExist,
  };
}
