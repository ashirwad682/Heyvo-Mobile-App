/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { x25519, ed25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { Platform } from 'react-native';
import type {
  DeviceRegistrationKeys,
  DeviceType,
  EncryptedDeviceEnvelope,
  PreKeyBundlePublic,
} from '@aevra/shared';
import {
  bytesToHex,
  bytesToUtf8,
  concatBytes,
  fromBase64,
  toBase64,
  utf8ToBytes,
} from './encoding';
import { randomBytes } from './random';

const X3DH_INFO = utf8ToBytes('AEVRA_X3DH_V1');
const RATCHET_ROOT_INFO = utf8ToBytes('AEVRA_DR_ROOT_V1');
const MAX_SKIP = 100;

export interface LocalDeviceCryptoState {
  deviceId: string | null;
  deviceName: string;
  deviceType: DeviceType;
  identityPrivateKey: string;
  identityPublicKey: string;
  signingPrivateKey: string;
  signingPublicKey: string;
  signedPreKey: {
    keyId: number;
    privateKey: string;
    publicKey: string;
    signature: string;
    createdAt?: string;
  };
  oneTimePreKeys: Record<number, { keyId: number; privateKey: string; publicKey: string }>;
  nextPreKeyId: number;
}

export interface DoubleRatchetSessionState {
  peerUserId: string;
  peerDeviceId: string;
  peerIdentityPublicKey: string;
  peerSigningPublicKey: string;
  rootKey: string;
  sendingChainKey: string | null;
  receivingChainKey: string | null;
  dhSendPrivate: string;
  dhSendPublic: string;
  dhRecvPublic: string | null;
  sendMessageNumber: number;
  recvMessageNumber: number;
  previousSendChainLength: number;
  skippedMessageKeys: Record<string, string>;
  pendingX3dhEphemeralPublicKey?: string;
  pendingX3dhOneTimePreKeyId?: number;
}

export function detectDeviceType(): DeviceType {
  return 'mobile';
}

export function detectDeviceName(): string {
  try {
    // Lazy import to keep pure Vitest test runs decoupled from native runtime
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Device = require('expo-device') as { modelName?: string | null; brand?: string | null };
    if (Device?.modelName) {
      return Device.modelName;
    }
  } catch {
    // Fall back safely
  }
  return Platform.OS === 'ios' ? 'HEYVO iPhone' : Platform.OS === 'android' ? 'HEYVO Android' : 'HEYVO Mobile';
}

export function generateDeviceKeyMaterial(
  deviceName = detectDeviceName(),
  deviceType: DeviceType = detectDeviceType(),
  opkCount = 20,
): {
  localState: LocalDeviceCryptoState;
  registrationPayload: DeviceRegistrationKeys;
} {
  const ikPriv = x25519.utils.randomPrivateKey();
  const ikPub = x25519.getPublicKey(ikPriv);

  const skPriv = ed25519.utils.randomPrivateKey();
  const skPub = ed25519.getPublicKey(skPriv);

  const spkPriv = x25519.utils.randomPrivateKey();
  const spkPub = x25519.getPublicKey(spkPriv);
  const spkSig = ed25519.sign(spkPub, skPriv);

  const oneTimePreKeysMap: LocalDeviceCryptoState['oneTimePreKeys'] = {};
  const oneTimePreKeysPublic: DeviceRegistrationKeys['oneTimePreKeys'] = [];

  for (let i = 1; i <= opkCount; i++) {
    const opkPriv = x25519.utils.randomPrivateKey();
    const opkPub = x25519.getPublicKey(opkPriv);
    const pubB64 = toBase64(opkPub);
    oneTimePreKeysMap[i] = {
      keyId: i,
      privateKey: toBase64(opkPriv),
      publicKey: pubB64,
    };
    oneTimePreKeysPublic.push({ keyId: i, publicKey: pubB64 });
  }

  const localState: LocalDeviceCryptoState = {
    deviceId: null,
    deviceName,
    deviceType,
    identityPrivateKey: toBase64(ikPriv),
    identityPublicKey: toBase64(ikPub),
    signingPrivateKey: toBase64(skPriv),
    signingPublicKey: toBase64(skPub),
    signedPreKey: {
      keyId: 1,
      privateKey: toBase64(spkPriv),
      publicKey: toBase64(spkPub),
      signature: toBase64(spkSig),
      createdAt: new Date().toISOString(),
    },
    oneTimePreKeys: oneTimePreKeysMap,
    nextPreKeyId: opkCount + 1,
  };

  const registrationPayload: DeviceRegistrationKeys = {
    deviceName,
    deviceType,
    identityKeyPublic: localState.identityPublicKey,
    signingKeyPublic: localState.signingPublicKey,
    signedPreKey: {
      keyId: 1,
      publicKey: localState.signedPreKey.publicKey,
      signature: localState.signedPreKey.signature,
    },
    oneTimePreKeys: oneTimePreKeysPublic,
  };

  return { localState, registrationPayload };
}

export function generateBatchOneTimePreKeys(
  localState: LocalDeviceCryptoState,
  count = 20,
): {
  updatedState: LocalDeviceCryptoState;
  publicPreKeys: Array<{ keyId: number; publicKey: string }>;
} {
  const nextMap = { ...localState.oneTimePreKeys };
  const publicPreKeys: Array<{ keyId: number; publicKey: string }> = [];
  let cursor = localState.nextPreKeyId;

  for (let i = 0; i < count; i++) {
    const priv = x25519.utils.randomPrivateKey();
    const pubB64 = toBase64(x25519.getPublicKey(priv));
    nextMap[cursor] = {
      keyId: cursor,
      privateKey: toBase64(priv),
      publicKey: pubB64,
    };
    publicPreKeys.push({ keyId: cursor, publicKey: pubB64 });
    cursor += 1;
  }

  return {
    updatedState: {
      ...localState,
      oneTimePreKeys: nextMap,
      nextPreKeyId: cursor,
    },
    publicPreKeys,
  };
}

export function rotateSignedPreKey(localState: LocalDeviceCryptoState): {
  updatedState: LocalDeviceCryptoState;
  publicSignedPreKey: { keyId: number; publicKey: string; signature: string };
} {
  const nextKeyId = localState.signedPreKey.keyId + 1;
  const spkPriv = x25519.utils.randomPrivateKey();
  const spkPub = x25519.getPublicKey(spkPriv);
  const spkSig = ed25519.sign(spkPub, fromBase64(localState.signingPrivateKey));

  const publicSignedPreKey = {
    keyId: nextKeyId,
    publicKey: toBase64(spkPub),
    signature: toBase64(spkSig),
  };

  return {
    updatedState: {
      ...localState,
      signedPreKey: {
        ...publicSignedPreKey,
        privateKey: toBase64(spkPriv),
        createdAt: new Date().toISOString(),
      },
    },
    publicSignedPreKey,
  };
}

export function generateRecoveryKey(): {
  recoveryKey: string;
  recoveryVerifier: string;
} {
  const raw = randomBytes(32);
  const hex = bytesToHex(raw).toUpperCase();
  const groups = hex.match(/.{1,4}/g) ?? [hex];
  const recoveryKey = `HEYVO-${groups.slice(0, 8).join('-')}`;
  const recoveryVerifier = deriveRecoveryVerifier(recoveryKey);
  return { recoveryKey, recoveryVerifier };
}

export function deriveRecoveryVerifier(recoveryKey: string): string {
  const normalized = recoveryKey.trim().toUpperCase();
  const derived = hkdf(
    sha256,
    utf8ToBytes(normalized),
    utf8ToBytes('aevra-recovery-salt-v1'),
    utf8ToBytes('aevra-recovery-auth-verifier'),
    32,
  );
  return toBase64(derived);
}

export function computeSafetyNumber(
  userAId: string,
  userAIdentityPub: string,
  userBId: string,
  userBIdentityPub: string,
): { numericCode: string; compactHex: string } {
  const pairs = [
    `${userAId}:${userAIdentityPub}`,
    `${userBId}:${userBIdentityPub}`,
  ].sort();

  let digest = sha256(utf8ToBytes(`AEVRA_SAFETY_V1|${pairs[0]}|${pairs[1]}`));
  for (let i = 0; i < 64; i++) {
    digest = sha256(concatBytes(digest, utf8ToBytes(pairs[i % 2])));
  }

  let digits = '';
  for (let i = 0; i < 12; i++) {
    const offset = (i * 2) % 30;
    const val = ((digest[offset] << 8) | digest[offset + 1]) + digest[(offset + 2) % 32] * 7;
    digits += String(val % 100000).padStart(5, '0');
  }

  const grouped = digits.match(/.{1,5}/g)?.join(' ') ?? digits;
  return {
    numericCode: grouped,
    compactHex: bytesToHex(digest).slice(0, 32),
  };
}

function kdfRootKey(
  rootKey: Uint8Array,
  dhOut: Uint8Array,
): { nextRootKey: Uint8Array; chainKey: Uint8Array } {
  const derived = hkdf(sha256, dhOut, rootKey, RATCHET_ROOT_INFO, 64);
  return {
    nextRootKey: derived.slice(0, 32),
    chainKey: derived.slice(32, 64),
  };
}

function kdfChainKey(chainKey: Uint8Array): {
  nextChainKey: Uint8Array;
  messageKey: Uint8Array;
} {
  const messageKey = hmac(sha256, chainKey, new Uint8Array([0x01]));
  const nextChainKey = hmac(sha256, chainKey, new Uint8Array([0x02]));
  return { nextChainKey, messageKey };
}

export function verifySignedPreKey(bundle: PreKeyBundlePublic): boolean {
  try {
    return ed25519.verify(
      fromBase64(bundle.signedPreKey.signature),
      fromBase64(bundle.signedPreKey.publicKey),
      fromBase64(bundle.signingKeyPublic),
    );
  } catch {
    return false;
  }
}

export function initiateX3DHSession(
  local: LocalDeviceCryptoState,
  targetUserId: string,
  remoteBundle: PreKeyBundlePublic,
): DoubleRatchetSessionState {
  if (!verifySignedPreKey(remoteBundle)) {
    throw new Error('Remote device signed prekey signature verification failed.');
  }

  const ikAPriv = fromBase64(local.identityPrivateKey);
  const ikBPub = fromBase64(remoteBundle.identityKeyPublic);
  const spkBPub = fromBase64(remoteBundle.signedPreKey.publicKey);

  const ekAPriv = x25519.utils.randomPrivateKey();
  const ekAPub = x25519.getPublicKey(ekAPriv);

  const dh1 = x25519.getSharedSecret(ikAPriv, spkBPub);
  const dh2 = x25519.getSharedSecret(ekAPriv, ikBPub);
  const dh3 = x25519.getSharedSecret(ekAPriv, spkBPub);

  const ikm = remoteBundle.oneTimePreKey
    ? concatBytes(
        dh1,
        dh2,
        dh3,
        x25519.getSharedSecret(ekAPriv, fromBase64(remoteBundle.oneTimePreKey.publicKey)),
      )
    : concatBytes(dh1, dh2, dh3);

  const sharedRoot = hkdf(sha256, ikm, new Uint8Array(32), X3DH_INFO, 32);

  const dhSendPriv = x25519.utils.randomPrivateKey();
  const dhSendPub = x25519.getPublicKey(dhSendPriv);
  const { nextRootKey, chainKey } = kdfRootKey(
    sharedRoot,
    x25519.getSharedSecret(dhSendPriv, spkBPub),
  );

  return {
    peerUserId: targetUserId,
    peerDeviceId: remoteBundle.deviceId,
    peerIdentityPublicKey: remoteBundle.identityKeyPublic,
    peerSigningPublicKey: remoteBundle.signingKeyPublic,
    rootKey: toBase64(nextRootKey),
    sendingChainKey: toBase64(chainKey),
    receivingChainKey: null,
    dhSendPrivate: toBase64(dhSendPriv),
    dhSendPublic: toBase64(dhSendPub),
    dhRecvPublic: remoteBundle.signedPreKey.publicKey,
    sendMessageNumber: 0,
    recvMessageNumber: 0,
    previousSendChainLength: 0,
    skippedMessageKeys: {},
    pendingX3dhEphemeralPublicKey: toBase64(ekAPub),
    pendingX3dhOneTimePreKeyId: remoteBundle.oneTimePreKey?.keyId,
  };
}

export function acceptX3DHSession(
  local: LocalDeviceCryptoState,
  senderUserId: string,
  envelope: EncryptedDeviceEnvelope,
): DoubleRatchetSessionState {
  if (!envelope.ephemeralPublicKey) {
    throw new Error('Cannot initialize X3DH receiving session without ephemeralPublicKey.');
  }

  const ikBPriv = fromBase64(local.identityPrivateKey);
  const spkBPriv = fromBase64(local.signedPreKey.privateKey);
  const ikAPub = fromBase64(envelope.senderIdentityPublicKey);
  const ekAPub = fromBase64(envelope.ephemeralPublicKey);

  const dh1 = x25519.getSharedSecret(spkBPriv, ikAPub);
  const dh2 = x25519.getSharedSecret(ikBPriv, ekAPub);
  const dh3 = x25519.getSharedSecret(spkBPriv, ekAPub);

  let ikm = concatBytes(dh1, dh2, dh3);
  if (envelope.usedOneTimePreKeyId !== undefined) {
    const opk = local.oneTimePreKeys[envelope.usedOneTimePreKeyId];
    if (opk) {
      const dh4 = x25519.getSharedSecret(fromBase64(opk.privateKey), ekAPub);
      ikm = concatBytes(ikm, dh4);
    }
  }

  const sharedRoot = hkdf(sha256, ikm, new Uint8Array(32), X3DH_INFO, 32);

  return {
    peerUserId: senderUserId,
    peerDeviceId: envelope.senderDeviceId,
    peerIdentityPublicKey: envelope.senderIdentityPublicKey,
    peerSigningPublicKey: envelope.senderSigningPublicKey,
    rootKey: toBase64(sharedRoot),
    sendingChainKey: null,
    receivingChainKey: null,
    dhSendPrivate: local.signedPreKey.privateKey,
    dhSendPublic: local.signedPreKey.publicKey,
    dhRecvPublic: null,
    sendMessageNumber: 0,
    recvMessageNumber: 0,
    previousSendChainLength: 0,
    skippedMessageKeys: {},
  };
}

function buildEnvelopeAad(
  senderDeviceId: string,
  targetDeviceId: string,
  dhPublicKey: string,
  previousChainLength: number,
  messageNumber: number,
): Uint8Array {
  return utf8ToBytes(
    `AEVRA_AAD_V1|${senderDeviceId}|${targetDeviceId}|${dhPublicKey}|${previousChainLength}|${messageNumber}`,
  );
}

async function aesGcmEncrypt(
  keyBytes: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array,
): Promise<{ iv: string; ciphertext: string }> {
  const iv = randomBytes(12);
  const encrypted = gcm(keyBytes, iv, aad).encrypt(plaintext);
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(encrypted),
  };
}

