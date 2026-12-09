/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { PermissionsAndroid, Platform } from 'react-native';
import type { CallType } from '@aevra/shared';
import { api } from './api';
import { useThermalStore } from '../store/useThermalStore';
import {
  clearIceServerCache,
  computeCallQualityFromStatsReport,
  DEFAULT_STUN_ICE_SERVERS,
  fetchCachedIceServers,
  getVideoAdaptiveProfile,
  isPolitePeer,
  prefetchCachedIceServers,
  type CallQualityMetrics,
  type CallQualityTier,
  type IceServerConfig,
  type IceServerResponse,
  type PreviousRtpSample,
} from './callMediaUtils';

export type { CallQualityMetrics, CallQualityTier, IceServerConfig, IceServerResponse };

interface WebRtcModuleShape {
  RTCPeerConnection: new (config: {
    iceServers: IceServerConfig[];
    iceTransportPolicy?: 'all' | 'relay';
    bundlePolicy?: 'max-bundle' | 'balanced';
    rtcpMuxPolicy?: 'require';
  }) => any;
  RTCSessionDescription: new (init: { type: string; sdp?: string }) => any;
  RTCIceCandidate: new (init: Record<string, unknown>) => any;
  MediaStream: new (tracks?: any[]) => any;
  mediaDevices: {
    getUserMedia(constraints: unknown): Promise<any>;
    getDisplayMedia?(constraints: unknown): Promise<any>;
  };
}

function loadWebRtc(): WebRtcModuleShape {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('react-native-webrtc');
}

export function extractSdpFingerprint(sdp: string | undefined): string | null {
  if (!sdp) return null;
  const line = sdp.split(/\r?\n/).find((l) => l.startsWith('a=fingerprint:'));
  if (!line) return null;
  return line.slice('a=fingerprint:'.length).trim();
}

export async function getCachedIceServers(forceRefresh = false): Promise<IceServerConfig[]> {
  return fetchCachedIceServers(
    () => api.get<IceServerResponse>('/calls/ice-servers'),
    forceRefresh,
  );
}

export async function prefetchIceServers(): Promise<IceServerConfig[]> {
  return prefetchCachedIceServers(() => api.get<IceServerResponse>('/calls/ice-servers'));
}

export { clearIceServerCache };

export async function requestCallMediaPermissions(callType: CallType): Promise<void> {
  if (Platform.OS === 'android') {
    const permissions: Array<
      (typeof PermissionsAndroid.PERMISSIONS)[keyof typeof PermissionsAndroid.PERMISSIONS]
    > = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
    if (callType === 'video') {
      permissions.push(PermissionsAndroid.PERMISSIONS.CAMERA);
    }
    if (
      typeof Platform.Version === 'number' &&
      Platform.Version >= 31 &&
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
    ) {
      permissions.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
    }
    const results = await PermissionsAndroid.requestMultiple(permissions);
    const micGranted =
      results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
    const camGranted =
      callType !== 'video' ||
      results[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;

    if (!micGranted || !camGranted) {
      const missing = !micGranted && !camGranted ? 'Microphone and Camera' : !micGranted ? 'Microphone' : 'Camera';
      throw new Error(`${missing} permission is required for ${callType} calls. Please enable it in App Settings.`);
    }
    return;
  }

  if (Platform.OS === 'ios') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const expoAudio = require('expo-audio');
      if (expoAudio?.AudioModule?.requestRecordingPermissionsAsync) {
        const audioPerm = await expoAudio.AudioModule.requestRecordingPermissionsAsync();
        if (!audioPerm?.granted) {
          throw new Error('Microphone permission is required for calls. Enable it in iOS Settings.');
        }
      }
      if (callType === 'video') {
        let camGranted: boolean | null = null;
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const expoCamera = require('expo-camera');
          if (expoCamera?.Camera?.requestCameraPermissionsAsync) {
            const camPerm = await expoCamera.Camera.requestCameraPermissionsAsync();
            camGranted = Boolean(camPerm?.granted);
          }
        } catch {
          camGranted = null;
        }
        if (camGranted === null) {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const imagePicker = require('expo-image-picker');
          if (imagePicker?.requestCameraPermissionsAsync) {
            const camPerm = await imagePicker.requestCameraPermissionsAsync();
            camGranted = Boolean(camPerm?.granted);
          }
        }
        if (camGranted === false) {
          throw new Error('Camera permission is required for video calls. Enable it in iOS Settings.');
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('permission is required')) {
        throw err;
      }
    }
  }
}

