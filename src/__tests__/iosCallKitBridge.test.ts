/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO iOS CallKit Bridge Unit Tests.
 */
import Module from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const startIncomingRingtoneMock = vi.fn();
const stopIncomingRingtoneMock = vi.fn();

const mockCallKeep = {
  setup: vi.fn(async () => undefined),
  addEventListener: vi.fn(),
  setReachable: vi.fn(),
  getInitialEvents: vi.fn(async () => []),
  displayIncomingCall: vi.fn(),
  startCall: vi.fn(),
  reportConnectingOutgoingCallWithUUID: vi.fn(),
  reportConnectedOutgoingCallWithUUID: vi.fn(),
  answerIncomingCall: vi.fn(),
  setMutedCall: vi.fn(),
  endCall: vi.fn(),
};

const eventListeners = new Map<string, (payload: any) => void>();
mockCallKeep.addEventListener.mockImplementation((event: string, cb: (payload: any) => void) => {
  eventListeners.set(event, cb);
});

const originalModuleLoad = (Module as unknown as { _load: (...args: any[]) => any })._load;
(Module as unknown as { _load: (...args: any[]) => any })._load = function patchedLoad(
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === 'react-native-callkeep') {
    return { default: mockCallKeep };
  }
  return originalModuleLoad.apply(Module, [request, parent, isMain]);
};

vi.mock('react-native-callkeep', () => ({ default: mockCallKeep }));

describe('iOS CallKit bridge (nativeCallBridge)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eventListeners.clear();
  });

  it('configures generic handleType, calls setReachable, suppresses duplicate ringtone, and maps non-UUID IDs', async () => {
    const reactNative = await import('react-native');
    const prevOs = reactNative.Platform.OS;
    const prevNativeModules = reactNative.NativeModules;
    const prevRouter = reactNative.NativeModules?.HeyvoAudioRouter;
    reactNative.Platform.OS = 'ios';
    if (!reactNative.NativeModules) {
      (reactNative as any).NativeModules = {};
    }
    (reactNative.NativeModules as any).HeyvoAudioRouter = {
      startIncomingRingtone: startIncomingRingtoneMock,
      stopIncomingRingtone: stopIncomingRingtoneMock,
    };

    try {
      const bridge = await import('../services/nativeCallBridge');
      const onAnswer = vi.fn();
      const onEnd = vi.fn();
      const onToggleMute = vi.fn();

      const ok = await bridge.setupNativeCallKeep({
        onAnswerCall: onAnswer,
        onEndCall: onEnd,
        onToggleMute,
      });

      expect(ok).toBe(true);
      expect(mockCallKeep.setup).toHaveBeenCalledWith(
        expect.objectContaining({
          ios: expect.objectContaining({
            appName: 'HEYVO',
            supportsVideo: true,
            handleType: 'generic',
            includesCallsInRecents: false,
            audioSession: {
              categoryOptions: 0x04,
              mode: 'AVAudioSessionModeVoiceChat',
            },
          }),
        }),
      );
      expect(mockCallKeep.setReachable).toHaveBeenCalledTimes(1);
      expect(bridge.isNativeCallKitReady()).toBe(true);
      expect(bridge.getIosCallDeliveryDiagnostics()).toEqual({
        callKitSupported: true,
        callKitConfigured: true,
        voipTokenPresent: false,
      });

      // Fallback ringtone must NOT play when CallKit itself handles native iOS ringing
      bridge.startNativeIncomingRingtone('call-1');
      expect(startIncomingRingtoneMock).not.toHaveBeenCalled();

      // Outgoing call with non-UUID ID converts to valid RFC-4122 UUID & transitions connecting -> connected
      const rawOutgoingId = 'custom-outgoing-987';
      bridge.reportNativeOutgoingCall({
        callId: rawOutgoingId,
        handle: '@riya',
        calleeName: 'Riya',
        hasVideo: true,
      });
      const outgoingUuid = mockCallKeep.startCall.mock.calls[0]?.[0] as string;
      expect(outgoingUuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(mockCallKeep.reportConnectingOutgoingCallWithUUID).toHaveBeenCalledWith(outgoingUuid);

      bridge.reportNativeCallConnected(rawOutgoingId);
      expect(mockCallKeep.reportConnectedOutgoingCallWithUUID).toHaveBeenCalledWith(outgoingUuid);

      // Muting syncs back via CallKit
      bridge.setNativeCallMuted(rawOutgoingId, true);
      expect(mockCallKeep.setMutedCall).toHaveBeenCalledWith(outgoingUuid, true);

      // CallKit answer event resolves synthetic UUID back to original app callId, and subsequent in-app answer CallKit call is a no-op
      const rawIncomingId = 'custom-incoming-456';
      bridge.displayNativeIncomingCall({
        callId: rawIncomingId,
        callerName: 'Ashir',
        callType: 'audio',
      });
      const incomingUuid = mockCallKeep.displayIncomingCall.mock.calls[0]?.[0] as string;
      eventListeners.get('answerCall')?.({ callUUID: incomingUuid });
      expect(onAnswer).toHaveBeenCalledWith(rawIncomingId);

      bridge.answerNativeIncomingCallUi(rawIncomingId);
      expect(mockCallKeep.answerIncomingCall).not.toHaveBeenCalled();

      // When answered from in-app UI instead, CallKit is informed and echoed delegate event is suppressed
      const rawInAppId = 'custom-inapp-789';
      bridge.displayNativeIncomingCall({
        callId: rawInAppId,
        callerName: 'Shree',
        callType: 'video',
      });
      const inAppUuid = mockCallKeep.displayIncomingCall.mock.calls[1]?.[0] as string;
      bridge.answerNativeIncomingCallUi(rawInAppId);
      expect(mockCallKeep.answerIncomingCall).toHaveBeenCalledWith(inAppUuid);
      eventListeners.get('answerCall')?.({ callUUID: inAppUuid });
      expect(onAnswer).toHaveBeenCalledTimes(1);

      // Ending in-app notifies CallKit and suppresses echoed endCall delegate event
      bridge.endNativeCallUi(rawInAppId);
      expect(mockCallKeep.endCall).toHaveBeenCalledWith(inAppUuid);
      eventListeners.get('endCall')?.({ callUUID: inAppUuid });
      expect(onEnd).not.toHaveBeenCalled();
    } finally {
      reactNative.Platform.OS = prevOs;
      if (prevNativeModules) {
        (prevNativeModules as any).HeyvoAudioRouter = prevRouter;
      } else {
        (reactNative as any).NativeModules = prevNativeModules;
      }
    }
  });
});