async function aesGcmDecrypt(
  keyBytes: Uint8Array,
  ivB64: string,
  ciphertextB64: string,
  aad: Uint8Array,
): Promise<Uint8Array> {
  const iv = fromBase64(ivB64);
  const cipherBytes = fromBase64(ciphertextB64);
  return gcm(keyBytes, iv, aad).decrypt(cipherBytes);
}

export async function ratchetEncryptMessage(params: {
  local: LocalDeviceCryptoState;
  session: DoubleRatchetSessionState;
  plaintext: string;
}): Promise<{
  envelope: EncryptedDeviceEnvelope;
  nextSession: DoubleRatchetSessionState;
}> {
  const session: DoubleRatchetSessionState = {
    ...params.session,
    skippedMessageKeys: { ...params.session.skippedMessageKeys },
  };

  if (!session.sendingChainKey) {
    if (!session.dhRecvPublic) {
      throw new Error('Ratchet session missing remote DH public key');
    }
    session.previousSendChainLength = session.sendMessageNumber;
    session.sendMessageNumber = 0;
    const newPriv = x25519.utils.randomPrivateKey();
    const newPub = x25519.getPublicKey(newPriv);
    const { nextRootKey, chainKey } = kdfRootKey(
      fromBase64(session.rootKey),
      x25519.getSharedSecret(newPriv, fromBase64(session.dhRecvPublic)),
    );
    session.rootKey = toBase64(nextRootKey);
    session.sendingChainKey = toBase64(chainKey);
    session.dhSendPrivate = toBase64(newPriv);
    session.dhSendPublic = toBase64(newPub);
  }

  const { nextChainKey, messageKey } = kdfChainKey(fromBase64(session.sendingChainKey));
  session.sendingChainKey = toBase64(nextChainKey);

  const msgNum = session.sendMessageNumber;
  session.sendMessageNumber += 1;

  const senderDeviceId = params.local.deviceId ?? 'pending-device';
  const aad = buildEnvelopeAad(
    senderDeviceId,
    session.peerDeviceId,
    session.dhSendPublic,
    session.previousSendChainLength,
    msgNum,
  );

  const { iv, ciphertext } = await aesGcmEncrypt(messageKey, utf8ToBytes(params.plaintext), aad);

  const envelope: EncryptedDeviceEnvelope = {
    targetUserId: session.peerUserId,
    targetDeviceId: session.peerDeviceId,
    senderDeviceId,
    encryptionVersion: 'aevra-x3dh-dr-v1',
    ...(session.pendingX3dhEphemeralPublicKey
      ? {
          ephemeralPublicKey: session.pendingX3dhEphemeralPublicKey,
          usedOneTimePreKeyId: session.pendingX3dhOneTimePreKeyId,
        }
      : {}),
    senderIdentityPublicKey: params.local.identityPublicKey,
    senderSigningPublicKey: params.local.signingPublicKey,
    ratchetHeader: {
      dhPublicKey: session.dhSendPublic,
      previousChainLength: session.previousSendChainLength,
      messageNumber: msgNum,
    },
    iv,
    ciphertext,
  };

  return { envelope, nextSession: session };
}

