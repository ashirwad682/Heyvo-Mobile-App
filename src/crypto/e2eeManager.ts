/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type {
  DecryptedMessageContent,
  EncryptedDeviceEnvelope,
  EncryptedMessageRecord,
  PreKeyBundlePublic,
} from '@aevra/shared';
import { api } from '../services/api';
import {
  clearOtherAccountSecrets,
  deleteEncryptedSecret,
  getEncryptedSecret,
  getMeta,
  getTrustedIdentity,
  listTrustedIdentitiesForUser,
  putEncryptedSecret,
  saveTrustedIdentity,
  setMeta,
} from './keystore';
import {
  acceptX3DHSession,
  computeSafetyNumber,
  generateBatchOneTimePreKeys,
  generateDeviceKeyMaterial,
  initiateX3DHSession,
  ratchetDecryptMessage,
  ratchetEncryptMessage,
  rotateSignedPreKey,
  type DoubleRatchetSessionState,
  type LocalDeviceCryptoState,
} from './protocol';

const DEVICE_STATE_KEY = 'local_device_crypto_v1';
const SESSION_PREFIX = 'ratchet_session:';
const MSG_CACHE_PREFIX = 'decrypted_msg:';
const SIGNED_PREKEY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface CachedDecryptedRecord {
  content: DecryptedMessageContent;
  editedAt: string | null;
}

const sessionLocks = new Map<string, Promise<void>>();

async function withSessionLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const previous = sessionLocks.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => gate);
  sessionLocks.set(lockKey, chained);

  await previous;
  try {
    return await task();
  } finally {
    release();
    if (sessionLocks.get(lockKey) === chained) {
      sessionLocks.delete(lockKey);
    }
  }
}

export interface IdentityChangeAlert {
  userId: string;
  deviceId: string;
  previousFingerprint: string;
  newFingerprint: string;
}

export async function getLocalDeviceState(): Promise<LocalDeviceCryptoState | null> {
  return getEncryptedSecret<LocalDeviceCryptoState>(DEVICE_STATE_KEY);
}

export async function saveLocalDeviceState(state: LocalDeviceCryptoState): Promise<void> {
  await putEncryptedSecret(DEVICE_STATE_KEY, state);
  if (state.deviceId) {
    await setMeta('current_device_id', state.deviceId);
  }
}

export async function getStoredDeviceId(): Promise<string | null> {
  const metaId = await getMeta('current_device_id');
  if (metaId) return metaId;
  const state = await getLocalDeviceState();
  return state?.deviceId ?? null;
}

export async function createPendingDeviceKeys(customDeviceName?: string) {
  const { localState, registrationPayload } = generateDeviceKeyMaterial(customDeviceName);
  await saveLocalDeviceState(localState);
  return { localState, registrationPayload };
}

export async function bindDeviceIdToLocalState(deviceId: string, ownerUserId?: string): Promise<void> {
  if (ownerUserId) {
    const previousOwner = await getMeta('owner_user_id');
    if (previousOwner && previousOwner !== ownerUserId) {
      await clearOtherAccountSecrets(DEVICE_STATE_KEY);
    }
    await setMeta('owner_user_id', ownerUserId);
  }
  await withSessionLock('local_device_state', async () => {
    const state = await getLocalDeviceState();
    if (!state) return;
    await saveLocalDeviceState({ ...state, deviceId });
  });
}

