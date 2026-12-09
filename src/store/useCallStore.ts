/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { AppState, Platform, Vibration, type AppStateStatus } from 'react-native';
import { create } from 'zustand';
import type { CallType, UserPublicProfile } from '@aevra/shared';
import { api } from '../services/api';
import { getSocket, reconnectSocket } from '../services/socket';
import {
  answerNativeIncomingCallUi,
  checkCallSessionState,
  displayNativeIncomingCall,
  endNativeCallUi,
  getAvailableAudioRoutes,
  reportNativeCallConnected,
  reportNativeCallConnecting,
  reportNativeOutgoingCall,
  setNativeCallAudioRoute,
  setNativeCallAudioRouteSpeaker,
  setNativeCallMuted,
  startNativeCallAudioSession,
  startNativeIncomingRingtone,
  startNativeOutgoingRingback,
  stopNativeCallAudioSession,
  stopNativeIncomingRingtone,
  stopNativeOutgoingRingback,
  subscribeNativeAudioRoutes,
} from '../services/nativeCallBridge';
import {
  extractSdpFingerprint,
  HeyvoWebRtcController,
  prefetchIceServers,
  type CallQualityMetrics,
} from '../services/webrtcCallService';
import {
  computeServerClockOffsetMs,
  normalizeCallStatus,
  pickBestNonSpeakerRoute,
  type AudioOutputRoute,
} from '../services/callMediaUtils';
import { registerMobileSessionCleanup } from '../services/sessionCleanup';
import { useAuthStore } from './useAuthStore';
import { useThermalStore } from './useThermalStore';
import { getPrimaryDisplayName } from '../utils/profile';

export type CallStatus = 'initiating' | 'ringing' | 'accepted' | 'connecting' | 'connected' | 'reconnecting';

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
  micUnavailableReason?: string | null;
  peerVideoStalled?: boolean;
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
  reachabilityHint?: string | null;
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

export interface VideoUpgradePrompt {
  callId: string;
  direction: 'incoming' | 'outgoing';
  requestedByName: string;
}

