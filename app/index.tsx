/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { GlassBackground, HeyvoLogoMark } from '../src/components/GlassPrimitives';
import { useAuthStore } from '../src/store/useAuthStore';
import { useThemeStore } from '../src/store/useThemeStore';

export default function IndexGate() {
  const palette = useThemeStore((s) => s.palette);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const pendingRecoveryKey = useAuthStore((s) => s.pendingRecoveryKey);

  if (!isHydrated) {
    return (
      <GlassBackground style={styles.center}>
        <HeyvoLogoMark size={68} />
        <Text style={[styles.brand, { color: palette.textPrimary }]}>HEYVO</Text>
        <ActivityIndicator size="small" color={palette.primary} style={{ marginTop: 12 }} />
      </GlassBackground>
    );
  }

  if (isAuthenticated && !pendingRecoveryKey) {
    return <Redirect href="/(tabs)/chats" />;
  }

  return <Redirect href="/(auth)/welcome" />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  brand: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
});
