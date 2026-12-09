/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import {
  Activity,
  ArrowLeft,
  ChevronRight,
  HelpCircle,
  Lock,
  MessageSquare,
  Phone,
  Search,
  Shield,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react-native';
import { GlassCard, ScreenHeader, SettingsAmbientBackground } from '../src/components/GlassPrimitives';
import { useAuthStore } from '../src/store/useAuthStore';
import { useOnboardingStore } from '../src/store/useOnboardingStore';
import { useThemeStore } from '../src/store/useThemeStore';
import { RADII, SPACING } from '../src/theme/tokens';

interface HelpTopic {
  id: string;
  title: string;
  category: string;
  summary: string;
  steps: string[];
  actionLabel?: string;
  actionHref?: string;
}

const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'e2ee-chats',
    title: 'End-to-End Encrypted Messaging & Safety Numbers',
    category: 'Security',
    summary: 'Verify contact keys and understand Double Ratchet encryption.',
    steps: [
      'Open any chat and tap the contact header to open Contact Info.',
      'Select End-to-End Encrypted / Verify Safety Number to compare 60-digit safety codes.',
      'Sent/delivered ticks appear grey-white; seen/read ticks turn sky-blue when Read Receipts are enabled.',
    ],
  },
  {
    id: 'contact-discovery',
    title: 'Find Users by @username or Phone Number',
    category: 'Contacts',
    summary: 'Start private conversations without creating duplicates.',
    steps: [
      'Type any @username or +country phone number directly into the Chats search bar or Contacts tab.',
      'Tap the matched directory card to open an encrypted conversation.',
      'Users you have blocked or who have blocked you remain hidden.',
    ],
    actionLabel: 'Open Contacts',
    actionHref: '/contacts',
  },
  {
    id: 'calling-recovery',
    title: 'Audio & Video Calling, Bluetooth & Network Handoff',
    category: 'Calls',
    summary: 'Switch between Wi-Fi and Cellular or route audio to Bluetooth/headsets.',
    steps: [
      'Calls preserve your active media session for a 15-second grace window during Wi-Fi to Cellular switches.',
      'Tap or long-press the speaker icon during a call to select Bluetooth, Wired Headset, Earpiece, or Speakerphone.',
      'Call timers begin counting strictly after DTLS-SRTP media connects.',
    ],
  },
  {
    id: 'profile-customization',
    title: 'Customize Display Name & Profile Photo',
    category: 'Account',
    summary: 'Crop 1:1 avatars and sync display names across web and mobile.',
    steps: [
      'Open My Account from your avatar in Chats or the Settings hub.',
      'Choose Gallery Crop or Camera to crop and upload a profile photo.',
      'Changes propagate automatically to your devices and active contacts.',
    ],
    actionLabel: 'Open My Account',
    actionHref: '/account',
  },
  {
    id: 'clear-chats',
    title: 'Clear Chat History vs Block Account',
    category: 'Privacy',
    summary: 'Clear messages cleanly while keeping conversations accessible.',
    steps: [
      'Choose Clear Chat History inside a chat menu to clear messages for yourself or everyone while keeping the chat row.',
      'Use Block Account inside Contact Info or Settings -> Privacy to stop all calls and messages.',
    ],
    actionLabel: 'Privacy Settings',
    actionHref: '/settings/privacy',
  },
  {
    id: 'health-monitor',
    title: 'Connection & Real-Time Sync',
    category: 'Diagnostics',
    summary: 'Verify live connectivity, messaging readiness, and automatic synchronization.',
    steps: [
      'Navigate to Settings -> Connection & Sync Status to check your real-time messaging and call readiness.',
      'Use Refresh Connection anytime after switching networks to resync unread messages seamlessly.',
    ],
    actionLabel: 'Open Connection Status',
    actionHref: '/settings/monitoring',
  },
];

