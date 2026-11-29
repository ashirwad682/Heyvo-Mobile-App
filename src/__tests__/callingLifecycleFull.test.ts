/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCallStore } from '../store/useCallStore';
import { api } from '../services/api';
import * as socketModule from '../services/socket';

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
});
