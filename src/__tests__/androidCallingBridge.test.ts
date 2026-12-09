/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Android Calling Bridge & Push Policy Tests.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const capturedHandlers: Array<(notification: any) => Promise<any>> = [];

vi.mock('expo-notifications', () => ({
  AndroidImportance: {
    DEFAULT: 3,
    HIGH: 4,
    MAX: 5,
  },
  setNotificationHandler: vi.fn((cfg: { handleNotification: (n: any) => Promise<any> }) => {
    capturedHandlers.push(cfg.handleNotification);
  }),
  setNotificationChannelAsync: vi.fn(async () => undefined),
  getPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  getDevicePushTokenAsync: vi.fn(async () => null),
  getExpoPushTokenAsync: vi.fn(async () => null),
  dismissNotificationAsync: vi.fn(async () => undefined),
  getPresentedNotificationsAsync: vi.fn(async () => []),
  addNotificationReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  getLastNotificationResponseAsync: vi.fn(async () => null),
}));

describe('Android calling bridge, foreground metadata, and push deduplication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('handles Android native incoming, answer, open_active, hangup, and ended actions', async () => {
    const rn = await import('react-native');
    const prevOs = rn.Platform.OS;
    const prevModules = rn.NativeModules;
    rn.Platform.OS = 'android';
    if (!rn.NativeModules) {
      (rn as any).NativeModules = {};
    }

    const markReady = vi.fn();
    const updateMeta = vi.fn();
    const startAudioSession = vi.fn(async () => ({
      routes: [
        { id: 'android:earpiece', name: 'Phone Earpiece', type: 'Phone', selected: false },
        { id: 'android:speaker', name: 'Speaker', type: 'Speaker', selected: true },
      ],
    }));
    const emitterSpy = vi.fn();
    const listeners: Record<string, (evt: any) => void> = {};

    (rn.NativeModules as any).HeyvoIncomingCall = {
      markCallListenersReady: markReady,
      consumeInitialCallAction: vi.fn(async () => ({
        action: 'open_active',
        callId: 'active',
      })),
      showIncomingCallNotification: vi.fn(),
      cancelIncomingCallNotification: vi.fn(),
    };
    (rn.NativeModules as any).HeyvoAudioRouter = {
      updateCallForegroundMetadata: updateMeta,
      startAudioSession,
    };

    const origEmitter = (rn as any).NativeEventEmitter;
    (rn as any).NativeEventEmitter = class MockNativeEventEmitter {
      addListener(eventName: string, cb: (evt: any) => void) {
        emitterSpy(eventName);
        listeners[eventName] = cb;
        return { remove: vi.fn() };
      }
    };

    try {
      const bridge = await import('../services/nativeCallBridge');
      const onAnswer = vi.fn();
      const onEnd = vi.fn();
      const onShowIncoming = vi.fn();
      const onOpenActive = vi.fn();

      await bridge.setupNativeCallKeep({
        onAnswerCall: onAnswer,
        onEndCall: onEnd,
        onToggleMute: vi.fn(),
        onShowIncomingCallUi: onShowIncoming,
        onOpenActiveCall: onOpenActive,
      });

      expect(markReady).toHaveBeenCalledTimes(1);
      await new Promise((r) => setTimeout(r, 0));
      expect(onOpenActive).toHaveBeenCalledWith('active');

      const actionListener = listeners.HeyvoIncomingCallAction;
      expect(typeof actionListener).toBe('function');

      actionListener({ action: 'incoming', callId: 'aaaa1111-2222-3333-4444-555566667777' });
      expect(onShowIncoming).toHaveBeenCalledWith({
        callUUID: 'aaaa1111-2222-3333-4444-555566667777',
      });

      actionListener({ action: 'hangup', callId: 'active' });
      expect(onEnd).toHaveBeenCalledWith('active');

      actionListener({ action: 'answer', callId: 'aaaa1111-2222-3333-4444-555566667777' });
      expect(onAnswer).toHaveBeenCalledWith('aaaa1111-2222-3333-4444-555566667777');

      await bridge.startNativeCallAudioSession({
        preferSpeaker: true,
        isVideo: true,
        callId: 'aaaa1111-2222-3333-4444-555566667777',
        callerName: 'Riya',
      });
      expect(updateMeta).toHaveBeenCalledWith(
        'aaaa1111-2222-3333-4444-555566667777',
        'Riya',
        true,
      );
      expect(startAudioSession).toHaveBeenCalledWith(true, true);
    } finally {
      (rn as any).NativeEventEmitter = origEmitter;
      rn.Platform.OS = prevOs;
      (rn as any).NativeModules = prevModules;
    }
  });

  it('suppresses duplicate Expo call banners on Android while keeping iOS intact', async () => {
    const rn = await import('react-native');
    const Notifications = await import('expo-notifications');
    const { configureForegroundNotificationPolicy, setupAndroidNotificationChannels } = await import(
      '../services/pushNotifications'
    );

    const prevOs = rn.Platform.OS;
    try {
      rn.Platform.OS = 'android';
      await setupAndroidNotificationChannels();
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
        'heyvo_incoming_calls_v3',
        expect.objectContaining({
          importance: Notifications.AndroidImportance.MAX,
          sound: null,
          bypassDnd: true,
        }),
      );

      configureForegroundNotificationPolicy();
      const handler = capturedHandlers[0];
      expect(typeof handler).toBe('function');

      const androidIncoming = await handler({
        request: { content: { data: { type: 'incoming_call', callId: 'call-1' } } },
      });
      expect(androidIncoming.shouldShowBanner).toBe(false);
      expect(androidIncoming.shouldPlaySound).toBe(false);

      const androidMsg = await handler({
        request: { content: { data: { type: 'message', conversationId: 'conv-other' } } },
      });
      expect(androidMsg.shouldShowBanner).toBe(true);

      rn.Platform.OS = 'ios';
      const iosIncoming = await handler({
        request: { content: { data: { type: 'incoming_call', callId: 'call-1' } } },
      });
      expect(iosIncoming.shouldShowBanner).toBe(true);
    } finally {
      rn.Platform.OS = prevOs;
    }
  });
});