export async function checkAndReplenishPreKeys(): Promise<void> {
  const initialState = await getLocalDeviceState();
  if (!initialState || !initialState.deviceId) return;

  try {
    let res: { ok: boolean; remainingOneTimePreKeys: number };
    try {
      res = await api.post<{ ok: boolean; remainingOneTimePreKeys: number }>(
        '/keys/upload-prekeys',
        {},
      );
    } catch {
      // Offline or server unreachable — skip replenishment silently and retry on reconnect
      return;
    }

    const spkAge = initialState.signedPreKey.createdAt
      ? Date.now() - new Date(initialState.signedPreKey.createdAt).getTime()
      : SIGNED_PREKEY_MAX_AGE_MS + 1;
    const needsSpkRotate = spkAge > SIGNED_PREKEY_MAX_AGE_MS;
    const needsOpks = res.remainingOneTimePreKeys < 8;

    if (!needsSpkRotate && !needsOpks) return;

    let publicSignedPreKey: { keyId: number; publicKey: string; signature: string } | undefined;
    let publicPreKeys: Array<{ keyId: number; publicKey: string }> | undefined;

    await withSessionLock('local_device_state', async () => {
      let state = await getLocalDeviceState();
      if (!state || !state.deviceId) return;

      if (needsSpkRotate) {
        const rotated = rotateSignedPreKey(state);
        state = rotated.updatedState;
        publicSignedPreKey = rotated.publicSignedPreKey;
      }

      if (needsOpks) {
        const batch = generateBatchOneTimePreKeys(state, 20);
        state = batch.updatedState;
        publicPreKeys = batch.publicPreKeys;
      }

      // Save local state before uploading, so keys are never lost even if the upload fails
      await saveLocalDeviceState(state);
    });

    if (!publicSignedPreKey && !publicPreKeys) return;
    try {
      await api.post('/keys/upload-prekeys', {
        ...(publicSignedPreKey ? { signedPreKey: publicSignedPreKey } : {}),
        ...(publicPreKeys ? { oneTimePreKeys: publicPreKeys } : {}),
      });
    } catch {
      // Upload failed (network issue) — local keys are saved, they'll be re-uploaded next sync
    }
  } catch {
    // Non-fatal prekey sync check
  }
}

async function getOrEstablishRatchetSession(
  local: LocalDeviceCryptoState,
  myUserId: string,
  targetUserId: string,
  targetDeviceId: string,
  remoteIdentityPublicKey: string,
): Promise<{
  session: DoubleRatchetSessionState;
  identityChanged: IdentityChangeAlert | null;
}> {
  const sessionKey = `${SESSION_PREFIX}${targetUserId}:${targetDeviceId}`;
  const existing = await getEncryptedSecret<DoubleRatchetSessionState>(sessionKey);

  const pinned = await getTrustedIdentity(targetUserId, targetDeviceId);
  let identityChanged: IdentityChangeAlert | null = null;
  const newFingerprint = computeSafetyNumber(
    myUserId,
    local.identityPublicKey,
    targetUserId,
    remoteIdentityPublicKey,
  ).compactHex;

  if (pinned && pinned.identityKeyPublic !== remoteIdentityPublicKey) {
    identityChanged = {
      userId: targetUserId,
      deviceId: targetDeviceId,
      previousFingerprint: pinned.fingerprint,
      newFingerprint,
    };
    await saveTrustedIdentity({
      key: `${targetUserId}:${targetDeviceId}`,
      userId: targetUserId,
      deviceId: targetDeviceId,
      identityKeyPublic: remoteIdentityPublicKey,
      signingKeyPublic: pinned.signingKeyPublic,
      fingerprint: newFingerprint,
      verified: false,
      updatedAt: new Date().toISOString(),
    });
    await deleteEncryptedSecret(sessionKey);
  } else if (existing && existing.peerIdentityPublicKey === remoteIdentityPublicKey) {
    return { session: existing, identityChanged: null };
  }

  const claimed = await api.post<{ bundle: PreKeyBundlePublic }>('/keys/claim-prekey', {
    targetUserId,
    targetDeviceId,
  });

  if (!pinned) {
    await saveTrustedIdentity({
      key: `${targetUserId}:${targetDeviceId}`,
      userId: targetUserId,
      deviceId: targetDeviceId,
      identityKeyPublic: claimed.bundle.identityKeyPublic,
      signingKeyPublic: claimed.bundle.signingKeyPublic,
      fingerprint: newFingerprint,
      verified: false,
      updatedAt: new Date().toISOString(),
    });
  }

  const session = initiateX3DHSession(local, targetUserId, claimed.bundle);
  await putEncryptedSecret(sessionKey, session);
  return { session, identityChanged };
}

