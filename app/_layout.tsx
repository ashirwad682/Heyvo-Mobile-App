/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import 'react-native-get-random-values';
import React, { useEffect, useState } from 'react';
import { Appearance, AppState, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  SafeAreaInsetsContext,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { ActiveCallBanner } from '../src/components/ActiveCallBanner';
import { AppLockOverlay } from '../src/components/AppLockOverlay';
import { AppUpdateModal } from '../src/components/AppUpdateModal';
import { FirstTimeSecuritySetupModal } from '../src/components/FirstTimeSecuritySetupModal';
import { IncomingCallOverlay } from '../src/components/IncomingCallOverlay';
import { PrivacyCurtainOverlay } from '../src/components/PrivacyCurtainOverlay';
import { PERIODIC_ACTIVE_CHECK_MS } from '../src/services/appUpdateService';
import { subscribeAndroidPipChanged, syncAndroidAutoEnterPip } from '../src/services/androidPipService';
import { bindRealtimeEvents } from '../src/services/realtimeSync';
import { useAppLockStore } from '../src/store/useAppLockStore';
import { useAppUpdateStore } from '../src/store/useAppUpdateStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { useCallStore } from '../src/store/useCallStore';
import { useNetworkStore } from '../src/store/useNetworkStore';
import { useThermalStore } from '../src/store/useThermalStore';
import { useThemeStore } from '../src/store/useThemeStore';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const setSystemScheme = useThemeStore((s) => s.setSystemScheme);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const bootstrapSession = useAuthStore((s) => s.bootstrapSession);
  const checkUpdates = useAppUpdateStore((s) => s.checkUpdates);
  const initializeLockState = useAppLockStore((s) => s.initializeLockState);
  const handleAppStateChange = useAppLockStore((s) => s.handleAppStateChange);
  const isAppLocked = useAppLockStore((s) => s.isLocked);
  const activeCall = useCallStore((s) => s.activeCall);
  const setInSystemPip = useCallStore((s) => s.setInSystemPip);

  useEffect(() => {
    void bootstrapSession();
    void initializeLockState();
    void useThermalStore.getState().loadPersistedSettings();
    const unsubNetwork = useNetworkStore.getState().initNetworkMonitor();
    return () => unsubNetwork();
  }, [bootstrapSession, initializeLockState]);

  // App lock lifecycle listener and automatic background/foreground lock management
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      void handleAppStateChange(nextState);
    });
    return () => sub.remove();
  }, [handleAppStateChange]);

  // Automatic GitHub/Backend update detection on launch, foreground resume, and 6h active interval
  useEffect(() => {
    void checkUpdates();
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkUpdates();
      }
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void checkUpdates();
      }
    }, PERIODIC_ACTIVE_CHECK_MS);
    return () => {
      appStateSub.remove();
      clearInterval(timer);
    };
  }, [checkUpdates]);

  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme === 'dark' ? 'dark' : 'light');
    });
    return () => sub.remove();
  }, [setSystemScheme]);

  useEffect(() => {
    if (isHydrated) {
      void SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [isHydrated]);

  useEffect(() => {
    const unsubPip = subscribeAndroidPipChanged((inPip) => {
      setInSystemPip(inPip);
    });
    return () => unsubPip();
  }, [setInSystemPip]);

  useEffect(() => {
    const isOngoingVideo =
      Boolean(activeCall) &&
      !isAppLocked &&
      ['connecting', 'connected', 'reconnecting'].includes(activeCall?.status ?? '') &&
      (activeCall?.callType === 'video' ||
        Boolean(activeCall?.screenSharing) ||
        Boolean(activeCall?.peerScreenSharing));
    void syncAndroidAutoEnterPip(isOngoingVideo, 9, 16);
  }, [
    activeCall?.callId,
    activeCall?.status,
    activeCall?.callType,
    activeCall?.screenSharing,
    activeCall?.peerScreenSharing,
    isAppLocked,
  ]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const unbind = bindRealtimeEvents((href) => {
      router.push(href as never);
    });
    return () => unbind();
  }, [isAuthenticated, router]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.bgPrimary }}>
      <SafeAreaProvider>
        <StatusBar style={palette.statusBarStyle} />
        <RootShellContainer />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function RootShellContainer() {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const [compactBannerReserved, setCompactBannerReserved] = useState(false);

  return (
    <View style={{ flex: 1 }}>
      <ActiveCallBanner onCompactLayoutChange={setCompactBannerReserved} />
      <SafeAreaInsetsContext.Provider
        value={{
          ...insets,
          top: compactBannerReserved ? 4 : insets.top,
        }}
      >
        <View style={{ flex: 1 }}>
          <Stack
            screenOptions={{
              headerShown: false,
              gestureEnabled: true,
              contentStyle: { backgroundColor: palette.bgPrimary },
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="chat/[conversationId]" />
            <Stack.Screen name="call/[type]/[callId]" options={{ presentation: 'fullScreenModal' }} />
            <Stack.Screen name="calls/[callLogId]" />
            <Stack.Screen name="account" />
            <Stack.Screen name="contacts" />
            <Stack.Screen name="help" />
            <Stack.Screen name="settings/[section]" />
          </Stack>
        </View>
      </SafeAreaInsetsContext.Provider>
      <IncomingCallOverlay />
      <AppUpdateModal />
      <PrivacyCurtainOverlay />
      <AppLockOverlay />
      <FirstTimeSecuritySetupModal />
    </View>
  );
}
