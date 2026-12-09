/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import 'react-native-get-random-values';
import React, { Component, useEffect, useRef, useState } from 'react';
import { Appearance, AppState, Pressable, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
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
import { OnboardingTourModal } from '../src/components/OnboardingTourModal';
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
  const themePreference = useThemeStore((s) => s.preference);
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
  const pathname = usePathname();
  const prevMinimizedCallRef = useRef<{ callId: string; conversationId: string } | null>(null);

  // If user minimized call to another screen (not /call/... and not already that peer's /chat/:id),
  // automatically redirect to that person's chat screen as soon as the call ends.
  useEffect(() => {
    if (activeCall) {
      prevMinimizedCallRef.current = {
        callId: activeCall.callId,
        conversationId: activeCall.conversationId,
      };
      return;
    }

    const ended = prevMinimizedCallRef.current;
    if (!ended?.conversationId) return;
    prevMinimizedCallRef.current = null;

    if (pathname.startsWith('/call/') || pathname === `/chat/${ended.conversationId}`) {
      return;
    }

    const t = setTimeout(() => {
      if (!useCallStore.getState().activeCall && useAuthStore.getState().isAuthenticated) {
        router.replace(`/chat/${ended.conversationId}` as never);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [activeCall, pathname, router]);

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
    RNStatusBar.setBarStyle(palette.mode === 'light' ? 'dark-content' : 'light-content', true);
    if (typeof Appearance.setColorScheme === 'function') {
      try {
        Appearance.setColorScheme(themePreference === 'system' ? 'unspecified' : palette.mode);
      } catch {
        // Ignore on unsupported older runtimes
      }
    }
  }, [palette.mode, themePreference]);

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

  const routerRef = useRef(router);
  routerRef.current = router;

  useEffect(() => {
    if (!isAuthenticated) return;
    const unbind = bindRealtimeEvents((href) => {
      routerRef.current.push(href as never);
    });
    return () => unbind();
  }, [isAuthenticated]);

  return (
    <RootErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.bgPrimary }}>
        <SafeAreaProvider>
          <StatusBar style={palette.statusBarStyle} />
          <RootShellContainer />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </RootErrorBoundary>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RootErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'An unexpected interface error occurred.',
    };
  }

  override componentDidCatch(error: unknown) {
    console.error('[HEYVO] Unhandled Root UI error:', error);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  override render() {
    if (this.state.hasError) {
      const palette = useThemeStore.getState().palette;
      return (
        <View style={[errStyles.container, { backgroundColor: palette.bgPrimary }]}>
          <Text style={[errStyles.title, { color: palette.textPrimary }]}>
            Something went wrong
          </Text>
          <Text style={[errStyles.subtitle, { color: palette.textSecondary }]}>
            {this.state.message || 'HEYVO recovered safely from an unexpected error.'}
          </Text>
          <Pressable
            onPress={this.handleReset}
            style={[errStyles.btn, { backgroundColor: palette.primary }]}
          >
            <Text style={errStyles.btnText}>Reload Screen</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

const errStyles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },
  btn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});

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
              statusBarStyle: palette.statusBarStyle,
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
      <AppUpdateModal />
      <PrivacyCurtainOverlay />
      <AppLockOverlay />
      <IncomingCallOverlay />
      <FirstTimeSecuritySetupModal />
      <OnboardingTourModal />
    </View>
  );
}
