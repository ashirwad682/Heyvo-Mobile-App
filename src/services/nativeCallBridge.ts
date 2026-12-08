/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { Linking, NativeEventEmitter, NativeModules, Platform } from 'react-native';
import type { CallStateCheckResponse } from '@aevra/shared';
import { api } from './api';
import {
  classifyAudioRouteType,
  normalizeAudioRoutes,
  toNativeAudioRouteType,
  type AudioOutputRoute,
} from './callMediaUtils';
import { dismissIncomingCallNotifications } from './pushNotifications';

let callKeepConfigured = false;
let callKeepListenersBound = false;
let activeNativeAudioCallId: string | null = null;
let lastAudioSpeakerRoute = false;

function getHeyvoAudioRouter(): any {
  try {
    return NativeModules?.HeyvoAudioRouter ?? null;
  } catch {
    return null;
  }
}

function getCallKeep(): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-callkeep');
    return mod?.default ?? mod;
  } catch {
    return null;
  }
}

function getExpoAudio(): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-audio');
  } catch {
    return null;
  }
}

function getWebRtcNativeModule(): any {
  try {
    return NativeModules?.WebRTCModule ?? null;
  } catch {
    return null;
  }
}

export async function applyMobileAudioMode(speakerOn: boolean): Promise<void> {
  lastAudioSpeakerRoute = speakerOn;
  // Prefer native HeyvoAudioRouter so expo-audio never overrides AVAudioSession.mode (.voiceChat)
  // or Android AudioManager communication routing needed for two-way WebRTC audio.
  const router = getHeyvoAudioRouter();
  if (router && typeof router.selectAudioRoute === 'function') {
    try {
      await router.selectAudioRoute(speakerOn ? 'Speaker' : 'Phone', null);
      return;
    } catch {
      // Fall through to expo-audio only if native router fails
    }
  }
  const expoAudio = getExpoAudio();
  if (!expoAudio) return;
  try {
    const fn = expoAudio.setAudioModeAsync ?? expoAudio.AudioModule?.setAudioModeAsync;
    if (typeof fn === 'function') {
      await fn({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: !speakerOn,
        interruptionMode: 'doNotMix',
      });
    }
  } catch {
    // Best-effort OS audio session configuration
  }
}

export async function resetMobileAudioMode(): Promise<void> {
  lastAudioSpeakerRoute = false;
  const expoAudio = getExpoAudio();
  if (!expoAudio) return;
  try {
    const fn = expoAudio.setAudioModeAsync ?? expoAudio.AudioModule?.setAudioModeAsync;
    if (typeof fn === 'function') {
      await fn({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
        interruptionMode: 'mixWithOthers',
      });
    }
  } catch {
    // Best-effort OS audio session release
  }
}

export type CallSessionVerification =
  | { status: 'active'; data: CallStateCheckResponse }
  | { status: 'inactive' }
  | { status: 'error' };

export async function checkCallSessionState(callId: string): Promise<CallSessionVerification> {
  try {
    const res = await api.get<CallStateCheckResponse>(`/calls/${callId}`);
    if (!res.isActive) return { status: 'inactive' };
    return { status: 'active', data: res };
  } catch (err: any) {
    if (err?.status === 404 || err?.status === 410) {
      return { status: 'inactive' };
    }
    return { status: 'error' };
  }
}

export async function verifyIncomingCallIsActive(callId: string): Promise<CallStateCheckResponse | null> {
  const result = await checkCallSessionState(callId);
  return result.status === 'active' ? result.data : null;
}

