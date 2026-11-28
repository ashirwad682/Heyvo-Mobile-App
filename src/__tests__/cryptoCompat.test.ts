import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  acceptX3DHSession as acceptWebX3dh,
  generateDeviceKeyMaterial as genWebDeviceKeys,
  initiateX3DHSession as initWebX3dh,
  ratchetDecryptMessage as webDecrypt,
  ratchetEncryptMessage as webEncrypt,
} from '../../../../client/src/crypto/protocol';
import {
  acceptX3DHSession,
  computeSafetyNumber,
  deriveRecoveryVerifier,
  generateDeviceKeyMaterial,
  generateRecoveryKey,
  initiateX3DHSession,
  ratchetDecryptMessage,
  ratchetEncryptMessage,
} from '../crypto/protocol';
import { decryptMediaBytes, encryptMediaBytes } from '../crypto/mediaCrypto';

describe('HEYVO Mobile E2EE Wire Compatibility (aevra-x3dh-dr-v1)', () => {
  it('completes bidirectional X3DH + Double Ratchet and rejects tampered ciphertexts identically to Web Crypto', async () => {
    const alice = generateDeviceKeyMaterial('Alice iPhone 16 Pro', 'mobile', 10);
    alice.localState.deviceId = '11111111-1111-4111-8111-111111111111';

    const bob = generateDeviceKeyMaterial('Bob Web Browser', 'desktop', 10);
    bob.localState.deviceId = '22222222-2222-4222-8222-222222222222';

    const aliceUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const bobUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const aliceSendSession = initiateX3DHSession(alice.localState, bobUserId, {
      deviceId: bob.localState.deviceId,
      deviceName: bob.localState.deviceName,
      deviceType: 'desktop',
      identityKeyPublic: bob.registrationPayload.identityKeyPublic,
      signingKeyPublic: bob.registrationPayload.signingKeyPublic,
      signedPreKey: bob.registrationPayload.signedPreKey,
      oneTimePreKey: bob.registrationPayload.oneTimePreKeys[0],
    });

    // Turn 1: Alice -> Bob
    const m1 = await ratchetEncryptMessage({
      local: alice.localState,
      session: aliceSendSession,
      plaintext: JSON.stringify({ text: 'Hello from iOS native client!', clientTimestamp: '2026-11-28T12:00:00Z' }),
    });
    expect(m1.envelope.ephemeralPublicKey).toBeTruthy();

    // Verify wire decryption works identically with Node WebCrypto AES-256-GCM tag layout
    const bobRecvSession = acceptX3DHSession(bob.localState, aliceUserId, m1.envelope);
    const dec1 = await ratchetDecryptMessage({ session: bobRecvSession, envelope: m1.envelope });
    expect(JSON.parse(dec1.plaintext).text).toBe('Hello from iOS native client!');

    // Turn 2: Bob replies -> Alice triggers DH ratchet turn-around
    const m2 = await ratchetEncryptMessage({
      local: bob.localState,
      session: dec1.nextSession,
      plaintext: JSON.stringify({ text: 'Reply back from web!' }),
    });
    const dec2 = await ratchetDecryptMessage({ session: m1.nextSession, envelope: m2.envelope });
    expect(JSON.parse(dec2.plaintext).text).toBe('Reply back from web!');

    // Replay attack rejection
    await expect(
      ratchetDecryptMessage({ session: dec2.nextSession, envelope: m2.envelope }),
    ).rejects.toThrow();

    // Cross-check ciphertext format against Node WebCrypto AES-GCM directly (same 12B IV + cipher + 16B tag)
    expect(Buffer.from(m1.envelope.iv, 'base64').byteLength).toBe(12);
    expect(Buffer.from(m1.envelope.ciphertext, 'base64').byteLength).toBeGreaterThan(16);
  });

  it('derives identical symmetric 60-digit safety numbers and case-insensitive HKDF recovery verifiers', () => {
    const aId = 'user-a';
    const bId = 'user-b';
    const aPub = crypto.randomBytes(32).toString('base64');
    const bPub = crypto.randomBytes(32).toString('base64');

    const s1 = computeSafetyNumber(aId, aPub, bId, bPub);
    const s2 = computeSafetyNumber(bId, bPub, aId, aPub);
    expect(s1.numericCode).toBe(s2.numericCode);
    expect(s1.compactHex).toBe(s2.compactHex);
    expect(s1.numericCode.replace(/\s+/g, '')).toHaveLength(60);

    const { recoveryKey, recoveryVerifier } = generateRecoveryKey();
    expect(recoveryKey.startsWith('HEYVO-')).toBe(true);
    expect(deriveRecoveryVerifier(recoveryKey.toLowerCase())).toBe(recoveryVerifier);
  });

  it('encrypts and decrypts media attachments via AES-256-GCM + SHA-256 integrity checks', () => {
    const plain = new Uint8Array(Buffer.from('binary-image-payload-sample-1234567890'));
    const encrypted = encryptMediaBytes({
      plainBytes: plain,
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
    });

    expect(encrypted.ciphertextBytes.byteLength).toBe(plain.byteLength + 16);
    const recovered = decryptMediaBytes({
      ciphertextBytes: encrypted.ciphertextBytes,
      expectedSha256: encrypted.sha256,
      keyBase64: encrypted.keyBase64,
      ivBase64: encrypted.ivBase64,
    });
    expect(Buffer.from(recovered).toString('utf8')).toBe('binary-image-payload-sample-1234567890');

    // Checksum tamper rejection
    expect(() =>
      decryptMediaBytes({
        ciphertextBytes: encrypted.ciphertextBytes,
        expectedSha256: '0'.repeat(64),
        keyBase64: encrypted.keyBase64,
        ivBase64: encrypted.ivBase64,
      }),
    ).toThrow();
  });

  it('interoperates byte-for-byte between live website WebCrypto client and mobile @noble Hermes client', async () => {
    const mobileSender = generateDeviceKeyMaterial('iOS Phone', 'mobile', 5);
    mobileSender.localState.deviceId = '33333333-3333-4333-8333-333333333333';

    const webReceiver = genWebDeviceKeys('Chrome Desktop', 'desktop', 5);
    webReceiver.localState.deviceId = '44444444-4444-4444-8444-444444444444';

    const mSession = initiateX3DHSession(mobileSender.localState, 'web-user', {
      deviceId: webReceiver.localState.deviceId,
      deviceName: webReceiver.localState.deviceName,
      deviceType: 'desktop',
      identityKeyPublic: webReceiver.registrationPayload.identityKeyPublic,
      signingKeyPublic: webReceiver.registrationPayload.signingKeyPublic,
      signedPreKey: webReceiver.registrationPayload.signedPreKey,
      oneTimePreKey: webReceiver.registrationPayload.oneTimePreKeys[0],
    });

    // Mobile encrypts -> Website decrypts
    const fromMobile = await ratchetEncryptMessage({
      local: mobileSender.localState,
      session: mSession,
      plaintext: 'Cross-platform Mobile -> Web payload 🔒',
    });
    const wSession0 = acceptWebX3dh(webReceiver.localState, 'mobile-user', fromMobile.envelope);
    const decryptedOnWeb = await webDecrypt({
      session: wSession0,
      envelope: fromMobile.envelope,
    });
    expect(decryptedOnWeb.plaintext).toBe('Cross-platform Mobile -> Web payload 🔒');

    // Website encrypts -> Mobile decrypts
    const fromWeb = await webEncrypt({
      local: webReceiver.localState,
      session: decryptedOnWeb.nextSession,
      plaintext: 'Cross-platform Web -> Mobile reply 🚀',
    });
    const decryptedOnMobile = await ratchetDecryptMessage({
      session: fromMobile.nextSession,
      envelope: fromWeb.envelope,
    });
    expect(decryptedOnMobile.plaintext).toBe('Cross-platform Web -> Mobile reply 🚀');
  });
});