export function normalizeIceServers(rawIceServers: IceServerConfig[]): IceServerConfig[] {
  const cleaned = rawIceServers
    .map((s) => {
      const rawUrlValue = s?.urls ?? (s as unknown as { url?: string | string[] })?.url;
      const urlsList = Array.isArray(rawUrlValue) ? rawUrlValue : [rawUrlValue];
      const normalizedUrls = urlsList
        .map((u) => String(u ?? '').trim())
        .filter(Boolean);
      if (normalizedUrls.length === 0) return null;

      const entry: IceServerConfig = {
        urls: Array.isArray(rawUrlValue) ? normalizedUrls : normalizedUrls[0],
      };
      if (typeof s.username === 'string' && s.username.trim()) {
        entry.username = s.username;
      }
      if (typeof s.credential === 'string' && s.credential.trim()) {
        entry.credential = s.credential;
      }
      return entry;
    })
    .filter((s): s is IceServerConfig => Boolean(s));

  const hasStun = cleaned.some((s) => {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    return list.some((u) => /^stuns?:/i.test(u));
  });

  if (cleaned.length === 0) {
    return DEFAULT_STUN_ICE_SERVERS.map((s) => ({
      ...s,
      urls: Array.isArray(s.urls) ? [...s.urls] : s.urls,
    }));
  }

  if (!hasStun) {
    return [
      ...cleaned,
      ...DEFAULT_STUN_ICE_SERVERS.map((s) => ({
        ...s,
        urls: Array.isArray(s.urls) ? [...s.urls] : s.urls,
      })),
    ];
  }

  return cleaned;
}

function isValidIceCandidatePayload(candidate: unknown): candidate is Record<string, unknown> {
  if (!candidate || typeof candidate !== 'object') return false;
  const c = candidate as Record<string, unknown>;
  const candidateStr = typeof c.candidate === 'string' ? c.candidate.trim() : '';
  if (!candidateStr) return false;
  const hasMid = typeof c.sdpMid === 'string' && c.sdpMid.length > 0;
  const hasMline = typeof c.sdpMLineIndex === 'number' && Number.isFinite(c.sdpMLineIndex);
  return hasMid || hasMline;
}

export class HeyvoWebRtcController {
  private pc: any = null;
  private localStream: any = null;
  private screenStream: any = null;
  private cameraSender: any = null;
  private screenSender: any = null;
  private remoteStream: any = null;
  private remoteTrackIds = new Set<string>();
  private pendingCandidates: Record<string, unknown>[] = [];
  private facingMode: 'user' | 'environment' = 'user';
  private polite = false;
  private makingOffer = false;
  private ignoreOffer = false;
  private isSettingRemoteAnswerPending = false;
  private pendingIceRestart = false;
  private pendingRemoteAnswer: { type: string; sdp?: string } | null = null;
  private lastRemoteOfferSdp: string | null = null;
  private lastOfferWasDuplicate = false;
  private lastLocalAnswerPayload: {
    answer?: { type: 'answer'; sdp: string };
    fingerprint: string | null;
  } | null = null;
  private isScreenSharing = false;
  private cameraTrackWasEnabled = true;
  private disconnectedRestartTimer: ReturnType<typeof setTimeout> | null = null;
  private iceCheckingStallTimer: ReturnType<typeof setTimeout> | null = null;
  private answerWaitTimers: Array<ReturnType<typeof setTimeout>> = [];
  private iceCheckingStallRecoveryDone = false;
  private hasTurnRelay = false;
  private iceRestartCooldownUntil = 0;
  private prevRtpSample: PreviousRtpSample | null = null;
  private currentAdaptiveTier: CallQualityTier | null = null;
  private lowBandwidthMode = false;
  private mediaConnectedFired = false;

  private callbacks: {
    onLocalSdp?: (sdp: { type: 'offer' | 'answer'; sdp: string }, fingerprint: string | null) => void;
    onResendLocalOffer?: (sdp: { type: 'offer'; sdp: string }, fingerprint: string | null) => void;
    onMediaConnected?: () => void;
    onIceRestartRequested?: () => void;
    onIceStalled?: (hasTurnRelay: boolean) => void;
    onScreenShareEndedBySystem?: () => void;
    onRemoteTrackStateChange?: (stream: any) => void;
  } = {};

  getRemoteStream(): any {
    return this.remoteStream;
  }

  getLocalStream(): any {
    return this.localStream;
  }

  getScreenStream(): any {
    return this.screenStream;
  }

  getIsScreenSharing(): boolean {
    return this.isScreenSharing;
  }

  isReady(): boolean {
    return Boolean(this.pc);
  }

  hasRemoteDescription(): boolean {
    return Boolean(this.pc?.remoteDescription);
  }

  hasLocalOffer(): boolean {
    return (
      this.pc?.signalingState === 'have-local-offer' ||
      this.pc?.localDescription?.type === 'offer'
    );
  }

  isMakingOffer(): boolean {
    return this.makingOffer;
  }

  hasTurnServerConfigured(): boolean {
    return this.hasTurnRelay;
  }

  isMediaConnected(): boolean {
    if (!this.pc) return false;
    return (
      this.pc.connectionState === 'connected' ||
      this.pc.iceConnectionState === 'connected' ||
      this.pc.iceConnectionState === 'completed'
    );
  }

  notifyMediaConnectedIfReady(): boolean {
    if (this.isMediaConnected() && !this.mediaConnectedFired) {
      this.mediaConnectedFired = true;
      this.clearIceRecoveryTimers();
      this.callbacks.onMediaConnected?.();
      return true;
    }
    return this.mediaConnectedFired;
  }

  private clearAnswerWaitTimer(): void {
    for (const timer of this.answerWaitTimers) {
      clearTimeout(timer);
    }
    this.answerWaitTimers = [];
  }

