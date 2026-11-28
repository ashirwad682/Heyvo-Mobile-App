/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useThemeStore } from '../../src/store/useThemeStore';

export default function AuthLayout() {
  const palette = useThemeStore((s) => s.palette);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const pendingRecoveryKey = useAuthStore((s) => s.pendingRecoveryKey);

  if (isAuthenticated && !pendingRecoveryKey) {
    return <Redirect href="/(tabs)/chats" />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: palette.bgPrimary },
      }}
    >
      <Stack.Screen name="welcome" />
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
      <Stack.Screen name="recovery" />
    </Stack>
  );
}
