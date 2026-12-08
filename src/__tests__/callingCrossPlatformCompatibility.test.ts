/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Cross-Platform Calling Compatibility Tests.
 */
import Module from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockWebRtcExports = {
  RTCSessionDescription: class {
    type: string;
    sdp?: string;
    constructor(init: { type: string; sdp?: string }) {
      this.type = init.type;
      this.sdp = init.sdp;
    }
  },
  RTCIceCandidate: class {
    constructor(init: Record<string, unknown>) {
      Object.assign(this, init);
    }
  },
  RTCPeerConnection: class {},
  MediaStream: class {},
  mediaDevices: { getUserMedia: vi.fn() },
};

const originalModuleLoad = (Module as unknown as { _load: (...args: any[]) => any })._load;
(Module as unknown as { _load: (...args: any[]) => any })._load = function patchedLoad(
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === 'react-native-webrtc') {
    return mockWebRtcExports;
  }
  if (request === '@react-native-community/netinfo') {
    return { default: { addEventListener: vi.fn(() => vi.fn()), fetch: vi.fn() } };
  }
  return originalModuleLoad.apply(Module, [request, parent, isMain]);
};

vi.mock('react-native-webrtc', () => mockWebRtcExports);
vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: vi.fn(() => vi.fn()),
    fetch: vi.fn().mockResolvedValue({ isConnected: true, isInternetReachable: true }),
  },
}));
import {
  computeCallQualityFromStatsReport,
  formatCallDisplayStatus,
} from '../services/callMediaUtils';
import * as nativeCallBridge from '../services/nativeCallBridge';
import { handleNativeEndCallAction } from '../services/realtimeSync';
import { HeyvoWebRtcController } from '../services/webrtcCallService';
import { useAuthStore } from '../store/useAuthStore';
import { useCallStore, type ActiveCallSession } from '../store/useCallStore';
import { api } from '../services/api';
import * as socketModule from '../services/socket';

function makeActiveCall(overrides?: Partial<ActiveCallSession>): ActiveCallSession {
  return {
    callId: 'aaaa1111-2222-3333-4444-555566667777',
    conversationId: 'conv-compat-1',
    peer: { id: 'peer-web-1', username: 'web_peer', phoneVerified: true },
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
    quality: {
      bitrateKbps: null,
      packetLossPct: null,
      jitterMs: null,
      rttMs: null,
      quality: 'good',
    },
    ...overrides,
  };
}