  private scheduleAnswerWaitResend(
    sdp: { type: 'offer'; sdp: string },
    fingerprint: string | null,
  ): void {
    this.clearAnswerWaitTimer();
    const retryDelaysMs = [2000, 4500, 8000];
    for (const delayMs of retryDelaysMs) {
      const timer = setTimeout(() => {
        if (!this.pc || this.pc.remoteDescription || this.mediaConnectedFired) return;
        this.callbacks.onResendLocalOffer?.(sdp, fingerprint);
      }, delayMs);
      this.answerWaitTimers.push(timer);
    }
  }

  private clearIceRecoveryTimers(): void {
    this.clearAnswerWaitTimer();
    if (this.disconnectedRestartTimer) {
      clearTimeout(this.disconnectedRestartTimer);
      this.disconnectedRestartTimer = null;
    }
    if (this.iceCheckingStallTimer) {
      clearTimeout(this.iceCheckingStallTimer);
      this.iceCheckingStallTimer = null;
    }
  }

  private scheduleIceCheckingStallRecovery(): void {
    if (this.mediaConnectedFired || !this.pc) return;
    if (this.iceCheckingStallTimer) {
      clearTimeout(this.iceCheckingStallTimer);
    }
    const delayMs = this.iceCheckingStallRecoveryDone ? 5_500 : 5_500;
    this.iceCheckingStallTimer = setTimeout(() => {
      this.iceCheckingStallTimer = null;
      if (!this.pc || this.mediaConnectedFired || this.notifyMediaConnectedIfReady()) {
        return;
      }
      if (!this.iceCheckingStallRecoveryDone) {
        this.iceCheckingStallRecoveryDone = true;
        // Refresh TURN/STUN credentials and attempt a clean ICE restart if checking stalled
        void this.restartIceAndOffer(true).finally(() => {
          if (!this.mediaConnectedFired && this.pc) {
            this.scheduleIceCheckingStallRecovery();
          }
        });
      } else {
        this.callbacks.onIceStalled?.(this.hasTurnRelay);
      }
    }, delayMs);
  }