export async function encryptMessageForConversation(params: {
  myUserId: string;
  peerUserId: string;
  content: DecryptedMessageContent;
}): Promise<{
  envelopes: EncryptedDeviceEnvelope[];
  identityAlerts: IdentityChangeAlert[];
}> {
  const local = await getLocalDeviceState();
  if (!local || !local.deviceId) {
    throw new Error('Local cryptographic identity is missing on this device.');
  }

  const [peerKeysRes, myKeysRes] = await Promise.all([
    api.get<{
      userId: string;
      devices: Array<{
        deviceId: string;
        identityKeyPublic: string;
        signingKeyPublic: string;
      }>;
    }>(`/keys/${params.peerUserId}`),
    api.get<{
      userId: string;
      devices: Array<{
        deviceId: string;
        identityKeyPublic: string;
        signingKeyPublic: string;
      }>;
    }>(`/keys/${params.myUserId}`),
  ]);

  const targets: Array<{ userId: string; deviceId: string; identityKeyPublic: string }> = [];
  for (const d of peerKeysRes.devices) {
    targets.push({
      userId: params.peerUserId,
      deviceId: d.deviceId,
      identityKeyPublic: d.identityKeyPublic,
    });
  }
  for (const d of myKeysRes.devices) {
    if (d.deviceId === local.deviceId) continue;
    targets.push({
      userId: params.myUserId,
      deviceId: d.deviceId,
      identityKeyPublic: d.identityKeyPublic,
    });
  }

  if (peerKeysRes.devices.length === 0) {
    throw new Error('Recipient has no active encrypted devices.');
  }

  const plaintext = JSON.stringify(params.content);
  const envelopes: EncryptedDeviceEnvelope[] = [];
  const identityAlerts: IdentityChangeAlert[] = [];

  const results = await Promise.allSettled(
    targets.map(async (target) => {
      return withSessionLock(`ratchet:${target.userId}:${target.deviceId}`, async () => {
        const { session, identityChanged } = await getOrEstablishRatchetSession(
          local,
          params.myUserId,
          target.userId,
          target.deviceId,
          target.identityKeyPublic,
        );

        const { envelope, nextSession } = await ratchetEncryptMessage({
          local,
          session,
          plaintext,
        });

        await putEncryptedSecret(`${SESSION_PREFIX}${target.userId}:${target.deviceId}`, nextSession);
        return { envelope, identityChanged };
      });
    }),
  );

  for (const res of results) {
    if (res.status === 'fulfilled') {
      envelopes.push(res.value.envelope);
      if (res.value.identityChanged) {
        identityAlerts.push(res.value.identityChanged);
      }
    } else {
      console.warn('[E2EE] Skipped envelope generation for target device:', res.reason);
    }
  }

  const peerEnvelopes = envelopes.filter((e) => e.targetUserId === params.peerUserId);
  if (peerEnvelopes.length === 0) {
    throw new Error('Failed to encrypt message for any recipient device.');
  }

  return { envelopes, identityAlerts };
}

export async function cacheDecryptedMessage(
  messageId: string,
  content: DecryptedMessageContent,
  editedAt: string | null = null,
): Promise<void> {
  await putEncryptedSecret<CachedDecryptedRecord>(`${MSG_CACHE_PREFIX}${messageId}`, {
    content,
    editedAt,
  });
}

export async function getCachedDecryptedMessage(
  messageId: string,
  expectedEditedAt: string | null = null,
): Promise<DecryptedMessageContent | null> {
  const cached = await getEncryptedSecret<CachedDecryptedRecord | DecryptedMessageContent>(
    `${MSG_CACHE_PREFIX}${messageId}`,
  );
  if (!cached) return null;
  if ('content' in cached) {
    if (expectedEditedAt && cached.editedAt !== expectedEditedAt) {
      return null;
    }
    return cached.content;
  }
  return expectedEditedAt ? null : cached;
}

export async function deleteCachedDecryptedMessage(messageId: string): Promise<void> {
  await deleteEncryptedSecret(`${MSG_CACHE_PREFIX}${messageId}`);
}

export async function purgeExpiredCachedMessages(messageIds: string[]): Promise<void> {
  await Promise.allSettled(messageIds.map((id) => deleteCachedDecryptedMessage(id)));
}

