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
  clearIceServerCache,
  computeCallQualityFromStatsReport,
  formatCallDisplayStatus,
} from '../services/callMediaUtils';
import * as nativeCallBridge from '../services/nativeCallBridge';
import { handleNativeEndCallAction } from '../services/realtimeSync';
import { HeyvoWebRtcController, normalizeIceServers } from '../services/webrtcCallService';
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
    clearIceServerCache();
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
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url.includes('ice-servers')) {
        return { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as any;
      }
      return {
        isActive: true,
        call: {
          id: callId,
          conversationId: 'conv-early-ice',
          callerId: 'peer-ice',
          callType: 'audio',
          callStatus: 'ringing',
          startedAt: new Date().toISOString(),
        },
      } as any;
    });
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
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url.includes('ice-servers')) {
        return { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as any;
      }
      return {
        isActive: true,
        call: {
          id: callId,
          conversationId: 'conv-early-ice',
          callerId: 'peer-ice',
          callType: 'audio',
          callStatus: 'ringing',
          startedAt: new Date().toISOString(),
        },
      } as any;
    });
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

  it('normalizes non-UUID call IDs safely for iOS CallKit NSUUID and syncs outgoing/mute lifecycle without crashing', async () => {
    const reactNative = await import('react-native');
    const prevOs = reactNative.Platform.OS;
    reactNative.Platform.OS = 'ios';
    try {
      const { getIosCallDeliveryDiagnostics } = nativeCallBridge;
      const diag = getIosCallDeliveryDiagnostics();
      expect(diag).toEqual({
        callKitSupported: false,
        callKitConfigured: false,
        voipTokenPresent: false,
      });

      const callId = 'legacy-non-uuid-call-123';
      const displayed = nativeCallBridge.displayNativeIncomingCall({
        callId,
        callerName: 'Riya',
        callType: 'audio',
      });
      expect(displayed).toBe(false);

      nativeCallBridge.reportNativeCallConnecting(callId);
      nativeCallBridge.answerNativeIncomingCallUi(callId);
      nativeCallBridge.setNativeCallMuted(callId, true);
      nativeCallBridge.reportNativeCallConnected(callId);
      nativeCallBridge.endNativeCallUi(callId);
    } finally {
      reactNative.Platform.OS = prevOs;
    }
  });

  it('normalizes ICE servers without null credentials and always keeps STUN fallbacks', () => {
    const normalized = normalizeIceServers([
      {
        url: 'turn:relay.heyvo.test:3478?transport=udp',
        username: null as any,
        credential: '',
      } as any,
      { urls: ['  ', 'turns:relay.heyvo.test:5349?transport=tcp'], username: 'u1', credential: 'p1' },
    ]);

    expect(normalized[0]).toEqual({ urls: 'turn:relay.heyvo.test:3478?transport=udp' });
    expect('username' in normalized[0]).toBe(false);
    expect('credential' in normalized[0]).toBe(false);
    expect(normalized[1]).toEqual({
      urls: ['turns:relay.heyvo.test:5349?transport=tcp'],
      username: 'u1',
      credential: 'p1',
    });
    expect(normalized.some((s) => JSON.stringify(s.urls).includes('stun:'))).toBe(true);
    expect(normalizeIceServers([]).some((s) => JSON.stringify(s.urls).includes('stun:'))).toBe(true);
  });

  it('idempotently returns cached answer for duplicate remote offers and rejects broken SDP offers', async () => {
    const controller = new HeyvoWebRtcController();
    const fakePc: any = {
      signalingState: 'stable',
      remoteDescription: null,
      localDescription: null,
      setRemoteDescription: vi.fn(async (desc: any) => {
        fakePc.remoteDescription = desc;
        fakePc.signalingState = 'have-remote-offer';
      }),
      createAnswer: vi.fn().mockResolvedValue({ type: 'answer', sdp: 'v=0\r\nanswer\r\n' }),
      setLocalDescription: vi.fn(async (desc: any) => {
        fakePc.localDescription = desc;
        fakePc.signalingState = 'stable';
      }),
    };
    (controller as any).pc = fakePc;

    const first = await controller.handleRemoteOffer({ type: 'offer', sdp: 'v=0\r\noffer-1\r\n' });
    const duplicate = await controller.handleRemoteOffer({ type: 'offer', sdp: 'v=0\r\noffer-1\r\n' });

    expect(first.answer?.sdp).toBe('v=0\r\nanswer\r\n');
    expect(duplicate).toEqual(first);
    expect(fakePc.setRemoteDescription).toHaveBeenCalledTimes(1);
    expect(fakePc.createAnswer).toHaveBeenCalledTimes(1);

    fakePc.setRemoteDescription.mockRejectedValueOnce(new Error('Invalid SDP m-line'));
    await expect(
      controller.handleRemoteOffer({ type: 'offer', sdp: 'v=0\r\nbad-offer\r\n' }),
    ).rejects.toThrow('Invalid SDP m-line');
  });

  it('buffers early ICE candidates before activeCall commit and skips empty end-of-candidates', async () => {
    const callId = 'bbbb2222-3333-4444-5555-666677778888';
    const addIceCandidate = vi.fn().mockResolvedValue(undefined);
    const fakePc: any = {
      signalingState: 'have-remote-offer',
      connectionState: 'connecting',
      iceConnectionState: 'checking',
      localDescription: null,
      remoteDescription: { type: 'offer', sdp: 'v=0\r\n' },
      getSenders: () => [],
      addTrack: vi.fn(),
      addIceCandidate,
      close: vi.fn(),
    };
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({ connected: true, emit: vi.fn() } as any);
    vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url.includes('ice-servers')) {
        return { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as any;
      }
      return {
        isActive: true,
        call: {
          id: callId,
          conversationId: 'conv-early-ice',
          callerId: 'peer-ice',
          callType: 'audio',
          callStatus: 'ringing',
          startedAt: new Date().toISOString(),
        },
      } as any;
    });
    vi.spyOn(api, 'post').mockResolvedValue({
      call: { id: callId, callStatus: 'accepted', startedAt: new Date().toISOString() },
    } as any);
    vi.spyOn(HeyvoWebRtcController.prototype, 'startLocalMedia').mockResolvedValue({
      getTracks: () => [],
      getAudioTracks: () => [{ id: 'a1', readyState: 'live' }],
    } as any);
    vi.spyOn(HeyvoWebRtcController.prototype, 'createPeerConnection').mockImplementation(async function (this: any, opts: any) {
      this.pc = fakePc;
      this.callbacks = opts;
      return fakePc;
    });

    useCallStore.setState({
      incomingCall: {
        callId,
        conversationId: 'conv-early-ice',
        callerId: 'peer-ice',
        callType: 'audio',
        startedAt: new Date().toISOString(),
        peer: { id: 'peer-ice', username: 'peerice', phoneVerified: true },
      },
    });

    // Candidate arrives before acceptIncomingCall commits activeCall (must buffer instead of drop)
    await useCallStore.getState().handleRemoteIceCandidate({
      callId,
      candidate: { candidate: 'candidate:early 1 udp 2122 10.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 },
    });
    // Empty end-of-candidates payload should be ignored cleanly
    await useCallStore.getState().handleRemoteIceCandidate({
      callId,
      candidate: { candidate: '', sdpMid: '0', sdpMLineIndex: 0 },
    });

    await useCallStore.getState().acceptIncomingCall(callId);

    expect(addIceCandidate).toHaveBeenCalledTimes(1);
    expect(addIceCandidate.mock.calls[0][0]).toEqual(
      expect.objectContaining({ candidate: 'candidate:early 1 udp 2122 10.0.0.1 5000 typ host' }),
    );
  });

  it('preserves a single stable remote MediaStream across multiple ontrack and mute events', async () => {
    const controller = new HeyvoWebRtcController();
    const fakePc: any = {
      signalingState: 'stable',
      connectionState: 'connecting',
      iceConnectionState: 'checking',
      getSenders: () => [],
      addTrack: vi.fn(),
      close: vi.fn(),
    };
    const prevRtcPc = mockWebRtcExports.RTCPeerConnection;
    const prevMediaStream = mockWebRtcExports.MediaStream;
    let allocatedStreams = 0;

    mockWebRtcExports.RTCPeerConnection = function MockPc() {
      return fakePc;
    } as any;
    mockWebRtcExports.MediaStream = class MockMediaStream {
      private tracks: any[] = [];
      constructor(initialTracks?: any[]) {
        allocatedStreams += 1;
        if (Array.isArray(initialTracks)) {
          this.tracks = [...initialTracks];
        }
      }
      getTracks() {
        return this.tracks;
      }
      getAudioTracks() {
        return this.tracks.filter((t) => t.kind === 'audio');
      }
      getVideoTracks() {
        return this.tracks.filter((t) => t.kind === 'video');
      }
      addTrack(t: any) {
        this.tracks.push(t);
      }
      removeTrack(t: any) {
        this.tracks = this.tracks.filter((x) => x !== t);
      }
      toURL() {
        return 'stream-stable-1';
      }
    } as any;
    vi.spyOn(api, 'get').mockResolvedValue({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as any);

    try {
      const onRemoteStream = vi.fn();
      const onRemoteTrackStateChange = vi.fn();
      await controller.createPeerConnection({
        selfUserId: 'u1',
        peerUserId: 'u2',
        onIceCandidate: vi.fn(),
        onRemoteStream,
        onConnectionStateChange: vi.fn(),
        onRemoteTrackStateChange,
      });

      const audioTrack = { id: 'a-remote', kind: 'audio', enabled: false, readyState: 'live', addEventListener: vi.fn() };
      const videoTrack = { id: 'v-remote', kind: 'video', enabled: false, readyState: 'live', addEventListener: vi.fn() };
      fakePc.ontrack({ track: audioTrack, streams: [{ getTracks: () => [audioTrack] }] });
      const firstStream = controller.getRemoteStream();

      fakePc.ontrack({ track: videoTrack, streams: [{ getTracks: () => [videoTrack] }] });
      const secondStream = controller.getRemoteStream();

      expect(allocatedStreams).toBe(1);
      expect(secondStream).toBe(firstStream);
      expect(audioTrack.enabled).toBe(true);
      expect(videoTrack.enabled).toBe(true);
      expect(firstStream.getAudioTracks().map((t: any) => t.id)).toEqual(['a-remote']);
      expect(firstStream.getVideoTracks().map((t: any) => t.id)).toEqual(['v-remote']);

      const muteCall = audioTrack.addEventListener.mock.calls.find((c: any[]) => c[0] === 'mute')?.[1];
      muteCall?.();
      expect(allocatedStreams).toBe(1);
      expect(controller.getRemoteStream()).toBe(firstStream);
      expect(onRemoteTrackStateChange).toHaveBeenCalledWith(firstStream);
    } finally {
      mockWebRtcExports.RTCPeerConnection = prevRtcPc;
      mockWebRtcExports.MediaStream = prevMediaStream;
    }
  });

  it('recovers missed call:accepted via REST status polling while ringing and sends SDP offer', async () => {
    vi.useFakeTimers();
    const callId = 'cccc3333-4444-5555-6666-777788889999';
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
    const createOfferSpy = vi
      .spyOn(HeyvoWebRtcController.prototype, 'createOffer')
      .mockResolvedValue({ sdp: { type: 'offer', sdp: 'v=0' }, fingerprint: null });
    vi.spyOn(HeyvoWebRtcController.prototype, 'startLocalMedia').mockResolvedValue({
      getTracks: () => [],
      getAudioTracks: () => [{ id: 'a-mic', readyState: 'live' }],
    } as any);
    vi.spyOn(HeyvoWebRtcController.prototype, 'createPeerConnection').mockImplementation(async function (this: any, opts: any) {
      this.pc = fakePc;
      this.callbacks = opts;
      return fakePc;
    });
    vi.spyOn(nativeCallBridge, 'startNativeCallAudioSession').mockResolvedValue([]);
    vi.spyOn(nativeCallBridge, 'getAvailableAudioRoutes').mockResolvedValue([]);
    const stopRingbackSpy = vi.spyOn(nativeCallBridge, 'stopNativeOutgoingRingback');

    vi.spyOn(api, 'post').mockResolvedValue({
      call: { id: callId, callStatus: 'initiating', startedAt: new Date().toISOString() },
    } as any);
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url.includes('ice-servers')) {
        return { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as any;
      }
      return {
        isActive: true,
        call: {
          id: callId,
          conversationId: 'conv-poll-1',
          callerId: 'user-mobile-1',
          callType: 'audio',
          callStatus: 'connecting',
          startedAt: new Date().toISOString(),
          acceptedAt: new Date().toISOString(),
          connectedAt: null,
        },
        serverTime: new Date().toISOString(),
      } as any;
    });

    try {
      const startedId = await useCallStore.getState().initiateCall({
        conversationId: 'conv-poll-1',
        peer: { id: 'peer-web-1', username: 'love', phoneVerified: true },
        callType: 'audio',
      });
      expect(startedId).toBe(callId);

      // Receiver emits call:ringing, which clears one-shot timer; polling MUST continue!
      useCallStore.getState().handleCallRingingEvent({ callId });
      expect(useCallStore.getState().activeCall?.status).toBe('ringing');
      expect(createOfferSpy).not.toHaveBeenCalled();

      // Website clicks Accept, but Socket.IO call:accepted is dropped on cellular:
      // 1.8s REST polling detects connecting status, stops ringback, and triggers createOffer()!
      await vi.advanceTimersByTimeAsync(1_900);

      expect(getSpy).toHaveBeenCalledWith(`/calls/${callId}`);
      expect(stopRingbackSpy).toHaveBeenCalled();
      expect(useCallStore.getState().activeCall?.status).toBe('connecting');
      expect(createOfferSpy).toHaveBeenCalledTimes(1);
    } finally {
      await useCallStore.getState().endActiveCall('test_cleanup');
      vi.useRealTimers();
    }
  });

  it('queues early call:state_sync connecting during initiateCall media init and creates offer once PC is ready', async () => {
    const callId = 'dddd4444-5555-6666-7777-888899990000';
    let resolveMedia!: (stream: any) => void;
    const mediaPromise = new Promise<any>((res) => {
      resolveMedia = res;
    });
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
    const createOfferSpy = vi
      .spyOn(HeyvoWebRtcController.prototype, 'createOffer')
      .mockResolvedValue({ sdp: { type: 'offer', sdp: 'v=0' }, fingerprint: null });
    vi.spyOn(HeyvoWebRtcController.prototype, 'startLocalMedia').mockReturnValue(mediaPromise);
    vi.spyOn(HeyvoWebRtcController.prototype, 'createPeerConnection').mockImplementation(async function (this: any, opts: any) {
      this.pc = fakePc;
      this.callbacks = opts;
      return fakePc;
    });
    vi.spyOn(nativeCallBridge, 'startNativeCallAudioSession').mockResolvedValue([]);
    vi.spyOn(nativeCallBridge, 'getAvailableAudioRoutes').mockResolvedValue([]);
    vi.spyOn(api, 'post').mockResolvedValue({
      call: { id: callId, callStatus: 'initiating', startedAt: new Date().toISOString() },
    } as any);
    vi.spyOn(api, 'get').mockResolvedValue({ iceServers: [] } as any);

    const initPromise = useCallStore.getState().initiateCall({
      conversationId: 'conv-early-sync',
      peer: { id: 'peer-web-1', username: 'love', phoneVerified: true },
      callType: 'audio',
    });

    // Wait until activeCall is published while startLocalMedia is still pending
    await vi.waitFor(() => {
      expect(useCallStore.getState().activeCall?.callId).toBe(callId);
    });

    // Website accepts before PeerConnection exists on caller
    useCallStore.getState().handleCallStateSyncEvent({
      callId,
      callStatus: 'connecting',
      acceptedAt: new Date().toISOString(),
    });
    expect(useCallStore.getState().activeCall?.status).toBe('connecting');
    expect(createOfferSpy).not.toHaveBeenCalled();

    // Finish local media -> PeerConnection builds -> queued offer creation triggers immediately
    resolveMedia({
      getTracks: () => [],
      getAudioTracks: () => [{ id: 'a-mic', readyState: 'live' }],
    });
    await initPromise;

    expect(createOfferSpy).toHaveBeenCalledTimes(1);
    await useCallStore.getState().endActiveCall('test_cleanup');
  });

  it('retries unacknowledged local SDP offers and relays REST backup answer on duplicate offers', async () => {
    vi.useFakeTimers();
    const controller = new HeyvoWebRtcController();
    const fakePc: any = {
      signalingState: 'have-local-offer',
      connectionState: 'connecting',
      iceConnectionState: 'checking',
      localDescription: { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' },
      remoteDescription: null,
      createOffer: vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' }),
      setLocalDescription: vi.fn().mockResolvedValue(undefined),
      setRemoteDescription: vi.fn().mockImplementation(async (desc: any) => {
        fakePc.remoteDescription = desc;
        fakePc.signalingState = 'stable';
      }),
      close: vi.fn(),
    };
    const onLocalSdp = vi.fn();
    const onResendLocalOffer = vi.fn();
    (controller as any).pc = fakePc;
    (controller as any).callbacks = { onLocalSdp, onResendLocalOffer };

    await controller.createOffer();
    expect(onLocalSdp).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_100);
    expect(onResendLocalOffer).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_600);
    expect(onResendLocalOffer).toHaveBeenCalledTimes(2);

    // Once answer arrives, remaining retry timers stop cleanly
    await controller.handleRemoteAnswer({ type: 'answer', sdp: 'v=0\r\n' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onResendLocalOffer).toHaveBeenCalledTimes(2);
    controller.destroy();
    vi.useRealTimers();
  });
});
