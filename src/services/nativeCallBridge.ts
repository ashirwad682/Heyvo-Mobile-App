/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { Platform } from 'react-native';
import type { CallStateCheckResponse } from '@aevra/shared';
import { api } from './api';
import {
  classifyAudioRouteType,
  normalizeAudioRoutes,
  type AudioOutputRoute,
} from './callMediaUtils';

let callKeepConfigured = false;
let callKeepListenersBound = false;
let activeNativeAudioCallId: string | null = null;
let lastAudioSpeakerRoute = false;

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

export async function applyMobileAudioMode(speakerOn: boolean): Promise<void> {
  lastAudioSpeakerRoute = speakerOn;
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

export async function verifyIncomingCallIsActive(callId: string): Promise<CallStateCheckResponse | null> {
  try {
    const res = await api.get<CallStateCheckResponse>(`/calls/${callId}`);
    if (!res.isActive) return null;
    return res;
  } catch {
    return null;
  }
}

export async function setupNativeCallKeep(handlers: {
  onAnswerCall: (callId: string) => void;
  onEndCall: (callId: string) => void;
  onToggleMute: (callId: string, muted: boolean) => void;
  onAudioRouteChange?: (output: string, routeType: AudioOutputRoute['type'], callUUID?: string) => void;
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
        handlers.onAnswerCall(callUUID);
      });
      CallKeep.addEventListener('endCall', ({ callUUID }: { callUUID: string }) => {
        handlers.onEndCall(callUUID);
      });
      CallKeep.addEventListener(
        'didPerformSetMutedCallAction',
        ({ callUUID, muted }: { callUUID: string; muted: boolean }) => {
          handlers.onToggleMute(callUUID, muted);
        },
      );
      CallKeep.addEventListener(
        'didChangeAudioRoute',
        ({ output, callUUID }: { output: string; callUUID?: string }) => {
          const routeType = classifyAudioRouteType(undefined, output);
          lastAudioSpeakerRoute = routeType === 'speaker';
          handlers.onAudioRouteChange?.(output, routeType, callUUID);
        },
      );
      CallKeep.addEventListener('didActivateAudioSession', () => {
        void applyMobileAudioMode(lastAudioSpeakerRoute);
      });
      CallKeep.addEventListener('didDeactivateAudioSession', () => {
        // Audio session released cleanly by CallKit/TelecomManager
      });
      callKeepListenersBound = true;
    }

    if (Platform.OS === 'android' && typeof CallKeep.setAvailable === 'function') {
      CallKeep.setAvailable(true);
    }

    callKeepConfigured = true;
    return true;
  } catch {
    return false;
  }
}

export function displayNativeIncomingCall(params: {
  callId: string;
  callerName: string;
  callType: 'audio' | 'video';
}): void {
  const CallKeep = getCallKeep();
  if (!CallKeep || typeof CallKeep.displayIncomingCall !== 'function') return;
  try {
    // Enforce single authoritative active audio/UI call ID
    if (activeNativeAudioCallId && activeNativeAudioCallId !== params.callId) {
      endNativeCallUi(activeNativeAudioCallId);
    }
    activeNativeAudioCallId = params.callId;
    CallKeep.displayIncomingCall(
      params.callId,
      params.callerName,
      params.callerName,
      'generic',
      params.callType === 'video',
    );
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
  if (!CallKeep || typeof CallKeep.startCall !== 'function') return;
  try {
    if (activeNativeAudioCallId && activeNativeAudioCallId !== params.callId) {
      endNativeCallUi(activeNativeAudioCallId);
    }
    activeNativeAudioCallId = params.callId;
    CallKeep.startCall(params.callId, params.handle, params.calleeName, 'generic', params.hasVideo);
  } catch {
    // Ignore when native phone account isn't active on simulator
  }
}

export function reportNativeCallConnected(callId: string): void {
  const CallKeep = getCallKeep();
  if (!CallKeep || typeof CallKeep.setCurrentCallActive !== 'function') return;
  try {
    activeNativeAudioCallId = callId;
    CallKeep.setCurrentCallActive(callId);
  } catch {
    // Ignore
  }
}

export function endNativeCallUi(callId: string): void {
  const CallKeep = getCallKeep();
  if (activeNativeAudioCallId === callId) {
    activeNativeAudioCallId = null;
  }
  if (!CallKeep) return;
  try {
    if (typeof CallKeep.endCall === 'function') {
      CallKeep.endCall(callId);
    }
  } catch {
    // Ignore
  }
}

export async function getAvailableAudioRoutes(speakerFallback = false): Promise<AudioOutputRoute[]> {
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
  const targetType =
    typeof route === 'string' ? classifyAudioRouteType(undefined, route) : route.type;
  const speakerOn = targetType === 'speaker';

  await applyMobileAudioMode(speakerOn);

  const CallKeep = getCallKeep();
  if (!CallKeep) return true;
  try {
    if (typeof CallKeep.setAudioRoute === 'function' && targetName) {
      await CallKeep.setAudioRoute(callId, targetName);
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
  void applyMobileAudioMode(speakerOn);
  const CallKeep = getCallKeep();
  if (!CallKeep || typeof CallKeep.toggleAudioRouteSpeaker !== 'function') return;
  try {
    CallKeep.toggleAudioRouteSpeaker(callId, speakerOn);
  } catch {
    // Ignore
  }
}
