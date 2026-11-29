import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllKeystoreData,
  decryptLocalBlob,
  encryptLocalBlob,
  getEncryptedSecret,
  putEncryptedSecret,
  resetKeystoreMemoryForTests,
} from '../crypto/keystore';
import { secureStore, setSecureDriverForTests } from '../crypto/secureStorage';
import {
  clearAllOfflineCache,
  enqueueOfflineMessage,
  loadOfflineQueue,
  removeOfflineQueuedMessage,
} from '../services/localCache';
import { hydrateAuthTokens, persistAuthTokens } from '../services/api';
import { validateServerUrl } from '../services/config';
import { DARK_PALETTE, LIGHT_PALETTE } from '../theme/tokens';
import { computeResponsiveMetrics } from '../theme/responsive';
import { normalizeToE164, resolvePhoneInput } from '../utils/phone';
import { canEditMessage, formatDurationClock, formatRemainingCountdown } from '../utils/time';

describe('HEYVO Mobile Core Security, Cache, Theme, and Parity Helpers', () => {
  beforeEach(async () => {
    setSecureDriverForTests(null);
    resetKeystoreMemoryForTests();
    await clearAllKeystoreData();
    await clearAllOfflineCache();
  });

  afterEach(() => {
    setSecureDriverForTests(null);
  });

  it('encrypts secrets & offline outbound messages under Keychain-backed AES-256-GCM', async () => {
    await putEncryptedSecret('device_key', { priv: 'secret-base64' });
    const loaded = await getEncryptedSecret<{ priv: string }>('device_key');
    expect(loaded?.priv).toBe('secret-base64');

    const sealed = await encryptLocalBlob('test_aad', { hello: 'world' });
    expect(sealed).not.toContain('world');
    expect(await decryptLocalBlob<{ hello: string }>('wrong_aad', sealed)).toBeNull();
    expect((await decryptLocalBlob<{ hello: string }>('test_aad', sealed))?.hello).toBe('world');

    await enqueueOfflineMessage({
      clientMessageId: 'msg-q-1',
      conversationId: 'conv-1',
      peerUserId: 'peer-1',
      content: { text: 'Queued offline hello', clientTimestamp: '2026-11-28T12:00:00Z', nonce: 'n1' },
      queuedAt: '2026-11-28T12:00:00Z',
      attempts: 1,
      status: 'pending',
    });

    const queue1 = await loadOfflineQueue();
    expect(queue1).toHaveLength(1);
    expect(queue1[0]?.content.text).toBe('Queued offline hello');

    await removeOfflineQueuedMessage('msg-q-1');
    expect(await loadOfflineQueue()).toHaveLength(0);
  });

  it('enforces 5-minute message edit window and disappearing/call clock formatters', () => {
    const sentAt = new Date('2026-11-28T12:00:00Z').toISOString();
    expect(
      canEditMessage({
        senderId: 'u1',
        myUserId: 'u1',
        sentAt,
        deletedAt: null,
        expiredAt: null,
        nowMs: new Date('2026-11-28T12:04:55Z').getTime(),
      }),
    ).toBe(true);

    expect(
      canEditMessage({
        senderId: 'u1',
        myUserId: 'u1',
        sentAt,
        deletedAt: null,
        expiredAt: null,
        nowMs: new Date('2026-11-28T12:05:05Z').getTime(),
      }),
    ).toBe(false);

    expect(
      canEditMessage({
        senderId: 'u2',
        myUserId: 'u1',
        sentAt,
        deletedAt: null,
        expiredAt: null,
        nowMs: new Date('2026-11-28T12:01:00Z').getTime(),
      }),
    ).toBe(false);

    expect(formatDurationClock(125)).toBe('02:05');
    expect(formatDurationClock(3665)).toBe('1:01:05');
    expect(formatRemainingCountdown('2026-11-28T12:00:25Z', new Date('2026-11-28T12:00:00Z').getTime())).toBe(
      '25s',
    );
  });

  it('normalizes phone numbers to E.164 and computes Crisp Azure/Midnight responsive metrics', () => {
    expect(normalizeToE164('+1', '4155550199')).toBe('+14155550199');
    expect(normalizeToE164('+91', '9876543210')).toBe('+919876543210');
    expect(normalizeToE164('+1', '123')).toBeNull();

    expect(LIGHT_PALETTE.primary).toBe('#2B7FFF');
    expect(LIGHT_PALETTE.bgPrimary).toBe('#F8FAFC');
    expect(DARK_PALETTE.primary).toBe('#3B82F6');
    expect(DARK_PALETTE.bgPrimary).toBe('#070B14');

    const phone = computeResponsiveMetrics(375, 812);
    expect(phone.showSplitPane).toBe(false);
    expect(phone.isCompactPhone).toBe(false);

    const compact = computeResponsiveMetrics(320, 568);
    expect(compact.isCompactPhone).toBe(true);

    const tablet = computeResponsiveMetrics(1024, 768);
    expect(tablet.showSplitPane).toBe(true);
    expect(tablet.isTablet).toBe(true);
  });

  it('handles missing Keychain entitlement (-34018) safely without masking real errors', async () => {
    const entitlementErr = Object.assign(
      new Error('Keychain access failed: A required entitlement is not present.'),
      { code: '-34018' },
    );
    setSecureDriverForTests({
      getItemAsync: async () => {
        throw entitlementErr;
      },
      setItemAsync: async () => {
        throw entitlementErr;
      },
      deleteItemAsync: async () => {
        throw entitlementErr;
      },
    });

    await persistAuthTokens('tok-a', 'tok-r');
    const tokens = await hydrateAuthTokens();
    expect(tokens.accessToken).toBe('tok-a');
    expect(tokens.refreshToken).toBe('tok-r');

    // Genuine Keychain failures without -34018 must still propagate cleanly
    setSecureDriverForTests({
      getItemAsync: async () => {
        throw new Error('Hardware keystore permanently locked');
      },
      setItemAsync: async () => undefined,
      deleteItemAsync: async () => undefined,
    });
    await expect(secureStore.getItem('probe')).rejects.toThrow('Hardware keystore permanently locked');
  });

  it('validates HTTPS enforcement while allowing loopback dev HTTP URLs', () => {
    expect(validateServerUrl('https://api.heyvo.example/')).toBe('https://api.heyvo.example');
    expect(validateServerUrl('http://127.0.0.1:4001/')).toBe('http://127.0.0.1:4001');
    expect(validateServerUrl('http://10.0.2.2:4001')).toBe('http://10.0.2.2:4001');
    expect(validateServerUrl('http://localhost:4001')).toBe('http://localhost:4001');

    const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__;
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    try {
      expect(validateServerUrl('http://10.0.2.2:4001')).toBe('http://10.0.2.2:4001');
      expect(() => validateServerUrl('http://remote.example.com:4001')).toThrow(
        'Production builds require an HTTPS server endpoint.',
      );
    } finally {
      (globalThis as { __DEV__?: boolean }).__DEV__ = prevDev;
    }
  });

  it('auto-resolves pasted international E.164 numbers and normalizes existing accounts cleanly', () => {
    expect(resolvePhoneInput('+1', '+916204938005')).toEqual({
      countryCode: '+91',
      nationalDigits: '6204938005',
    });
    expect(resolvePhoneInput('+91', '+1 415 555 0101')).toEqual({
      countryCode: '+1',
      nationalDigits: '4155550101',
    });
    expect(resolvePhoneInput('+91', '6204938005')).toEqual({
      countryCode: '+91',
      nationalDigits: '6204938005',
    });
    expect(normalizeToE164('+1', '+916204938005')).toBe('+916204938005');
  });
});
