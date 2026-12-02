/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect } from 'react';
import { BackHandler, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Redirect, Tabs, usePathname, useRouter } from 'expo-router';
import { MessageSquare, PhoneCall, Settings, Users } from 'lucide-react-native';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useCallLogStore } from '../../src/store/useCallLogStore';
import { useChatStore } from '../../src/store/useChatStore';
import { useThemeStore } from '../../src/store/useThemeStore';

export default function TabsLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const pendingRecoveryKey = useAuthStore((s) => s.pendingRecoveryKey);
  const loadConversations = useChatStore((s) => s.loadConversations);
  const conversations = useChatStore((s) => s.conversations);
  const refreshCounts = useCallLogStore((s) => s.refreshCounts);
  const missedCount = useCallLogStore((s) => s.missedCount);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadConversations();
    void refreshCounts();
  }, [isAuthenticated, loadConversations, refreshCounts]);

  // Android Back button: return to Chats tab from Calls/Contacts/Settings before exiting
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const isNonChatsTab =
      pathname === '/calls' ||
      pathname === '/contacts' ||
      pathname === '/settings' ||
      pathname === '/(tabs)/calls' ||
      pathname === '/(tabs)/contacts' ||
      pathname === '/(tabs)/settings';
    if (!isNonChatsTab) return;

    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      router.replace('/(tabs)/chats');
      return true;
    });
    return () => sub.remove();
  }, [pathname, router]);

  if (!isAuthenticated || pendingRecoveryKey) {
    return <Redirect href="/(auth)/welcome" />;
  }

  const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.textMuted,
        tabBarHideOnKeyboard: Platform.OS === 'android',
        tabBarStyle: {
          backgroundColor: palette.glassStrong,
          borderTopColor: palette.glassBorder,
          borderTopWidth: 1,
          minHeight: 62 + Math.max(0, insets.bottom - 4),
          paddingBottom: Math.max(10, insets.bottom),
          paddingTop: 8,
          shadowColor: '#0F172A',
          shadowOpacity: palette.mode === 'dark' ? 0.25 : 0.06,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: -4 },
          elevation: 8,
        },
        tabBarBadgeStyle: {
          backgroundColor: palette.primary,
          color: '#FFFFFF',
          fontSize: 10.5,
          fontWeight: '800',
        },
        tabBarLabelStyle: {
          fontSize: 11.5,
          fontWeight: '700',
          marginTop: 2,
        },
      }}
    >
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          tabBarBadge: totalUnread > 0 ? (totalUnread > 99 ? '99+' : totalUnread) : undefined,
          tabBarIcon: ({ color, size }) => <MessageSquare size={size - 1} color={color} />,
        }}
      />
      <Tabs.Screen
        name="calls"
        options={{
          title: 'Calls',
          tabBarBadge: missedCount > 0 ? (missedCount > 99 ? '99+' : missedCount) : undefined,
          tabBarIcon: ({ color, size }) => <PhoneCall size={size - 1} color={color} />,
        }}
      />
      <Tabs.Screen
        name="contacts"
        options={{
          title: 'Contacts',
          tabBarIcon: ({ color, size }) => <Users size={size - 1} color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, size }) => <Settings size={size - 1} color={color} />,
        }}
      />
    </Tabs>
  );
}
