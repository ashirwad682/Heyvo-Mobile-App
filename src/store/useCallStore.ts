/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { AppState, Vibration, type AppStateStatus } from 'react-native';
import { create } from 'zustand';
import type { CallType, UserPublicProfile } from '@aevra/shared';
import { api } from '../services/api';
import { getSocket, reconnectSocket } from '../services/socket';
import {
  applyMobileAudioMode,
  displayNativeIncomingCall,
  endNativeCallUi,
  getAvailableAudioRoutes,
  reportNativeCallConnected,
  reportNativeOutgoingCall,
  resetMobileAudioMode,
  setNativeCallAudioRoute,
  setNativeCallAudioRouteSpeaker,
  verifyIncomingCallIsActive,
} from '../services/nativeCallBridge';
import {
  extractSdpFingerprint,
  HeyvoWebRtcController,
  prefetchIceServers,
  type CallQualityMetrics,
} from '../services/webrtcCallService';
import type { AudioOutputRoute } from '../services/callMediaUtils';
import { useAuthStore } from './useAuthStore';
import { useThermalStore } from './useThermalStore';
import { getPrimaryDisplayName } from '../utils/profile';

export type CallStatus = 'initiating' | 'ringing' | 'connecting' | 'connected' | 'reconnecting';

export interface ActiveCallSession {
  callId: string;
  conversationId: string;
  peer: UserPublicProfile;
  callType: CallType;
  direction: 'outgoing' | 'incoming';
  status: CallStatus;
  startedAt: string;
  connectedAt: string | null;
  muted: boolean;
  peerMuted: boolean;
  cameraEnabled: boolean;
  speakerOn: boolean;
  screenSharing?: boolean;
  peerScreenSharing?: boolean;
  screenStream?: any | null;
  remoteVideoRevision?: number;
  peerReconnecting: boolean;
  peerReconnectGraceMs: number;
  recoveringConnection: boolean;
  audioRoutes: AudioOutputRoute[];
  activeAudioRoute: AudioOutputRoute | null;
  localStream: any | null;
  remoteStream: any | null;
  localFingerprint: string | null;
  remoteFingerprint: string | null;
  lowBandwidthMode?: boolean;
  quality: CallQualityMetrics;
}

export interface IncomingCallPrompt {
  callId: string;
  conversationId: string;
  callerId: string;
  callType: CallType;
  startedAt: string;
  peer: UserPublicProfile;
}

interface CallStoreState {
  activeCall: ActiveCallSession | null;
  incomingCall: IncomingCallPrompt | null;
  callError: string | null;
  inSystemPip: boolean;
  setInSystemPip: (inPip: boolean) => void;
  initiateCall: (params: {
    conversationId: string;
    peer: UserPublicProfile;
    callType: CallType;
  }) => Promise<string | null>;
  acceptIncomingCall: (callId?: string) => Promise<void>;
  rejectIncomingCall: (callId?: string, reason?: string) => Promise<void>;
  endActiveCall: (reason?: string) => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => void;
  toggleSpeaker: () => void;
  toggleLowBandwidthMode: () => Promise<void>;
  startScreenShare: (onBeforePicker?: () => void) => Promise<void>;
  stopScreenShare: () => Promise<void>;
  toggleScreenShare: (onBeforePicker?: () => void) => Promise<void>;
  selectAudioRoute: (route: AudioOutputRoute | string) => Promise<void>;
  refreshAudioRoutes: () => Promise<void>;
  switchCamera: () => void;
  restartIce: () => Promise<void>;
  handleIncomingCallEvent: (payload: {
    id: string;
    conversationId: string;
    callerId: string;
    callType: CallType;
    startedAt: string;
    peer?: UserPublicProfile;
  }) => void;
  handleCallRingingEvent: (payload: { callId: string }) => void;
  handleCallAcceptedEvent: (payload: { callId: string; acceptedAt?: string }) => Promise<void>;
  handleCallAcceptedElsewhere: (payload: { callId: string }) => void;
  handleCallConnectedEvent: (payload: { callId: string; connectedAt?: string }) => void;
  handlePeerReconnectingEvent: (payload: { callId: string; userId?: string; graceMs?: number }) => void;
  handlePeerReconnectedEvent: (payload: { callId: string; userId?: string }) => void;
  handlePeerScreenShareEvent: (payload: { callId: string; sharing: boolean }) => void;
  handleCallStateSyncEvent: (payload: {
    callId: string;
    callStatus?: string;
    acceptedAt?: string | null;
  }) => void;
  handleAudioRouteChanged: (output: string, routeType: AudioOutputRoute['type']) => void;
  handleCallEndedOrRejected: (payload: {
    callId: string;
    reason?: string;
    status?: CallStatus | 'ended' | 'rejected';
  }) => void;
  handleCallBusy: (payload: { callId: string }) => void;
  handlePeerMutedEvent: (payload: { callId: string; muted: boolean }) => void;
  handleMuteSyncedEvent: (payload: { callId: string; muted: boolean }) => void;
  handleRemoteOffer: (payload: {
    callId: string;
    sdp: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string };
    mediaFingerprint?: string;
  }) => Promise<void>;
  handleRemoteAnswer: (payload: {
    callId: string;
    sdp: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string };
    mediaFingerprint?: string;
  }) => Promise<void>;
  handleRemoteIceCandidate: (payload: {
    callId: string;
    candidate: Record<string, unknown>;
  }) => Promise<void>;
  handlePushIncomingCall: (callId: string) => Promise<void>;
  clearError: () => void;
}