export async function decryptIncomingMessage(
  record: EncryptedMessageRecord,
  myUserId?: string,
): Promise<{
  content: DecryptedMessageContent | null;
  identityChanged: IdentityChangeAlert | null;
  error?: string;
}> {
  const isExpiredOrDeleted =
    Boolean(record.deletedAt || record.expiredAt || record.messageMetadata?.isDeletedForEveryone) ||
    record.expirationStatus === 'expired' ||
    (record.expiresAt != null && new Date(record.expiresAt).getTime() <= Date.now());

  if (isExpiredOrDeleted) {
    await deleteCachedDecryptedMessage(record.id);
    return { content: null, identityChanged: null };
  }

  const recordEditedAt = record.editedAt ?? record.messageMetadata?.editedAt ?? null;
  const cached = await getCachedDecryptedMessage(record.id, recordEditedAt);
  if (cached) {
    return { content: cached, identityChanged: null };
  }

  const localOwnerId = myUserId || (await getMeta('owner_user_id'));
  const isSenderMine = Boolean(localOwnerId && record.senderId === localOwnerId);

  const envelope = record.envelope;
  if (!envelope) {
    if (isSenderMine) {
      return { content: null, identityChanged: null };
    }
    return {
      content: null,
      identityChanged: null,
      error: 'Encrypted for a different device.',
    };
  }

  const sessionKey = `${SESSION_PREFIX}${record.senderId}:${envelope.senderDeviceId}`;
  return withSessionLock(`ratchet:${record.senderId}:${envelope.senderDeviceId}`, async () => {
    const cachedAfterLock = await getCachedDecryptedMessage(record.id, recordEditedAt);
    if (cachedAfterLock) {
      return { content: cachedAfterLock, identityChanged: null };
    }

    const local = await getLocalDeviceState();
    if (!local || !local.deviceId) {
      return { content: null, identityChanged: null, error: 'Device key unavailable.' };
    }

    if (envelope.targetDeviceId !== local.deviceId) {
      if (isSenderMine) {
        return { content: null, identityChanged: null };
      }
      return {
        content: null,
        identityChanged: null,
        error: 'Envelope is addressed to a different device.',
      };
    }

    let session = await getEncryptedSecret<DoubleRatchetSessionState>(sessionKey);
    let identityChanged: IdentityChangeAlert | null = null;

    const pinned = await getTrustedIdentity(record.senderId, envelope.senderDeviceId);
    const localUserId = myUserId || (await getMeta('owner_user_id')) || local.deviceId;
    const currentFp = computeSafetyNumber(
      localUserId,
      local.identityPublicKey,
      record.senderId,
      envelope.senderIdentityPublicKey,
    ).compactHex;

    if (pinned && pinned.identityKeyPublic !== envelope.senderIdentityPublicKey) {
      identityChanged = {
        userId: record.senderId,
        deviceId: envelope.senderDeviceId,
        previousFingerprint: pinned.fingerprint,
        newFingerprint: currentFp,
      };
      await saveTrustedIdentity({
        key: `${record.senderId}:${envelope.senderDeviceId}`,
        userId: record.senderId,
        deviceId: envelope.senderDeviceId,
        identityKeyPublic: envelope.senderIdentityPublicKey,
        signingKeyPublic: envelope.senderSigningPublicKey,
        fingerprint: currentFp,
        verified: false,
        updatedAt: new Date().toISOString(),
      });
      session = null;
    } else if (!pinned) {
      await saveTrustedIdentity({
        key: `${record.senderId}:${envelope.senderDeviceId}`,
        userId: record.senderId,
        deviceId: envelope.senderDeviceId,
        identityKeyPublic: envelope.senderIdentityPublicKey,
        signingKeyPublic: envelope.senderSigningPublicKey,
        fingerprint: currentFp,
        verified: false,
        updatedAt: new Date().toISOString(),
      });
    }

    if (!session) {
      if (!envelope.ephemeralPublicKey) {
        return {
          content: null,
          identityChanged,
          error: 'Session key rotated before this device synced.',
        };
      }
      session = acceptX3DHSession(local, record.senderId, envelope);
    }

    const decryptAndPersist = async (candidateSession: DoubleRatchetSessionState) => {
      const { plaintext, nextSession } = await ratchetDecryptMessage({
        session: candidateSession,
        envelope,
      });
      await putEncryptedSecret(sessionKey, nextSession);
      if (envelope.usedOneTimePreKeyId !== undefined) {
        const consumedId = envelope.usedOneTimePreKeyId;
        await withSessionLock('local_device_state', async () => {
          const latestLocal = await getLocalDeviceState();
          if (latestLocal && latestLocal.oneTimePreKeys[consumedId]) {
            const nextOneTime = { ...latestLocal.oneTimePreKeys };
            delete nextOneTime[consumedId];
            await saveLocalDeviceState({ ...latestLocal, oneTimePreKeys: nextOneTime });
          }
        });
      }
      const parsed = JSON.parse(plaintext) as DecryptedMessageContent;
      await cacheDecryptedMessage(record.id, parsed, recordEditedAt);
      return parsed;
    };

    try {
      const parsed = await decryptAndPersist(session);
      return { content: parsed, identityChanged };
    } catch {
      if (envelope.ephemeralPublicKey) {
        try {
          const freshSession = acceptX3DHSession(local, record.senderId, envelope);
          const parsed = await decryptAndPersist(freshSession);
          return { content: parsed, identityChanged };
        } catch {
          // Fall through
        }
      }
      return {
        content: null,
        identityChanged,
        error: 'Unable to verify or decrypt message envelope.',
      };
    }
  });
}

