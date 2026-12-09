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
const activeOutgoingCallUuids = new Set<string>();
const answeredFromCallKitUuids = new Set<string>();
const suppressNextAnswerCallbackUuids = new Set<string>();
const endedFromCallKitUuids = new Set<string>();
const suppressNextEndCallbackUuids = new Set<string>();
const callIdToUuidMap = new Map<string, string>();
const uuidToCallIdMap = new Map<string, string>();
const STRICT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (STRICT_UUID_RE.test(lower)) {
    callIdToUuidMap.set(lower, lower);
    uuidToCallIdMap.set(lower, lower);
    return lower;
  }
  const existing = callIdToUuidMap.get(lower);
  if (existing) return existing;

  // Deterministic valid RFC-4122-shaped UUID for non-UUID IDs so iOS NSUUID(UUIDString:) never returns nil
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (ch + (i << 3)), 0x27d4eb2f) >>> 0;
  }
  const hex1 = h1.toString(16).padStart(8, '0');
  const hex2 = ((h2 >>> 16) & 0xffff).toString(16).padStart(4, '0');
  const hex3 = (0x4000 | (h2 & 0x0fff)).toString(16).padStart(4, '0');
  const hex4 = (0x8000 | ((h3 >>> 16) & 0x3fff)).toString(16).padStart(4, '0');
  const hex5 = `${(h3 & 0xffff).toString(16).padStart(4, '0')}${h4.toString(16).padStart(8, '0')}`;
  const synthetic = `${hex1}-${hex2}-${hex3}-${hex4}-${hex5}`;
  callIdToUuidMap.set(lower, synthetic);
  uuidToCallIdMap.set(synthetic, lower);
  return synthetic;
}

function resolveAppCallId(callUUID: string): string {
  const normalized = String(callUUID || '').trim().toLowerCase();
  if (!normalized) return '';
  return uuidToCallIdMap.get(normalized) ?? normalized;
}

function addTransientGuard(set: Set<string>, uuid: string, ttlMs = 3000): void {
  if (!uuid) return;
  set.add(uuid);
  setTimeout(() => {
    set.delete(uuid);
  }, ttlMs);
}

export interface IosCallDeliveryDiagnostics {
  callKitSupported: boolean;
  callKitConfigured: boolean;
  voipTokenPresent: boolean;
}

export function isNativeCallKitReady(): boolean {
  if (Platform.OS !== 'ios') return false;
  const CallKeep = getCallKeep();
  return Boolean(callKeepConfigured && CallKeep && typeof CallKeep.displayIncomingCall === 'function');
}

export function getIosCallDeliveryDiagnostics(): IosCallDeliveryDiagnostics | null {
  if (Platform.OS !== 'ios') return null;
  const CallKeep = getCallKeep();
  let voipTokenPresent = false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readStoredIosVoipToken } = require('./pushNotifications');
    voipTokenPresent = Boolean(readStoredIosVoipToken?.());
  } catch {
    voipTokenPresent = false;
  }
  return {
    callKitSupported: Boolean(CallKeep && typeof CallKeep.displayIncomingCall === 'function'),
    callKitConfigured: callKeepConfigured,
    voipTokenPresent,
  };
}