const DEFAULT_QUALITY: CallQualityMetrics = {
  bitrateKbps: null,
  packetLossPct: null,
  jitterMs: null,
  rttMs: null,
  quality: 'good',
};

let rtcController: HeyvoWebRtcController | null = null;
let statsInterval: ReturnType<typeof setInterval> | null = null;
let ringTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
let pendingCallAcceptedId: string | null = null;
let pendingRemoteCandidates: Array<{ callId: string; candidate: Record<string, unknown> }> = [];
let pendingRemoteOffer: {
  callId: string;
  sdp: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string };
  mediaFingerprint?: string;
} | null = null;
let lifecycleListenersRegistered = false;
let lastNetworkType: string | null = null;
let wasOffline = false;
let lastAppState: string = AppState?.currentState ?? 'active';
let initiatingCallLock = false;
let acceptingCallIdLock: string | null = null;
let endingCallLock = false;
let restartingIceLock = false;

function stopRingAlert(): void {
  if (ringTimeoutTimer) {
    clearTimeout(ringTimeoutTimer);
    ringTimeoutTimer = null;
  }
  try {
    Vibration?.cancel?.();
  } catch {
    // Non-fatal in test environments
  }
}

function setCallKeepAwake(active: boolean): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const KeepAwake = require('expo-keep-awake');
    if (active) {
      void KeepAwake?.activateKeepAwakeAsync?.('heyvo-active-call');
    } else {
      void KeepAwake?.deactivateKeepAwake?.('heyvo-active-call');
    }
  } catch {
    // Ignore in test environments
  }
}

function stopStatsPolling(): void {
  if (statsInterval) {
    clearInterval(statsInterval);
    statsInterval = null;
  }
}

function cleanupRtc(): void {
  stopStatsPolling();
  stopRingAlert();
  setCallKeepAwake(false);
  pendingRemoteOffer = null;
  pendingCallAcceptedId = null;
  pendingRemoteCandidates = [];
  rtcController?.destroy();
  rtcController = null;
  void resetMobileAudioMode();
}

function ensureLifecycleListeners(): void {
  if (lifecycleListenersRegistered) return;
  lifecycleListenersRegistered = true;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NetInfo = require('@react-native-community/netinfo')?.default ?? require('@react-native-community/netinfo');
    if (NetInfo && typeof NetInfo.addEventListener === 'function') {
      NetInfo.addEventListener((netState: { type?: string; isConnected?: boolean | null }) => {
        const nextType = netState?.type ?? null;
        const connected = Boolean(netState?.isConnected ?? true);
        const typeChanged =
          lastNetworkType !== null && nextType !== null && nextType !== lastNetworkType;
        const cameBackOnline = wasOffline && connected;

        lastNetworkType = nextType;
        wasOffline = !connected;

        const active = useCallStore.getState().activeCall;
        if (!active) return;

        if (!connected) {
          useCallStore.setState((s) =>
            s.activeCall
              ? {
                  activeCall: {
                    ...s.activeCall,
                    status: 'reconnecting',
                    recoveringConnection: true,
                  },
                }
              : s,
          );
          return;
        }

        if (typeChanged || cameBackOnline) {
          useCallStore.setState((s) =>
            s.activeCall
              ? {
                  activeCall: {
                    ...s.activeCall,
                    status: s.activeCall.connectedAt ? 'reconnecting' : s.activeCall.status,
                    recoveringConnection: true,
                  },
                }
              : s,
          );
          reconnectSocket();
          void useCallStore.getState().restartIce();
          void useCallStore.getState().refreshAudioRoutes();
        }
      });
    }
  } catch {
    // Safe fallback in test environment
  }

  try {
    if (typeof AppState?.addEventListener === 'function') {
      AppState.addEventListener('change', (nextState: AppStateStatus) => {
        const returnedForeground =
          (lastAppState === 'background' || lastAppState === 'inactive') &&
          nextState === 'active';
        lastAppState = nextState;
        if (!returnedForeground) return;

        const active = useCallStore.getState().activeCall;
        if (!active) return;

        reconnectSocket();
        void useCallStore.getState().refreshAudioRoutes();

        void verifyIncomingCallIsActive(active.callId).then((res) => {
          const current = useCallStore.getState().activeCall;
          if (!current || current.callId !== active.callId) return;
          if (!res) {
            useCallStore.getState().handleCallEndedOrRejected({
              callId: active.callId,
              reason: 'ended',
              status: 'ended',
            });
            return;
          }
          if (current.status === 'reconnecting' || current.recoveringConnection) {
            void useCallStore.getState().restartIce();
          }
        });
      });
    }
  } catch {
    // Ignore in node unit tests
  }
}

