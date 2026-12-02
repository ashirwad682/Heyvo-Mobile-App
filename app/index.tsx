/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { Redirect } from 'expo-router';
import { GlassBackground } from '../src/components/GlassPrimitives';
import { AppBootSkeleton } from '../src/components/SkeletonPrimitives';
import { useAuthStore } from '../src/store/useAuthStore';

export default function IndexGate() {
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const pendingRecoveryKey = useAuthStore((s) => s.pendingRecoveryKey);

  if (!isHydrated) {
    return (
      <GlassBackground>
        <AppBootSkeleton />
      </GlassBackground>
    );
  }

  if (isAuthenticated && !pendingRecoveryKey) {
    return <Redirect href="/(tabs)/chats" />;
  }

  return <Redirect href="/(auth)/welcome" />;
}