export async function getContactSafetyInfo(
  myUserId: string,
  peerUserId: string,
): Promise<{
  safetyNumber: string;
  compactHex: string;
  allVerified: boolean;
  peerDevices: Array<{
    deviceId: string;
    deviceName: string;
    deviceType: string;
    identityKeyPublic: string;
    fingerprint: string;
    verified: boolean;
    identityChanged: boolean;
  }>;
}> {
  const local = await getLocalDeviceState();
  const res = await api.get<{
    userId: string;
    devices: Array<{
      deviceId: string;
      deviceName: string;
      deviceType: string;
      identityKeyPublic: string;
      signingKeyPublic: string;
      verifiedFingerprint: string | null;
    }>;
  }>(`/keys/${peerUserId}`);

  const pinnedList = await listTrustedIdentitiesForUser(peerUserId);
  const pinnedMap = new Map(pinnedList.map((p) => [p.deviceId, p]));

  const primaryPeerKey = res.devices[0]?.identityKeyPublic ?? '';
  const safety = computeSafetyNumber(
    myUserId,
    local?.identityPublicKey ?? '',
    peerUserId,
    primaryPeerKey,
  );

  const peerDevices = res.devices.map((d) => {
    const fp = computeSafetyNumber(
      myUserId,
      local?.identityPublicKey ?? '',
      peerUserId,
      d.identityKeyPublic,
    ).compactHex;
    const pinned = pinnedMap.get(d.deviceId);
    const changed = Boolean(pinned && pinned.identityKeyPublic !== d.identityKeyPublic);
    const verified = Boolean(d.verifiedFingerprint === fp || (pinned?.verified && !changed));
    return {
      deviceId: d.deviceId,
      deviceName: d.deviceName,
      deviceType: d.deviceType,
      identityKeyPublic: d.identityKeyPublic,
      fingerprint: fp,
      verified,
      identityChanged: changed,
    };
  });

  return {
    safetyNumber: safety.numericCode,
    compactHex: safety.compactHex,
    allVerified: peerDevices.length > 0 && peerDevices.every((d) => d.verified && !d.identityChanged),
    peerDevices,
  };
}

export async function markContactDevicesVerified(
  myUserId: string,
  peerUserId: string,
): Promise<void> {
  const info = await getContactSafetyInfo(myUserId, peerUserId);
  const res = await api.get<{
    devices: Array<{
      deviceId: string;
      identityKeyPublic: string;
      signingKeyPublic: string;
    }>;
  }>(`/keys/${peerUserId}`);

  for (const d of res.devices) {
    const devInfo = info.peerDevices.find((p) => p.deviceId === d.deviceId);
    if (!devInfo) continue;

    await api.post('/keys/verify-identity', {
      targetUserId: peerUserId,
      targetDeviceId: d.deviceId,
      verifiedFingerprint: devInfo.fingerprint,
    });

    await saveTrustedIdentity({
      key: `${peerUserId}:${d.deviceId}`,
      userId: peerUserId,
      deviceId: d.deviceId,
      identityKeyPublic: d.identityKeyPublic,
      signingKeyPublic: d.signingKeyPublic,
      fingerprint: devInfo.fingerprint,
      verified: true,
      updatedAt: new Date().toISOString(),
    });
  }
}
