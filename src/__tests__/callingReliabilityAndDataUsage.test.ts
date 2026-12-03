/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import Module from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-application', () => ({
  nativeApplicationVersion: '2.1.0',
  nativeBuildVersion: '9',
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '2.1.0' } },
}));

const metaStore = new Map<string, string>();
vi.mock('../crypto/keystore', () => ({
  getMeta: vi.fn(async (key: string) => metaStore.get(key) ?? null),
  setMeta: vi.fn(async (key: string, value: string) => {
    metaStore.set(key, value);
  }),
}));

const { mockRtpSenders, createdPeerConnections, mockWebRtcExports } = vi.hoisted(() => {
  const senders: any[] = [];
  const pcs: any[] = [];

  class MockMediaStream {
    private tracks: any[];
    constructor(tracks: any[] = []) {
      this.tracks = [...tracks];
    }
    addTrack(t: any) {
      if (!this.tracks.some((x) => x.id === t.id)) this.tracks.push(t);
    }
    removeTrack(t: any) {
      this.tracks = this.tracks.filter((x) => x.id !== t.id);
    }
    getTracks() {
      return [...this.tracks];
    }
    getAudioTracks() {
      return this.tracks.filter((t) => t.kind === 'audio');
    }
    getVideoTracks() {
      return this.tracks.filter((t) => t.kind === 'video');
    }
    toURL() {
      return `mock://stream/${this.tracks.map((t) => t.id).join(',')}`;
    }
  }

  class MockPeerConnection {
    connectionState = 'new';
    iceConnectionState = 'new';
    signalingState = 'stable';
    remoteDescription: any = null;
    localDescription: any = null;
    ontrack: ((e: any) => void) | null = null;
    onicecandidate: ((e: any) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    oniceconnectionstatechange: (() => void) | null = null;
    private transceivers: any[] = [];
    constructor() {
      pcs.push(this);
    }
    addTrack(track: any) {
      const sender = {
        track,
        replaceTrack: vi.fn(async (nextTrack: any) => {
          sender.track = nextTrack;
        }),
        getParameters: vi.fn(() => ({ encodings: [{}] })),
        setParameters: vi.fn(async () => undefined),
      };
      senders.push(sender);
      this.transceivers.push({
        sender,
        receiver: { track },
        direction: 'sendrecv',
      });
      return sender;
    }
    getSenders() {
      return this.transceivers.map((t) => t.sender);
    }
    getTransceivers() {
      return this.transceivers;
    }
    restartIce() {}
    async createOffer() {
      return { type: 'offer', sdp: 'v=0\r\na=fingerprint:sha-256 AA:BB\r\n' };
    }
    async setLocalDescription(d: any) {
      this.localDescription = d;
    }
    close() {}
  }

  const exportsObj = {
    RTCPeerConnection: MockPeerConnection,
    RTCSessionDescription: vi.fn((x) => x),
    RTCIceCandidate: vi.fn((x) => x),
    MediaStream: MockMediaStream,
    mediaDevices: {
      getUserMedia: vi.fn(),
      getDisplayMedia: vi.fn(),
    },
  };
  return { mockRtpSenders: senders, createdPeerConnections: pcs, mockWebRtcExports: exportsObj };
});

vi.mock('react-native-webrtc', () => mockWebRtcExports);

const originalLoad = (Module as unknown as { _load: (...args: any[]) => any })._load;
vi.spyOn(Module as unknown as { _load: (...args: any[]) => any }, '_load').mockImplementation(
  (request: string, parent: unknown, isMain: boolean) => {
    if (request === 'react-native-webrtc') {
      return mockWebRtcExports;
    }
    return originalLoad.apply(Module, [request, parent, isMain]);
  },
);

import { api } from '../services/api';
import { checkCallSessionState } from '../services/nativeCallBridge';
import { checkForAppUpdate } from '../services/appUpdateService';
import { HeyvoWebRtcController } from '../services/webrtcCallService';
import { LIGHT_PALETTE, DARK_PALETTE } from '../theme/tokens';

describe('Mobile Calling, Native Incoming State, Light-Mode UI & Background Data Optimization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    metaStore.clear();
    mockRtpSenders.length = 0;
    createdPeerConnections.length = 0;
  });

  it('uses HEYVO light sky-ice chats surface palette for Light-Mode Audio Call UI', () => {
    expect(LIGHT_PALETTE.callBgGradient).toEqual(['#F7FAFF', '#F2F7FE', '#EBF3FD']);
    expect(DARK_PALETTE.callBgGradient).not.toEqual(LIGHT_PALETTE.callBgGradient);
  });

  it('distinguishes HTTP 404/inactive calls from offline network errors on foreground resume', async () => {
    vi.spyOn(api, 'get').mockRejectedValueOnce(Object.assign(new Error('Offline'), { status: 0 }));
    const networkErr = await checkCallSessionState('call-123');
    expect(networkErr.status).toBe('error');

    vi.spyOn(api, 'get').mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    const notFound = await checkCallSessionState('call-123');
    expect(notFound.status).toBe('inactive');

    vi.spyOn(api, 'get').mockResolvedValueOnce({ isActive: true, call: { id: 'call-123' } } as never);
    const active = await checkCallSessionState('call-123');
    expect(active.status).toBe('active');
  });

  it('preserves remote audio track during screen-share track arrival and requires ICE connected before marking connected', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } as never);
    const controller = new HeyvoWebRtcController();
    const onMediaConnected = vi.fn();
    let latestRemoteStream: any = null;

    const pc = await controller.createPeerConnection({
      selfUserId: 'u-1',
      peerUserId: 'u-2',
      onIceCandidate: vi.fn(),
      onRemoteStream: (s) => {
        latestRemoteStream = s;
      },
      onConnectionStateChange: vi.fn(),
      onMediaConnected,
    });

    const audioTrack = { id: 'rem-audio-1', kind: 'audio', readyState: 'live', enabled: true };
    const screenVideoTrack = { id: 'rem-screen-1', kind: 'video', readyState: 'live', enabled: true };

    pc.ontrack({
      track: audioTrack,
      streams: [{ getTracks: () => [audioTrack] }],
    });
    expect(onMediaConnected).not.toHaveBeenCalled();

    // Screen-share arrives in a separate stream during an audio call -> must NOT drop remote audio!
    pc.ontrack({
      track: screenVideoTrack,
      streams: [{ getTracks: () => [screenVideoTrack] }],
    });
    expect(latestRemoteStream.getAudioTracks().map((t: any) => t.id)).toContain('rem-audio-1');
    expect(latestRemoteStream.getVideoTracks().map((t: any) => t.id)).toContain('rem-screen-1');
    expect(onMediaConnected).not.toHaveBeenCalled();

    pc.iceConnectionState = 'connected';
    pc.connectionState = 'connected';
    pc.oniceconnectionstatechange();
    expect(onMediaConnected).toHaveBeenCalledTimes(1);

    // Recovering from transient disconnect must allow onMediaConnected to restore 'connected' state
    pc.connectionState = 'disconnected';
    pc.iceConnectionState = 'disconnected';
    pc.onconnectionstatechange();

    pc.connectionState = 'connected';
    pc.iceConnectionState = 'connected';
    pc.onconnectionstatechange();
    expect(onMediaConnected).toHaveBeenCalledTimes(2);
    controller.destroy();
  });

  it('throttles repeated foreground app-update checks even when previous fetch failed (null cache) and measures request savings', async () => {
    let networkRequests = 0;
    let totalResponseBytes = 0;
    const fetchMock = vi.fn(async () => {
      networkRequests += 1;
      const body = JSON.stringify({ error: 'Not found' });
      totalResponseBytes += body.length;
      return new Response(body, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // First resume triggers check (backend + github fallback = 2 fetches)
    await checkForAppUpdate({ force: false });
    const firstBurstReqs = networkRequests;

    // 4 more rapid resume events within 30-min throttle window must hit local throttle with 0 extra network requests!
    for (let i = 0; i < 4; i++) {
      await checkForAppUpdate({ force: false });
    }

    expect(firstBurstReqs).toBeGreaterThanOrEqual(1);
    expect(networkRequests).toBe(firstBurstReqs);
    expect(totalResponseBytes).toBeLessThan(200);
  });

  it('classifies Bluetooth, wired USB/headset, speaker, and earpiece routes exclusively with smart fallback', async () => {
    const {
      classifyAudioRouteType,
      normalizeAudioRoutes,
      pickBestNonSpeakerRoute,
      toNativeAudioRouteType,
    } = await import('../services/callMediaUtils');

    expect(classifyAudioRouteType('BluetoothHFP', 'AirPods Pro')).toBe('bluetooth');
    expect(classifyAudioRouteType('BluetoothA2DPOutput', 'Sony WH-1000XM5')).toBe('bluetooth');
    expect(classifyAudioRouteType('BluetoothLE', 'Buds2')).toBe('bluetooth');
    expect(classifyAudioRouteType('CarAudio', 'Car HandsFree')).toBe('bluetooth');
    expect(classifyAudioRouteType('USBAudio', 'USB-C Headphones')).toBe('headset');
    expect(classifyAudioRouteType('Speakerphone', 'Speaker')).toBe('speaker');
    expect(classifyAudioRouteType('Receiver', 'iPhone')).toBe('earpiece');

    const normalized = normalizeAudioRoutes(
      [
        { id: 'bt-uid-1', name: 'AirPods Pro', type: 'BluetoothHFP', selected: true },
        { id: 'ios:speaker', name: 'Speaker', type: 'Speaker', selected: true },
        { id: 'ios:earpiece', name: 'iPhone Earpiece', type: 'Phone', selected: false },
      ],
      true,
    );

    // Enforces single active route selection & preserves native device id
    expect(normalized.filter((r) => r.selected)).toHaveLength(1);
    expect(normalized.find((r) => r.selected)?.id).toBe('bt-uid-1');

    // When nothing is explicitly selected, prefers Bluetooth over Speaker fallback
    const autoPreferred = normalizeAudioRoutes(
      [
        { id: 'ios:speaker', name: 'Speaker', type: 'Speaker', selected: false },
        { id: 'bt-uid-2', name: 'JBL Live', type: 'Bluetooth', selected: false },
        { id: 'ios:earpiece', name: 'Phone Earpiece', type: 'Phone', selected: false },
      ],
      true,
    );
    expect(autoPreferred.find((r) => r.selected)?.id).toBe('bt-uid-2');

    // Smart non-speaker fallback prefers Bluetooth -> Headset -> Earpiece
    expect(pickBestNonSpeakerRoute(autoPreferred)?.id).toBe('bt-uid-2');
    expect(toNativeAudioRouteType('bluetooth')).toBe('Bluetooth');
    expect(toNativeAudioRouteType('headset')).toBe('Headset');
    expect(toNativeAudioRouteType('speaker')).toBe('Speaker');
    expect(toNativeAudioRouteType('earpiece')).toBe('Phone');
  });

  it('computes safe floating PiP bounds and snaps/clamps across portrait and landscape screen sizes', async () => {
    const {
      computeMobilePipBounds,
      clampPipPosition,
      snapPipPosition,
    } = await import('../services/callMediaUtils');

    const portrait = computeMobilePipBounds({
      screenWidth: 390,
      screenHeight: 844,
      insetTop: 47,
      insetBottom: 34,
      insetLeft: 0,
      insetRight: 0,
      isLandscape: false,
    });
    expect(portrait.minY).toBeGreaterThanOrEqual(47 + 76);
    expect(portrait.maxY + portrait.height).toBeLessThanOrEqual(844 - 34 - 96);
    expect(portrait.maxX + portrait.width).toBeLessThan(390);

    const outOfBounds = clampPipPosition({ x: -120, y: 5000 }, portrait);
    expect(outOfBounds).toEqual({ x: portrait.minX, y: portrait.maxY });

    const snappedLeftTop = snapPipPosition({ x: portrait.minX + 30, y: portrait.minY + 12 }, portrait);
    expect(snappedLeftTop).toEqual({ x: portrait.minX, y: portrait.minY });

    const landscape = computeMobilePipBounds({
      screenWidth: 844,
      screenHeight: 390,
      insetTop: 0,
      insetBottom: 21,
      insetLeft: 47,
      insetRight: 47,
      isLandscape: true,
    });
    expect(landscape.width).toBeGreaterThan(landscape.height);
    expect(landscape.minX).toBeGreaterThanOrEqual(47);
    expect(landscape.maxY + landscape.height).toBeLessThanOrEqual(390 - 21 - 84);
  });
});
