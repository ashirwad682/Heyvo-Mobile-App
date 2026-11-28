/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import 'react-native-get-random-values';
import React, { useEffect } from 'react';
import { Appearance } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { IncomingCallOverlay } from '../src/components/IncomingCallOverlay';
import { bindRealtimeEvents } from '../src/services/realtimeSync';
import { useAuthStore } from '../src/store/useAuthStore';
import { useThemeStore } from '../src/store/useThemeStore';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const setSystemScheme = useThemeStore((s) => s.setSystemScheme);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const bootstrapSession = useAuthStore((s) => s.bootstrapSession);

  useEffect(() => {
    void bootstrapSession();
  }, [bootstrapSession]);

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
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.bgPrimary } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="chat/[conversationId]" />
          <Stack.Screen name="call/[type]/[callId]" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="calls/[callLogId]" />
          <Stack.Screen name="account" />
          <Stack.Screen name="help" />
          <Stack.Screen name="settings/[section]" />
        </Stack>
        <IncomingCallOverlay />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
