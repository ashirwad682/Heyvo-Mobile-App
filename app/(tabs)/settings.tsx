/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Activity,
  Bell,
  ChevronRight,
  Database,
  HelpCircle,
  Info,
  Lock,
  Palette,
  Shield,
  Smartphone,
} from 'lucide-react-native';
import {
  AvatarBadge,
  E2EEBadge,
  GlassCard,
  SettingsAmbientBackground,
} from '../../src/components/GlassPrimitives';
import { getFloatingTabBarBottomSpace } from '../../src/components/FloatingGlassTabBar';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { getAtHandle, getPrimaryDisplayName } from '../../src/utils/profile';
import { RADII, SPACING } from '../../src/theme/tokens';

const SECTIONS = [
  {
    slug: 'appearance',
    route: '/settings/appearance',
    title: 'Appearance & Theme',
    desc: 'Crisp Light, Midnight Dark, or System synced theme',
    icon: Palette,
  },
  {
    slug: 'app-lock',
    route: '/settings/app-lock',
    title: 'App Lock & Biometrics',
    desc: 'Mandatory device authentication, Face ID, Fingerprint & PIN',
    icon: Lock,
  },
  {
    slug: 'privacy',
    route: '/settings/privacy',
    title: 'Privacy, Receipts & Blocked Users',
    desc: 'Online status, last seen, read receipts, audit log',
    icon: Shield,
  },
  {
    slug: 'devices',
    route: '/settings/devices',
    title: 'Linked Devices & Pairing',
    desc: 'Manage active devices, revoke sessions, approve pairing',
    icon: Smartphone,
  },
  {
    slug: 'monitoring',
    route: '/settings/monitoring',
    title: 'Connection & Sync Status',
    desc: 'Live connectivity status and real-time message synchronization',
    icon: Activity,
  },
  {
    slug: 'notifications',
    route: '/settings/notifications',
    title: 'Push & Call Notifications',
    desc: 'Zero-plaintext alerts, previews, CallKit & FCM settings',
    icon: Bell,
  },
  {
    slug: 'storage',
    route: '/settings/storage',
    title: 'Storage & Chat History',
    desc: 'Encrypted SQLite cache, clear chat history tools',
    icon: Database,
  },
  {
    slug: 'help',
    route: '/help',
    title: 'Help Center & Guides',
    desc: 'Searchable security, calling, profile, and diagnostic guides',
    icon: HelpCircle,
  },
  {
    slug: 'about',
    route: '/settings/about',
    title: 'About HEYVO & Security Policy',
    desc: 'App version, software updates, copyright & cryptographic policy',
    icon: Info,
  },
] as const;

export default function SettingsHubScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const user = useAuthStore((s) => s.user);
  const deviceId = useAuthStore((s) => s.deviceId);

  return (
    <SettingsAmbientBackground>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            {
              paddingHorizontal: layout.horizontalPadding,
              paddingBottom: getFloatingTabBarBottomSpace(insets.bottom),
              alignItems: 'center',
            },
          ]}
        >
          <View style={[styles.container, { maxWidth: 680 }]}>
            <Text style={[styles.title, { color: palette.textPrimary }]}>Settings</Text>

            {/* Separated My Account & Profile Shortcut (df23894) */}
            <Pressable
              onPress={() => router.push('/account')}
              style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
            >
              <GlassCard style={styles.profileCard} accentBorder>
                <AvatarBadge
                  username={user?.username ?? 'U'}
                  displayName={user?.displayName}
                  avatarUrl={user?.avatarUrl}
                  size={60}
                  isOnline
                  verified
                />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[styles.username, { color: palette.textPrimary }]}>
                    {getPrimaryDisplayName(user, 'My Account')}
                  </Text>
                  <Text style={{ fontSize: 13, color: palette.primary, fontWeight: '600' }}>
                    {getAtHandle(user) || '@account'} · My Account & Profile Photo
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                    <E2EEBadge label={`Device ${deviceId ? deviceId.slice(0, 8) : 'Enrolled'}`} />
                  </View>
                </View>
                <ChevronRight size={20} color={palette.textMuted} />
              </GlassCard>
            </Pressable>

            <GlassCard style={styles.menuCard} accentBorder>
              {SECTIONS.map((sec, idx) => {
                const Icon = sec.icon;
                const isLast = idx === SECTIONS.length - 1;
                return (
                  <Pressable
                    key={sec.slug}
                    onPress={() => router.push(sec.route as never)}
                    style={({ pressed }) => [
                      styles.menuRow,
                      !isLast
                        ? { borderBottomWidth: 1, borderBottomColor: palette.borderSubtle }
                        : null,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <View
                      style={[
                        styles.menuIconWrap,
                        {
                          backgroundColor: palette.primarySoft,
                          borderWidth: 1,
                          borderColor: palette.glassAccentBorder,
                        },
                      ]}
                    >
                      <Icon size={18} color={palette.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.menuTitle, { color: palette.textPrimary }]}>
                        {sec.title}
                      </Text>
                      <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                        {sec.desc}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={palette.textMuted} />
                  </Pressable>
                );
              })}
            </GlassCard>

            <View style={styles.lockFooter}>
              <Lock size={12} color={palette.textMuted} />
              <Text style={{ fontSize: 11.5, color: palette.textMuted }}>
                Copyright © 2026 Ashirwad Kumar · Proprietary Mobile Client
              </Text>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </SettingsAmbientBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingVertical: SPACING.md },
  container: { width: '100%', gap: SPACING.md, paddingBottom: 32 },
  title: { fontSize: 24, fontWeight: '800' },
  profileCard: { flexDirection: 'row', alignItems: 'center', padding: SPACING.lg, gap: 14 },
  username: { fontSize: 19, fontWeight: '800' },
  menuCard: { paddingHorizontal: SPACING.md },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  menuIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: { fontSize: 15, fontWeight: '700' },
  lockFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
});