export const useCallStore = create<CallStoreState>((set, get) => ({
  activeCall: null,
  incomingCall: null,
  callError: null,
  inSystemPip: false,
  setInSystemPip: (inPip) => set({ inSystemPip: Boolean(inPip) }),

  clearError: () => set({ callError: null }),

  initiateCall: async ({ conversationId, peer, callType }) => {
    ensureLifecycleListeners();
    if (get().activeCall) {
      set({ callError: 'Another call is already active.' });
      return null;
    }
    if (initiatingCallLock) {
      return null;
    }
    initiatingCallLock = true;

    cleanupRtc();
    const controller = new HeyvoWebRtcController();
    rtcController = controller;
    const defaultSpeaker = callType === 'video';
    await applyMobileAudioMode(defaultSpeaker);

    try {
      void prefetchIceServers();
      setCallKeepAwake(true);
      const { requestCallMediaPermissions } = await import('../services/webrtcCallService');
      await requestCallMediaPermissions(callType);

      const res = await api.post<{
        call: { id: string; callStatus: CallStatus; startedAt: string };
      }>('/calls/initiate', { conversationId, callType });
      const callId = res.call.id;
      const selfUserId = useAuthStore.getState().user?.id ?? null;

      // 65s outgoing ring timeout (no_answer) matching website
      stopRingAlert();
      ringTimeoutTimer = setTimeout(() => {
        const cur = get().activeCall;
        if (cur && cur.callId === callId && (cur.status === 'initiating' || cur.status === 'ringing')) {
          void get().endActiveCall('no_answer');
        }
      }, 65_000);

      // Publish activeCall immediately so early signaling/acceptance never races media startup
      const initialRoutes = await getAvailableAudioRoutes(defaultSpeaker);
      const initialRoute = initialRoutes.find((r) => r.selected) ?? initialRoutes[0] ?? null;
      set({
        callError: null,
        activeCall: {
          callId,
          conversationId,
          peer,
          callType,
          direction: 'outgoing',
          status: res.call.callStatus,
          startedAt: res.call.startedAt,
          connectedAt: null,
          muted: false,
          peerMuted: false,
          cameraEnabled: callType === 'video',
          speakerOn: initialRoute ? initialRoute.type === 'speaker' : defaultSpeaker,
          screenSharing: false,
          peerScreenSharing: false,
          screenStream: null,
          remoteVideoRevision: 0,
          peerReconnecting: false,
          peerReconnectGraceMs: 15_000,
          recoveringConnection: false,
          audioRoutes: initialRoutes,
          activeAudioRoute: initialRoute,
          localStream: null,
          remoteStream: null,
          localFingerprint: null,
          remoteFingerprint: null,
          lowBandwidthMode: false,
          quality: DEFAULT_QUALITY,
        },
      });

      const localStream = await controller.startLocalMedia(callType);
      set((s) =>
        s.activeCall?.callId === callId
          ? { activeCall: { ...s.activeCall, localStream } }
          : s,
      );
      await controller.createPeerConnection({
        selfUserId,
        peerUserId: peer.id,
        onIceCandidate: (candidate) => {
          const sock = getSocket();
          if (sock?.connected) {
            sock.emit('webrtc:ice-candidate', { callId, candidate });
          } else {
            void api.post('/calls/ice-candidate', { callId, candidate }).catch(() => undefined);
          }
        },
        onRemoteStream: (stream) => {
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    remoteStream: stream,
                    remoteVideoRevision: (s.activeCall.remoteVideoRevision ?? 0) + 1,
                  },
                }
              : s,
          );
        },
        onRemoteTrackStateChange: (stream) => {
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    remoteStream: stream,
                    remoteVideoRevision: (s.activeCall.remoteVideoRevision ?? 0) + 1,
                  },
                }
              : s,
          );
        },
        onScreenShareEndedBySystem: () => {
          getSocket()?.emit('call:screen_share', { callId, sharing: false });
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    screenSharing: false,
                    screenStream: null,
                  },
                }
              : s,
          );
        },
        onMediaConnected: () => {
          reportNativeCallConnected(callId);
          const nowIso = new Date().toISOString();
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    status: 'connected',
                    recoveringConnection: false,
                    connectedAt: s.activeCall.connectedAt ?? nowIso,
                  },
                }
              : s,
          );
          getSocket()?.emit('call:connected', { callId });
        },
        onConnectionStateChange: (state) => {
          if (state === 'disconnected' || state === 'failed') {
            set((s) =>
              s.activeCall?.callId === callId
                ? {
                    activeCall: {
                      ...s.activeCall,
                      status: 'reconnecting',
                      recoveringConnection: true,
                    },
                  }
                : s,
            );
          }
        },
        onLocalSdp: (sdp, fingerprint) => {
          const sock = getSocket();
          if (sock?.connected) {
            sock.emit('webrtc:offer', {
              callId,
              sdp,
              mediaFingerprint: fingerprint ?? undefined,
            });
          } else {
            void api
              .post('/calls/offer', {
                callId,
                sdp,
                mediaFingerprint: fingerprint ?? undefined,
              })
              .catch(() => undefined);
          }
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    localFingerprint: fingerprint ?? s.activeCall.localFingerprint,
                  },
                }
              : s,
          );
        },
      });

      // If recipient already accepted while local media was initializing, create offer now!
      if (pendingCallAcceptedId === callId) {
        pendingCallAcceptedId = null;
        void controller.createOffer();
      }
      // Flush any early candidates
      const queuedCallerCandidates = pendingRemoteCandidates.filter((c) => c.callId === callId);
      pendingRemoteCandidates = pendingRemoteCandidates.filter((c) => c.callId !== callId);
      for (const q of queuedCallerCandidates) {
        void controller.addIceCandidate(q.candidate);
      }

      stopStatsPolling();
      const statsDelayMs = useThermalStore.getState().shouldThrottleMedia() ? 5000 : 2500;
      statsInterval = setInterval(async () => {
        const metrics = await controller.getStatsSummary();
        if (!metrics) return;
        set((s) =>
          s.activeCall?.callId === callId
            ? { activeCall: { ...s.activeCall, quality: metrics } }
            : s,
        );
      }, statsDelayMs);

      reportNativeOutgoingCall({
        callId,
        handle: peer.username,
        calleeName: getPrimaryDisplayName(peer),
        hasVideo: callType === 'video',
      });
      setNativeCallAudioRouteSpeaker(callId, defaultSpeaker);
      return callId;
    } catch (err) {
      cleanupRtc();
      const message = err instanceof Error ? err.message : 'Unable to start call.';
      set({ callError: message, activeCall: null });
      return null;
    } finally {
      initiatingCallLock = false;
    }
  },

  acceptIncomingCall: async (targetCallId) => {
    ensureLifecycleListeners();
    const prompt = get().incomingCall;
    const callId = targetCallId ?? prompt?.callId;
    if (!callId) return;
    if (acceptingCallIdLock === callId || get().activeCall?.callId === callId) return;
    acceptingCallIdLock = callId;

    const verified = await verifyIncomingCallIsActive(callId);
    if (!verified && !prompt) {
      endNativeCallUi(callId);
      return;
    }
    const rawMeta = verified?.call ?? {
      id: callId,
      conversationId: prompt!.conversationId,
      callerId: prompt!.callerId,
      callType: prompt!.callType,
      startedAt: prompt!.startedAt,
      peer: prompt!.peer,
    };
    const meta = {
      ...rawMeta,
      peer: rawMeta.peer ?? {
        id: rawMeta.callerId ?? prompt?.callerId ?? callId,
        username: 'HEYVO User',
        phoneVerified: false,
      },
    };

    cleanupRtc();
    const controller = new HeyvoWebRtcController();
    rtcController = controller;
    const defaultSpeaker = meta.callType === 'video';
    await applyMobileAudioMode(defaultSpeaker);

    try {
      stopRingAlert();
      void prefetchIceServers();
      setCallKeepAwake(true);
      const { requestCallMediaPermissions } = await import('../services/webrtcCallService');
      await requestCallMediaPermissions(meta.callType);

      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('call:accept', { callId });
      }
      await api.post('/calls/accept', { callId });

      const selfUserId = useAuthStore.getState().user?.id ?? null;
      const initialRoutes = await getAvailableAudioRoutes(defaultSpeaker);
      const initialRoute = initialRoutes.find((r) => r.selected) ?? initialRoutes[0] ?? null;
      set({
        incomingCall: null,
        callError: null,
        activeCall: {
          callId,
          conversationId: meta.conversationId,
          peer: meta.peer,
          callType: meta.callType,
          direction: 'incoming',
          status: 'connecting',
          startedAt: meta.startedAt,
          connectedAt: null,
          muted: false,
          peerMuted: false,
          cameraEnabled: meta.callType === 'video',
          speakerOn: initialRoute ? initialRoute.type === 'speaker' : defaultSpeaker,
          screenSharing: false,
          peerScreenSharing: false,
          screenStream: null,
          remoteVideoRevision: 0,
          peerReconnecting: false,
          peerReconnectGraceMs: 15_000,
          recoveringConnection: false,
          audioRoutes: initialRoutes,
          activeAudioRoute: initialRoute,
          localStream: null,
          remoteStream: null,
          localFingerprint: null,
          remoteFingerprint: null,
          lowBandwidthMode: false,
          quality: DEFAULT_QUALITY,
        },
      });

      const localStream = await controller.startLocalMedia(meta.callType);
      set((s) =>
        s.activeCall?.callId === callId
          ? { activeCall: { ...s.activeCall, localStream } }
          : s,
      );
      await controller.createPeerConnection({
        selfUserId,
        peerUserId: meta.peer.id,
        onIceCandidate: (candidate) => {
          const s = getSocket();
          if (s?.connected) {
            s.emit('webrtc:ice-candidate', { callId, candidate });
          } else {
            void api.post('/calls/ice-candidate', { callId, candidate }).catch(() => undefined);
          }
        },
        onRemoteStream: (stream) => {
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    remoteStream: stream,
                    remoteVideoRevision: (s.activeCall.remoteVideoRevision ?? 0) + 1,
                  },
                }
              : s,
          );
        },
        onRemoteTrackStateChange: (stream) => {
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    remoteStream: stream,
                    remoteVideoRevision: (s.activeCall.remoteVideoRevision ?? 0) + 1,
                  },
                }
              : s,
          );
        },
        onScreenShareEndedBySystem: () => {
          getSocket()?.emit('call:screen_share', { callId, sharing: false });
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    screenSharing: false,
                    screenStream: null,
                  },
                }
              : s,
          );
        },
        onMediaConnected: () => {
          reportNativeCallConnected(callId);
          const nowIso = new Date().toISOString();
          set((s) =>
            s.activeCall?.callId === callId
              ? {
                  activeCall: {
                    ...s.activeCall,
                    status: 'connected',
                    recoveringConnection: false,
                    connectedAt: s.activeCall.connectedAt ?? nowIso,
                  },
                }
              : s,
          );
          getSocket()?.emit('call:connected', { callId });
        },
        onConnectionStateChange: (state) => {
          if (state === 'disconnected' || state === 'failed') {
            set((s) =>
              s.activeCall?.callId === callId
                ? {
                    activeCall: {
                      ...s.activeCall,
                      status: 'reconnecting',
                      recoveringConnection: true,
                    },
                  }
                : s,
            );
          }
        },
        onLocalSdp: (sdp, fingerprint) => {
          const s = getSocket();
          if (s?.connected) {
            s.emit('webrtc:offer', {
              callId,
              sdp,
              mediaFingerprint: fingerprint ?? undefined,
            });
          } else {
            void api
              .post('/calls/offer', {
                callId,
                sdp,
                mediaFingerprint: fingerprint ?? undefined,
              })
              .catch(() => undefined);
          }
        },
      });

      stopStatsPolling();
      const statsDelayMs = useThermalStore.getState().shouldThrottleMedia() ? 5000 : 2500;
      statsInterval = setInterval(async () => {
        const metrics = await controller.getStatsSummary();
        if (!metrics) return;
        set((s) =>
          s.activeCall?.callId === callId
            ? { activeCall: { ...s.activeCall, quality: metrics } }
            : s,
        );
      }, statsDelayMs);

      const routes = await getAvailableAudioRoutes(defaultSpeaker);
      const selectedRoute = routes.find((r) => r.selected) ?? routes[0] ?? null;

      set((s) =>
        s.activeCall?.callId === callId
          ? {
              activeCall: {
                ...s.activeCall,
                speakerOn: selectedRoute ? selectedRoute.type === 'speaker' : defaultSpeaker,
                audioRoutes: routes,
                activeAudioRoute: selectedRoute,
                localStream,
                remoteStream: controller.getRemoteStream() ?? s.activeCall.remoteStream,
              },
            }
          : s,
      );

      setNativeCallAudioRouteSpeaker(callId, defaultSpeaker);

      // Flush any queued ICE candidates for this call
      const queuedCalleeCandidates = pendingRemoteCandidates.filter((c) => c.callId === callId);
      pendingRemoteCandidates = pendingRemoteCandidates.filter((c) => c.callId !== callId);
      for (const q of queuedCalleeCandidates) {
        void controller.addIceCandidate(q.candidate);
      }

      if (pendingRemoteOffer && pendingRemoteOffer.callId === callId) {
        const buffered = pendingRemoteOffer;
        pendingRemoteOffer = null;
        await get().handleRemoteOffer(buffered);
      }
    } catch (err) {
      cleanupRtc();
      endNativeCallUi(callId);
      set({
        incomingCall: null,
        activeCall: null,
        callError: err instanceof Error ? err.message : 'Unable to answer call.',
      });
    } finally {
      if (acceptingCallIdLock === callId) {
        acceptingCallIdLock = null;
      }
    }
  },

  rejectIncomingCall: async (targetCallId, reason = 'rejected') => {
    const callId = targetCallId ?? get().incomingCall?.callId;
    if (!callId) return;
    stopRingAlert();
    endNativeCallUi(callId);
    set({ incomingCall: null });
    getSocket()?.emit('call:reject', { callId, reason });
    await api.post('/calls/reject', { callId, reason }).catch(() => undefined);
  },

  endActiveCall: async (reason = 'hangup') => {
    if (endingCallLock) return;
    const active = get().activeCall;
    cleanupRtc();
    set({ activeCall: null, incomingCall: null, inSystemPip: false });
    if (!active) return;
    endingCallLock = true;
    try {
      endNativeCallUi(active.callId);
      getSocket()?.emit('call:end', { callId: active.callId, reason });
      await api.post('/calls/end', { callId: active.callId, reason }).catch(() => undefined);
    } finally {
      endingCallLock = false;
    }
  },

  toggleMute: () => {
    const active = get().activeCall;
    if (!active) return;
    const nextMuted = !active.muted;
    rtcController?.setMuted(nextMuted);
    getSocket()?.emit('call:mute_state', { callId: active.callId, muted: nextMuted });
    set({ activeCall: { ...active, muted: nextMuted } });
  },

  toggleCamera: () => {
    const active = get().activeCall;
    if (!active || active.callType !== 'video') return;
    const nextCamera = !active.cameraEnabled;
    rtcController?.setCameraEnabled(nextCamera);
    set({ activeCall: { ...active, cameraEnabled: nextCamera } });
  },

  toggleSpeaker: () => {
    const active = get().activeCall;
    if (!active) return;
    const nextSpeaker = !active.speakerOn;
    setNativeCallAudioRouteSpeaker(active.callId, nextSpeaker);
    const updatedRoutes = active.audioRoutes.map((r) => ({
      ...r,
      selected: nextSpeaker ? r.type === 'speaker' : r.type === 'earpiece',
    }));
    const selected = updatedRoutes.find((r) => r.selected) ?? active.activeAudioRoute;
    set({
      activeCall: {
        ...active,
        speakerOn: nextSpeaker,
        audioRoutes: updatedRoutes,
        activeAudioRoute: selected,
      },
    });
  },

  toggleLowBandwidthMode: async () => {
    const active = get().activeCall;
    if (!active) return;
    const nextLow = !Boolean(active.lowBandwidthMode);
    set({
      activeCall: {
        ...active,
        lowBandwidthMode: nextLow,
      },
    });
    await rtcController?.setLowBandwidthMode(nextLow);
  },

  startScreenShare: async (onBeforePicker) => {
    const active = get().activeCall;
    if (!active || !rtcController) return;
    if (active.screenSharing) return;
    try {
      set({ callError: null });
      const screenStream = await rtcController.startScreenShare(onBeforePicker);
      getSocket()?.emit('call:screen_share', { callId: active.callId, sharing: true });
      set((s) =>
        s.activeCall?.callId === active.callId
          ? {
              activeCall: {
                ...s.activeCall,
                screenSharing: true,
                screenStream,
              },
            }
          : s,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start screen sharing.';
      set({ callError: msg });
    }
  },

  stopScreenShare: async () => {
    const active = get().activeCall;
    if (!active || !rtcController || !active.screenSharing) return;
    await rtcController.stopScreenShare(false);
    getSocket()?.emit('call:screen_share', { callId: active.callId, sharing: false });
    set((s) =>
      s.activeCall?.callId === active.callId
        ? {
            activeCall: {
              ...s.activeCall,
              screenSharing: false,
              screenStream: null,
            },
          }
        : s,
    );
  },

  toggleScreenShare: async (onBeforePicker) => {
    const active = get().activeCall;
    if (!active) return;
    if (active.screenSharing) {
      await get().stopScreenShare();
    } else {
      await get().startScreenShare(onBeforePicker);
    }
  },

  selectAudioRoute: async (route) => {
    const active = get().activeCall;
    if (!active) return;
    await setNativeCallAudioRoute(active.callId, route);
    const targetName = typeof route === 'string' ? route : route.name;
    const targetId = typeof route === 'string' ? null : route.id;
    const nextSpeaker =
      typeof route === 'string'
        ? targetName.toLowerCase().includes('speaker')
        : route.type === 'speaker';
    const routes = await getAvailableAudioRoutes(nextSpeaker);
    const matched =
      routes.find((r) => (targetId ? r.id === targetId : r.name === targetName)) ??
      routes.find((r) => r.selected) ??
      null;
    const finalRoutes = routes.map((r) => ({
      ...r,
      selected: matched ? r.id === matched.id : r.selected,
    }));
    set({
      activeCall: {
        ...active,
        speakerOn: matched ? matched.type === 'speaker' : nextSpeaker,
        audioRoutes: finalRoutes,
        activeAudioRoute: matched,
      },
    });
  },

  refreshAudioRoutes: async () => {
    const active = get().activeCall;
    if (!active) return;
    const routes = await getAvailableAudioRoutes(active.speakerOn);
    const selected = routes.find((r) => r.selected) ?? routes[0] ?? null;
    set((s) =>
      s.activeCall?.callId === active.callId
        ? {
            activeCall: {
              ...s.activeCall,
              audioRoutes: routes,
              activeAudioRoute: selected,
              speakerOn: selected ? selected.type === 'speaker' : s.activeCall.speakerOn,
            },
          }
        : s,
    );
  },

  switchCamera: () => {
    rtcController?.switchCamera();
  },

  restartIce: async () => {
    const active = get().activeCall;
    if (!active || !rtcController || restartingIceLock) return;
    restartingIceLock = true;
    try {
      set({ activeCall: { ...active, status: 'reconnecting', recoveringConnection: true } });
      await rtcController.restartIceAndOffer();
    } catch {
      // Keep waiting cleanly without tearing down call
    } finally {
      restartingIceLock = false;
    }
  },

  handleIncomingCallEvent: (payload) => {
    ensureLifecycleListeners();
    const active = get().activeCall;
    if (active) {
      if (active.callId === payload.id) return;
      getSocket()?.emit('call:busy', { callId: payload.id });
      return;
    }

    const existingPrompt = get().incomingCall;
    void prefetchIceServers();
    const sock = getSocket();
    if (sock?.connected) {
      sock.emit('call:ringing', { callId: payload.id });
    } else {
      void api.post('/calls/ringing', { callId: payload.id }).catch(() => undefined);
    }
    if (existingPrompt?.callId === payload.id) {
      return;
    }
    try {
      Vibration?.vibrate?.([0, 600, 400], true);
    } catch {
      // Non-fatal
    }

    const peer: UserPublicProfile = payload.peer ?? {
      id: payload.callerId,
      username: 'Peer User',
      phoneVerified: false,
    };

    set({
      incomingCall: {
        callId: payload.id,
        conversationId: payload.conversationId,
        callerId: payload.callerId,
        callType: payload.callType,
        startedAt: payload.startedAt,
        peer,
      },
    });

    displayNativeIncomingCall({
      callId: payload.id,
      callerName: getPrimaryDisplayName(peer),
      callType: payload.callType,
    });
  },

  handleCallRingingEvent: ({ callId }) => {
    set((s) => {
      if (!s.activeCall || s.activeCall.callId !== callId) return s;
      if (s.activeCall.status !== 'initiating') return s;
      return {
        activeCall: {
          ...s.activeCall,
          status: 'ringing',
        },
      };
    });
  },

  handlePeerScreenShareEvent: ({ callId, sharing }) => {
    set((s) =>
      s.activeCall?.callId === callId
        ? {
            activeCall: {
              ...s.activeCall,
              peerScreenSharing: Boolean(sharing),
              remoteVideoRevision: (s.activeCall.remoteVideoRevision ?? 0) + 1,
            },
          }
        : s,
    );
  },

  handleCallAcceptedEvent: async (payload) => {
    const active = get().activeCall;
    if (!active || active.callId !== payload.callId) return;
    stopRingAlert();

    set({
      activeCall: {
        ...active,
        status: 'connecting',
      },
    });

    if (!rtcController || !rtcController.isReady()) {
      pendingCallAcceptedId = payload.callId;
      return;
    }

    try {
      await rtcController.createOffer();
    } catch {
      set({ callError: 'Failed to negotiate encrypted media stream.' });
    }
  },

  handleCallAcceptedElsewhere: ({ callId }) => {
    const incoming = get().incomingCall;
    if (incoming?.callId === callId) {
      endNativeCallUi(callId);
      set({ incomingCall: null });
    }
  },

  handleCallConnectedEvent: ({ callId, connectedAt }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId) return;
    reportNativeCallConnected(callId);
    set({
      activeCall: {
        ...active,
        status: 'connected',
        recoveringConnection: false,
        peerReconnecting: false,
        connectedAt: active.connectedAt ?? connectedAt ?? new Date().toISOString(),
      },
    });
  },

  handlePeerReconnectingEvent: ({ callId, graceMs }) => {
    set((s) =>
      s.activeCall?.callId === callId
        ? {
            activeCall: {
              ...s.activeCall,
              peerReconnecting: true,
              peerReconnectGraceMs: graceMs ?? 15_000,
            },
          }
        : s,
    );
  },

  handlePeerReconnectedEvent: ({ callId }) => {
    const current = get().activeCall;
    if (!current || current.callId !== callId) return;
    set({
      activeCall: {
        ...current,
        peerReconnecting: false,
        recoveringConnection: false,
      },
    });
    if (current.status === 'reconnecting') {
      void get().restartIce();
    }
  },

  handleCallStateSyncEvent: ({ callId, callStatus, acceptedAt }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId) return;
    const mappedStatus: CallStatus =
      callStatus === 'connected'
        ? 'connected'
        : callStatus === 'connecting'
          ? 'connecting'
          : callStatus === 'ringing'
            ? 'ringing'
            : active.status;
    set({
      activeCall: {
        ...active,
        status: mappedStatus,
        recoveringConnection: false,
        connectedAt:
          mappedStatus === 'connected'
            ? active.connectedAt ?? acceptedAt ?? new Date().toISOString()
            : active.connectedAt,
      },
    });
    if (active.status === 'reconnecting' || active.recoveringConnection) {
      void get().restartIce();
    }
  },

  handleAudioRouteChanged: (output, routeType) => {
    const active = get().activeCall;
    if (!active) return;
    void get().refreshAudioRoutes();
    set((s) =>
      s.activeCall?.callId === active.callId
        ? {
            activeCall: {
              ...s.activeCall,
              speakerOn: routeType === 'speaker',
              activeAudioRoute: {
                id: `${routeType}:${output.toLowerCase()}`,
                name: output,
                type: routeType,
                selected: true,
              },
            },
          }
        : s,
    );
  },

  handleCallEndedOrRejected: ({ callId }) => {
    const active = get().activeCall;
    const incoming = get().incomingCall;
    if (incoming?.callId === callId) {
      endNativeCallUi(callId);
      set({ incomingCall: null });
    }
    if (active?.callId === callId) {
      endNativeCallUi(callId);
      cleanupRtc();
      set({ activeCall: null, inSystemPip: false });
    }
  },

  handleCallBusy: ({ callId }) => {
    const active = get().activeCall;
    if (active?.callId === callId) {
      endNativeCallUi(callId);
      cleanupRtc();
      set({ activeCall: null, inSystemPip: false, callError: 'Recipient is busy on another call.' });
    }
  },

  handlePeerMutedEvent: ({ callId, muted }) => {
    set((s) =>
      s.activeCall?.callId === callId
        ? { activeCall: { ...s.activeCall, peerMuted: Boolean(muted) } }
        : s,
    );
  },

  handleMuteSyncedEvent: ({ callId, muted }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId) return;
    rtcController?.setMuted(Boolean(muted));
    set({ activeCall: { ...active, muted: Boolean(muted) } });
  },

  handleRemoteOffer: async ({ callId, sdp, mediaFingerprint }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId || !rtcController || !rtcController.isReady()) {
      pendingRemoteOffer = { callId, sdp, mediaFingerprint };
      return;
    }
    try {
      const result = await rtcController.handleRemoteOffer(sdp);
      if (result.ignored || !result.answer) return;

      const remoteFp = mediaFingerprint ?? extractSdpFingerprint(sdp.sdp);
      set((s) =>
        s.activeCall?.callId === callId
          ? {
              activeCall: {
                ...s.activeCall,
                remoteFingerprint: remoteFp ?? s.activeCall.remoteFingerprint,
                localFingerprint: result.fingerprint ?? s.activeCall.localFingerprint,
              },
            }
          : s,
      );

      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('webrtc:answer', {
          callId,
          sdp: result.answer,
          mediaFingerprint: result.fingerprint ?? undefined,
        });
      } else {
        await api.post('/calls/answer', {
          callId,
          sdp: result.answer,
          mediaFingerprint: result.fingerprint ?? undefined,
        });
      }
    } catch {
      set({ callError: 'Failed to process remote offer.' });
    }
  },

  handleRemoteAnswer: async ({ callId, sdp, mediaFingerprint }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId || !rtcController) return;
    try {
      await rtcController.handleRemoteAnswer(sdp);
      const remoteFp = mediaFingerprint ?? extractSdpFingerprint(sdp.sdp);
      if (remoteFp) {
        set((s) =>
          s.activeCall?.callId === callId
            ? { activeCall: { ...s.activeCall, remoteFingerprint: remoteFp } }
            : s,
        );
      }
      // Flush any queued candidates
      const queuedCandidates = pendingRemoteCandidates.filter((c) => c.callId === callId);
      pendingRemoteCandidates = pendingRemoteCandidates.filter((c) => c.callId !== callId);
      for (const q of queuedCandidates) {
        void rtcController.addIceCandidate(q.candidate);
      }
    } catch {
      // Non-fatal
    }
  },

  handleRemoteIceCandidate: async ({ callId, candidate }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId) return;
    if (!rtcController || !rtcController.isReady()) {
      pendingRemoteCandidates.push({ callId, candidate });
      return;
    }
    await rtcController.addIceCandidate(candidate);
  },

  handlePushIncomingCall: async (callId) => {
    ensureLifecycleListeners();
    const check = await verifyIncomingCallIsActive(callId);
    if (!check) {
      endNativeCallUi(callId);
      return;
    }
    const currentActive = get().activeCall;
    if (currentActive?.callId === callId) return;

    const sock = getSocket();
    if (sock?.connected) {
      sock.emit('call:ringing', { callId });
    } else {
      void api.post('/calls/ringing', { callId }).catch(() => undefined);
    }

    const call = check.call;
    const resolvedPeer: UserPublicProfile = call.peer ?? {
      id: call.callerId,
      username: 'HEYVO User',
      phoneVerified: false,
    };
    set({
      incomingCall: {
        callId: call.id,
        conversationId: call.conversationId,
        callerId: call.callerId,
        callType: call.callType,
        startedAt: call.startedAt,
        peer: resolvedPeer,
      },
    });

    displayNativeIncomingCall({
      callId: call.id,
      callerName: getPrimaryDisplayName(resolvedPeer),
      callType: call.callType,
    });
  },
}));