interface CallStoreState {
  activeCall: ActiveCallSession | null;
  incomingCall: IncomingCallPrompt | null;
  pendingVideoUpgrade: VideoUpgradePrompt | null;
  callError: string | null;
  serverClockOffsetMs: number;
  pendingNativeCallAction: { action: 'answer' | 'decline' | 'open'; callId: string } | null;
  inSystemPip: boolean;
  setInSystemPip: (inPip: boolean) => void;
  videoViewSwapped: boolean;
  setVideoViewSwapped: (swapped: boolean) => void;
  toggleVideoViewSwap: () => void;
  queueNativeCallAction: (action: 'answer' | 'decline' | 'open', callId: string) => void;
  processPendingNativeCallAction: (onNavigate?: (href: string) => void) => Promise<void>;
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
  requestVideoUpgrade: () => Promise<void>;
  acceptVideoUpgrade: () => Promise<void>;
  declineVideoUpgrade: () => Promise<void>;
  cancelVideoUpgradeRequest: () => void;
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
  handleCallAcceptedElsewhere: (payload: { callId: string; acceptedDeviceId?: string }) => void;
  handleCallConnectedEvent: (payload: {
    callId: string;
    connectedAt?: string | null;
    serverTime?: string | null;
  }) => void;
  handlePeerReconnectingEvent: (payload: { callId: string; userId?: string; graceMs?: number }) => void;
  handlePeerReconnectedEvent: (payload: { callId: string; userId?: string }) => void;
  handlePeerScreenShareEvent: (payload: { callId: string; sharing: boolean }) => void;
  handleVideoUpgradeRequested: (payload: { callId: string; fromUserId: string }) => void;
  handleVideoUpgradeResponded: (payload: {
    callId: string;
    fromUserId: string;
    accepted: boolean;
  }) => Promise<void>;
  handleCallStateSyncEvent: (payload: {
    callId: string;
    callType?: CallType;
    callStatus?: string;
    acceptedAt?: string | null;
    connectedAt?: string | null;
    serverTime?: string | null;
    screenSharingUserId?: string | null;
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
  recoverActiveCall: () => Promise<void>;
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
let reachabilityCheckTimer: ReturnType<typeof setTimeout> | null = null;
let outgoingStatusPollInterval: ReturnType<typeof setInterval> | null = null;
let outgoingStatusPollInFlight = false;
let pendingOutgoingCallId: string | null = null;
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

function sameCallId(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function reapplyPreferredAudioRoute(
  callId: string,
  route: AudioOutputRoute | null | undefined,
  defaultSpeaker: boolean,
): void {
  if (route && (route.type === 'bluetooth' || route.type === 'headset')) {
    void setNativeCallAudioRoute(callId, route);
  } else {
    setNativeCallAudioRouteSpeaker(callId, defaultSpeaker);
  }
}

function startStatsMonitor(
  controller: HeyvoWebRtcController,
  callId: string,
  set: (
    partial:
      | Partial<CallStoreState>
      | ((state: CallStoreState) => Partial<CallStoreState> | CallStoreState),
  ) => void,
): void {
  stopStatsPolling();
  let consecutiveZeroFrameTicks = 0;
  const statsDelayMs = useThermalStore.getState().shouldThrottleMedia() ? 5000 : 2500;
  statsInterval = setInterval(async () => {
    if (AppState?.currentState && AppState.currentState !== 'active') return;
    const metrics = await controller.getStatsSummary();
    if (!metrics) return;

    const current = useCallStore.getState().activeCall;
    let nextPeerStalled = current?.peerVideoStalled ?? false;
    if (
      current &&
      sameCallId(current.callId, callId) &&
      current.status === 'connected' &&
      !current.peerReconnecting &&
      (current.callType === 'video' || current.peerScreenSharing) &&
      metrics.inboundVideoFramesDelta !== undefined &&
      metrics.inboundVideoFramesDelta !== null
    ) {
      if (metrics.inboundVideoFramesDelta > 0 || (metrics.fps ?? 0) > 0) {
        consecutiveZeroFrameTicks = 0;
        nextPeerStalled = false;
      } else {
        consecutiveZeroFrameTicks += 1;
        if (consecutiveZeroFrameTicks >= 2) {
          nextPeerStalled = true;
        }
      }
    } else {
      consecutiveZeroFrameTicks = 0;
      nextPeerStalled = false;
    }

    set((s) =>
      sameCallId(s.activeCall?.callId, callId)
        ? {
            activeCall: {
              ...s.activeCall!,
              quality: metrics,
              peerVideoStalled: nextPeerStalled,
            },
          }
        : s,
    );
    if (
      current &&
      sameCallId(current.callId, callId) &&
      (current.status !== 'connected' || !current.connectedAt) &&
      (controller.isMediaConnected() || Boolean(metrics.candidateType))
    ) {
      controller.notifyMediaConnectedIfReady();
    }
  }, statsDelayMs);
}

function stopOutgoingStatusPolling(): void {
  if (outgoingStatusPollInterval) {
    clearInterval(outgoingStatusPollInterval);
    outgoingStatusPollInterval = null;
  }
  outgoingStatusPollInFlight = false;
}

function startOutgoingStatusPolling(callId: string): void {
  stopOutgoingStatusPolling();
  const pollOnce = () => {
    if (outgoingStatusPollInFlight) return;
    const cur = useCallStore.getState().activeCall;
    if (!cur || !sameCallId(cur.callId, callId) || cur.direction !== 'outgoing') {
      stopOutgoingStatusPolling();
      return;
    }
    // Keep checking until media is connected or call ends; fast cadence while waiting on peer/accept
    if (cur.status === 'connected' && rtcController?.isMediaConnected()) {
      stopOutgoingStatusPolling();
      return;
    }
    outgoingStatusPollInFlight = true;
    void checkCallSessionState(callId)
      .then((check) => {
        const latest = useCallStore.getState().activeCall;
        if (!latest || !sameCallId(latest.callId, callId)) {
          stopOutgoingStatusPolling();
          return;
        }
        if (check.status === 'inactive') {
          stopOutgoingStatusPolling();
          useCallStore.getState().handleCallEndedOrRejected({
            callId,
            reason: 'ended',
            status: 'ended',
          });
          return;
        }
        if (check.status === 'active') {
          useCallStore.getState().handleCallStateSyncEvent({
            callId: check.data.call.id,
            callType: check.data.call.callType,
            callStatus: check.data.call.callStatus,
            acceptedAt: check.data.call.acceptedAt,
            connectedAt: check.data.call.connectedAt ?? null,
            serverTime: check.data.serverTime ?? null,
            screenSharingUserId: check.data.call.screenSharingUserId ?? null,
          });
        }
      })
      .finally(() => {
        outgoingStatusPollInFlight = false;
      });
  };
  outgoingStatusPollInterval = setInterval(pollOnce, 1_800);
}

function stopRingAlert(): void {
  stopOutgoingStatusPolling();
  if (ringTimeoutTimer) {
    clearTimeout(ringTimeoutTimer);
    ringTimeoutTimer = null;
  }
  if (reachabilityCheckTimer) {
    clearTimeout(reachabilityCheckTimer);
    reachabilityCheckTimer = null;
  }
  stopNativeOutgoingRingback();
  stopNativeIncomingRingtone();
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

function cleanupRtc(preserveCallId?: string): void {
  stopStatsPolling();
  stopRingAlert();
  setCallKeepAwake(false);
  if (preserveCallId) {
    if (!sameCallId(pendingRemoteOffer?.callId, preserveCallId)) {
      pendingRemoteOffer = null;
    }
    if (!sameCallId(pendingCallAcceptedId, preserveCallId)) {
      pendingCallAcceptedId = null;
    }
    if (!sameCallId(pendingOutgoingCallId, preserveCallId)) {
      pendingOutgoingCallId = null;
    }
    pendingRemoteCandidates = pendingRemoteCandidates.filter((c) =>
      sameCallId(c.callId, preserveCallId),
    );
  } else {
    pendingRemoteOffer = null;
    pendingCallAcceptedId = null;
    pendingOutgoingCallId = null;
    pendingRemoteCandidates = [];
  }
  rtcController?.destroy();
  rtcController = null;
  void stopNativeCallAudioSession();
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
    subscribeNativeAudioRoutes(({ activeType, activeName, routes }) => {
      const current = useCallStore.getState().activeCall;
      if (!current) return;
      const selected =
        routes.find((r) => r.selected) ??
        current.activeAudioRoute ?? {
          id: `${activeType}:${activeName.toLowerCase()}`,
          name: activeName,
          type: activeType,
          selected: true,
        };
      useCallStore.setState((s) =>
        s.activeCall?.callId === current.callId
          ? {
              activeCall: {
                ...s.activeCall,
                speakerOn: selected.type === 'speaker',
                audioRoutes: routes.length > 0 ? routes : s.activeCall.audioRoutes,
                activeAudioRoute: selected,
              },
            }
          : s,
      );
    });
  } catch {
    // Safe fallback in node unit tests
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

        void checkCallSessionState(active.callId).then((res) => {
          const current = useCallStore.getState().activeCall;
          if (!current || current.callId !== active.callId) return;
          if (res.status === 'inactive') {
            useCallStore.getState().handleCallEndedOrRejected({
              callId: active.callId,
              reason: 'ended',
              status: 'ended',
            });
            return;
          }
          if (res.status === 'active') {
            useCallStore.getState().handleCallStateSyncEvent({
              callId: res.data.call.id,
              callType: res.data.call.callType,
              callStatus: res.data.call.callStatus,
              acceptedAt: res.data.call.acceptedAt,
              connectedAt: res.data.call.connectedAt ?? null,
              serverTime: res.data.serverTime ?? null,
              screenSharingUserId: res.data.call.screenSharingUserId ?? null,
            });
          }
          if (res.status === 'error' || current.status === 'reconnecting' || current.recoveringConnection) {
            void useCallStore.getState().restartIce();
          }
        });
      });
    }
  } catch {
    // Ignore in node unit tests
  }
}

const CALL_STATUS_RANK: Record<string, number> = {
  initiating: 1,
  ringing: 2,
  accepted: 3,
  connecting: 4,
  reconnecting: 5,
  connected: 6,
};

function syncClockOffsetFromServer(serverTime?: string | null): void {
  const offset = computeServerClockOffsetMs(serverTime);
  if (offset !== null) {
    useCallStore.setState({ serverClockOffsetMs: offset });
  }
}

function createCallPeerConnectionOptions(params: {
  callId: string;
  selfUserId: string | null;
  peerUserId: string;
  set: (
    partial:
      | Partial<CallStoreState>
      | ((state: CallStoreState) => Partial<CallStoreState> | CallStoreState),
  ) => void;
}) {
  const { callId, selfUserId, peerUserId, set } = params;
  return {
    selfUserId,
    peerUserId,
    onIceCandidate: (candidate: Record<string, unknown>) => {
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('webrtc:ice-candidate', { callId, candidate });
      } else {
        void api.post('/calls/ice-candidate', { callId, candidate }).catch(() => undefined);
      }
    },
    onRemoteStream: (stream: any) => {
      set((s) =>
        sameCallId(s.activeCall?.callId, callId)
          ? {
              activeCall: {
                ...s.activeCall!,
                remoteStream: stream,
                peerVideoStalled: false,
                remoteVideoRevision: (s.activeCall!.remoteVideoRevision ?? 0) + 1,
              },
            }
          : s,
      );
    },
    onRemoteTrackStateChange: (stream: any) => {
      set((s) =>
        sameCallId(s.activeCall?.callId, callId)
          ? {
              activeCall: {
                ...s.activeCall!,
                remoteStream: stream,
                peerVideoStalled: false,
                remoteVideoRevision: (s.activeCall!.remoteVideoRevision ?? 0) + 1,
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
      stopRingAlert();
      reportNativeCallConnected(callId);
      const preConnectCall = useCallStore.getState().activeCall;
      if (preConnectCall && sameCallId(preConnectCall.callId, callId)) {
        void startNativeCallAudioSession({
          preferSpeaker: preConnectCall.speakerOn,
          isVideo: preConnectCall.callType === 'video',
          callId,
          callerName: getPrimaryDisplayName(preConnectCall.peer),
        });
        if (
          preConnectCall.activeAudioRoute?.type === 'bluetooth' ||
          preConnectCall.activeAudioRoute?.type === 'headset'
        ) {
          void setNativeCallAudioRoute(callId, preConnectCall.activeAudioRoute);
        } else {
          setNativeCallAudioRouteSpeaker(callId, preConnectCall.speakerOn);
        }
      }
      set((s) => {
        if (!s.activeCall || !sameCallId(s.activeCall.callId, callId)) return s;
        return {
          callError: null,
          activeCall: {
            ...s.activeCall,
            status: 'connected',
            recoveringConnection: false,
            peerReconnecting: false,
            connectedAt: s.activeCall.connectedAt ?? new Date().toISOString(),
          },
        };
      });
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('call:connected', { callId });
      } else {
        reconnectSocket();
        void api
          .post<{ ok: boolean; connectedAt?: string; serverTime?: string }>('/calls/connected', { callId })
          .then((res) => {
            if (res.serverTime) syncClockOffsetFromServer(res.serverTime);
            if (res.connectedAt) {
              useCallStore.getState().handleCallConnectedEvent({
                callId,
                connectedAt: res.connectedAt,
                serverTime: res.serverTime,
              });
            }
          })
          .catch(() => undefined);
      }
      setTimeout(() => {
        const cur = useCallStore.getState().activeCall;
        if (cur && sameCallId(cur.callId, callId)) {
          void api
            .post<{ ok: boolean; connectedAt?: string; serverTime?: string }>('/calls/connected', { callId })
            .then((res) => {
              if (res.serverTime) syncClockOffsetFromServer(res.serverTime);
              if (res.connectedAt) {
                useCallStore.getState().handleCallConnectedEvent({
                  callId,
                  connectedAt: res.connectedAt,
                  serverTime: res.serverTime,
                });
              }
            })
            .catch(() => useCallStore.getState().recoverActiveCall());
        }
      }, 1200);
    },
    onIceStalled: (hasTurnRelay: boolean) => {
      const cur = useCallStore.getState().activeCall;
      if (!cur || !sameCallId(cur.callId, callId) || cur.status === 'connected') return;
      set({
        callError: hasTurnRelay
          ? 'Media connection is taking longer than expected. Still retrying…'
          : 'Unable to establish direct peer media (no TURN relay server configured on backend for cellular/strict NAT).',
      });
    },
    onConnectionStateChange: (state: string) => {
      if (state === 'connected') {
        set((s) => {
          if (s.activeCall?.callId !== callId) return s;
          if (s.activeCall.status === 'reconnecting' && s.activeCall.connectedAt) {
            return {
              activeCall: {
                ...s.activeCall,
                status: 'connected',
                recoveringConnection: false,
              },
            };
          }
          if (s.activeCall.recoveringConnection) {
            return { activeCall: { ...s.activeCall, recoveringConnection: false } };
          }
          return s;
        });
      } else if (state === 'disconnected' || state === 'failed') {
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
    onLocalSdp: (sdp: { type: 'offer' | 'answer'; sdp: string }, fingerprint: string | null) => {
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('webrtc:offer', {
          callId,
          sdp,
          mediaFingerprint: fingerprint ?? undefined,
        });
      } else {
        reconnectSocket();
        void api
          .post('/calls/offer', {
            callId,
            sdp,
            mediaFingerprint: fingerprint ?? undefined,
          })
          .catch((err) => {
            console.warn('[HEYVO-CallStore] POST /calls/offer failed:', err);
          });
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
    onResendLocalOffer: (sdp: { type: 'offer'; sdp: string }, fingerprint: string | null) => {
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('webrtc:offer', {
          callId,
          sdp,
          mediaFingerprint: fingerprint ?? undefined,
        });
      }
      void api
        .post('/calls/offer', {
          callId,
          sdp,
          mediaFingerprint: fingerprint ?? undefined,
        })
        .catch(() => undefined);
    },
  };
}

export const useCallStore = create<CallStoreState>((set, get) => ({
  activeCall: null,
  incomingCall: null,
  pendingVideoUpgrade: null,
  callError: null,
  serverClockOffsetMs: 0,
  pendingNativeCallAction: null,
  inSystemPip: false,
  setInSystemPip: (inPip) => set({ inSystemPip: Boolean(inPip) }),
  videoViewSwapped: false,
  setVideoViewSwapped: (swapped) => set({ videoViewSwapped: Boolean(swapped) }),
  toggleVideoViewSwap: () => set((s) => ({ videoViewSwapped: !s.videoViewSwapped })),

  clearError: () => set({ callError: null }),

  queueNativeCallAction: (action, callId) => {
    set({ pendingNativeCallAction: { action, callId } });
  },

  processPendingNativeCallAction: async (onNavigate) => {
    const pending = get().pendingNativeCallAction;
    if (!pending) return;
    set({ pendingNativeCallAction: null });
    if (pending.action === 'open') {
      await get().handlePushIncomingCall(pending.callId);
    } else if (pending.action === 'answer') {
      await get().acceptIncomingCall(pending.callId);
      const active = get().activeCall;
      if (active) {
        onNavigate?.(`/call/${active.callType}/${active.callId}`);
      }
    } else if (pending.action === 'decline') {
      if (sameCallId(get().incomingCall?.callId, pending.callId)) {
        await get().rejectIncomingCall(pending.callId, 'rejected');
      } else {
        getSocket()?.emit('call:reject', { callId: pending.callId, reason: 'rejected' });
        await api.post('/calls/reject', { callId: pending.callId, reason: 'rejected' }).catch(() => undefined);
      }
    }
  },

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
    set({ pendingVideoUpgrade: null, videoViewSwapped: false });
    const controller = new HeyvoWebRtcController();
    rtcController = controller;
    const defaultSpeaker = callType === 'video';
    let initiatedCallId: string | null = null;

    try {
      void useAuthStore.getState().ensureSocketConnected();
      void prefetchIceServers();
      setCallKeepAwake(true);
      const { requestCallMediaPermissions } = await import('../services/webrtcCallService');
      await requestCallMediaPermissions(callType);

      const initialRoutes = await startNativeCallAudioSession({
        preferSpeaker: defaultSpeaker,
        isVideo: callType === 'video',
        callerName: getPrimaryDisplayName(peer),
      });

      const res = await api.post<{
        call: { id: string; callStatus: CallStatus; startedAt: string };
      }>('/calls/initiate', { conversationId, callType });
      const callId = res.call.id;
      initiatedCallId = callId;
      pendingOutgoingCallId = callId;
      const selfUserId = useAuthStore.getState().user?.id ?? null;

      // 65s outgoing ring timeout (no_answer) matching website, 6s initial reachability hint,
      // and continuous 1.8s REST status sync so missed Socket.IO call:ringing / call:accepted events recover immediately.
      stopRingAlert();
      startOutgoingStatusPolling(callId);
      reachabilityCheckTimer = setTimeout(() => {
        reachabilityCheckTimer = null;
        const cur = get().activeCall;
        if (!cur || !sameCallId(cur.callId, callId) || cur.status !== 'initiating') return;
        void checkCallSessionState(callId).then((check) => {
          const latest = get().activeCall;
          if (!latest || !sameCallId(latest.callId, callId)) return;
          if (check.status === 'inactive') {
            get().handleCallEndedOrRejected({ callId, reason: 'ended', status: 'ended' });
            return;
          }
          if (check.status === 'active') {
            const remoteStatus = check.data.call.callStatus;
            if (remoteStatus === 'ringing') {
              get().handleCallRingingEvent({ callId });
            } else if (remoteStatus === 'initiating' && latest.status === 'initiating') {
              set((s) =>
                s.activeCall && sameCallId(s.activeCall.callId, callId)
                  ? {
                      activeCall: {
                        ...s.activeCall,
                        reachabilityHint: 'Waiting for recipient device…',
                      },
                    }
                  : s,
              );
            } else if (['accepted', 'connecting', 'connected'].includes(remoteStatus)) {
              get().handleCallStateSyncEvent({
                callId,
                callStatus: remoteStatus,
                acceptedAt: check.data.call.acceptedAt,
                connectedAt: check.data.call.connectedAt,
                serverTime: check.data.serverTime,
              });
            }
          }
        });
      }, 6_000);
      ringTimeoutTimer = setTimeout(() => {
        const cur = get().activeCall;
        if (cur && cur.callId === callId && (cur.status === 'initiating' || cur.status === 'ringing')) {
          void get().endActiveCall('no_answer');
        }
      }, 65_000);

      // Publish activeCall immediately so early signaling/acceptance never races media startup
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
          micUnavailableReason: null,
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
          reachabilityHint: null,
          quality: DEFAULT_QUALITY,
        },
      });

      const localStream = await controller.startLocalMedia(callType);
      const audioTracks = localStream?.getAudioTracks?.() ?? [];
      const micUnavailableReason =
        audioTracks.length === 0 || audioTracks.every((t: any) => t?.readyState === 'ended')
          ? 'Microphone track unavailable on this device.'
          : null;
      set((s) =>
        s.activeCall?.callId === callId
          ? { activeCall: { ...s.activeCall, localStream, micUnavailableReason } }
          : s,
      );
      await controller.createPeerConnection(
        createCallPeerConnectionOptions({
          callId,
          selfUserId,
          peerUserId: peer.id,
          set,
        }),
      );

      // If recipient already accepted while local media was initializing (via socket OR state_sync), create offer now!
      const currentAfterPc = get().activeCall;
      const alreadyAcceptedWhileInit =
        sameCallId(pendingCallAcceptedId, callId) ||
        Boolean(
          currentAfterPc &&
            sameCallId(currentAfterPc.callId, callId) &&
            ['accepted', 'connecting'].includes(currentAfterPc.status) &&
            !controller.hasLocalOffer() &&
            !controller.hasRemoteDescription() &&
            !controller.isMakingOffer(),
        );
      if (alreadyAcceptedWhileInit) {
        pendingCallAcceptedId = null;
        void controller.createOffer();
      }
      // Flush any early candidates
      const queuedCallerCandidates = pendingRemoteCandidates.filter((c) => sameCallId(c.callId, callId));
      pendingRemoteCandidates = pendingRemoteCandidates.filter((c) => !sameCallId(c.callId, callId));
      for (const q of queuedCallerCandidates) {
        void controller.addIceCandidate(q.candidate);
      }

      startStatsMonitor(controller, callId, set);

      reportNativeOutgoingCall({
        callId,
        handle: peer.username,
        calleeName: getPrimaryDisplayName(peer),
        hasVideo: callType === 'video',
      });
      const latestRoutes = await getAvailableAudioRoutes(defaultSpeaker);
      const latestSelected =
        latestRoutes.find((r) => r.selected) ?? get().activeCall?.activeAudioRoute ?? null;
      if (Platform.OS === 'android') {
        reapplyPreferredAudioRoute(callId, latestSelected, defaultSpeaker);
      }
      if (latestRoutes.length > 0) {
        set((s) =>
          sameCallId(s.activeCall?.callId, callId)
            ? {
                activeCall: {
                  ...s.activeCall!,
                  audioRoutes: latestRoutes,
                  activeAudioRoute: latestSelected,
                  speakerOn: latestSelected ? latestSelected.type === 'speaker' : defaultSpeaker,
                },
              }
            : s,
        );
      }
      reapplyPreferredAudioRoute(callId, latestSelected, defaultSpeaker);
      return callId;
    } catch (err) {
      cleanupRtc();
      if (initiatedCallId) {
        endNativeCallUi(initiatedCallId);
        getSocket()?.emit('call:end', { callId: initiatedCallId, reason: 'failed' });
        void api.post('/calls/end', { callId: initiatedCallId, reason: 'failed' }).catch(() => undefined);
      }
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
    if (!useAuthStore.getState().isAuthenticated && !prompt) {
      get().queueNativeCallAction('answer', callId);
      return;
    }
    if (acceptingCallIdLock === callId || get().activeCall?.callId === callId) return;
    acceptingCallIdLock = callId;

    try {
      const check = await checkCallSessionState(callId);
      if (check.status === 'active') {
        syncClockOffsetFromServer(check.data.serverTime);
      }
      if (check.status === 'inactive') {
        endNativeCallUi(callId);
        set({ incomingCall: null, callError: 'Call ended before answer.' });
        return;
      }
      if (check.status === 'error' && !prompt) {
        endNativeCallUi(callId);
        return;
      }
      const verified = check.status === 'active' ? check.data : null;
      const rawMeta = verified?.call ?? {
        id: callId,
        conversationId: prompt!.conversationId,
        callerId: prompt!.callerId,
        callType: prompt!.callType,
        startedAt: prompt!.startedAt,
        peer: prompt!.peer,
      };
      const selfUserId = useAuthStore.getState().user?.id ?? null;
      if (selfUserId && rawMeta.callerId === selfUserId) {
        endNativeCallUi(callId);
        set({ incomingCall: null });
        return;
      }
      const meta = {
        ...rawMeta,
        peer: rawMeta.peer ?? {
          id: rawMeta.callerId ?? prompt?.callerId ?? callId,
          username: 'HEYVO User',
          phoneVerified: false,
        },
      };

      const prevActive = get().activeCall;
      if (prevActive && prevActive.callId !== callId) {
        endNativeCallUi(prevActive.callId);
        getSocket()?.emit('call:end', { callId: prevActive.callId, reason: 'replaced' });
        void api.post('/calls/end', { callId: prevActive.callId, reason: 'replaced' }).catch(() => undefined);
      }

      cleanupRtc(callId);
      const controller = new HeyvoWebRtcController();
      rtcController = controller;
      const defaultSpeaker = meta.callType === 'video';

      stopRingAlert();
      void prefetchIceServers();
      setCallKeepAwake(true);

      let localStream: any;
      try {
        const { requestCallMediaPermissions } = await import('../services/webrtcCallService');
        await requestCallMediaPermissions(meta.callType);
        localStream = await controller.startLocalMedia(meta.callType);
      } catch (mediaErr) {
        cleanupRtc(callId);
        endNativeCallUi(callId);
        getSocket()?.emit('call:reject', { callId, reason: 'permission_denied' });
        await api.post('/calls/reject', { callId, reason: 'permission_denied' }).catch(() => undefined);
        set({
          incomingCall: null,
          activeCall: null,
          callError:
            mediaErr instanceof Error ? mediaErr.message : 'Microphone/camera permission is required.',
        });
        return;
      }

      answerNativeIncomingCallUi(callId);

      const initialRoutes = await startNativeCallAudioSession({
        preferSpeaker: defaultSpeaker,
        isVideo: meta.callType === 'video',
        callId,
        callerName: getPrimaryDisplayName(meta.peer),
      });
      const initialRoute = initialRoutes.find((r) => r.selected) ?? initialRoutes[0] ?? null;

      await controller.createPeerConnection(
        createCallPeerConnectionOptions({
          callId,
          selfUserId,
          peerUserId: meta.peer.id,
          set,
        }),
      );

      controller.setMuted(false);

      // Publish activeCall & ready PeerConnection BEFORE signaling accept so incoming offers/ICE
      // process immediately without race conditions, while never starting connectedAt early.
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
          micUnavailableReason:
            (localStream?.getAudioTracks?.() ?? []).length === 0
              ? 'Microphone track unavailable on this device.'
              : null,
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
          localStream,
          remoteStream: null,
          localFingerprint: null,
          remoteFingerprint: null,
          lowBandwidthMode: false,
          reachabilityHint: null,
          quality: DEFAULT_QUALITY,
        },
      });

      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('call:accept', { callId });
      }
      await api.post('/calls/accept', { callId });

      startStatsMonitor(controller, callId, set);

      const routes = await getAvailableAudioRoutes(defaultSpeaker);
      const selectedRoute = routes.find((r) => r.selected) ?? routes[0] ?? null;

      set((s) =>
        sameCallId(s.activeCall?.callId, callId)
          ? {
              activeCall: {
                ...s.activeCall!,
                speakerOn: selectedRoute ? selectedRoute.type === 'speaker' : defaultSpeaker,
                audioRoutes: routes,
                activeAudioRoute: selectedRoute,
                localStream,
                remoteStream: controller.getRemoteStream() ?? s.activeCall!.remoteStream,
              },
            }
          : s,
      );

      reapplyPreferredAudioRoute(callId, selectedRoute, defaultSpeaker);

      // Flush any queued ICE candidates & buffered remote offer
      const queuedCalleeCandidates = pendingRemoteCandidates.filter((c) => sameCallId(c.callId, callId));
      pendingRemoteCandidates = pendingRemoteCandidates.filter((c) => !sameCallId(c.callId, callId));
      for (const q of queuedCalleeCandidates) {
        void controller.addIceCandidate(q.candidate);
      }

      if (pendingRemoteOffer && sameCallId(pendingRemoteOffer.callId, callId)) {
        const buffered = pendingRemoteOffer;
        pendingRemoteOffer = null;
        await get().handleRemoteOffer(buffered);
      }
    } catch (err) {
      cleanupRtc(callId);
      endNativeCallUi(callId);
      const stillActive = get().activeCall?.callId === callId;
      if (stillActive) {
        getSocket()?.emit('call:end', { callId, reason: 'accept_failed' });
        void api.post('/calls/end', { callId, reason: 'accept_failed' }).catch(() => undefined);
      }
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
    set({
      activeCall: null,
      incomingCall: null,
      pendingVideoUpgrade: null,
      inSystemPip: false,
      videoViewSwapped: false,
    });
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
    if (active.micUnavailableReason) {
      set({ callError: active.micUnavailableReason });
      return;
    }
    const nextMuted = !active.muted;
    rtcController?.setMuted(nextMuted);
    setNativeCallMuted(active.callId, nextMuted);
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
    if (nextSpeaker) {
      setNativeCallAudioRouteSpeaker(active.callId, true);
      const updatedRoutes = active.audioRoutes.map((r) => ({
        ...r,
        selected: r.type === 'speaker',
      }));
      const selected = updatedRoutes.find((r) => r.selected) ?? active.activeAudioRoute;
      set({
        activeCall: {
          ...active,
          speakerOn: true,
          audioRoutes: updatedRoutes,
          activeAudioRoute: selected,
        },
      });
      void get().refreshAudioRoutes();
      return;
    }

    const preferredNonSpeaker = pickBestNonSpeakerRoute(active.audioRoutes);
    if (preferredNonSpeaker && preferredNonSpeaker.type !== 'earpiece') {
      void setNativeCallAudioRoute(active.callId, preferredNonSpeaker).then(() => {
        void get().refreshAudioRoutes();
      });
    } else {
      setNativeCallAudioRouteSpeaker(active.callId, false);
      void get().refreshAudioRoutes();
    }

    const targetId = preferredNonSpeaker?.id ?? null;
    const updatedRoutes = active.audioRoutes.map((r) => ({
      ...r,
      selected: targetId ? r.id === targetId : r.type === 'earpiece',
    }));
    const selected = updatedRoutes.find((r) => r.selected) ?? preferredNonSpeaker ?? active.activeAudioRoute;
    set({
      activeCall: {
        ...active,
        speakerOn: false,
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
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('call:screen_share', { callId: active.callId, sharing: true });
      } else {
        void api.post('/calls/screen-share', { callId: active.callId, sharing: true }).catch(() => undefined);
      }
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
    const sock = getSocket();
    if (sock?.connected) {
      sock.emit('call:screen_share', { callId: active.callId, sharing: false });
    } else {
      void api.post('/calls/screen-share', { callId: active.callId, sharing: false }).catch(() => undefined);
    }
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

  requestVideoUpgrade: async () => {
    const active = get().activeCall;
    if (!active || active.callType !== 'audio') return;
    if (active.status !== 'connected' && active.status !== 'reconnecting') return;
    if (get().pendingVideoUpgrade) return;

    try {
      set({ callError: null });
      const { requestCallMediaPermissions } = await import('../services/webrtcCallService');
      await requestCallMediaPermissions('video');
      set({
        pendingVideoUpgrade: {
          callId: active.callId,
          direction: 'outgoing',
          requestedByName: getPrimaryDisplayName(active.peer),
        },
      });
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('call:video_upgrade_request', { callId: active.callId });
      } else {
        await api.post('/calls/video-upgrade/request', { callId: active.callId }).catch(() => undefined);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Camera permission is required to switch to a video call.';
      set({ callError: msg, pendingVideoUpgrade: null });
    }
  },

  acceptVideoUpgrade: async () => {
    const active = get().activeCall;
    const pending = get().pendingVideoUpgrade;
    if (!active || !pending || pending.callId !== active.callId || pending.direction !== 'incoming') {
      return;
    }
    if (!rtcController) {
      await get().declineVideoUpgrade();
      return;
    }

    try {
      set({ callError: null });
      const upgradedStream = await rtcController.upgradeAudioToVideo();
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('call:video_upgrade_response', { callId: active.callId, accepted: true });
      } else {
        await api
          .post('/calls/video-upgrade/respond', { callId: active.callId, accepted: true })
          .catch(() => undefined);
      }

      set((s) =>
        s.activeCall?.callId === active.callId
          ? {
              pendingVideoUpgrade: null,
              activeCall: {
                ...s.activeCall,
                callType: 'video',
                cameraEnabled: !Boolean(s.activeCall.screenSharing),
                localStream: upgradedStream ?? s.activeCall.localStream,
              },
            }
          : { pendingVideoUpgrade: null },
      );
      void get().refreshAudioRoutes();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Camera permission is required to accept video call.';
      set({ callError: msg, pendingVideoUpgrade: null });
      const sock = getSocket();
      if (sock?.connected) {
        sock.emit('call:video_upgrade_response', { callId: active.callId, accepted: false });
      } else {
        void api
          .post('/calls/video-upgrade/respond', { callId: active.callId, accepted: false })
          .catch(() => undefined);
      }
    }
  },

  declineVideoUpgrade: async () => {
    const active = get().activeCall;
    const pending = get().pendingVideoUpgrade;
    set({ pendingVideoUpgrade: null });
    if (!active || !pending || pending.callId !== active.callId) return;
    const sock = getSocket();
    if (sock?.connected) {
      sock.emit('call:video_upgrade_response', { callId: active.callId, accepted: false });
    } else {
      await api
        .post('/calls/video-upgrade/respond', { callId: active.callId, accepted: false })
        .catch(() => undefined);
    }
  },

  cancelVideoUpgradeRequest: () => {
    set({ pendingVideoUpgrade: null });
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
      if (active.connectedAt) {
        set({ activeCall: { ...active, status: 'reconnecting', recoveringConnection: true } });
      }
      await rtcController.restartIceAndOffer(true);
    } catch {
      // Keep waiting cleanly without tearing down call
    } finally {
      restartingIceLock = false;
    }
  },

  handleIncomingCallEvent: (payload) => {
    ensureLifecycleListeners();
    const selfUserId = useAuthStore.getState().user?.id ?? null;
    if (selfUserId && payload.callerId === selfUserId) {
      return;
    }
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
    startNativeIncomingRingtone(payload.id);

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
    if (reachabilityCheckTimer) {
      clearTimeout(reachabilityCheckTimer);
      reachabilityCheckTimer = null;
    }
    const cur = get().activeCall;
    if (!cur || !sameCallId(cur.callId, callId)) return;
    if (cur.status === 'initiating' || cur.status === 'ringing') {
      startNativeOutgoingRingback();
    }
    set((s) => {
      if (!s.activeCall || !sameCallId(s.activeCall.callId, callId)) return s;
      if (s.activeCall.status !== 'initiating' && !s.activeCall.reachabilityHint) return s;
      return {
        activeCall: {
          ...s.activeCall,
          status: s.activeCall.status === 'initiating' ? 'ringing' : s.activeCall.status,
          reachabilityHint: null,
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

  handleVideoUpgradeRequested: ({ callId }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId || active.callType !== 'audio') return;
    set({
      pendingVideoUpgrade: {
        callId,
        direction: 'incoming',
        requestedByName: getPrimaryDisplayName(active.peer),
      },
    });
  },

  handleVideoUpgradeResponded: async ({ callId, accepted }) => {
    const active = get().activeCall;
    if (!active || active.callId !== callId) return;

    if (!accepted) {
      set({
        pendingVideoUpgrade: null,
        callError: `${getPrimaryDisplayName(active.peer)} declined the switch to video call.`,
      });
      return;
    }

    set({ pendingVideoUpgrade: null });
    if (!rtcController) return;
    try {
      const upgradedStream = await rtcController.upgradeAudioToVideo();
      set((s) =>
        s.activeCall?.callId === callId
          ? {
              activeCall: {
                ...s.activeCall,
                callType: 'video',
                cameraEnabled: !Boolean(s.activeCall.screenSharing),
                localStream: upgradedStream ?? s.activeCall.localStream,
              },
            }
          : s,
      );
      void get().refreshAudioRoutes();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to enable camera after video upgrade.';
      set({ callError: msg });
    }
  },

  handleCallAcceptedEvent: async (payload) => {
    const active = get().activeCall;
    if (!active) {
      if (sameCallId(pendingOutgoingCallId, payload.callId)) {
        pendingCallAcceptedId = payload.callId;
      }
      return;
    }
    if (!sameCallId(active.callId, payload.callId)) return;
    // Clear waiting ringtone & timeout, while keeping status sync active only until media connects
    if (ringTimeoutTimer) {
      clearTimeout(ringTimeoutTimer);
      ringTimeoutTimer = null;
    }
    if (reachabilityCheckTimer) {
      clearTimeout(reachabilityCheckTimer);
      reachabilityCheckTimer = null;
    }
    stopNativeOutgoingRingback();
    stopNativeIncomingRingtone();
    reportNativeCallConnecting(payload.callId);

    if (active.status !== 'connected') {
      set({
        activeCall: {
          ...active,
          status: 'connecting',
          reachabilityHint: null,
        },
      });
    }

    if (!rtcController || !rtcController.isReady()) {
      pendingCallAcceptedId = payload.callId;
      return;
    }

    // Idempotent: never overwrite an already-sent offer or active media session on duplicate accept
    if (
      rtcController.isMediaConnected() ||
      rtcController.hasRemoteDescription() ||
      rtcController.hasLocalOffer() ||
      rtcController.isMakingOffer()
    ) {
      return;
    }

    try {
      await rtcController.createOffer();
    } catch {
      set({ callError: 'Failed to negotiate encrypted media stream.' });
    }
  },

  handleCallAcceptedElsewhere: ({ callId, acceptedDeviceId }) => {
    const currentDeviceId = useAuthStore.getState().deviceId;
    if (acceptedDeviceId && currentDeviceId && acceptedDeviceId === currentDeviceId) {
      return;
    }
    const incoming = get().incomingCall;
    if (sameCallId(incoming?.callId, callId)) {
      endNativeCallUi(callId);
      set({ incomingCall: null });
    }
  },

  handleCallConnectedEvent: ({ callId, connectedAt, serverTime }) => {
    syncClockOffsetFromServer(serverTime);
    const active = get().activeCall;
    if (!active || !sameCallId(active.callId, callId)) return;
    reportNativeCallConnected(callId);
    if (active.muted) {
      getSocket()?.emit('call:mute_state', { callId: active.callId, muted: true });
    }
    set({
      activeCall: {
        ...active,
        status: 'connected',
        recoveringConnection: false,
        peerReconnecting: false,
        connectedAt: connectedAt ?? active.connectedAt ?? new Date().toISOString(),
      },
    });
  },

  handlePeerReconnectingEvent: ({ callId, graceMs }) => {
    set((s) =>
      sameCallId(s.activeCall?.callId, callId)
        ? {
            activeCall: {
              ...s.activeCall!,
              peerReconnecting: true,
              peerReconnectGraceMs: graceMs ?? 15_000,
            },
          }
        : s,
    );
  },

  handlePeerReconnectedEvent: ({ callId }) => {
    const current = get().activeCall;
    if (!current || !sameCallId(current.callId, callId)) return;
    if (current.muted) {
      getSocket()?.emit('call:mute_state', { callId: current.callId, muted: true });
    }
    set({
      activeCall: {
        ...current,
        peerReconnecting: false,
        recoveringConnection: false,
      },
    });
    if (current.status === 'reconnecting' || (rtcController?.isReady() && !rtcController.isMediaConnected())) {
      void get().restartIce();
    }
  },

  handleCallStateSyncEvent: ({
    callId,
    callType,
    callStatus,
    acceptedAt,
    connectedAt,
    serverTime,
    screenSharingUserId,
  }) => {
    syncClockOffsetFromServer(serverTime);
    const normalized = normalizeCallStatus(callStatus);
    const active = get().activeCall;
    const incoming = get().incomingCall;
    const isTerminal = ['ended', 'rejected', 'declined', 'cancelled', 'missed', 'busy', 'failed'].includes(normalized);
    if (!active || !sameCallId(active.callId, callId)) {
      if (isTerminal && sameCallId(incoming?.callId, callId)) {
        get().handleCallEndedOrRejected({ callId: incoming!.callId, reason: normalized, status: 'ended' });
        return;
      }
      if (['initiating', 'ringing', 'accepted', 'connecting', 'connected', 'reconnecting'].includes(normalized)) {
        void get().recoverActiveCall();
      }
      return;
    }
    if (isTerminal) {
      get().handleCallEndedOrRejected({ callId: active.callId, reason: normalized, status: 'ended' });
      return;
    }

    const mappedStatus: CallStatus =
      normalized === 'connected'
        ? 'connected'
        : normalized === 'accepted' || normalized === 'connecting'
          ? 'connecting'
          : normalized === 'reconnecting'
            ? 'reconnecting'
            : normalized === 'ringing'
              ? 'ringing'
              : active.status;

    const currentRank = CALL_STATUS_RANK[active.status] ?? 0;
    const nextRank = CALL_STATUS_RANK[mappedStatus] ?? 0;
    const finalStatus: CallStatus = nextRank >= currentRank ? mappedStatus : active.status;
    const authoritativeConnectedAt =
      connectedAt ??
      (finalStatus === 'connected' || finalStatus === 'reconnecting'
        ? active.connectedAt ?? acceptedAt ?? null
        : null);

    const selfUserId = useAuthStore.getState().user?.id ?? null;
    const missedAcceptOnOutgoing =
      active.direction === 'outgoing' &&
      (active.status === 'initiating' || active.status === 'ringing') &&
      finalStatus === 'connecting';

    if (missedAcceptOnOutgoing) {
      if (ringTimeoutTimer) {
        clearTimeout(ringTimeoutTimer);
        ringTimeoutTimer = null;
      }
      if (reachabilityCheckTimer) {
        clearTimeout(reachabilityCheckTimer);
        reachabilityCheckTimer = null;
      }
      stopNativeOutgoingRingback();
      stopNativeIncomingRingtone();
      reportNativeCallConnecting(callId);
    }

    set({
      activeCall: {
        ...active,
        callType: callType === 'video' ? 'video' : active.callType,
        status: finalStatus,
        reachabilityHint: null,
        recoveringConnection: false,
        peerReconnecting: false,
        ...(typeof screenSharingUserId !== 'undefined'
          ? { peerScreenSharing: Boolean(screenSharingUserId && screenSharingUserId !== selfUserId) }
          : {}),
        connectedAt: authoritativeConnectedAt ?? active.connectedAt,
      },
    });

    if (active.direction === 'outgoing' && ['accepted', 'connecting'].includes(finalStatus)) {
      if (!rtcController?.isReady()) {
        pendingCallAcceptedId = callId;
      } else if (
        !rtcController.hasRemoteDescription() &&
        !rtcController.hasLocalOffer() &&
        !rtcController.isMakingOffer()
      ) {
        void rtcController.createOffer().catch(() => undefined);
      }
    } else if (
      active.status === 'reconnecting' ||
      active.recoveringConnection ||
      finalStatus === 'reconnecting' ||
      (finalStatus === 'connected' &&
        rtcController?.isReady() &&
        !rtcController.isMediaConnected())
    ) {
      void get().restartIce();
    }
    if (active.muted && (finalStatus === 'connected' || finalStatus === 'connecting')) {
      getSocket()?.emit('call:mute_state', { callId: active.callId, muted: true });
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
    if (sameCallId(incoming?.callId, callId)) {
      endNativeCallUi(incoming!.callId);
      set({ incomingCall: null });
    }
    if (sameCallId(active?.callId, callId)) {
      endNativeCallUi(active!.callId);
      cleanupRtc(callId);
      set({
        activeCall: null,
        pendingVideoUpgrade: null,
        inSystemPip: false,
        videoViewSwapped: false,
      });
    }
  },

  handleCallBusy: ({ callId }) => {
    const active = get().activeCall;
    if (sameCallId(active?.callId, callId)) {
      endNativeCallUi(active!.callId);
      cleanupRtc(callId);
      set({
        activeCall: null,
        pendingVideoUpgrade: null,
        inSystemPip: false,
        videoViewSwapped: false,
        callError: 'Recipient is busy on another call.',
      });
    }
  },

  handlePeerMutedEvent: ({ callId, muted }) => {
    set((s) =>
      sameCallId(s.activeCall?.callId, callId)
        ? { activeCall: { ...s.activeCall!, peerMuted: Boolean(muted) } }
        : s,
    );
  },

  handleMuteSyncedEvent: ({ callId, muted }) => {
    const active = get().activeCall;
    if (!active || !sameCallId(active.callId, callId)) return;
    rtcController?.setMuted(Boolean(muted));
    set({ activeCall: { ...active, muted: Boolean(muted) } });
  },

  handleRemoteOffer: async ({ callId, sdp, mediaFingerprint }) => {
    const active = get().activeCall;
    if (!active || !sameCallId(active.callId, callId) || !rtcController || !rtcController.isReady()) {
      pendingRemoteOffer = { callId, sdp, mediaFingerprint };
      return;
    }
    try {
      const result = await rtcController.handleRemoteOffer(sdp);
      if (result.ignored || !result.answer) return;

      const remoteFp = mediaFingerprint ?? extractSdpFingerprint(sdp.sdp);
      set((s) =>
        sameCallId(s.activeCall?.callId, callId)
          ? {
              activeCall: {
                ...s.activeCall!,
                remoteFingerprint: remoteFp ?? s.activeCall!.remoteFingerprint,
                localFingerprint: result.fingerprint ?? s.activeCall!.localFingerprint,
              },
            }
          : s,
      );

      const sock = getSocket();
      const answerPayload = {
        callId: active.callId,
        sdp: result.answer,
        mediaFingerprint: result.fingerprint ?? undefined,
      };
      if (sock?.connected) {
        sock.emit('webrtc:answer', answerPayload);
        // When processing a resent offer (meaning the caller didn't get our earlier socket answer),
        // also relay via REST so a stalled socket cannot block call setup.
        if (rtcController.wasLastRemoteOfferDuplicate()) {
          void api.post('/calls/answer', answerPayload).catch(() => undefined);
        }
      } else {
        await api.post('/calls/answer', answerPayload);
      }
    } catch (err) {
      console.warn('[HEYVO-CallStore] handleRemoteOffer failed:', err);
      set({ callError: 'Failed to process remote offer.' });
    }
  },

  handleRemoteAnswer: async ({ callId, sdp, mediaFingerprint }) => {
    const active = get().activeCall;
    if (!active || !sameCallId(active.callId, callId) || !rtcController) return;
    try {
      await rtcController.handleRemoteAnswer(sdp);
      const remoteFp = mediaFingerprint ?? extractSdpFingerprint(sdp.sdp);
      if (remoteFp) {
        set((s) =>
          sameCallId(s.activeCall?.callId, callId)
            ? { activeCall: { ...s.activeCall!, remoteFingerprint: remoteFp } }
            : s,
        );
      }
      // Flush any queued candidates
      const queuedCandidates = pendingRemoteCandidates.filter((c) => sameCallId(c.callId, callId));
      pendingRemoteCandidates = pendingRemoteCandidates.filter((c) => !sameCallId(c.callId, callId));
      for (const q of queuedCandidates) {
        void rtcController.addIceCandidate(q.candidate);
      }
    } catch (err) {
      console.warn('[HEYVO-CallStore] handleRemoteAnswer failed:', err);
    }
  },

  handleRemoteIceCandidate: async ({ callId, candidate }) => {
    const active = get().activeCall;
    if (active && !sameCallId(active.callId, callId)) return;
    if (!active || !rtcController || !rtcController.isReady()) {
      if (pendingRemoteCandidates.length > 200) {
        pendingRemoteCandidates.shift();
      }
      pendingRemoteCandidates.push({ callId, candidate });
      return;
    }
    await rtcController.addIceCandidate(candidate);
  },

  handlePushIncomingCall: async (callId) => {
    ensureLifecycleListeners();
    if (!useAuthStore.getState().isAuthenticated) {
      get().queueNativeCallAction('open', callId);
      return;
    }
    const check = await checkCallSessionState(callId);
    if (check.status === 'active') {
      syncClockOffsetFromServer(check.data.serverTime);
    }
    if (check.status !== 'active') {
      if (check.status === 'inactive') {
        endNativeCallUi(callId);
      }
      return;
    }
    const call = check.data.call;
    const selfUserId = useAuthStore.getState().user?.id ?? null;
    if (selfUserId && call.callerId === selfUserId) return;

    const currentActive = get().activeCall;
    if (currentActive) {
      if (sameCallId(currentActive.callId, callId)) return;
      if (getSocket()?.connected) {
        getSocket()?.emit('call:busy', { callId });
      }
      endNativeCallUi(callId);
      return;
    }

    const sock = getSocket();
    if (sock?.connected) {
      sock.emit('call:ringing', { callId });
    } else {
      void api.post('/calls/ringing', { callId }).catch(() => undefined);
    }

    if (get().incomingCall?.callId === callId) return;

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

    startNativeIncomingRingtone(call.id);
    displayNativeIncomingCall({
      callId: call.id,
      callerName: getPrimaryDisplayName(resolvedPeer),
      callType: call.callType,
    });
  },

  recoverActiveCall: async () => {
    if (get().incomingCall) return;
    try {
      const res = await api.get<{
        call: {
          id: string;
          conversationId: string;
          callerId: string;
          recipientId: string;
          callType: CallType;
          callStatus: string;
          startedAt: string;
          acceptedAt: string | null;
          connectedAt?: string | null;
          screenSharingUserId?: string | null;
          peer?: UserPublicProfile;
        } | null;
        serverTime?: string;
      }>('/calls/active');

      syncClockOffsetFromServer(res.serverTime);
      const remoteCall = res.call;
      const currentActive = get().activeCall;

      if (!remoteCall) {
        if (currentActive) {
          get().handleCallEndedOrRejected({
            callId: currentActive.callId,
            reason: 'ended',
            status: 'ended',
          });
        }
        return;
      }

      if (currentActive) {
        if (sameCallId(currentActive.callId, remoteCall.id)) {
          get().handleCallStateSyncEvent({
            callId: remoteCall.id,
            callType: remoteCall.callType,
            callStatus: remoteCall.callStatus,
            acceptedAt: remoteCall.acceptedAt,
            connectedAt: remoteCall.connectedAt ?? null,
            serverTime: res.serverTime ?? null,
            screenSharingUserId: remoteCall.screenSharingUserId ?? null,
          });
        }
        return;
      }

      const selfUserId = useAuthStore.getState().user?.id ?? null;
      const normalizedStatus = normalizeCallStatus(remoteCall.callStatus);
      if (['initiating', 'ringing'].includes(normalizedStatus) && remoteCall.callerId !== selfUserId) {
        const sock = getSocket();
        if (sock?.connected) {
          sock.emit('call:ringing', { callId: remoteCall.id });
        } else {
          void api.post('/calls/ringing', { callId: remoteCall.id }).catch(() => undefined);
        }

        const resolvedPeer: UserPublicProfile = remoteCall.peer ?? {
          id: remoteCall.callerId,
          username: 'HEYVO User',
          phoneVerified: false,
        };
        try {
          Vibration?.vibrate?.([0, 600, 400], true);
        } catch {
          // Non-fatal
        }
        startNativeIncomingRingtone(remoteCall.id);
        set({
          incomingCall: {
            callId: remoteCall.id,
            conversationId: remoteCall.conversationId,
            callerId: remoteCall.callerId,
            callType: remoteCall.callType,
            startedAt: remoteCall.startedAt,
            peer: resolvedPeer,
          },
        });
        displayNativeIncomingCall({
          callId: remoteCall.id,
          callerName: getPrimaryDisplayName(resolvedPeer),
          callType: remoteCall.callType,
        });
        return;
      }

      // Recover an already accepted/connecting/connected call session after process restart
      if (
        ['accepted', 'connecting', 'connected', 'reconnecting'].includes(normalizedStatus) &&
        (remoteCall.callerId === selfUserId || remoteCall.recipientId === selfUserId)
      ) {
        const direction: 'outgoing' | 'incoming' =
          remoteCall.callerId === selfUserId ? 'outgoing' : 'incoming';
        const resolvedPeer: UserPublicProfile = remoteCall.peer ?? {
          id: direction === 'outgoing' ? remoteCall.recipientId : remoteCall.callerId,
          username: 'HEYVO User',
          phoneVerified: false,
        };
        const mappedStatus: CallStatus =
          normalizedStatus === 'connected'
            ? 'connected'
            : normalizedStatus === 'reconnecting'
              ? 'reconnecting'
              : 'connecting';

        cleanupRtc(remoteCall.id);
        const controller = new HeyvoWebRtcController();
        rtcController = controller;
        const defaultSpeaker = remoteCall.callType === 'video';
        try {
          const { requestCallMediaPermissions } = await import('../services/webrtcCallService');
          await requestCallMediaPermissions(remoteCall.callType);
          const localStream = await controller.startLocalMedia(remoteCall.callType);

          const initialRoutes = await startNativeCallAudioSession({
            preferSpeaker: defaultSpeaker,
            isVideo: remoteCall.callType === 'video',
            callId: remoteCall.id,
            callerName: getPrimaryDisplayName(resolvedPeer),
          });
          const selectedRoute = initialRoutes.find((r) => r.selected) ?? initialRoutes[0] ?? null;
          await controller.createPeerConnection(
            createCallPeerConnectionOptions({
              callId: remoteCall.id,
              selfUserId,
              peerUserId: resolvedPeer.id,
              set,
            }),
          );
          setCallKeepAwake(true);
          set({
            activeCall: {
              callId: remoteCall.id,
              conversationId: remoteCall.conversationId,
              peer: resolvedPeer,
              callType: remoteCall.callType,
              direction,
              status: mappedStatus,
              startedAt: remoteCall.startedAt,
              connectedAt: remoteCall.connectedAt ?? remoteCall.acceptedAt ?? null,
              muted: false,
              peerMuted: false,
              micUnavailableReason:
                (localStream?.getAudioTracks?.() ?? []).length === 0
                  ? 'Microphone track unavailable on this device.'
                  : null,
              cameraEnabled: remoteCall.callType === 'video',
              speakerOn: selectedRoute ? selectedRoute.type === 'speaker' : defaultSpeaker,
              screenSharing: false,
              peerScreenSharing: Boolean(
                remoteCall.screenSharingUserId && remoteCall.screenSharingUserId !== selfUserId,
              ),
              screenStream: null,
              remoteVideoRevision: 0,
              peerReconnecting: false,
              peerReconnectGraceMs: 15_000,
              recoveringConnection: mappedStatus === 'reconnecting',
              audioRoutes: initialRoutes,
              activeAudioRoute: selectedRoute,
              localStream,
              remoteStream: null,
              localFingerprint: null,
              remoteFingerprint: null,
              lowBandwidthMode: false,
              quality: DEFAULT_QUALITY,
            },
          });
          startStatsMonitor(controller, remoteCall.id, set);
          reapplyPreferredAudioRoute(remoteCall.id, selectedRoute, defaultSpeaker);
          if (direction === 'outgoing') {
            void controller.createOffer({ iceRestart: true }).catch(() => undefined);
          } else if (pendingRemoteOffer && sameCallId(pendingRemoteOffer.callId, remoteCall.id)) {
            const buffered = pendingRemoteOffer;
            pendingRemoteOffer = null;
            await get().handleRemoteOffer(buffered);
          }
        } catch {
          cleanupRtc();
        }
      }
    } catch {
      // Non-fatal offline check
    }
  },
}));

registerMobileSessionCleanup(() => {
  stopRingAlert();
  cleanupRtc();
  useCallStore.setState({
    activeCall: null,
    incomingCall: null,
    pendingVideoUpgrade: null,
    callError: null,
    inSystemPip: false,
    videoViewSwapped: false,
  });
});
