/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { PushNotificationPreferences } from '@aevra/shared';
import { api } from './api';

export interface NotificationTapPayload {
  type?: 'message' | 'incoming_call' | 'call_ended' | 'security';
  conversationId?: string;
  messageId?: string;
  callId?: string;
  callerId?: string;
  callerUsername?: string;
  callType?: 'audio' | 'video';
}

let activeConversationIdForSuppression: string | null = null;
let handlerConfigured = false;

export function setActiveConversationForPushSuppression(conversationId: string | null): void {
  activeConversationIdForSuppression = conversationId;
}

export function configureForegroundNotificationPolicy(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as NotificationTapPayload | undefined;
      const isViewingChat =
        data?.type === 'message' &&
        Boolean(data.conversationId) &&
        data.conversationId === activeConversationIdForSuppression;

      if (isViewingChat) {
        return {
          shouldShowBanner: false,
          shouldShowList: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      }

      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: data?.type !== 'call_ended',
        shouldSetBadge: data?.type === 'message' || data?.type === 'call_ended',
      };
    },
  });
}

export async function setupAndroidNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;

  await Promise.all([
    Notifications.setNotificationChannelAsync('messages', {
      name: 'Encrypted Messages',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 180, 100, 180],
      lightColor: '#2B7FFF',
      sound: 'default',
    }),
    Notifications.setNotificationChannelAsync('incoming_calls', {
      name: 'Incoming Voice & Video Calls',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 450, 250, 450],
      lightColor: '#2B7FFF',
      sound: 'default',
      bypassDnd: true,
    }),
    Notifications.setNotificationChannelAsync('missed_calls', {
      name: 'Missed Calls',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
    }),
    Notifications.setNotificationChannelAsync('security', {
      name: 'Account Security Alerts',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
    }),
  ]);
}

export async function registerDevicePushTokens(): Promise<{
  granted: boolean;
  registeredTypes: string[];
}> {
  configureForegroundNotificationPolicy();
  await setupAndroidNotificationChannels();

  const existingPerm = await Notifications.getPermissionsAsync();
  let finalStatus = existingPerm.status;
  if (finalStatus !== 'granted') {
    const asked = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    finalStatus = asked.status;
  }

  if (finalStatus !== 'granted') {
    return { granted: false, registeredTypes: [] };
  }

  const registeredTypes: string[] = [];
  if (!Device.isDevice) {
    return { granted: true, registeredTypes };
  }

  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  const isSandbox = process.env.EXPO_PUBLIC_APNS_ENV !== 'production';

  try {
    const nativeToken = await Notifications.getDevicePushTokenAsync();
    if (typeof nativeToken?.data === 'string' && nativeToken.data.length >= 10) {
      const tokenType = Platform.OS === 'ios' ? 'apns' : 'fcm';
      await api.post('/push/register', {
        platform,
        tokenType,
        token: nativeToken.data,
        isSandbox,
      });
      registeredTypes.push(tokenType);
    }
  } catch {
    // Native push registration unavailable without FCM/APNs entitlements or simulator
  }

  const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  if (easProjectId) {
    try {
      const expoToken = await Notifications.getExpoPushTokenAsync({ projectId: easProjectId });
      if (expoToken?.data) {
        await api.post('/push/register', {
          platform,
          tokenType: 'expo',
          token: expoToken.data,
          isSandbox,
        });
        registeredTypes.push('expo');
      }
    } catch {
      // Non-fatal
    }
  }

  return { granted: true, registeredTypes };
}

export async function registerVoipPushKitToken(hexToken: string): Promise<void> {
  if (Platform.OS !== 'ios' || !hexToken || hexToken.length < 16) return;
  const isSandbox = process.env.EXPO_PUBLIC_APNS_ENV !== 'production';
  await api
    .post('/push/register', {
      platform: 'ios',
      tokenType: 'apns_voip',
      token: hexToken,
      isSandbox,
    })
    .catch(() => undefined);
}

export async function unregisterPushTokensOnLogout(): Promise<void> {
  await api.delete('/push/unregister').catch(() => undefined);
}

export async function fetchPushPreferences(): Promise<PushNotificationPreferences> {
  const res = await api.get<{ preferences: PushNotificationPreferences }>('/push/preferences');
  return res.preferences;
}

export async function savePushPreferences(
  prefs: Partial<PushNotificationPreferences>,
): Promise<PushNotificationPreferences> {
  const res = await api.patch<{ preferences: PushNotificationPreferences }>('/push/preferences', prefs);
  return res.preferences;
}