export async function setupNativeCallKeep(handlers: {
  onAnswerCall: (callId: string) => void;
  onEndCall: (callId: string) => void;
  onToggleMute: (callId: string, muted: boolean) => void;
  onAudioRouteChange?: (output: string, routeType: AudioOutputRoute['type'], callUUID?: string) => void;
  onShowIncomingCallUi?: (params: { callUUID: string; handle?: string; name?: string }) => void;
  onOpenActiveCall?: (callId: string) => void;
}): Promise<boolean> {
  if (callKeepConfigured) return true
  try {
    if (Platform.OS === 'ios') {
      const CallKeep = getCallKeep();
      if (!CallKeep || typeof CallKeep.setup !== 'function') return false;
      await CallKeep.setup({
        ios: {
          appName: 'HEYVO',
          supportsVideo: true,
          handleType: 'generic',
          maximumCallGroups: '1',
          maximumCallsPerCallGroup: '1',
          includesCallsInRecents: false,
          audioSession: {
            // 0x4 = AVAudioSessionCategoryOptionAllowBluetooth (two-way HFP mic+audio)
            categoryOptions: 0x04,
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
        },
      });

      if (!callKeepListenersBound && typeof CallKeep.addEventListener === 'function') {
        CallKeep.addEventListener('answerCall', ({ callUUID }: { callUUID: string }) => {
          const uuid = String(callUUID || '').trim().toLowerCase();
          if (!uuid) return;
          if (suppressNextAnswerCallbackUuids.has(uuid)) {
            suppressNextAnswerCallbackUuids.delete(uuid);
            return;
          }
          addTransientGuard(answeredFromCallKitUuids, uuid, 15_000);
          handlers.onAnswerCall(resolveAppCallId(uuid));
        });
        CallKeep.addEventListener('endCall', ({ callUUID }: { callUUID: string }) => {
          const uuid = String(callUUID || '').trim().toLowerCase();
          if (!uuid) return;
          activeOutgoingCallUuids.delete(uuid);
          if (suppressNextEndCallbackUuids.has(uuid)) {
            suppressNextEndCallbackUuids.delete(uuid);
            return;
          }
          addTransientGuard(endedFromCallKitUuids, uuid, 5_000);
          handlers.onEndCall(resolveAppCallId(uuid));
        });
        CallKeep.addEventListener(
          'didPerformSetMutedCallAction',
          ({ callUUID, muted }: { callUUID: string; muted: boolean }) => {
            handlers.onToggleMute(resolveAppCallId(callUUID), muted);
          },
        );
        CallKeep.addEventListener(
          'showIncomingCallUi',
          ({ callUUID, handle, name }: { callUUID: string; handle?: string; name?: string }) => {
            handlers.onShowIncomingCallUi?.({
              callUUID: resolveAppCallId(callUUID),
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
            handlers.onAudioRouteChange?.(output, routeType, callUUID ? resolveAppCallId(callUUID) : undefined);
          },
        );
        CallKeep.addEventListener('didActivateAudioSession', () => {
          try {
            getHeyvoAudioRouter()?.setWebRtcAudioActive?.(true);
            getWebRtcNativeModule()?.audioSessionDidActivate?.();
          } catch {
            // Ignore when WebRTCModule synchronous helper is unavailable
          }
          void applyMobileAudioMode(lastAudioSpeakerRoute);
        });
        CallKeep.addEventListener('didDeactivateAudioSession', () => {
          try {
            getHeyvoAudioRouter()?.setWebRtcAudioActive?.(false);
            getWebRtcNativeModule()?.audioSessionDidDeactivate?.();
          } catch {
            // Ignore when WebRTCModule synchronous helper is unavailable
          }
        });
        callKeepListenersBound = true;
      }

      if (typeof CallKeep.setReachable === 'function') {
        try {
          CallKeep.setReachable();
        } catch {
          // Ignore
        }
      }

      // Handle cold-start answer/end actions queued before JS mounted (CallKit)
      if (typeof CallKeep.getInitialEvents === 'function') {
        void Promise.resolve(CallKeep.getInitialEvents())
          .then((events: Array<{ name?: string; data?: { callUUID?: string } }>) => {
            if (!Array.isArray(events)) return;
            for (const evt of events) {
              const rawUuid = evt?.data?.callUUID ? String(evt.data.callUUID).trim().toLowerCase() : '';
              const uuid = resolveAppCallId(rawUuid);
              if (!uuid) continue;
              if (evt.name === 'RNCallKeepPerformAnswerCallAction') {
                addTransientGuard(answeredFromCallKitUuids, rawUuid, 15_000);
                handlers.onAnswerCall(uuid);
              } else if (evt.name === 'RNCallKeepPerformEndCallAction') {
                addTransientGuard(endedFromCallKitUuids, rawUuid, 5_000);
                handlers.onEndCall(uuid);
              } else if (evt.name === 'RNCallKeepDidDisplayIncomingCall') {
                handlers.onShowIncomingCallUi?.({ callUUID: uuid });
              }
            }
          })
          .catch(() => undefined);
      }
    }

    // Android full-screen incoming call notification action listener + cold-start queue
    if (Platform.OS === 'android') {
      const incomingMod = NativeModules?.HeyvoIncomingCall;
      const handleAndroidCallAction = (evt: { action?: string; callId?: string } | null) => {
        const rawAction = evt?.action;
        const rawCallId = evt?.callId ? String(evt.callId).trim().toLowerCase() : '';
        if (!rawAction) return;
        if (rawAction === 'open_active') {
          const activeUuid =
            rawCallId && rawCallId !== 'active' ? normalizeCallUuid(rawCallId) : 'active';
          handlers.onOpenActiveCall?.(activeUuid);
          return;
        }
        if (rawAction === 'hangup' && rawCallId === 'active') {
          handlers.onEndCall('active');
          return;
        }
        const uuid = rawCallId ? normalizeCallUuid(rawCallId) : '';
        if (!uuid) return;
        if (rawAction === 'answer') {
          handlers.onAnswerCall(uuid);
        } else if (rawAction === 'decline' || rawAction === 'hangup' || rawAction === 'ended') {
          handlers.onEndCall(uuid);
        } else if (rawAction === 'open' || rawAction === 'incoming') {
          handlers.onShowIncomingCallUi?.({ callUUID: uuid });
        }
      };

      if (incomingMod) {
        if (!androidIncomingListenersBound) {
          androidIncomingListenersBound = true;
          try {
            const emitter = new NativeEventEmitter(incomingMod);
            emitter.addListener(
              'HeyvoIncomingCallAction',
              (evt: { action?: string; callId?: string }) => {
                handleAndroidCallAction(evt);
              },
            );
          } catch {}
        }
        markAndroidIncomingCallListenersReady();
        if (typeof incomingMod.consumeInitialCallAction === 'function') {
          void Promise.resolve(incomingMod.consumeInitialCallAction())
            .then((evt: { action?: string; callId?: string } | null) => {
              handleAndroidCallAction(evt);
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
      // On iOS CallKit plays the system ringtone natively; only use fallback tone if CallKit isn't active.
      if (!isNativeCallKitReady()) {
        getHeyvoAudioRouter()?.startIncomingRingtone?.();
      }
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
}): boolean {
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(params.callId);
  if (!uuid) return false;
  let displayed = false;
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
      displayed = true;
    }

    if (Platform.OS === 'ios' && CallKeep && typeof CallKeep.displayIncomingCall === 'function') {
      CallKeep.displayIncomingCall(
        uuid,
        params.callerName,
        params.callerName,
        'generic',
        params.callType === 'video',
      );
      displayed = true;
    }
  } catch {
    // Fallback gracefully to in-app overlay
  }
  return displayed;
}

export function reportNativeOutgoingCall(params: {
  callId: string;
  handle: string;
  calleeName: string;
  hasVideo: boolean;
}): void {
  const uuid = normalizeCallUuid(params.callId);
  if (!uuid) return;
  if (Platform.OS !== 'ios') {
    activeNativeAudioCallId = uuid;
    return;
  }
  const CallKeep = getCallKeep();
  if (!CallKeep || typeof CallKeep.startCall !== 'function') return;
  try {
    if (activeNativeAudioCallId && activeNativeAudioCallId !== uuid) {
      endNativeCallUi(activeNativeAudioCallId);
    }
    activeNativeAudioCallId = uuid;
    activeOutgoingCallUuids.add(uuid);
    CallKeep.startCall(uuid, params.handle, params.calleeName, 'generic', params.hasVideo);
    if (typeof CallKeep.reportConnectingOutgoingCallWithUUID === 'function') {
      CallKeep.reportConnectingOutgoingCallWithUUID(uuid);
    }
  } catch {
    // Ignore when native phone account isn't active on simulator
  }
}

export function reportNativeCallConnecting(callId: string): void {
  if (Platform.OS !== 'ios') return;
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(callId);
  if (!CallKeep || !uuid || !activeOutgoingCallUuids.has(uuid)) return;
  try {
    if (typeof CallKeep.reportConnectingOutgoingCallWithUUID === 'function') {
      CallKeep.reportConnectingOutgoingCallWithUUID(uuid);
    }
  } catch {
    // Ignore
  }
}

export function answerNativeIncomingCallUi(callId: string): void {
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
  if (Platform.OS !== 'ios') return;
  // Already answered via CallKit lock-screen / system banner
  if (answeredFromCallKitUuids.has(uuid)) {
    answeredFromCallKitUuids.delete(uuid);
    return;
  }
  const CallKeep = getCallKeep();
  if (!CallKeep || typeof CallKeep.answerIncomingCall !== 'function') return;
  try {
    addTransientGuard(suppressNextAnswerCallbackUuids, uuid);
    CallKeep.answerIncomingCall(uuid);
  } catch {
    // Ignore
  }
}

export function setNativeCallMuted(callId: string, muted: boolean): void {
  if (Platform.OS !== 'ios') return;
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(callId);
  if (!CallKeep || !uuid || typeof CallKeep.setMutedCall !== 'function') return;
  try {
    CallKeep.setMutedCall(uuid, muted);
  } catch {
    // Ignore
  }
}

export function reportNativeCallConnected(callId: string): void {
  const CallKeep = getCallKeep();
  const uuid = normalizeCallUuid(callId);
  if (!uuid) return;
  stopNativeOutgoingRingback();
  stopNativeIncomingRingtone();
  activeNativeAudioCallId = uuid;
  if (Platform.OS === 'android') {
    try {
      NativeModules?.HeyvoIncomingCall?.cancelIncomingCallNotification?.(uuid);
    } catch {}
    void dismissIncomingCallNotifications(uuid);
    return;
  }
  void dismissIncomingCallNotifications(uuid);
  if (!CallKeep) return;
  try {
    if (
      activeOutgoingCallUuids.has(uuid) &&
      typeof CallKeep.reportConnectedOutgoingCallWithUUID === 'function'
    ) {
      CallKeep.reportConnectedOutgoingCallWithUUID(uuid);
    }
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
  activeOutgoingCallUuids.delete(uuid);
  answeredFromCallKitUuids.delete(uuid);
  if (Platform.OS === 'android') {
    try {
      NativeModules?.HeyvoIncomingCall?.cancelIncomingCallNotification?.(uuid);
    } catch {}
    void dismissIncomingCallNotifications(uuid);
    return;
  }
  void dismissIncomingCallNotifications(uuid);
  if (endedFromCallKitUuids.has(uuid)) {
    endedFromCallKitUuids.delete(uuid);
    return;
  }
  if (!CallKeep) return;
  try {
    if (typeof CallKeep.endCall === 'function') {
      addTransientGuard(suppressNextEndCallbackUuids, uuid);
      CallKeep.endCall(uuid);
    }
  } catch {
    // Ignore
  }
}

export function updateAndroidCallForegroundMetadata(params: {
  callId?: string;
  callerName?: string;
  isVideo: boolean;
}): void {
  if (Platform.OS !== 'android') return;
  try {
    getHeyvoAudioRouter()?.updateCallForegroundMetadata?.(
      params.callId ?? null,
      params.callerName ?? null,
      params.isVideo,
    );
  } catch {
    // Ignore when native module unavailable
  }
}

export async function startNativeCallAudioSession(options: {
  preferSpeaker: boolean;
  isVideo: boolean;
  callId?: string;
  callerName?: string;
}): Promise<AudioOutputRoute[]> {
  if (Platform.OS === 'android' && (options.callId || options.callerName)) {
    updateAndroidCallForegroundMetadata({
      callId: options.callId,
      callerName: options.callerName,
      isVideo: options.isVideo,
    });
  }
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