  private async resolveAdaptiveVideoProfile(): Promise<{
    width: number;
    height: number;
    frameRate: number;
  }> {
    const thermalThrottled = useThermalStore.getState().shouldThrottleMedia();
    let videoProfile: { width: number; height: number; frameRate: number } = thermalThrottled
      ? { width: 640, height: 480, frameRate: 20 }
      : { width: 1280, height: 720, frameRate: 30 };

    if (!thermalThrottled) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const NetInfo = require('@react-native-community/netinfo')?.default ?? require('@react-native-community/netinfo');
        const net = await NetInfo?.fetch?.();
        const gen = net?.details?.cellularGeneration as string | undefined;
        if (net?.type === 'cellular') {
          if (gen === '2g') {
            videoProfile = { width: 480, height: 360, frameRate: 15 };
          } else if (gen === '3g') {
            videoProfile = { width: 640, height: 480, frameRate: 20 };
          }
        }
      } catch {
        // Default to 720p30 when NetInfo is unavailable
      }
    }
    return videoProfile;
  }

  async startLocalMedia(callType: CallType): Promise<any> {
    await requestCallMediaPermissions(callType);
    const { mediaDevices } = loadWebRtc();

    const videoProfile =
      callType === 'video'
        ? await this.resolveAdaptiveVideoProfile()
        : { width: 1280, height: 720, frameRate: 30 };

    const audioConstraints =
      Platform.OS === 'android'
        ? {
            googEchoCancellation: true,
            googAutoGainControl: true,
            googNoiseSuppression: true,
            googHighpassFilter: true,
          }
        : {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          };

    let stream: any;
    try {
      stream = await mediaDevices.getUserMedia({
        audio: audioConstraints,
        video:
          callType === 'video'
            ? {
                facingMode: this.facingMode,
                width: { ideal: videoProfile.width },
                height: { ideal: videoProfile.height },
                frameRate: { ideal: videoProfile.frameRate, max: videoProfile.frameRate },
              }
            : false,
      });
    } catch {
      // Progressive fallback to generic hardware audio & camera defaults
      stream = await mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video' ? { facingMode: this.facingMode } : false,
      });
    }
    for (const audioTrack of stream?.getAudioTracks?.() ?? []) {
      audioTrack.enabled = true;
    }
    this.localStream = stream;
    return stream;
  }

  private async configureSenderParameters(sender: any, kind: 'audio' | 'video'): Promise<void> {
    if (!sender || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
      return;
    }
    try {
      const params = sender.getParameters();
      if (!params || !Array.isArray(params.encodings)) return;
      if (params.encodings.length === 0) {
        params.encodings = [{}];
      }
      if (kind === 'audio') {
        // Leave audio bitrate uncapped in normal conditions so native Opus matches browser defaults;
        // only throttle when explicit low-bandwidth mode is active, and always keep encoding.active true.
        if (!this.lowBandwidthMode && !params.encodings[0].maxBitrate) {
          return;
        }
        params.encodings[0].active = true;
        params.encodings[0].maxBitrate = this.lowBandwidthMode ? 24_000 : undefined;
      } else {
        const effectiveTier: CallQualityTier = this.lowBandwidthMode
          ? 'poor'
          : (this.currentAdaptiveTier ?? 'good');
        const profile = getVideoAdaptiveProfile(effectiveTier);
        params.encodings[0].active = true;
        params.encodings[0].maxBitrate = profile.maxBitrate;
        params.encodings[0].maxFramerate = profile.maxFramerate;
        params.encodings[0].scaleResolutionDownBy = profile.scaleResolutionDownBy;
      }
      await sender.setParameters(params);
    } catch {
      // Non-fatal on drivers that restrict dynamic sender params
    }
  }

  async applyAdaptiveVideoBitrate(tier: CallQualityTier): Promise<void> {
    if (!this.pc || this.currentAdaptiveTier === tier) return;
    this.currentAdaptiveTier = tier;
    if (this.lowBandwidthMode) return;
    const senders: any[] = typeof this.pc.getSenders === 'function' ? this.pc.getSenders() : [];
    for (const sender of senders) {
      if (sender?.track?.kind === 'audio') {
        await this.configureSenderParameters(sender, 'audio');
      } else if (sender?.track?.kind === 'video' && !this.isScreenSharing) {
        await this.configureSenderParameters(sender, 'video');
      }
    }
  }

  async setLowBandwidthMode(enabled: boolean): Promise<void> {
    if (this.lowBandwidthMode === enabled) return;
    this.lowBandwidthMode = enabled;
    if (!this.pc) return;
    const senders: any[] = typeof this.pc.getSenders === 'function' ? this.pc.getSenders() : [];
    for (const sender of senders) {
      if (sender?.track?.kind === 'audio') {
        await this.configureSenderParameters(sender, 'audio');
      } else if (sender?.track?.kind === 'video' && !this.isScreenSharing) {
        await this.configureSenderParameters(sender, 'video');
      }
    }
  }

  async createPeerConnection(opts: {
    selfUserId?: string | null;
    peerUserId?: string;
    onIceCandidate: (candidate: Record<string, unknown>) => void;
    onRemoteStream: (stream: any) => void;
    onConnectionStateChange: (state: string) => void;
    onMediaConnected?: () => void;
    onIceStalled?: (hasTurnRelay: boolean) => void;
    onLocalSdp?: (sdp: { type: 'offer' | 'answer'; sdp: string }, fingerprint: string | null) => void;
    onResendLocalOffer?: (sdp: { type: 'offer'; sdp: string }, fingerprint: string | null) => void;
    onScreenShareEndedBySystem?: () => void;
    onRemoteTrackStateChange?: (stream: any) => void;
  }): Promise<any> {
    const { RTCPeerConnection } = loadWebRtc();
    this.polite = isPolitePeer(opts.selfUserId, opts.peerUserId);
    this.callbacks = {
      onLocalSdp: opts.onLocalSdp,
      onResendLocalOffer: opts.onResendLocalOffer,
      onMediaConnected: opts.onMediaConnected,
      onIceStalled: opts.onIceStalled,
      onScreenShareEndedBySystem: opts.onScreenShareEndedBySystem,
      onRemoteTrackStateChange: opts.onRemoteTrackStateChange,
    };

    const rawIceServers = await getCachedIceServers();
    const iceServers = normalizeIceServers(rawIceServers);
    this.hasTurnRelay = iceServers.some((s) => {
      const list = Array.isArray(s.urls) ? s.urls : [s.urls];
      return list.some((u) => /^turns?:/i.test(String(u ?? '').trim()));
    });
    const pc = new (RTCPeerConnection as any)({
      iceServers,
      iceCandidatePoolSize: 4,
      iceTransportPolicy: 'all',
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    this.pc = pc;
    this.cameraSender = null;
    this.screenSender = null;
    this.remoteTrackIds.clear();
    this.remoteStream = null;
    this.pendingRemoteAnswer = null;
    this.lastRemoteOfferSdp = null;
    this.lastLocalAnswerPayload = null;
    this.iceCheckingStallRecoveryDone = false;
    this.mediaConnectedFired = false;

    if (this.localStream) {
      const tracks = this.localStream.getTracks();
      for (const track of tracks) {
        const sender = pc.addTrack(track, this.localStream);
        if (track.kind === 'video') {
          this.cameraSender = sender;
        }
        if (track.kind === 'audio' || track.kind === 'video') {
          void this.configureSenderParameters(sender, track.kind);
        }
      }
    }

    pc.onicecandidate = (event: any) => {
      const c = event?.candidate;
      const candidateStr = typeof c?.candidate === 'string' ? c.candidate.trim() : '';
      if (!c || !candidateStr) return;
      const payload: Record<string, unknown> = { candidate: candidateStr };
      if (typeof c.sdpMid === 'string') {
        payload.sdpMid = c.sdpMid;
      }
      if (typeof c.sdpMLineIndex === 'number') {
        payload.sdpMLineIndex = c.sdpMLineIndex;
      }
      opts.onIceCandidate(payload);
    };

    // Single authoritative remote audio/video stream attachment (prevents duplicate audio playback
    // and preserves audio tracks when video/screen-share tracks arrive via renegotiation)
    pc.ontrack = (event: any) => {
      const incomingStream = event.streams?.[0] ?? null;
      const track = event.track;
      const { MediaStream } = loadWebRtc();

      if (!this.remoteStream) {
        this.remoteStream =
          incomingStream &&
          typeof incomingStream.getAudioTracks === 'function' &&
          typeof incomingStream.addTrack === 'function'
            ? incomingStream
            : new MediaStream();
      }

      const attachTrackListeners = (t: any) => {
        if (!t) return;
        t.enabled = true;
        if (this.remoteTrackIds.has(t.id)) return;
        this.remoteTrackIds.add(t.id);
        try {
          const existingTracks = this.remoteStream.getTracks?.() ?? [];
          if (
            !existingTracks.some((existing: any) => existing.id === t.id) &&
            typeof this.remoteStream.addTrack === 'function'
          ) {
            this.remoteStream.addTrack(t);
          }
        } catch {
          // Ignore duplicate add
        }
        const notifyTrackRefresh = () => {
          if (t.readyState === 'ended') {
            try {
              this.remoteStream?.removeTrack?.(t);
              this.remoteTrackIds.delete(t.id);
            } catch {}
          } else {
            t.enabled = true;
          }
          if (this.remoteStream) {
            this.callbacks.onRemoteTrackStateChange?.(this.remoteStream);
          }
        };
        if (typeof t.addEventListener === 'function') {
          t.addEventListener('mute', notifyTrackRefresh);
          t.addEventListener('unmute', notifyTrackRefresh);
          t.addEventListener('ended', notifyTrackRefresh);
        } else {
          t.onmute = notifyTrackRefresh;
          t.onunmute = notifyTrackRefresh;
          t.onended = notifyTrackRefresh;
        }
      };

      if (incomingStream && typeof incomingStream.getTracks === 'function') {
        for (const streamTrack of incomingStream.getTracks()) {
          attachTrackListeners(streamTrack);
        }
      }
      if (track) {
        attachTrackListeners(track);
      }

      opts.onRemoteStream(this.remoteStream);
      checkMediaConnected();
    };

    const checkMediaConnected = () => {
      // Wait for real ICE/DTLS transport establishment rather than SDP-only track events
      const isConnected =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed';

      if (isConnected && !this.mediaConnectedFired) {
        this.mediaConnectedFired = true;
        this.clearIceRecoveryTimers();
        this.callbacks.onMediaConnected?.();
      }
    };

    const handleStateTransition = (state: string) => {
      opts.onConnectionStateChange(state);
      checkMediaConnected();
      if (state === 'disconnected') {
        this.mediaConnectedFired = false;
        if (!this.disconnectedRestartTimer) {
          this.disconnectedRestartTimer = setTimeout(() => {
            this.disconnectedRestartTimer = null;
            void this.restartIceAndOffer(false);
          }, 1800);
        }
      } else if (state === 'failed') {
        this.mediaConnectedFired = false;
        if (this.disconnectedRestartTimer) {
          clearTimeout(this.disconnectedRestartTimer);
          this.disconnectedRestartTimer = null;
        }
        void this.restartIceAndOffer(true);
      }
    };

    pc.onconnectionstatechange = () => {
      handleStateTransition(pc.connectionState ?? 'connecting');
    };

    pc.oniceconnectionstatechange = () => {
      const iceState = pc.iceConnectionState;
      if (iceState === 'connected' || iceState === 'completed') {
        handleStateTransition('connected');
      } else if (iceState === 'disconnected' || iceState === 'failed') {
        console.warn('[HEYVO-WebRTC] ICE connection state:', iceState, 'hasTurnRelay=', this.hasTurnRelay);
        handleStateTransition(iceState);
      }
    };

    return pc;
  }

  async createOffer(options?: { iceRestart?: boolean }): Promise<{
    sdp: { type: 'offer'; sdp: string };
    fingerprint: string | null;
  } | null> {
    if (!this.pc || this.makingOffer) return null;
    try {
      this.makingOffer = true;
      const offer = await this.pc.createOffer(options?.iceRestart ? { iceRestart: true } : undefined);
      await this.pc.setLocalDescription(offer);
      const localSdp = this.pc.localDescription?.sdp ?? offer.sdp;
      const payload = {
        sdp: { type: 'offer' as const, sdp: localSdp },
        fingerprint: extractSdpFingerprint(localSdp),
      };
      this.callbacks.onLocalSdp?.(payload.sdp, payload.fingerprint);
      this.scheduleAnswerWaitResend(payload.sdp, payload.fingerprint);
      this.scheduleIceCheckingStallRecovery();
      return payload;
    } finally {
      this.makingOffer = false;
      if (this.pendingRemoteAnswer) {
        const queuedAnswer = this.pendingRemoteAnswer;
        this.pendingRemoteAnswer = null;
        void this.handleRemoteAnswer(queuedAnswer).catch(() => undefined);
      } else if (this.pendingIceRestart) {
        this.pendingIceRestart = false;
        void this.restartIceAndOffer();
      }
    }
  }

  async restartIceAndOffer(forceRefreshIce = false): Promise<{
    sdp: { type: 'offer'; sdp: string };
    fingerprint: string | null;
  } | null> {
    if (!this.pc) return null;
    if (this.makingOffer) {
      this.pendingIceRestart = true;
      return null;
    }
    const now = Date.now();
    if (now < this.iceRestartCooldownUntil) {
      return null;
    }
    this.iceRestartCooldownUntil = now + 2500;
    try {
      if (forceRefreshIce) {
        const freshIce = await getCachedIceServers(true).catch(() => null);
        if (freshIce?.length && typeof this.pc.setConfiguration === 'function') {
          try {
            const currentCfg = typeof this.pc.getConfiguration === 'function' ? this.pc.getConfiguration() : {};
            this.pc.setConfiguration({ ...currentCfg, iceServers: normalizeIceServers(freshIce) });
          } catch {
            // Ignore unsupported live ICE configuration updates
          }
        }
      }
      if (typeof this.pc.restartIce === 'function') {
        this.pc.restartIce();
      }
      return await this.createOffer({ iceRestart: true });
    } catch {
      return null;
    }
  }

  wasLastRemoteOfferDuplicate(): boolean {
    return this.lastOfferWasDuplicate;
  }

  async handleRemoteOffer(sdp: {
    type: string;
    sdp?: string;
  }): Promise<{
    answer?: { type: 'answer'; sdp: string };
    fingerprint: string | null;
    ignored: boolean;
  }> {
    if (!this.pc) {
      throw new Error('Peer connection is not initialized');
    }
    if (sdp.type === 'offer' && sdp.sdp && this.lastRemoteOfferSdp === sdp.sdp && this.lastLocalAnswerPayload) {
      this.lastOfferWasDuplicate = true;
      return { ...this.lastLocalAnswerPayload, ignored: false };
    }
    this.lastOfferWasDuplicate = false;
    const { RTCSessionDescription } = loadWebRtc();

    // Perfect Negotiation glare handling using deterministic polite/impolite peer role
    const offerCollision =
      sdp.type === 'offer' && (this.makingOffer || this.pc.signalingState !== 'stable');
    this.ignoreOffer = !this.polite && offerCollision;
    if (this.ignoreOffer) {
      return { fingerprint: null, ignored: true };
    }
    if (offerCollision && this.pc.signalingState === 'have-local-offer') {
      try {
        await this.pc.setLocalDescription({ type: 'rollback' });
      } catch (rollbackErr) {
        console.warn('[HEYVO-WebRTC] Rollback warning:', rollbackErr);
      }
    }

    try {
      await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
    } catch (err) {
      console.warn('[HEYVO-WebRTC] setRemoteDescription(offer) failed:', err);
      throw err;
    }

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.flushPendingIce();
    this.scheduleIceCheckingStallRecovery();

    const localSdp = this.pc.localDescription?.sdp ?? answer.sdp;
    const answerPayload = { type: 'answer' as const, sdp: localSdp };
    const fingerprint = extractSdpFingerprint(localSdp);
    const resultPayload = {
      answer: answerPayload,
      fingerprint,
    };
    if (sdp.type === 'offer' && sdp.sdp) {
      this.lastRemoteOfferSdp = sdp.sdp;
      this.lastLocalAnswerPayload = resultPayload;
    }
    return {
      ...resultPayload,
      ignored: false,
    };
  }

  async handleRemoteAnswer(sdp: { type: string; sdp?: string }): Promise<void> {
    if (!this.pc) return;
    if (this.makingOffer) {
      this.pendingRemoteAnswer = sdp;
      return;
    }
    const canAcceptAnswer =
      this.pc.signalingState === 'have-local-offer' ||
      (this.pc.signalingState !== 'stable' && this.pc.localDescription?.type === 'offer');
    if (!canAcceptAnswer) {
      console.warn('[HEYVO-WebRTC] Ignored remote answer in signalingState:', this.pc.signalingState);
      return;
    }
    this.clearAnswerWaitTimer();
    const { RTCSessionDescription } = loadWebRtc();
    try {
      this.isSettingRemoteAnswerPending = true;
      await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.flushPendingIce();
      this.scheduleIceCheckingStallRecovery();
    } catch (err) {
      console.warn('[HEYVO-WebRTC] setRemoteDescription(answer) failed:', err);
      throw err;
    } finally {
      this.isSettingRemoteAnswerPending = false;
    }
  }

  async addIceCandidate(candidate: Record<string, unknown>): Promise<void> {
    if (!isValidIceCandidatePayload(candidate)) {
      return;
    }
    if (!this.pc || !this.pc.remoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    const { RTCIceCandidate } = loadWebRtc();
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (err) {
      console.warn('[HEYVO-WebRTC] addIceCandidate failed:', err);
    }
  }

  private async flushPendingIce(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription || this.pendingCandidates.length === 0) return;
    const { RTCIceCandidate } = loadWebRtc();
    const queue = this.pendingCandidates.splice(0, this.pendingCandidates.length);
    for (const c of queue) {
      if (!isValidIceCandidatePayload(c)) continue;
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(c));
      } catch (err) {
        console.warn('[HEYVO-WebRTC] flushPendingIce candidate failed:', err);
      }
    }
  }

  setMuted(muted: boolean): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  setCameraEnabled(enabled: boolean): void {
    this.cameraTrackWasEnabled = enabled;
    if (!this.localStream) return;
    for (const track of this.localStream.getVideoTracks()) {
      track.enabled = enabled;
    }
  }

  switchCamera(): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getVideoTracks()) {
      if (typeof track._switchCamera === 'function') {
        track._switchCamera();
      }
    }
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
  }

  /**
   * Seamlessly attaches a live camera video track to an active audio-only session
   * and triggers glare-safe WebRTC renegotiation without interrupting audio or Bluetooth.
   */
  async upgradeAudioToVideo(): Promise<any> {
    await requestCallMediaPermissions('video');
    const { mediaDevices, MediaStream } = loadWebRtc();

    const existingCam = this.localStream?.getVideoTracks?.()?.find(
      (t: any) => t && t.readyState !== 'ended',
    );
    if (existingCam) {
      existingCam.enabled = true;
      this.cameraTrackWasEnabled = true;
      return this.localStream;
    }

    const videoProfile = await this.resolveAdaptiveVideoProfile();
    let camStream: any;
    try {
      camStream = await mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: this.facingMode,
          width: { ideal: videoProfile.width },
          height: { ideal: videoProfile.height },
          frameRate: { ideal: videoProfile.frameRate, max: videoProfile.frameRate },
        },
      });
    } catch {
      camStream = await mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: this.facingMode },
      });
    }

    const videoTrack = camStream?.getVideoTracks?.()?.[0];
    if (!videoTrack || videoTrack.readyState === 'ended') {
      try {
        camStream?.getTracks?.().forEach((t: any) => t.stop?.());
        camStream?.release?.();
      } catch {}
      throw new Error('Could not acquire camera video stream.');
    }

    videoTrack.enabled = true;
    this.cameraTrackWasEnabled = true;

    if (!this.localStream) {
      this.localStream = camStream;
    } else {
      try {
        for (const stale of this.localStream.getVideoTracks?.() ?? []) {
          try {
            this.localStream.removeTrack?.(stale);
            stale.stop?.();
          } catch {}
        }
        if (typeof this.localStream.addTrack === 'function') {
          this.localStream.addTrack(videoTrack);
        } else {
          this.localStream = new MediaStream([
            ...(this.localStream.getAudioTracks?.() ?? []),
            videoTrack,
          ]);
        }
      } catch {
        // Fallback when addTrack is unavailable on mock stream
      }
    }

    if (this.pc && !this.isScreenSharing) {
      const senders: any[] = typeof this.pc.getSenders === 'function' ? this.pc.getSenders() : [];
      const transceivers: any[] =
        typeof this.pc.getTransceivers === 'function' ? this.pc.getTransceivers() : [];
      const videoTransceiver = transceivers.find(
        (t) =>
          t?.sender === this.cameraSender ||
          t?.sender === this.screenSender ||
          t?.receiver?.track?.kind === 'video' ||
          t?.mid === 'video',
      );
      const existingVideoSender =
        this.cameraSender ??
        this.screenSender ??
        videoTransceiver?.sender ??
        senders.find((s) => s?.track?.kind === 'video');

      if (existingVideoSender && typeof existingVideoSender.replaceTrack === 'function') {
        await existingVideoSender.replaceTrack(videoTrack);
        this.cameraSender = existingVideoSender;
        if (
          videoTransceiver &&
          (videoTransceiver.direction === 'inactive' || videoTransceiver.direction === 'recvonly')
        ) {
          try {
            videoTransceiver.direction = 'sendrecv';
          } catch {}
        }
        await this.configureSenderParameters(existingVideoSender, 'video');
        await this.createOffer();
      } else {
        this.cameraSender = this.pc.addTrack(videoTrack, this.localStream);
        await this.configureSenderParameters(this.cameraSender, 'video');
        await this.createOffer();
      }
    }

    return this.localStream;
  }

  async startScreenShare(onBeforePicker?: () => void): Promise<any> {
    if (this.isScreenSharing && this.screenStream) {
      return this.screenStream;
    }
    const { mediaDevices } = loadWebRtc();
    if (typeof mediaDevices?.getDisplayMedia !== 'function') {
      throw new Error('Screen sharing is not supported on this device.');
    }

    if (Platform.OS === 'ios') {
      onBeforePicker?.();
    }

    const stream = await mediaDevices.getDisplayMedia({ video: true });
    const screenTrack = stream?.getVideoTracks?.()?.[0];
    if (!screenTrack || screenTrack.readyState === 'ended') {
      try {
        stream?.getTracks?.().forEach((t: any) => t.stop?.());
        stream?.release?.();
      } catch {
        // Ignore
      }
      throw new Error('Screen sharing permission was declined or cancelled.');
    }

    this.screenStream = stream;
    this.isScreenSharing = true;

    const handleSystemStopped = () => {
      if (this.isScreenSharing) {
        void this.stopScreenShare(true);
      }
    };
    if (typeof screenTrack.addEventListener === 'function') {
      screenTrack.addEventListener('ended', handleSystemStopped);
    } else {
      screenTrack.onended = handleSystemStopped;
    }

    if (this.pc) {
      const senders: any[] = typeof this.pc.getSenders === 'function' ? this.pc.getSenders() : [];
      const transceivers: any[] =
        typeof this.pc.getTransceivers === 'function' ? this.pc.getTransceivers() : [];
      const videoTransceiver = transceivers.find(
        (t) => t?.sender === this.screenSender || t?.sender === this.cameraSender || t?.receiver?.track?.kind === 'video',
      );
      const existingVideoSender =
        this.screenSender ??
        this.cameraSender ??
        videoTransceiver?.sender ??
        senders.find((s) => s?.track?.kind === 'video');

      if (existingVideoSender && typeof existingVideoSender.replaceTrack === 'function') {
        await existingVideoSender.replaceTrack(screenTrack);
        this.screenSender = existingVideoSender;
        if (videoTransceiver && (videoTransceiver.direction === 'inactive' || videoTransceiver.direction === 'recvonly')) {
          try {
            videoTransceiver.direction = 'sendrecv';
          } catch {}
          await this.createOffer();
        }
      } else {
        this.screenSender = this.pc.addTrack(screenTrack, stream);
        await this.createOffer();
      }

      try {
        const params = this.screenSender?.getParameters?.();
        if (params && Array.isArray(params.encodings)) {
          if (params.encodings.length === 0) params.encodings = [{}];
          params.encodings[0].maxBitrate = 1_500_000;
          params.encodings[0].maxFramerate = 24;
          params.encodings[0].scaleResolutionDownBy = 1;
          await this.screenSender.setParameters(params);
        }
      } catch {
        // Non-fatal if driver forbids explicit bitrate tuning
      }
    }

    return stream;
  }

  async stopScreenShare(triggeredBySystem = false): Promise<void> {
    const activeScreen = this.screenStream;
    this.screenStream = null;
    this.isScreenSharing = false;

    if (activeScreen) {
      try {
        activeScreen.getTracks?.().forEach((t: any) => {
          try {
            t.enabled = false;
            t.stop?.();
          } catch {
            // Ignore
          }
        });
        activeScreen.release?.();
      } catch {
        // Ignore
      }
    }

    if (this.pc && this.screenSender) {
      const cameraTrack = this.localStream?.getVideoTracks?.()?.[0] ?? null;
      try {
        if (cameraTrack && typeof this.screenSender.replaceTrack === 'function') {
          cameraTrack.enabled = this.cameraTrackWasEnabled;
          await this.screenSender.replaceTrack(cameraTrack);
          await this.configureSenderParameters(this.screenSender, 'video');
        } else {
          // Preserve the video transceiver slot via replaceTrack(null) so audio continuity and
          // subsequent screen shares remain glare-free without leaking dead video m-lines.
          await this.screenSender.replaceTrack?.(null);
        }
      } catch {
        // Non-fatal during teardown
      }
    }

    if (triggeredBySystem) {
      this.callbacks.onScreenShareEndedBySystem?.();
    }
  }

  async getStatsSummary(): Promise<CallQualityMetrics | null> {
    if (!this.pc) return null;
    try {
      this.notifyMediaConnectedIfReady();
      const report = await this.pc.getStats();
      const { metrics, nextSample } = computeCallQualityFromStatsReport(report, this.prevRtpSample);
      metrics.hasTurnRelay = this.hasTurnRelay;
      metrics.iceState = this.pc.iceConnectionState ?? this.pc.connectionState ?? null;
      this.prevRtpSample = nextSample;
      if (metrics.candidateType && !this.mediaConnectedFired) {
        // Nominated succeeded candidate pair present in WebRTC stats
        this.mediaConnectedFired = true;
        this.clearIceRecoveryTimers();
        this.callbacks.onMediaConnected?.();
      }
      void this.applyAdaptiveVideoBitrate(metrics.quality);
      return metrics;
    } catch {
      return null;
    }
  }

  destroy(): void {
    this.clearIceRecoveryTimers();
    try {
      this.screenStream?.getTracks?.().forEach((t: any) => {
        try {
          t.enabled = false;
          t.stop?.();
        } catch {
          // Ignore
        }
      });
      this.localStream?.getTracks?.().forEach((t: any) => {
        try {
          t.enabled = false;
          t.stop();
        } catch {
          // Ignore
        }
      });
      this.remoteStream?.getTracks?.().forEach((t: any) => {
        try {
          t.enabled = false;
          t.stop();
        } catch {
          // Ignore
        }
      });
      // Crucial: Release native hardware camera, screen capture, and audio session
      try {
        (this.screenStream as any)?.release?.();
      } catch {
        // Ignore
      }
      try {
        (this.localStream as any)?.release?.();
      } catch {
        // Ignore
      }
      try {
        (this.remoteStream as any)?.release?.();
      } catch {
        // Ignore
      }
      if (this.pc) {
        this.pc.onicecandidate = null;
        this.pc.ontrack = null;
        this.pc.onconnectionstatechange = null;
        this.pc.oniceconnectionstatechange = null;
      }
      this.pc?.getSenders?.().forEach((sender: any) => {
        try {
          if (sender.track) {
            sender.track.enabled = false;
            sender.track.stop();
          }
        } catch {
          // Ignore
        }
      });
      this.pc?.close?.();
    } catch {
      // Best-effort cleanup
    }
    this.pc = null;
    this.localStream = null;
    this.screenStream = null;
    this.cameraSender = null;
    this.screenSender = null;
    this.remoteStream = null;
    this.remoteTrackIds.clear();
    this.pendingCandidates = [];
    this.prevRtpSample = null;
    this.currentAdaptiveTier = null;
    this.lowBandwidthMode = false;
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.isSettingRemoteAnswerPending = false;
    this.pendingIceRestart = false;
    this.pendingRemoteAnswer = null;
    this.lastRemoteOfferSdp = null;
    this.lastLocalAnswerPayload = null;
    this.iceCheckingStallRecoveryDone = false;
    this.hasTurnRelay = false;
    this.isScreenSharing = false;
    this.cameraTrackWasEnabled = true;
    this.mediaConnectedFired = false;
  }
}