function skipMessageKeys(session: DoubleRatchetSessionState, until: number): void {
  if (!session.receivingChainKey || !session.dhRecvPublic) return;
  if (session.recvMessageNumber + MAX_SKIP < until) {
    throw new Error('Too many skipped messages in ratchet chain.');
  }
  let chainKey = fromBase64(session.receivingChainKey);
  while (session.recvMessageNumber < until) {
    const { nextChainKey, messageKey } = kdfChainKey(chainKey);
    chainKey = nextChainKey;
    const keyId = `${session.dhRecvPublic}:${session.recvMessageNumber}`;
    session.skippedMessageKeys[keyId] = toBase64(messageKey);
    session.recvMessageNumber += 1;
  }
  session.receivingChainKey = toBase64(chainKey);
}

export async function ratchetDecryptMessage(params: {
  session: DoubleRatchetSessionState;
  envelope: EncryptedDeviceEnvelope;
}): Promise<{
  plaintext: string;
  nextSession: DoubleRatchetSessionState;
}> {
  const session: DoubleRatchetSessionState = {
    ...params.session,
    skippedMessageKeys: { ...params.session.skippedMessageKeys },
  };
  if (params.envelope.encryptionVersion !== 'aevra-x3dh-dr-v1') {
    throw new Error('Unsupported message encryption version.');
  }
  const { ratchetHeader } = params.envelope;
  const aad = buildEnvelopeAad(
    params.envelope.senderDeviceId,
    params.envelope.targetDeviceId,
    ratchetHeader.dhPublicKey,
    ratchetHeader.previousChainLength,
    ratchetHeader.messageNumber,
  );

  const skippedKeyId = `${ratchetHeader.dhPublicKey}:${ratchetHeader.messageNumber}`;
  if (session.skippedMessageKeys[skippedKeyId]) {
    const mk = fromBase64(session.skippedMessageKeys[skippedKeyId]);
    delete session.skippedMessageKeys[skippedKeyId];
    const plainBytes = await aesGcmDecrypt(mk, params.envelope.iv, params.envelope.ciphertext, aad);
    return { plaintext: bytesToUtf8(plainBytes), nextSession: session };
  }

  if (
    ratchetHeader.dhPublicKey === session.dhRecvPublic &&
    ratchetHeader.messageNumber < session.recvMessageNumber
  ) {
    throw new Error('Replay or duplicate message key already consumed.');
  }

  if (ratchetHeader.dhPublicKey !== session.dhRecvPublic) {
    skipMessageKeys(session, ratchetHeader.previousChainLength);

    session.previousSendChainLength = session.sendMessageNumber;
    session.sendMessageNumber = 0;
    session.recvMessageNumber = 0;
    session.dhRecvPublic = ratchetHeader.dhPublicKey;

    const dhRecvSecret = x25519.getSharedSecret(
      fromBase64(session.dhSendPrivate),
      fromBase64(session.dhRecvPublic),
    );
    const step1 = kdfRootKey(fromBase64(session.rootKey), dhRecvSecret);
    session.rootKey = toBase64(step1.nextRootKey);
    session.receivingChainKey = toBase64(step1.chainKey);
    session.sendingChainKey = null;
    delete session.pendingX3dhEphemeralPublicKey;
    delete session.pendingX3dhOneTimePreKeyId;
  }

  skipMessageKeys(session, ratchetHeader.messageNumber);
  if (!session.receivingChainKey) {
    throw new Error('Missing receiving chain key during decryption.');
  }
  const { nextChainKey, messageKey } = kdfChainKey(fromBase64(session.receivingChainKey));
  session.receivingChainKey = toBase64(nextChainKey);
  session.recvMessageNumber += 1;

  const plainBytes = await aesGcmDecrypt(
    messageKey,
    params.envelope.iv,
    params.envelope.ciphertext,
    aad,
  );

  return { plaintext: bytesToUtf8(plainBytes), nextSession: session };
}