export default function HelpCenterScreen() {
  const router = useRouter();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const palette = useThemeStore((s) => s.palette);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) {
        router.back();
        return true;
      }
      router.replace('/(tabs)/settings');
      return true;
    });
    return () => sub.remove();
  }, [router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.steps.some((s) => s.toLowerCase().includes(q)),
    );
  }, [query]);

  if (!isHydrated) return null;
  if (!isAuthenticated) return <Redirect href="/(auth)/welcome" />;

  return (
    <SettingsAmbientBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <ScreenHeader
          title="Help Center"
          subtitle="Security, calling & account guides"
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))}
        />

        <ScrollView contentContainerStyle={styles.scroll}>
          <GlassCard style={styles.card} accentBorder>
            <View style={styles.topicHead}>
              <Sparkles size={19} color={palette.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: palette.primary }}>
                  INTERACTIVE GUIDE
                </Text>
                <Text style={{ fontSize: 15.5, fontWeight: '800', color: palette.textPrimary }}>
                  Interactive App Tour
                </Text>
              </View>
            </View>
            <Text style={{ fontSize: 13.5, color: palette.textSecondary }}>
              Walk through HEYVO chats, encryption indicators, drafts, forwarding, and cross-platform audio/video calls step by step.
            </Text>
            <Pressable
              onPress={() => useOnboardingStore.getState().startTour(0)}
              testID="help-start-tour-btn"
              style={[
                styles.topicAction,
                {
                  backgroundColor: palette.primarySoft,
                  borderColor: palette.glassAccentBorder,
                },
              ]}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: palette.primary }}>
                Start Interactive Tour
              </Text>
              <ChevronRight size={15} color={palette.primary} />
            </Pressable>
          </GlassCard>

          <View
            style={[
              styles.searchWrap,
              { backgroundColor: palette.bgElevated, borderColor: palette.borderSubtle },
            ]}
          >
            <Search size={17} color={palette.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search help topics (calls, encryption, photos…)"
              placeholderTextColor={palette.textMuted}
              style={{ flex: 1, fontSize: 14, color: palette.textPrimary }}
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <X size={16} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </View>

          {filtered.length === 0 ? (
            <GlassCard style={styles.card}>
              <HelpCircle size={26} color={palette.textMuted} />
              <Text style={{ fontSize: 14, color: palette.textSecondary }}>
                No help articles matched "{query}".
              </Text>
            </GlassCard>
          ) : (
            filtered.map((topic) => (
              <GlassCard key={topic.id} style={styles.card} accentBorder>
                <View style={styles.topicHead}>
                  <CategoryIcon category={topic.category} color={palette.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: palette.primary }}>
                      {topic.category.toUpperCase()}
                    </Text>
                    <Text style={{ fontSize: 15.5, fontWeight: '800', color: palette.textPrimary }}>
                      {topic.title}
                    </Text>
                  </View>
                </View>
                <Text style={{ fontSize: 13.5, color: palette.textSecondary }}>{topic.summary}</Text>
                <View style={{ gap: 6, marginTop: 4 }}>
                  {topic.steps.map((step, i) => (
                    <Text key={i} style={{ fontSize: 13, color: palette.textPrimary, lineHeight: 19 }}>
                      {i + 1}. {step}
                    </Text>
                  ))}
                </View>
                {topic.actionLabel && topic.actionHref ? (
                  <Pressable
                    onPress={() => router.push(topic.actionHref as never)}
                    style={[
                      styles.topicAction,
                      {
                        backgroundColor: palette.primarySoft,
                        borderColor: palette.glassAccentBorder,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: palette.primary }}>
                      {topic.actionLabel}
                    </Text>
                    <ChevronRight size={15} color={palette.primary} />
                  </Pressable>
                ) : null}
              </GlassCard>
            ))
          )}
        </ScrollView>
      </SafeAreaView>
    </SettingsAmbientBackground>
  );
}

const CategoryIcon: React.FC<{ category: string; color: string }> = ({ category, color }) => {
  switch (category) {
    case 'Security':
      return <Lock size={19} color={color} />;
    case 'Contacts':
      return <UserPlus size={19} color={color} />;
    case 'Calls':
      return <Phone size={19} color={color} />;
    case 'Privacy':
      return <Shield size={19} color={color} />;
    case 'Diagnostics':
      return <Activity size={19} color={color} />;
    default:
      return <MessageSquare size={19} color={color} />;
  }
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { fontSize: 19, fontWeight: '800' },
  scroll: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.xs, gap: SPACING.md, paddingBottom: 40 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 44,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  card: { padding: SPACING.lg, gap: 8 },
  topicHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  topicAction: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
    marginTop: 4,
  },
});
