/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncryptedMessageRecord } from '@aevra/shared';
import { resetKeystoreMemoryForTests, clearAllKeystoreData } from '../crypto/keystore';
import { setSecureDriverForTests } from '../crypto/secureStorage';
import { clearAllOfflineCache } from '../services/localCache';
import { computeCallQualityFromStatsReport } from '../services/callMediaUtils';
import { useAuthStore } from '../store/useAuthStore';
import { useCallStore } from '../store/useCallStore';
import { useChatStore } from '../store/useChatStore';

vi.mock('../crypto/e2eeManager', () => ({
  encryptMessageForConversation: vi.fn(),
  decryptIncomingMessage: vi.fn().mockImplementation(async (record: EncryptedMessageRecord) => ({
    content: {
      text: `Decrypted:${record.id}`,
      clientTimestamp: record.sentAt,
      nonce: record.clientMessageId,
    },
    identityChanged: null,
  })),
  getStoredDeviceId: vi.fn().mockResolvedValue('mobile-device-1'),
  cacheDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  deleteCachedDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  purgeExpiredCachedMessages: vi.fn().mockResolvedValue(undefined),
  checkAndReplenishPreKeys: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/socket', () => ({
  getSocket: () => ({ connected: true, emit: vi.fn() }),
  emitSocketWithAck: vi.fn(),
  connectSocket: vi.fn(),
  disconnectSocket: vi.fn(),
  updateSocketAuthToken: vi.fn(),
  setSocketReconnectHandler: vi.fn(),
  setOnSocketCreatedHandler: vi.fn(),
  setOnForegroundResumeHandler: vi.fn(),
}));

describe('Live Typing Expiration, WebRTC Telemetry & Low-Bandwidth Toggle', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    setSecureDriverForTests(null);
    resetKeystoreMemoryForTests();
    await clearAllKeystoreData();
    await clearAllOfflineCache();
    useChatStore.getState().resetStore();
    useAuthStore.setState({
      user: {
        id: 'self-user-1',
        phoneNumber: '+919999999999',
        phoneVerified: true,
        username: 'shree',
        displayName: 'shree',
        avatarUrl: null,
        accountStatus: 'active',
        createdAt: new Date().toISOString(),
        privacySettings: {
          onlineStatusVisibility: 'everyone',
          lastSeenVisibility: 'everyone',
          readReceiptsEnabled: true,
        },
      },
      deviceId: 'mobile-device-1',
      isAuthenticated: true,
      isHydrated: true,
      isOfflineSession: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    useCallStore.setState({ activeCall: null, incomingCall: null, callError: null });
    setSecureDriverForTests(null);
  });

  it('auto-expires stale typing indicator after 5.5 seconds', () => {
    useChatStore.getState().handleTyping('conv-typing-1', true);
    expect(useChatStore.getState().typingByConversation['conv-typing-1']).toBe(true);

    vi.advanceTimersByTime(5499);
    expect(useChatStore.getState().typingByConversation['conv-typing-1']).toBe(true);

    vi.advanceTimersByTime(1);
    expect(useChatStore.getState().typingByConversation['conv-typing-1']).toBe(false);
  });

  it('clears active typing indicator immediately when peer message arrives', async () => {
    useChatStore.getState().handleTyping('conv-typing-2', true);
    expect(useChatStore.getState().typingByConversation['conv-typing-2']).toBe(true);

    const incomingMsg: EncryptedMessageRecord = {
      id: 'msg-stop-typing',
      conversationId: 'conv-typing-2',
      senderId: 'peer-user-2',
      senderDeviceId: 'web-device-2',
      sequenceNumber: 1,
      clientMessageId: 'client-stop-1',
      encryptionVersion: 'aevra-x3dh-dr-v1',
      messageType: 'text',
      envelope: null,
      messageMetadata: {
        replyToMessageId: null,
        clientTimestamp: new Date().toISOString(),
        isDeletedForEveryone: false,
      },
      createdAt: new Date().toISOString(),
      sentAt: new Date().toISOString(),
      firstViewedAt: null,
      expiresAt: null,
      expiredAt: null,
      expirationStatus: 'none',
      mediaIds: [],
      deletedAt: null,
      deliveryStatus: 'sent',
      deliveredAt: null,
      readAt: null,
      seenAt: null,
    };

    await useChatStore.getState().handleMessageReceived(incomingMsg);
    expect(useChatStore.getState().typingByConversation['conv-typing-2']).toBe(false);
  });

  it('extracts video FPS, UDP/TCP protocol, and ICE candidateType from RTCStatsReport', () => {
    const result = computeCallQualityFromStatsReport(
      [
        {
          id: 'in-video-1',
          type: 'inbound-rtp',
          kind: 'video',
          timestamp: 2000,
          bytesReceived: 240_000,
          packetsLost: 0,
          packetsReceived: 300,
          jitter: 0.008,
          framesPerSecond: 29.7,
        },
        {
          id: 'cand-local-1',
          type: 'local-candidate',
          protocol: 'udp',
          candidateType: 'srflx',
        },
        {
          id: 'cand-remote-1',
          type: 'remote-candidate',
          protocol: 'udp',
          candidateType: 'host',
        },
        {
          id: 'pair-1',
          type: 'candidate-pair',
          state: 'succeeded',
          nominated: true,
          localCandidateId: 'cand-local-1',
          remoteCandidateId: 'cand-remote-1',
          currentRoundTripTime: 0.045,
        },
      ],
      null,
    );

    expect(result.metrics.fps).toBe(30);
    expect(result.metrics.transportProtocol).toBe('udp');
    expect(result.metrics.candidateType).toBe('srflx');
    expect(result.metrics.rttMs).toBe(45);
    expect(result.metrics.quality).toBe('excellent');
  });

  it('toggles active call lowBandwidthMode state cleanly without dropping the call', async () => {
    useCallStore.setState({
      activeCall: {
        callId: 'call-low-bw-1',
        conversationId: 'conv-1',
        peer: {
          id: 'peer-1',
          username: 'love',
          phoneVerified: true,
        },
        callType: 'video',
        direction: 'outgoing',
        status: 'connected',
        startedAt: new Date().toISOString(),
        connectedAt: new Date().toISOString(),
        muted: false,
        peerMuted: false,
        cameraEnabled: true,
        speakerOn: true,
        peerReconnecting: false,
        peerReconnectGraceMs: 15_000,
        recoveringConnection: false,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        localFingerprint: null,
        remoteFingerprint: null,
        lowBandwidthMode: false,
        quality: {
          bitrateKbps: 1200,
          packetLossPct: 0,
          jitterMs: 8,
          rttMs: 42,
          quality: 'excellent',
        },
      },
    });

    await useCallStore.getState().toggleLowBandwidthMode();
    expect(useCallStore.getState().activeCall?.lowBandwidthMode).toBe(true);
    expect(useCallStore.getState().activeCall?.status).toBe('connected');

    await useCallStore.getState().toggleLowBandwidthMode();
    expect(useCallStore.getState().activeCall?.lowBandwidthMode).toBe(false);
  });
});