function normalizeCallUuid(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export async function setupNativeCallKeep(handlers: {
  onAnswerCall: (callId: string) => void;
  onEndCall: (callId: string) => void;
  onToggleMute: (callId: string, muted: boolean) => void;
  onAudioRouteChange?: (output: string, routeType: AudioOutputRoute['type'], callUUID?: string) => void;
  onShowIncomingCallUi?: (params: { callUUID: string; handle?: string; name?: string }) => void;
}): Promise<boolean> {
  if (callKeepConfigured) return true;
  const CallKeep = getCallKeep();
  if (!CallKeep || typeof CallKeep.setup !== 'function') return false;

  try {
    await CallKeep.setup({
      ios: {
        appName: 'HEYVO',
        supportsVideo: true,
        maximumCallGroups: '1',
        maximumCallsPerCallGroup: '1',
        includesCallsInRecents: false,
        audioSession: {
          categoryOptions: 0x24,
          mode: 'AVAudioSessionModeVoiceChat',
        },
      },
      android: {
        alertTitle: 'Phone Account Permission Required',
        alertDescription:
          'HEYVO needs calling account permission to show native lock-screen incoming calls and handle Bluetooth audio.',
        cancelButton: 'Cancel',
        okButton: 'Allow',
        additionalPermissions: [],
        selfManaged: true,
        foregroundService: {
          channelId: 'com.heyvo.app.active_call',
          channelName: 'HEYVO Active Call',
          notificationTitle: 'HEYVO call in progress',
          notificationIcon: 'notification_icon',
        },
      },
    });

    if (!callKeepListenersBound && typeof CallKeep.addEventListener === 'function') {
      CallKeep.addEventListener('answerCall', ({ callUUID }: { callUUID: string }) => {
        handlers.onAnswerCall(normalizeCallUuid(callUUID));
      });
      CallKeep.addEventListener('endCall', ({ callUUID }: { callUUID: string }) => {
        handlers.onEndCall(normalizeCallUuid(callUUID));
      });
      CallKeep.addEventListener(
        'didPerformSetMutedCallAction',
        ({ callUUID, muted }: { callUUID: string; muted: boolean }) => {
          handlers.onToggleMute(normalizeCallUuid(callUUID), muted);
        },
      );
      CallKeep.addEventListener(
        'showIncomingCallUi',
        ({ callUUID, handle, name }: { callUUID: string; handle?: string; name?: string }) => {
          handlers.onShowIncomingCallUi?.({
            callUUID: normalizeCallUuid(callUUID),
            handle,
            name,
          });
        },
      );
      CallKeep.addEventListener(
        'didChangeAudioRoute',
        ({ output, callUUID }: { output: string; callUUID?: string }) => {
          const routeType = classifyAudioRouteType(undefined, output);
          lastAudioSpeakerRoute = routeType === 'speaker';
          handlers.onAudioRouteChange?.(output, routeType, callUUID ? normalizeCallUuid(callUUID) : undefined);
        },
      );
      CallKeep.addEventListener('didActivateAudioSession', () => {
        if (Platform.OS === 'ios') {
          try {
            getWebRtcNativeModule()?.audioSessionDidActivate?.();
          } catch {
            // Ignore when WebRTCModule synchronous helper is unavailable
          }
        }
        void applyMobileAudioMode(lastAudioSpeakerRoute);
      });
      CallKeep.addEventListener('didDeactivateAudioSession', () => {
        if (Platform.OS === 'ios') {
          try {
            getWebRtcNativeModule()?.audioSessionDidDeactivate?.();
          } catch {
            // Ignore when WebRTCModule synchronous helper is unavailable
          }
        }
      });
      callKeepListenersBound = true;
    }

    if (Platform.OS === 'android' && typeof CallKeep.setAvailable === 'function') {
      CallKeep.setAvailable(true);
    }

    // Handle cold-start answer/end actions queued before JS mounted (CallKit / Telecom)
    if (typeof CallKeep.getInitialEvents === 'function') {
      void Promise.resolve(CallKeep.getInitialEvents())
        .then((events: Array<{ name?: string; data?: { callUUID?: string } }>) => {
          if (!Array.isArray(events)) return;
          for (const evt of events) {
            const uuid = evt?.data?.callUUID ? normalizeCallUuid(evt.data.callUUID) : '';
            if (!uuid) continue;
            if (evt.name === 'RNCallKeepPerformAnswerCallAction') {
              handlers.onAnswerCall(uuid);
            } else if (evt.name === 'RNCallKeepPerformEndCallAction') {
              handlers.onEndCall(uuid);
            } else if (evt.name === 'RNCallKeepDidDisplayIncomingCall') {
              handlers.onShowIncomingCallUi?.({ callUUID: uuid });
            }
          }
        })
        .catch(() => undefined);
    }

    // Android full-screen incoming call notification action listener + cold-start queue
    if (Platform.OS === 'android') {
      const incomingMod = NativeModules?.HeyvoIncomingCall;
      if (incomingMod) {
        if (!androidIncomingListenersBound) {
          androidIncomingListenersBound = true;
          try {
            const emitter = new NativeEventEmitter(incomingMod);
            emitter.addListener(
              'HeyvoIncomingCallAction',
              (evt: { action?: string; callId?: string }) => {
                const uuid = evt?.callId ? normalizeCallUuid(evt.callId) : '';
                if (!uuid) return;
                if (evt.action === 'answer') {
                  handlers.onAnswerCall(uuid);
                } else if (evt.action === 'decline') {
                  handlers.onEndCall(uuid);
                } else if (evt.action === 'open') {
                  handlers.onShowIncomingCallUi?.({ callUUID: uuid });
                }
              },
            );
          } catch {}
        }
        markAndroidIncomingCallListenersReady();
        if (typeof incomingMod.consumeInitialCallAction === 'function') {
          void Promise.resolve(incomingMod.consumeInitialCallAction())
            .then((evt: { action?: string; callId?: string } | null) => {
              const uuid = evt?.callId ? normalizeCallUuid(evt.callId) : '';
              if (!uuid) return;
              if (evt?.action === 'answer') {
                handlers.onAnswerCall(uuid);
              } else if (evt?.action === 'decline') {
                handlers.onEndCall(uuid);
              } else if (evt?.action === 'open') {
                handlers.onShowIncomingCallUi?.({ callUUID: uuid });
              }
            })
            .catch(() => undefined);
        }
      }
    }

    callKeepConfigured = true;
    return true;
  } catch {
    return false;
  }
}

let androidIncomingListenersBound = false;

export function markAndroidIncomingCallListenersReady(): void {
  if (Platform.OS !== 'android') return;
  try {
    NativeModules?.HeyvoIncomingCall?.markCallListenersReady?.();
  } catch {
    // Ignore when native module unavailable
  }
}

export function startNativeOutgoingRingback(): void {
  try {
    getHeyvoAudioRouter()?.startRingbackTone?.();
  } catch {
    // Ignore when native router unavailable
  }
}

export function stopNativeOutgoingRingback(): void {
  try {
    getHeyvoAudioRouter()?.stopRingbackTone?.();
  } catch {
    // Ignore when native router unavailable
  }
}

export function startNativeIncomingRingtone(callId?: string): void {
  try {
    if (Platform.OS === 'android') {
      NativeModules?.HeyvoIncomingCall?.startIncomingRingtone?.(callId ?? null);
      return;
    }
    if (Platform.OS === 'ios') {
      // On iOS CallKit plays the system ringtone natively; only use fallback if AudioRouter exists and CallKit isn't active
      getHeyvoAudioRouter()?.startIncomingRingtone?.();
    }
  } catch {
    // Ignore when native module unavailable
  }
}

export function stopNativeIncomingRingtone(): void {
  try {
    if (Platform.OS === 'android') {
      NativeModules?.HeyvoIncomingCall?.stopIncomingRingtone?.();
    }
    getHeyvoAudioRouter()?.stopIncomingRingtone?.();
  } catch {
    // Ignore when native module unavailable
  }
}

export interface CallNotificationDiagnostics {
  notificationsEnabled: boolean;
  fullScreenIntentAllowed: boolean;
  androidApiLevel: number;
}

export async function getCallNotificationDiagnostics(): Promise<CallNotificationDiagnostics | null> {
  if (Platform.OS !== 'android') return null;
  try {
    const fn = NativeModules?.HeyvoIncomingCall?.getCallNotificationPermissionStatus;
    if (typeof fn !== 'function') return null;
    const result = await fn();
    if (!result || typeof result !== 'object') return null;
    return {
      notificationsEnabled: Boolean(result.notificationsEnabled),
      fullScreenIntentAllowed: Boolean(result.fullScreenIntentAllowed),
      androidApiLevel: Number(result.androidApiLevel ?? 0),
    };
  } catch {
    return null;
  }
}

export function openCallNotificationSettings(): void {
  try {
    if (Platform.OS === 'android') {
      NativeModules?.HeyvoIncomingCall?.openFullScreenIntentSettings?.();
      return;
    }
    if (Platform.OS === 'ios') {
      void Linking?.openSettings?.().catch(() => undefined);
    }
  } catch {
    // Ignore
  }
}

export function displayNativeIncomingCall(params: {
  callId: string;
  callerName: string;
  callType: 'audio' | 'video';
}): void {
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(params.callId);
  if (!uuid) return;
  try {
    // Enforce single authoritative active audio/UI call ID
    if (activeNativeAudioCallId && activeNativeAudioCallId !== uuid) {
      endNativeCallUi(activeNativeAudioCallId);
    }
    activeNativeAudioCallId = uuid;

    if (Platform.OS === 'android') {
      NativeModules?.HeyvoIncomingCall?.showIncomingCallNotification?.(
        uuid,
        params.callerName,
        params.callType,
      );
    }

    if (CallKeep && typeof CallKeep.displayIncomingCall === 'function') {
      CallKeep.displayIncomingCall(
        uuid,
        params.callerName,
        params.callerName,
        'generic',
        params.callType === 'video',
      );
    }
  } catch {
    // Fallback gracefully to in-app overlay
  }
}

export function reportNativeOutgoingCall(params: {
  callId: string;
  handle: string;
  calleeName: string;
  hasVideo: boolean;
}): void {
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(params.callId);
  if (!CallKeep || typeof CallKeep.startCall !== 'function' || !uuid) return;
  try {
    if (activeNativeAudioCallId && activeNativeAudioCallId !== uuid) {
      endNativeCallUi(activeNativeAudioCallId);
    }
    activeNativeAudioCallId = uuid;
    CallKeep.startCall(uuid, params.handle, params.calleeName, 'generic', params.hasVideo);
  } catch {
    // Ignore when native phone account isn't active on simulator
  }
}

export function reportNativeCallConnected(callId: string): void {
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(callId);
  if (!uuid) return;
  stopNativeOutgoingRingback();
  stopNativeIncomingRingtone();
  if (Platform.OS === 'android') {
    try {
      NativeModules?.HeyvoIncomingCall?.cancelIncomingCallNotification?.(uuid);
    } catch {}
  }
  void dismissIncomingCallNotifications(uuid);
  if (!CallKeep || typeof CallKeep.setCurrentCallActive !== 'function') return;
  try {
    activeNativeAudioCallId = uuid;
    CallKeep.setCurrentCallActive(uuid);
  } catch {
    // Ignore
  }
}

export function endNativeCallUi(callId: string): void {
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(callId);
  stopNativeOutgoingRingback();
  stopNativeIncomingRingtone();
  if (activeNativeAudioCallId === uuid) {
    activeNativeAudioCallId = null;
  }
  if (!uuid) return;
  if (Platform.OS === 'android') {
    try {
      NativeModules?.HeyvoIncomingCall?.cancelIncomingCallNotification?.(uuid);
    } catch {}
  }
  void dismissIncomingCallNotifications(uuid);
  if (!CallKeep) return;
  try {
    if (typeof CallKeep.endCall === 'function') {
      CallKeep.endCall(uuid);
    }
  } catch {
    // Ignore
  }
}

export async function startNativeCallAudioSession(options: {
  preferSpeaker: boolean;
  isVideo: boolean;
}): Promise<AudioOutputRoute[]> {
  const router = getHeyvoAudioRouter();
  if (router && typeof router.startAudioSession === 'function') {
    try {
      const payload = await router.startAudioSession(options.preferSpeaker, options.isVideo);
      if (Array.isArray(payload?.routes)) {
        const routes = normalizeAudioRoutes(payload.routes, options.preferSpeaker);
        const selected = routes.find((r) => r.selected);
        lastAudioSpeakerRoute = selected ? selected.type === 'speaker' : options.preferSpeaker;
        return routes;
      }
    } catch {
      // Fall through to expo-audio fallback
    }
  }
  await applyMobileAudioMode(options.preferSpeaker);
  return getAvailableAudioRoutes(options.preferSpeaker);
}

export async function stopNativeCallAudioSession(): Promise<void> {
  const router = getHeyvoAudioRouter();
  if (router && typeof router.stopAudioSession === 'function') {
    try {
      await router.stopAudioSession();
    } catch {
      // Best-effort native audio release
    }
  }
  await resetMobileAudioMode();
}

export function subscribeNativeAudioRoutes(
  callback: (payload: {
    activeType: AudioOutputRoute['type'];
    activeName: string;
    routes: AudioOutputRoute[];
  }) => void,
): () => void {
  const router = getHeyvoAudioRouter();
  if (!router) return () => {};
  try {
    const emitter = new NativeEventEmitter(router);
    const sub = emitter.addListener('HeyvoAudioRoutesChanged', (raw: any) => {
      const activeType = classifyAudioRouteType(raw?.activeType, raw?.activeName);
      const routes = Array.isArray(raw?.routes)
        ? normalizeAudioRoutes(raw.routes, activeType === 'speaker')
        : [];
      const selected = routes.find((r) => r.selected);
      const resolvedType = selected?.type ?? activeType;
      const resolvedName = raw?.activeName ?? selected?.name ?? 'Phone Earpiece';
      lastAudioSpeakerRoute = resolvedType === 'speaker';
      callback({
        activeType: resolvedType,
        activeName: resolvedName,
        routes,
      });
    });
    return () => {
      try {
        sub.remove();
      } catch {}
    };
  } catch {
    return () => {};
  }
}

export async function getAvailableAudioRoutes(speakerFallback = false): Promise<AudioOutputRoute[]> {
  const router = getHeyvoAudioRouter();
  if (router && typeof router.getAudioRoutes === 'function') {
    try {
      const payload = await router.getAudioRoutes();
      if (Array.isArray(payload?.routes)) {
        return normalizeAudioRoutes(payload.routes, speakerFallback);
      }
    } catch {
      // Fall through to CallKeep / software descriptors
    }
  }

  const CallKeep = getCallKeep();
  if (CallKeep && typeof CallKeep.getAudioRoutes === 'function') {
    try {
      const raw = await CallKeep.getAudioRoutes();
      if (Array.isArray(raw)) {
        return normalizeAudioRoutes(raw, speakerFallback);
      }
    } catch {
      // Fallback to software route descriptors
    }
  }
  return normalizeAudioRoutes([], speakerFallback);
}

export async function setNativeCallAudioRoute(
  callId: string,
  route: AudioOutputRoute | string,
): Promise<boolean> {
  const targetName = typeof route === 'string' ? route : route.name;
  const targetId = typeof route === 'string' ? undefined : route.id;
  const targetType =
    typeof route === 'string' ? classifyAudioRouteType(undefined, route) : route.type;
  const speakerOn = targetType === 'speaker';
  lastAudioSpeakerRoute = speakerOn;

  const router = getHeyvoAudioRouter();
  if (router && typeof router.selectAudioRoute === 'function') {
    try {
      const nativeType = toNativeAudioRouteType(targetType);
      const res = await router.selectAudioRoute(nativeType, targetId ?? null);
      if (res?.selected !== false) {
        return true;
      }
    } catch {
      // Fall through to legacy CallKeep/expo-audio fallback
    }
  }

  if (targetType === 'speaker' || targetType === 'earpiece') {
    await applyMobileAudioMode(speakerOn);
  }

  const CallKeep = getCallKeep();
  if (!CallKeep) return true;
  try {
    if (typeof CallKeep.setAudioRoute === 'function' && targetName) {
      const callKeepName =
        targetType === 'speaker'
          ? 'Speaker'
          : targetType === 'bluetooth'
            ? 'Bluetooth'
            : targetName;
      await CallKeep.setAudioRoute(callId, callKeepName);
      return true;
    }
  } catch {
    // Fall back to toggleAudioRouteSpeaker if explicit route fails
  }

  try {
    if (typeof CallKeep.toggleAudioRouteSpeaker === 'function') {
      CallKeep.toggleAudioRouteSpeaker(callId, speakerOn);
      return true;
    }
  } catch {
    // Ignore
  }
  return false;
}

export function setNativeCallAudioRouteSpeaker(callId: string, speakerOn: boolean): void {
  lastAudioSpeakerRoute = speakerOn;
  const router = getHeyvoAudioRouter();
  if (router && typeof router.selectAudioRoute === 'function') {
    void router.selectAudioRoute(speakerOn ? 'Speaker' : 'Phone', null).catch(() => undefined);
    return;
  }

  void applyMobileAudioMode(speakerOn);
  const CallKeep = getCallKeep();
  if (!CallKeep || typeof CallKeep.toggleAudioRouteSpeaker !== 'function') return;
  try {
    CallKeep.toggleAudioRouteSpeaker(callId, speakerOn);
  } catch {
    // Ignore
  }
}
