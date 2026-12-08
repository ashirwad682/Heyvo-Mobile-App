/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect } from 'react';
import { BackHandler, Platform, View } from 'react-native';
import { Redirect, Tabs, usePathname, useRouter } from 'expo-router';
import { MessageSquare, PhoneCall, Settings, UserRound } from 'lucide-react-native';
import { FloatingGlassTabBar } from '../../src/components/FloatingGlassTabBar';
import { AvatarBadge } from '../../src/components/GlassPrimitives';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useCallLogStore } from '../../src/store/useCallLogStore';
import { useChatStore } from '../../src/store/useChatStore';

export default function TabsLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const pendingRecoveryKey = useAuthStore((s) => s.pendingRecoveryKey);
  const me = useAuthStore((s) => s.user);
  const loadConversations = useChatStore((s) => s.loadConversations);
  const conversations = useChatStore((s) => s.conversations);
  const refreshCounts = useCallLogStore((s) => s.refreshCounts);
  const missedCount = useCallLogStore((s) => s.missedCount);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadConversations();
    void refreshCounts();
  }, [isAuthenticated, loadConversations, refreshCounts]);

  // Android Back button: return to Chats tab from Calls/Profile/Settings before exiting
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const isNonChatsTab =
      pathname === '/calls' ||
      pathname === '/profile' ||
      pathname === '/settings' ||
      pathname === '/(tabs)/calls' ||
      pathname === '/(tabs)/profile' ||
      pathname === '/(tabs)/settings';
    if (!isNonChatsTab) return;

    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      router.replace('/(tabs)/chats');
      return true;
    });
    return () => sub.remove();
  }, [pathname, router]);

  if (!isHydrated) {
    return null;
  }

  if (!isAuthenticated || pendingRecoveryKey) {
    return <Redirect href="/(auth)/welcome" />;
  }

  const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  return (
    <Tabs
      tabBar={(props) => <FloatingGlassTabBar {...props} />}
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          tabBarBadge: totalUnread > 0 ? (totalUnread > 99 ? '99+' : totalUnread) : undefined,
          tabBarIcon: ({ color, focused, size }) => (
            <MessageSquare size={size} color={color} strokeWidth={focused ? 2.35 : 1.85} />
          ),
        }}
      />
      <Tabs.Screen
        name="calls"
        options={{
          title: 'Calls',
          tabBarBadge: missedCount > 0 ? (missedCount > 99 ? '99+' : missedCount) : undefined,
          tabBarIcon: ({ color, focused, size }) => (
            <PhoneCall size={size} color={color} strokeWidth={focused ? 2.35 : 1.85} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, focused, size }) =>
            me ? (
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  borderWidth: focused ? 1.8 : 1.1,
                  borderColor: focused ? color : 'rgba(100, 116, 139, 0.38)',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <AvatarBadge
                  username={me.username}
                  displayName={me.displayName}
                  avatarUrl={me.avatarUrl}
                  size={20}
                  variant="soft"
                />
              </View>
            ) : (
              <UserRound size={size} color={color} strokeWidth={focused ? 2.35 : 1.85} />
            ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, focused, size }) => (
            <Settings size={size} color={color} strokeWidth={focused ? 2.35 : 1.85} />
          ),
        }}
      />
    </Tabs>
  );
}