describe('HEYVO Cross-Platform Calling Compatibility (Website <-> Android <-> iOS)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    useCallStore.setState({
      activeCall: null,
      incomingCall: null,
      pendingVideoUpgrade: null,
      pendingNativeCallAction: null,
      callError: null,
    });
    useAuthStore.setState({
      user: {
        id: 'user-mobile-1',
        username: 'mobile_user',
        phoneVerified: true,
      } as any,
      isAuthenticated: true,
      deviceId: 'dev-mobile-1',
    });
  });

  it('tracks inbound decoded video frame deltas so stalled browser cameras are detected cleanly', () => {
    const first = computeCallQualityFromStatsReport(
      [
        {
          type: 'inbound-rtp',
          kind: 'video',
          bytesReceived: 120_000,
          packetsReceived: 100,
          packetsLost: 0,
          framesDecoded: 300,
          framesPerSecond: 30,
          timestamp: 1000,
        },
      ],
      null,
    );
    expect(first.nextSample.framesDecoded).toBe(300);
    expect(first.metrics.inboundVideoFramesDelta).toBeNull();

    // Browser disables camera (track.enabled = false): framesDecoded stays flat (delta = 0)
    const stalled = computeCallQualityFromStatsReport(
      [
        {
          type: 'inbound-rtp',
          kind: 'video',
          bytesReceived: 120_000,
          packetsReceived: 100,
          packetsLost: 0,
          framesDecoded: 300,
          framesPerSecond: 0,
          timestamp: 3500,
        },
      ],
      first.nextSample,
    );
    expect(stalled.metrics.inboundVideoFramesDelta).toBe(0);

    // Browser re-enables camera: framesDecoded advances immediately
    const resumed = computeCallQualityFromStatsReport(
      [
        {
          type: 'inbound-rtp',
          kind: 'video',
          bytesReceived: 240_000,
          packetsReceived: 210,
          packetsLost: 0,
          framesDecoded: 375,
          framesPerSecond: 30,
          timestamp: 6000,
        },
      ],
      stalled.nextSample,
    );
    expect(resumed.metrics.inboundVideoFramesDelta).toBe(75);
  });

  it('ignores duplicate or stale webrtc:answer when signalingState is already stable', async () => {
    const controller = new HeyvoWebRtcController();
    const setRemoteDescription = vi.fn().mockResolvedValue(undefined);
    (controller as any).pc = {
      signalingState: 'stable',
      setRemoteDescription,
    };

    await controller.handleRemoteAnswer({ type: 'answer', sdp: 'v=0...' });
    expect(setRemoteDescription).not.toHaveBeenCalled();
  });

  it('matches uppercase iOS CallKit / Android UUIDs case-insensitively and closes stale ringing prompts on sync', () => {
    const lowerCallId = 'aaaa1111-2222-3333-4444-555566667777';
    const upperCallId = lowerCallId.toUpperCase();

    useCallStore.setState({
      incomingCall: {
        callId: lowerCallId,
        conversationId: 'conv-1',
        callerId: 'web-caller',
        callType: 'video',
        startedAt: new Date().toISOString(),
        peer: { id: 'web-caller', username: 'web_caller', phoneVerified: true },
      },
    });

    useCallStore.getState().handleCallStateSyncEvent({
      callId: upperCallId,
      callStatus: 'cancelled',
    });
    expect(useCallStore.getState().incomingCall).toBeNull();

    useCallStore.setState({
      activeCall: makeActiveCall({ callId: lowerCallId }),
    });
    useCallStore.getState().handlePeerMutedEvent({ callId: upperCallId, muted: true });
    expect(useCallStore.getState().activeCall?.peerMuted).toBe(true);

    useCallStore.getState().handleCallEndedOrRejected({ callId: upperCallId, status: 'ended' });
    expect(useCallStore.getState().activeCall).toBeNull();
  });

  it('executes queued cold-start native answer action and navigates straight to the active call screen', async () => {
    const callId = 'bbbb1111-2222-3333-4444-555566668888';
    const acceptSpy = vi
      .spyOn(useCallStore.getState(), 'acceptIncomingCall')
      .mockImplementation(async (id) => {
        useCallStore.setState({
          activeCall: makeActiveCall({ callId: id!, callType: 'audio', direction: 'incoming', status: 'connecting' }),
        });
      });

    useCallStore.getState().queueNativeCallAction('answer', callId);
    const navSpy = vi.fn();
    await useCallStore.getState().processPendingNativeCallAction(navSpy);

    expect(acceptSpy).toHaveBeenCalledWith(callId);
    expect(navSpy).toHaveBeenCalledWith(`/call/audio/${callId}`);
    expect(useCallStore.getState().pendingNativeCallAction).toBeNull();
  });

  it('ends backend call session cleanly if outgoing call fails after /calls/initiate', async () => {
    const emit = vi.fn();
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({ connected: true, emit } as any);
    const initiateSpy = vi.spyOn(api, 'post').mockImplementation(async (url) => {
      if (url === '/calls/initiate') {
        return {
          call: {
            id: 'cccc1111-2222-3333-4444-555566669999',
            callStatus: 'initiating',
            startedAt: new Date().toISOString(),
          },
        } as any;
      }
      return { ok: true } as any;
    });

    // Simulate startLocalMedia throwing after backend /calls/initiate succeeded
    vi.spyOn(HeyvoWebRtcController.prototype, 'startLocalMedia').mockRejectedValueOnce(
      new Error('Camera hardware busy'),
    );

    const createdId = await useCallStore.getState().initiateCall({
      conversationId: 'conv-fail-1',
      peer: { id: 'web-peer-2', username: 'webpeer', phoneVerified: true },
      callType: 'video',
    });

    expect(createdId).toBeNull();
    expect(initiateSpy).toHaveBeenCalledWith('/calls/initiate', {
      conversationId: 'conv-fail-1',
      callType: 'video',
    });
    expect(emit).toHaveBeenCalledWith('call:end', {
      callId: 'cccc1111-2222-3333-4444-555566669999',
      reason: 'failed',
    });
    expect(initiateSpy).toHaveBeenCalledWith('/calls/end', {
      callId: 'cccc1111-2222-3333-4444-555566669999',
      reason: 'failed',
    });
    expect(useCallStore.getState().callError).toContain('Camera hardware busy');
    expect(useCallStore.getState().activeCall).toBeNull();
  });

  it('buffers an early webrtc:answer arriving while createOffer is still completing', async () => {
    const controller = new HeyvoWebRtcController();
    let resolveLocalDesc!: () => void;
    const setLocalDescription = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveLocalDesc = resolve;
        }),
    );
    const setRemoteDescription = vi.fn().mockResolvedValue(undefined);
    const mockPc = {
      signalingState: 'stable',
      localDescription: null as any,
      remoteDescription: null as any,
      createOffer: vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0\r\na=fingerprint:sha-256 AA:BB\r\n' }),
      setLocalDescription: async (desc: any) => {
        await setLocalDescription();
        mockPc.localDescription = desc;
        mockPc.signalingState = 'have-local-offer';
      },
      setRemoteDescription,
    };
    (controller as any).pc = mockPc;

    const offerPromise = controller.createOffer();
    // Simulate fast answer arriving while setLocalDescription is still in flight
    await controller.handleRemoteAnswer({ type: 'answer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' });
    expect(setRemoteDescription).not.toHaveBeenCalled();

    resolveLocalDesc();
    await offerPromise;
    await new Promise((r) => setTimeout(r, 0));

    expect(setRemoteDescription).toHaveBeenCalledTimes(1);
  });

  it('does not issue duplicate offers or premature ICE restart while outgoing call is connecting', async () => {
    const callId = 'dddd1111-2222-3333-4444-555566660000';
    const emit = vi.fn();
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({ connected: true, emit } as any);
    vi.spyOn(api, 'get').mockResolvedValue({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as any);
    vi.spyOn(api, 'post').mockResolvedValue({
      call: { id: callId, callStatus: 'initiating', startedAt: new Date().toISOString() },
    } as any);

    const fakePc = {
      signalingState: 'stable',
      connectionState: 'new',
      iceConnectionState: 'new',
      localDescription: null as any,
      remoteDescription: null as any,
      getSenders: () => [],
      addTrack: vi.fn(),
      createOffer: vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0\r\n' }),
      setLocalDescription: vi.fn(async (desc: any) => {
        fakePc.localDescription = desc;
        fakePc.signalingState = 'have-local-offer';
      }),
      close: vi.fn(),
    };
    vi.spyOn(HeyvoWebRtcController.prototype, 'startLocalMedia').mockResolvedValue({
      getTracks: () => [],
      getAudioTracks: () => [{ id: 'a1', readyState: 'live' }],
    } as any);
    vi.spyOn(HeyvoWebRtcController.prototype, 'createPeerConnection').mockImplementation(async function (this: any, opts: any) {
      this.pc = fakePc;
      this.callbacks = opts;
      return fakePc;
    });

    await useCallStore.getState().initiateCall({
      conversationId: 'conv-dedup-1',
      peer: { id: 'peer-web-9', username: 'webpeer', phoneVerified: true },
      callType: 'audio',
    });

    // Accept #1 creates Offer #1
    await useCallStore.getState().handleCallAcceptedEvent({ callId });
    expect(fakePc.createOffer).toHaveBeenCalledTimes(1);

    // Duplicate call:accepted #2 must NOT recreate offer while waiting on Answer
    await useCallStore.getState().handleCallAcceptedEvent({ callId });
    expect(fakePc.createOffer).toHaveBeenCalledTimes(1);

    // call:state_sync while connecting must NOT downgrade status to reconnecting or call restartIce
    useCallStore.getState().handleCallStateSyncEvent({
      callId,
      callStatus: 'connecting',
    });
    expect(useCallStore.getState().activeCall?.status).toBe('connecting');
    expect(fakePc.createOffer).toHaveBeenCalledTimes(1);
  });

  it('transitions activeCall immediately to connected when WebRTC onMediaConnected fires', async () => {
    const callId = 'eeee1111-2222-3333-4444-555566661111';
    const emit = vi.fn();
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({ connected: true, emit } as any);
    vi.spyOn(api, 'get').mockResolvedValue({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as any);
    vi.spyOn(api, 'post').mockResolvedValue({
      call: { id: callId, callStatus: 'initiating', startedAt: new Date().toISOString() },
    } as any);

    let capturedOpts: any = null;
    const fakePc: any = {
      signalingState: 'stable',
      connectionState: 'new',
      iceConnectionState: 'new',
      localDescription: null,
      remoteDescription: null,
      getSenders: () => [],
      addTrack: vi.fn(),
      close: vi.fn(),
    };
    vi.spyOn(HeyvoWebRtcController.prototype, 'startLocalMedia').mockResolvedValue({
      getTracks: () => [],
      getAudioTracks: () => [{ id: 'a1', readyState: 'live' }],
    } as any);
    vi.spyOn(HeyvoWebRtcController.prototype, 'createPeerConnection').mockImplementation(async function (this: any, opts: any) {
      this.pc = fakePc;
      this.callbacks = opts;
      capturedOpts = opts;
      return fakePc;
    });

    await useCallStore.getState().initiateCall({
      conversationId: 'conv-media-conn-1',
      peer: { id: 'peer-web-10', username: 'webpeer10', phoneVerified: true },
      callType: 'audio',
    });

    useCallStore.setState((s) =>
      s.activeCall ? { activeCall: { ...s.activeCall, status: 'connecting' } } : s,
    );

    // Simulate ICE/DTLS connected callback
    capturedOpts.onMediaConnected();

    expect(useCallStore.getState().activeCall?.status).toBe('connected');
    expect(useCallStore.getState().activeCall?.connectedAt).toBeTruthy();
    expect(emit).toHaveBeenCalledWith('call:connected', { callId });
  });

  it('formats normalized initiating, inviting, ringing, unreachable, and idle call states accurately', () => {
    expect(formatCallDisplayStatus({ direction: 'outgoing', status: 'inviting' })).toBe('Calling…');
    expect(formatCallDisplayStatus({ direction: 'outgoing', status: 'ringing' })).toBe('Ringing…');
    expect(formatCallDisplayStatus({ direction: 'outgoing', status: 'unreachable' })).toBe('Unavailable');
    expect(formatCallDisplayStatus({ direction: 'outgoing', status: 'idle' })).toBe('');
  });

  it('starts outgoing ringback only on call:ringing and stops it on accept or end', async () => {
    const startRingbackSpy = vi
      .spyOn(nativeCallBridge, 'startNativeOutgoingRingback')
      .mockImplementation(() => undefined);
    const stopRingbackSpy = vi
      .spyOn(nativeCallBridge, 'stopNativeOutgoingRingback')
      .mockImplementation(() => undefined);

    const callId = 'ffff1111-2222-3333-4444-555566662222';
    useCallStore.setState({
      activeCall: makeActiveCall({
        callId,
        status: 'initiating',
        connectedAt: null,
        reachabilityHint: 'Waiting for recipient device…',
      }),
    });

    expect(startRingbackSpy).not.toHaveBeenCalled();

    useCallStore.getState().handleCallRingingEvent({ callId });
    expect(useCallStore.getState().activeCall?.status).toBe('ringing');
    expect(useCallStore.getState().activeCall?.reachabilityHint).toBeNull();
    expect(startRingbackSpy).toHaveBeenCalledTimes(1);

    await useCallStore.getState().handleCallAcceptedEvent({ callId });
    expect(stopRingbackSpy).toHaveBeenCalled();

    useCallStore.getState().handleCallEndedOrRejected({ callId, status: 'ended' });
    expect(useCallStore.getState().activeCall).toBeNull();
  });

  it('rejects a call via socket and REST when native notification Decline fires without in-memory incomingCall', async () => {
    const emit = vi.fn();
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({ connected: true, emit } as any);
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ ok: true } as any);
    const endUiSpy = vi.spyOn(nativeCallBridge, 'endNativeCallUi').mockImplementation(() => undefined);

    const callId = '99991111-2222-3333-4444-555566663333';
    handleNativeEndCallAction(callId);

    expect(endUiSpy).toHaveBeenCalledWith(callId);
    expect(emit).toHaveBeenCalledWith('call:reject', { callId, reason: 'rejected' });
    expect(postSpy).toHaveBeenCalledWith('/calls/reject', { callId, reason: 'rejected' });
  });

  it('falls back to unconstrained audio:true on mobile getUserMedia failures and keeps audio track enabled', async () => {
    const audioTrack = { kind: 'audio', id: 'aud-fallback', enabled: false };
    const getUserMediaSpy = vi
      .spyOn(mockWebRtcExports.mediaDevices, 'getUserMedia')
      .mockRejectedValueOnce(new Error('OverconstrainedError'))
      .mockResolvedValueOnce({
        getAudioTracks: () => [audioTrack],
        getTracks: () => [audioTrack],
      });

    const controller = new HeyvoWebRtcController();
    const stream = await controller.startLocalMedia('audio');

    expect(getUserMediaSpy).toHaveBeenCalledTimes(2);
    expect(getUserMediaSpy).toHaveBeenNthCalledWith(2, { audio: true, video: false });
    expect(stream.getAudioTracks()[0].enabled).toBe(true);
  });

  it('triggers onResendLocalOffer if no remote answer arrives within 3.2s and cancels once answered', async () => {
    vi.useFakeTimers();
    try {
      const controller = new HeyvoWebRtcController();
      const onLocalSdp = vi.fn();
      const onResendLocalOffer = vi.fn();
      const fakePc: any = {
        signalingState: 'have-local-offer',
        localDescription: null,
        remoteDescription: null,
        createOffer: vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0\r\n' }),
        setLocalDescription: vi.fn(async (desc: any) => {
          fakePc.localDescription = desc;
        }),
        setRemoteDescription: vi.fn(async (desc: any) => {
          fakePc.remoteDescription = desc;
          fakePc.signalingState = 'stable';
        }),
        close: vi.fn(),
      };
      (controller as any).pc = fakePc;
      (controller as any).callbacks = { onLocalSdp, onResendLocalOffer };

      await controller.createOffer();
      expect(onLocalSdp).toHaveBeenCalledTimes(1);
      expect(onResendLocalOffer).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(3300);
      expect(onResendLocalOffer).toHaveBeenCalledTimes(1);

      // Subsequent offer answered promptly before timer fires does not resend
      fakePc.remoteDescription = null;
      fakePc.signalingState = 'have-local-offer';
      await controller.createOffer();
      await controller.handleRemoteAnswer({ type: 'answer', sdp: 'v=0\r\n' });
      await vi.advanceTimersByTimeAsync(3500);
      expect(onResendLocalOffer).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('emits call:busy and dismisses native UI when push incoming call arrives during another active call', async () => {
    const activeCallId = '11112222-3333-4444-5555-666677778888';
    const secondCallId = '99998888-7777-6666-5555-444433332222';
    const emit = vi.fn();
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({ connected: true, emit } as any);
    vi.spyOn(nativeCallBridge, 'checkCallSessionState').mockResolvedValue({
      status: 'active',
      data: {
        isActive: true,
        call: {
          id: secondCallId,
          conversationId: 'conv-busy-2',
          callerId: 'caller-2',
          callType: 'audio',
          callStatus: 'initiating',
          startedAt: new Date().toISOString(),
        },
      } as any,
    });
    const endUiSpy = vi.spyOn(nativeCallBridge, 'endNativeCallUi').mockImplementation(() => undefined);

    useCallStore.setState({
      activeCall: makeActiveCall({ callId: activeCallId, status: 'connected' }),
      incomingCall: null,
    });

    await useCallStore.getState().handlePushIncomingCall(secondCallId);

    expect(emit).toHaveBeenCalledWith('call:busy', { callId: secondCallId });
    expect(endUiSpy).toHaveBeenCalledWith(secondCallId);
    expect(useCallStore.getState().incomingCall).toBeNull();
  });
});
