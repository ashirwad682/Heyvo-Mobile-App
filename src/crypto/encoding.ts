/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Uint8Array(256).fill(255);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}

export function toBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';
  const chunks: string[] = [];
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;

    const c0 = b0 >> 2;
    const c1 = ((b0 & 0x03) << 4) | (b1 >> 4);
    const c2 = ((b1 & 0x0f) << 2) | (b2 >> 6);
    const c3 = b2 & 0x3f;

    chunks.push(
      B64_CHARS[c0],
      B64_CHARS[c1],
      has1 ? B64_CHARS[c2] : '=',
      has2 ? B64_CHARS[c3] : '=',
    );
  }
  return chunks.join('');
}

export function fromBase64(base64: string): Uint8Array {
  const clean = base64.replace(/[\r\n\s]/g, '');
  if (clean.length === 0) return new Uint8Array(0);
  if (clean.length % 4 !== 0) {
    throw new Error('Invalid Base64 string length');
  }

  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const outLen = (clean.length / 4) * 3 - padding;
  const out = new Uint8Array(outLen);
  let j = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const v0 = B64_LOOKUP[clean.charCodeAt(i)];
    const v1 = B64_LOOKUP[clean.charCodeAt(i + 1)];
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);
    const v2 = c2 === 61 ? 0 : B64_LOOKUP[c2];
    const v3 = c3 === 61 ? 0 : B64_LOOKUP[c3];

    if (v0 === 255 || v1 === 255 || (c2 !== 61 && v2 === 255) || (c3 !== 61 && v3 === 255)) {
      throw new Error('Invalid Base64 character');
    }

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (j < outLen) out[j++] = (triple >> 16) & 0xff;
    if (j < outLen) out[j++] = (triple >> 8) & 0xff;
    if (j < outLen) out[j++] = triple & 0xff;
  }

  return out;
}

export function utf8ToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
