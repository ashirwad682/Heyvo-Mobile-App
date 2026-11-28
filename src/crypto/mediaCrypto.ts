/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, fromBase64, toBase64 } from './encoding';
import { randomBytes } from './random';

const mediaFileCache = new Map<string, string>();

export function getCachedMediaUri(mediaId: string): string | null {
  return mediaFileCache.get(mediaId) ?? null;
}

export function setCachedMediaUri(mediaId: string, localUri: string): void {
  mediaFileCache.set(mediaId, localUri);
}

export function revokeMediaCacheIds(mediaIds: string[]): void {
  for (const id of mediaIds) {
    mediaFileCache.delete(id);
  }
}

export function clearAllMediaUriCache(): void {
  mediaFileCache.clear();
}

export function sha256HexBytes(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes)).toLowerCase();
}

export function encryptMediaBytes(params: {
  plainBytes: Uint8Array;
  fileName: string;
  mimeType: string;
}): {
  ciphertextBytes: Uint8Array;
  sha256: string;
  keyBase64: string;
  ivBase64: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
} {
  const iv = randomBytes(12);
  const rawKey = randomBytes(32);
  const ciphertextBytes = gcm(rawKey, iv).encrypt(params.plainBytes);
  const digest = sha256HexBytes(ciphertextBytes);

  return {
    ciphertextBytes,
    sha256: digest,
    keyBase64: toBase64(rawKey),
    ivBase64: toBase64(iv),
    fileName: params.fileName,
    mimeType: params.mimeType || 'application/octet-stream',
    sizeBytes: params.plainBytes.byteLength,
  };
}

export function decryptMediaBytes(params: {
  ciphertextBytes: Uint8Array;
  expectedSha256: string;
  keyBase64: string;
  ivBase64: string;
}): Uint8Array {
  const actualSha = sha256HexBytes(params.ciphertextBytes);
  if (actualSha !== params.expectedSha256.toLowerCase()) {
    throw new Error('Encrypted media integrity verification failed.');
  }
  const rawKey = fromBase64(params.keyBase64);
  const iv = fromBase64(params.ivBase64);
  return gcm(rawKey, iv).decrypt(params.ciphertextBytes);
}
