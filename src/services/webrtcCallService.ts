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
  private isScreenSharing = false;
  private cameraTrackWasEnabled = true;
  private disconnectedRestartTimer: ReturnType<typeof setTimeout> | null = null;
  private prevRtpSample: PreviousRtpSample | null = null;
  private currentAdaptiveTier: CallQualityTier | null = null;
  private lowBandwidthMode = false;
  private mediaConnectedFired = false;

  private callbacks: {
    onLocalSdp?: (sdp: { type: 'offer' | 'answer'; sdp: string }, fingerprint: string | null) => void;
    onMediaConnected?: () => void;
    onIceRestartRequested?: () => void;
    onScreenShareEndedBySystem?: () => void;
    onRemoteTrackStateChange?: (stream: any) => void;
  } = {};

  getRemoteStream(): any {
    return this.remoteStream;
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

  async startLocalMedia(callType: CallType): Promise<any> {
    await requestCallMediaPermissions(callType);
    const { mediaDevices } = loadWebRtc();

    // Adaptive initial video profile: check thermal state & network generation
    const thermalThrottled = useThermalStore.getState().shouldThrottleMedia();
    let videoProfile: { width: number; height: number; frameRate: number } = thermalThrottled
      ? { width: 640, height: 480, frameRate: 20 }
      : { width: 1280, height: 720, frameRate: 30 };

    if (callType === 'video' && !thermalThrottled) {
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

    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
      sampleRate: 48000,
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
      // Progressive fallback to VGA / unconstrained video if HD camera profile fails
      stream = await mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: callType === 'video' ? { facingMode: this.facingMode } : false,
      });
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
        const effectiveTier: CallQualityTier = this.lowBandwidthMode
          ? 'poor'
          : (this.currentAdaptiveTier ?? 'good');
        params.encodings[0].priority = 'high';
        params.encodings[0].networkPriority = 'high';
        params.encodings[0].maxBitrate = effectiveTier === 'poor' ? 24_000 : 64_000;
      } else {
        const effectiveTier: CallQualityTier = this.lowBandwidthMode
          ? 'poor'
          : (this.currentAdaptiveTier ?? 'good');
        const profile = getVideoAdaptiveProfile(effectiveTier);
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
    peerUserId?: string | null;
    onIceCandidate: (candidate: Record<string, unknown>) => void;
    onRemoteStream: (stream: any) => void;
    onConnectionStateChange: (state: string) => void;
    onMediaConnected?: () => void;
    onLocalSdp?: (sdp: { type: 'offer' | 'answer'; sdp: string }, fingerprint: string | null) => void;
    onScreenShareEndedBySystem?: () => void;
    onRemoteTrackStateChange?: (stream: any) => void;
  }): Promise<any> {
    const { RTCPeerConnection } = loadWebRtc();
    this.polite = isPolitePeer(opts.selfUserId, opts.peerUserId);
    this.callbacks = {
      onLocalSdp: opts.onLocalSdp,
      onMediaConnected: opts.onMediaConnected,
      onScreenShareEndedBySystem: opts.onScreenShareEndedBySystem,
      onRemoteTrackStateChange: opts.onRemoteTrackStateChange,
    };

    const iceServers = await getCachedIceServers();
    const pc = new RTCPeerConnection({
      iceServers,
      iceTransportPolicy: 'all',
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    this.pc = pc;
    this.cameraSender = null;
    this.screenSender = null;
    this.remoteTrackIds.clear();
    this.remoteStream = null;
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
      if (event.candidate) {
        const c = event.candidate;
        opts.onIceCandidate({
          candidate: c.candidate,
          sdpMid: c.sdpMid,
          sdpMLineIndex: c.sdpMLineIndex,
        });
      }
    };

    // Single authoritative remote audio/video stream attachment (prevents duplicate audio playback)
    pc.ontrack = (event: any) => {
      const incomingStream = event.streams?.[0] ?? null;
      const track = event.track;
      if (track && this.remoteTrackIds.has(track.id)) {
        return;
      }
      if (track) {
        this.remoteTrackIds.add(track.id);
        track.enabled = true;
        const notifyTrackRefresh = () => {
          if (this.remoteStream) {
            this.callbacks.onRemoteTrackStateChange?.(this.remoteStream);
          }
        };
        if (typeof track.addEventListener === 'function') {
          track.addEventListener('mute', notifyTrackRefresh);
          track.addEventListener('unmute', notifyTrackRefresh);
          track.addEventListener('ended', notifyTrackRefresh);
        } else {
          track.onmute = notifyTrackRefresh;
          track.onunmute = notifyTrackRefresh;
          track.onended = notifyTrackRefresh;
        }
      }

      if (incomingStream) {
        this.remoteStream = incomingStream;
        opts.onRemoteStream(incomingStream);
      } else if (track) {
        if (!this.remoteStream) {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { MediaStream } = require('react-native-webrtc');
          this.remoteStream = new MediaStream([track]);
        } else {
          try {
            this.remoteStream.addTrack(track);
          } catch {
            // Already attached
          }
        }
        opts.onRemoteStream(this.remoteStream);
      }
      checkMediaConnected();
    };

    const checkMediaConnected = () => {
      const isConnected =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed' ||
        (this.remoteStream &&
          typeof this.remoteStream.getTracks === 'function' &&
          this.remoteStream.getTracks().length > 0 &&
          this.remoteStream.getTracks().some((t: any) => t.readyState === 'live'));

      if (isConnected && !this.mediaConnectedFired) {
        this.mediaConnectedFired = true;
        if (this.disconnectedRestartTimer) {
          clearTimeout(this.disconnectedRestartTimer);
          this.disconnectedRestartTimer = null;
        }
        this.callbacks.onMediaConnected?.();
      }
    };

    const handleStateTransition = (state: string) => {
      opts.onConnectionStateChange(state);
      checkMediaConnected();
      if (state === 'disconnected') {
        if (!this.disconnectedRestartTimer) {
          this.disconnectedRestartTimer = setTimeout(() => {
            this.disconnectedRestartTimer = null;
            void this.restartIceAndOffer();
          }, 1800);
        }
      } else if (state === 'failed') {
        if (this.disconnectedRestartTimer) {
          clearTimeout(this.disconnectedRestartTimer);
          this.disconnectedRestartTimer = null;
        }
        void this.restartIceAndOffer();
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
      return payload;
    } finally {
      this.makingOffer = false;
      if (this.pendingIceRestart) {
        this.pendingIceRestart = false;
        void this.restartIceAndOffer();
      }
    }
  }

  async restartIceAndOffer(): Promise<{
    sdp: { type: 'offer'; sdp: string };
    fingerprint: string | null;
  } | null> {
    if (!this.pc) return null;
    if (this.makingOffer) {
      this.pendingIceRestart = true;
      return null;
    }
    try {
      if (typeof this.pc.restartIce === 'function') {
        this.pc.restartIce();
      }
      return await this.createOffer({ iceRestart: true });
    } catch {
      return null;
    }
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
      } catch {
        // Fallback when native WebRTC handles implicit rollback via setRemoteDescription
      }
    }

    try {
      await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
    } catch (err) {
      if (this.pc.signalingState !== 'stable') {
        throw err;
      }
    }

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.flushPendingIce();

    const localSdp = this.pc.localDescription?.sdp ?? answer.sdp;
    const answerPayload = { type: 'answer' as const, sdp: localSdp };
    const fingerprint = extractSdpFingerprint(localSdp);
    return {
      answer: answerPayload,
      fingerprint,
      ignored: false,
    };
  }

  async handleRemoteAnswer(sdp: { type: string; sdp?: string }): Promise<void> {
    if (!this.pc) return;
    if (this.pc.signalingState !== 'have-local-offer' && this.pc.signalingState !== 'stable') {
      return;
    }
    const { RTCSessionDescription } = loadWebRtc();
    try {
      this.isSettingRemoteAnswerPending = true;
      await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.flushPendingIce();
    } finally {
      this.isSettingRemoteAnswerPending = false;
    }
  }

  async addIceCandidate(candidate: Record<string, unknown>): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    const { RTCIceCandidate } = loadWebRtc();
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale ICE candidates from superseded ICE generations
    }
  }

  private async flushPendingIce(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription || this.pendingCandidates.length === 0) return;
    const { RTCIceCandidate } = loadWebRtc();
    const queue = this.pendingCandidates.splice(0, this.pendingCandidates.length);
    for (const c of queue) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // Ignore stale candidate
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
    if (!screenTrack) {
      try {
        stream?.getTracks?.().forEach((t: any) => t.stop?.());
        stream?.release?.();
      } catch {
        // Ignore
      }
      throw new Error('Screen sharing permission was declined or unavailable.');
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
      const existingVideoSender =
        this.cameraSender ??
        senders.find((s) => s?.track?.kind === 'video');

      if (existingVideoSender && typeof existingVideoSender.replaceTrack === 'function') {
        await existingVideoSender.replaceTrack(screenTrack);
        this.screenSender = existingVideoSender;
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
          await this.screenSender.replaceTrack?.(null);
          if (typeof this.pc.removeTrack === 'function') {
            this.pc.removeTrack(this.screenSender);
            await this.createOffer();
          }
          this.screenSender = null;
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
      const report = await this.pc.getStats();
      const { metrics, nextSample } = computeCallQualityFromStatsReport(report, this.prevRtpSample);
      this.prevRtpSample = nextSample;
      void this.applyAdaptiveVideoBitrate(metrics.quality);
      return metrics;
    } catch {
      return null;
    }
  }

  destroy(): void {
    if (this.disconnectedRestartTimer) {
      clearTimeout(this.disconnectedRestartTimer);
      this.disconnectedRestartTimer = null;
    }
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
    this.isScreenSharing = false;
    this.cameraTrackWasEnabled = true;
    this.mediaConnectedFired = false;
  }
}
