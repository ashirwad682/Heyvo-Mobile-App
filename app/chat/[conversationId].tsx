/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect } from 'react';
import { BackHandler } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ChatThreadView } from '../../src/components/ChatThreadView';
import { useAuthStore } from '../../src/store/useAuthStore';

export default function ChatDetailScreen() {
  const { conversationId } = useLocalSearchParams<{ conversationId: string }>();
  const router = useRouter();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) {
        router.back();
        return true;
      }
      router.replace('/(tabs)/chats');
      return true;
    });
    return () => sub.remove();
  }, [router]);

  if (!isHydrated) {
    return null;
  }

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/welcome" />;
  }

  return <ChatThreadView conversationId={conversationId} />;
}
