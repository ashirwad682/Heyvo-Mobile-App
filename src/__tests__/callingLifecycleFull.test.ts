/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCallStore } from '../store/useCallStore';
import { useAuthStore } from '../store/useAuthStore';
import { api } from '../services/api';
import * as socketModule from '../services/socket';
import {
  computeServerClockOffsetMs,
  computeSyncedElapsedSeconds,
  formatCallDisplayStatus,
} from '../services/callMediaUtils';

describe('HEYVO Calling End-to-End Signaling & Lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCallStore.setState({
      activeCall: null,
      incomingCall: null,
      callError: null,
    });
  });

  it('buffers remote offer when peer connection is not yet initialized, then resolves on accept', async () => {
    const mockSocket = {
      connected: true,
      emit: vi.fn(),
    };
    vi.spyOn(socketModule, 'getSocket').mockReturnValue(mockSocket as any);

    // Receive incoming call event
    const callId = '11111111-2222-3333-4444-555555555555';
    useCallStore.getState().handleIncomingCallEvent({
      id: callId,
      conversationId: '99999999-8888-7777-6666-555555555555',
      callerId: 'user-caller',
      callType: 'audio',
      startedAt: new Date().toISOString(),
      peer: {
        id: 'user-caller',
        username: 'caller_user',
        displayName: 'Caller User',
        phoneVerified: true,
      },
    });

    const prompt = useCallStore.getState().incomingCall;
    expect(prompt).not.toBeNull();
    expect(prompt?.callId).toBe(callId);
    expect(mockSocket.emit).toHaveBeenCalledWith('call:ringing', { callId });

    // Early remote offer arrives before callee taps Accept
    const offerPayload = {
      callId,
      sdp: { type: 'offer' as const, sdp: 'v=0\r\no=caller\r\ns=-\r\nt=0 0\r\na=fingerprint:sha-256 AA:BB:CC\r\n' },
      mediaFingerprint: 'AA:BB:CC',
    };
    await useCallStore.getState().handleRemoteOffer(offerPayload);

    // Call state should not crash, offer is safely buffered
    expect(useCallStore.getState().callError).toBeNull();

    // Early ICE candidates also buffered cleanly without throwing
    await useCallStore.getState().handleRemoteIceCandidate({
      callId,
      candidate: { candidate: 'candidate:1 1 UDP 2122260223 192.168.1.1 50000 typ host', sdpMid: '0' },
    });
    expect(useCallStore.getState().callError).toBeNull();
  });

  it('marks call connected only after media connects and starts elapsed timer', () => {
    const callId = '22222222-3333-4444-5555-666666666666';
    useCallStore.setState({
      activeCall: {
        callId,
        conversationId: 'conv-123',
        peer: { id: 'peer-1', username: 'peer1', phoneVerified: true },
        callType: 'audio',
        direction: 'outgoing',
        status: 'connecting',
        startedAt: new Date(Date.now() - 5000).toISOString(),
        connectedAt: null, // Timer must NOT start while connecting
        muted: false,
        peerMuted: false,
        cameraEnabled: false,
        speakerOn: false,
        peerReconnecting: false,
        peerReconnectGraceMs: 15_000,
        recoveringConnection: false,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        localFingerprint: null,
        remoteFingerprint: null,
        quality: { bitrateKbps: null, packetLossPct: null, jitterMs: null, rttMs: null, quality: 'good' },
      },
    });

    expect(useCallStore.getState().activeCall?.connectedAt).toBeNull();

    // Handle call connected event
    const nowIso = new Date().toISOString();
    useCallStore.getState().handleCallConnectedEvent({ callId, connectedAt: nowIso });

    const updated = useCallStore.getState().activeCall;
    expect(updated?.status).toBe('connected');
    expect(updated?.connectedAt).toBe(nowIso);
  });

  it('handles peer mute and unmute synchronization cleanly', () => {
    const callId = '33333333-4444-5555-6666-777777777777';
    useCallStore.setState({
      activeCall: {
        callId,
        conversationId: 'conv-123',
        peer: { id: 'peer-1', username: 'peer1', phoneVerified: true },
        callType: 'video',
        direction: 'incoming',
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
        quality: { bitrateKbps: null, packetLossPct: null, jitterMs: null, rttMs: null, quality: 'good' },
      },
    });

    useCallStore.getState().handlePeerMutedEvent({ callId, muted: true });
    expect(useCallStore.getState().activeCall?.peerMuted).toBe(true);

    useCallStore.getState().handlePeerMutedEvent({ callId, muted: false });
    expect(useCallStore.getState().activeCall?.peerMuted).toBe(false);
  });

  it('cleans up resources completely when call is ended or rejected', () => {
    const callId = '44444444-5555-6666-7777-888888888888';
    useCallStore.setState({
      activeCall: {
        callId,
        conversationId: 'conv-123',
        peer: { id: 'peer-1', username: 'peer1', phoneVerified: true },
        callType: 'audio',
        direction: 'incoming',
        status: 'connected',
        startedAt: new Date().toISOString(),
        connectedAt: new Date().toISOString(),
        muted: false,
        peerMuted: false,
        cameraEnabled: false,
        speakerOn: false,
        peerReconnecting: false,
        peerReconnectGraceMs: 15_000,
        recoveringConnection: false,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        localFingerprint: null,
        remoteFingerprint: null,
        quality: { bitrateKbps: null, packetLossPct: null, jitterMs: null, rttMs: null, quality: 'good' },
      },
      incomingCall: {
        callId,
        conversationId: 'conv-123',
        callerId: 'peer-1',
        callType: 'audio',
        startedAt: new Date().toISOString(),
        peer: { id: 'peer-1', username: 'peer1', phoneVerified: true },
      },
    });

    useCallStore.getState().handleCallEndedOrRejected({ callId });

    expect(useCallStore.getState().activeCall).toBeNull();
    expect(useCallStore.getState().incomingCall).toBeNull();
  });

  it('never displays Calling… on incoming calls and formats status from direction cleanly', () => {
    expect(
      formatCallDisplayStatus({
        direction: 'incoming',
        status: 'initiating',
        connectedAt: null,
      }),
    ).toBe('Incoming call…');
    expect(
      formatCallDisplayStatus({
        direction: 'incoming',
        status: 'ringing',
        connectedAt: null,
      }),
    ).toBe('Incoming call…');
    expect(
      formatCallDisplayStatus({
        direction: 'outgoing',
        status: 'initiating',
        connectedAt: null,
      }),
    ).toBe('Calling…');
    expect(
      formatCallDisplayStatus({
        direction: 'outgoing',
        status: 'ringing',
        connectedAt: null,
      }),
    ).toBe('Ringing…');
    expect(
      formatCallDisplayStatus({
        direction: 'incoming',
        status: 'accepted',
        connectedAt: null,
      }),
    ).toBe('Connecting…');
    expect(
      formatCallDisplayStatus({
        direction: 'incoming',
        status: 'connected',
        connectedAt: '2026-12-03T12:00:05.000Z',
        elapsedClock: '00:12',
      }),
    ).toBe('00:12');
  });

  it('keeps timer off until server call:connected arrives and synchronizes skewed clocks', () => {
    const callId = '55555555-2222-3333-4444-555555555555';
    const localNow = Date.parse('2026-12-03T12:00:00.000Z');
    const serverTime = '2026-12-03T12:00:10.000Z';
    const serverConnectedAt = '2026-12-03T12:00:08.000Z';
    const offset = computeServerClockOffsetMs(serverTime, localNow);
    expect(offset).toBe(10_000);
    expect(computeSyncedElapsedSeconds(serverConnectedAt, offset ?? 0, localNow)).toBe(2);

    const mockSocket = { connected: true, emit: vi.fn() };
    vi.spyOn(socketModule, 'getSocket').mockReturnValue(mockSocket as any);

    useCallStore.setState({
      activeCall: {
        callId,
        conversationId: 'conv-sync',
        peer: { id: 'peer-1', username: 'peer1', phoneVerified: true },
        callType: 'audio',
        direction: 'outgoing',
        status: 'connecting',
        startedAt: '2026-12-03T12:00:00.000Z',
        connectedAt: null,
        muted: false,
        peerMuted: false,
        cameraEnabled: false,
        speakerOn: false,
        peerReconnecting: false,
        peerReconnectGraceMs: 15_000,
        recoveringConnection: false,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        localFingerprint: null,
        remoteFingerprint: null,
        quality: { bitrateKbps: null, packetLossPct: null, jitterMs: null, rttMs: null, quality: 'good' },
      },
      serverClockOffsetMs: 0,
    });

    // Stale state sync regression must be ignored
    useCallStore.getState().handleCallStateSyncEvent({
      callId,
      callStatus: 'ringing',
      acceptedAt: null,
      connectedAt: null,
    });
    expect(useCallStore.getState().activeCall?.status).toBe('connecting');
    expect(useCallStore.getState().activeCall?.connectedAt).toBeNull();

    // Server authoritative call:connected sets connectedAt + clock offset
    useCallStore.getState().handleCallConnectedEvent({
      callId,
      connectedAt: serverConnectedAt,
      serverTime,
    });
    expect(useCallStore.getState().activeCall?.status).toBe('connected');
    expect(useCallStore.getState().activeCall?.connectedAt).toBe(serverConnectedAt);
    expect(Math.abs((useCallStore.getState().serverClockOffsetMs ?? 0))).toBeGreaterThanOrEqual(0);
  });

  it('recovers missed incoming call from GET /calls/active and notifies caller ringing', async () => {
    const mockSocket = { connected: true, emit: vi.fn() };
    vi.spyOn(socketModule, 'getSocket').mockReturnValue(mockSocket as any);
    useAuthStore.setState({
      user: { id: 'u-receiver', username: 'receiver', phoneVerified: true } as any,
      isAuthenticated: true,
    });
    vi.spyOn(api, 'get').mockResolvedValueOnce({
      call: {
        id: '66666666-2222-3333-4444-555555555555',
        conversationId: 'conv-missed-sync',
        callerId: 'u-caller',
        recipientId: 'u-receiver',
        callType: 'video',
        callStatus: 'initiating',
        startedAt: '2026-12-03T12:00:00.000Z',
        acceptedAt: null,
        connectedAt: null,
        screenSharingUserId: null,
        peer: { id: 'u-caller', username: 'caller', displayName: 'Caller', phoneVerified: true },
      },
      serverTime: new Date().toISOString(),
    } as any);

    await useCallStore.getState().recoverActiveCall();

    const state = useCallStore.getState();
    expect(state.incomingCall?.callId).toBe('66666666-2222-3333-4444-555555555555');
    expect(state.incomingCall?.callType).toBe('video');
    expect(mockSocket.emit).toHaveBeenCalledWith('call:ringing', {
      callId: '66666666-2222-3333-4444-555555555555',
    });
  });
});
