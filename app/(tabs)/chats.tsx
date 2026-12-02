/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Lock,
  MessageSquarePlus,
  Search,
  ShieldCheck,
  Timer,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react-native';
import type { ConversationSummary, UserPublicProfile } from '@aevra/shared';
import { ChatThreadView } from '../../src/components/ChatThreadView';
import {
  AvatarBadge,
  DeliveryTickIcon,
  GlassBackground,
  GlassCard,
  HeyvoLogoMark,
  PrimaryButton,
  TypingDots,
} from '../../src/components/GlassPrimitives';
import {
  ConversationListSkeleton,
  SettingsListSkeleton,
  SkeletonErrorState,
} from '../../src/components/SkeletonPrimitives';
import { api } from '../../src/services/api';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useChatStore } from '../../src/store/useChatStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { resolvePhoneInput } from '../../src/utils/phone';
import { getAtHandle, getPrimaryDisplayName } from '../../src/utils/profile';
import { formatConversationTimestamp } from '../../src/utils/time';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function ChatsTabScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const isOfflineSession = useAuthStore((s) => s.isOfflineSession);
  const me = useAuthStore((s) => s.user);

  const conversations = useChatStore((s) => s.conversations);
  const previews = useChatStore((s) => s.conversationPreviews);
  const typingByConv = useChatStore((s) => s.typingByConversation);
  const presenceByUser = useChatStore((s) => s.presenceByUser);
  const filterTab = useChatStore((s) => s.filterTab);
  const setFilterTab = useChatStore((s) => s.setFilterTab);
  const loadingConversations = useChatStore((s) => s.loadingConversations);
  const conversationsError = useChatStore((s) => s.conversationsError);
  const loadConversations = useChatStore((s) => s.loadConversations);
  const openOrCreateConversation = useChatStore((s) => s.openOrCreateConversation);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const offlineQueueCount = useChatStore((s) => s.offlineQueueCount);

  const [search, setSearch] = useState('');
  const [selectedTabletConvId, setSelectedTabletConvId] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupContactResult, setLookupContactResult] = useState<UserPublicProfile | null>(null);
  const [startingLookupChat, setStartingLookupChat] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filterTab === 'unread' && c.unreadCount === 0) return false;
      if (!q) return true;
      const preview = (previews[c.id] ?? '').toLowerCase();
      const disp = (c.peer.displayName ?? '').toLowerCase();
      return (
        c.peer.username.toLowerCase().includes(q) ||
        disp.includes(q) ||
        preview.includes(q)
      );
    });
  }, [conversations, filterTab, search, previews]);

  // Android hardware Back exits inline tablet thread back to Chats list cleanly
  useEffect(() => {
    if (!layout.showSplitPane || !selectedTabletConvId) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelectedTabletConvId(null);
      return true;
    });
    return () => sub.remove();
  }, [layout.showSplitPane, selectedTabletConvId]);

  // Live contact lookup inside Chats search bar (commit 9bcae6c)
  useEffect(() => {
    const raw = search.trim();
    if (raw.length < 3 || isOfflineSession) {
      setLookupLoading(false);
      setLookupError(null);
      setLookupContactResult(null);
      return;
    }

    const clean = raw.replace(/^@+/, '');
    const digitsOnly = clean.replace(/[\s\-()]/g, '');
    const isPhoneQuery = /^\+?\d{6,15}$/.test(digitsOnly);
    const isUsernameQuery = /^[a-zA-Z0-9_.]{3,30}$/.test(clean);

    if (!isPhoneQuery && !isUsernameQuery) {
      setLookupContactResult(null);
      setLookupError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLookupLoading(true);
      setLookupError(null);
      try {
        const body = isPhoneQuery
          ? (() => {
              const resolved = resolvePhoneInput(clean, '+91');
              return { countryCode: resolved.countryCode, phoneNumber: resolved.nationalDigits };
            })()
          : { username: clean.toLowerCase() };

        const res = await api.post<{ found: boolean; contact?: UserPublicProfile; error?: string }>(
          '/contacts/lookup',
          body,
        );
        if (!cancelled) {
          if (res.found && res.contact) {
            setLookupContactResult(res.contact);
            setLookupError(null);
          } else {
            setLookupContactResult(null);
            setLookupError(res.error ?? 'No matching user found.');
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLookupContactResult(null);
          setLookupError(err instanceof Error ? err.message : null);
        }
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }, 420);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, isOfflineSession]);

  const handleOpenChat = useCallback(
    (conv: ConversationSummary) => {
      if (layout.showSplitPane) {
        setSelectedTabletConvId(conv.id);
      } else {
        router.push(`/chat/${conv.id}`);
      }
    },
    [layout.showSplitPane, router],
  );

  const handleStartLookupChat = async (contact: UserPublicProfile) => {
    const existing = conversations.find((c) => c.peer.id === contact.id);
    if (existing) {
      setSearch('');
      setLookupContactResult(null);
      handleOpenChat(existing);
      return;
    }
    setStartingLookupChat(true);
    try {
      const conv = await openOrCreateConversation(contact.id);
      setSearch('');
      setLookupContactResult(null);
      handleOpenChat(conv);
    } catch (err) {
      Alert.alert(
        'Cannot Start Chat',
        err instanceof Error ? err.message : 'Unable to start conversation.',
      );
    } finally {
      setStartingLookupChat(false);
    }
  };

  const handleLongPressChat = useCallback(
    (conv: ConversationSummary) => {
      Alert.alert(`Chat with ${getPrimaryDisplayName(conv.peer)}`, undefined, [
        { text: 'Open Chat', onPress: () => handleOpenChat(conv) },
        {
          text: 'Clear Chat (For Me)',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteConversation(conv.id, 'me');
            } catch (err) {
              Alert.alert(
                'Clear Chat Failed',
                err instanceof Error ? err.message : 'Unable to clear chat history.',
              );
            }
          },
        },
        {
          text: 'Clear for Everyone',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteConversation(conv.id, 'everyone');
            } catch (err) {
              Alert.alert(
                'Clear Chat Failed',
                err instanceof Error ? err.message : 'Unable to clear chat for everyone.',
              );
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [deleteConversation, handleOpenChat],
  );

  const listPane = (
    <View
      style={[
        { flex: 1 },
        layout.showSplitPane
          ? {
              maxWidth: layout.listPaneWidth,
              borderRightWidth: 1,
              borderRightColor: palette.borderSubtle,
            }
          : null,
      ]}
    >
      <View style={[styles.header, { paddingHorizontal: layout.horizontalPadding }]}>
        <View style={styles.brandRow}>
          <HeyvoLogoMark size={34} />
          <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>HEYVO</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {me ? (
            <Pressable
              onPress={() => router.push('/account')}
              hitSlop={6}
              accessibilityLabel="My Account"
            >
              <AvatarBadge
                username={me.username}
                displayName={me.displayName}
                avatarUrl={me.avatarUrl}
                size={34}
              />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => router.push('/(tabs)/contacts')}
            style={({ pressed }) => [
              styles.newChatBtn,
              {
                backgroundColor: palette.primarySoft,
                borderWidth: 1,
                borderColor: palette.glassAccentBorder,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
            accessibilityLabel="New encrypted chat"
          >
            <MessageSquarePlus size={19} color={palette.primary} />
          </Pressable>
        </View>
      </View>

      {(isOfflineSession || offlineQueueCount > 0) ? (
        <View style={[styles.offlineBanner, { backgroundColor: palette.warningSoft }]}>
          <WifiOff size={14} color={palette.warning} />
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.warning }}>
            {offlineQueueCount > 0
              ? `Offline · ${offlineQueueCount} encrypted message(s) queued`
              : 'Offline mode · Viewing local encrypted cache'}
          </Text>
        </View>
      ) : null}

      <View style={{ paddingHorizontal: layout.horizontalPadding, gap: 10 }}>
        <View
          style={[
            styles.searchWrap,
            { backgroundColor: palette.bgElevated, borderColor: palette.borderSubtle },
          ]}
        >
          <Search size={17} color={palette.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search chats or @username / +phone…"
            placeholderTextColor={palette.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, fontSize: 14, color: palette.textPrimary }}
          />
          {search.length > 0 ? (
            <Pressable
              onPress={() => {
                setSearch('');
                setLookupContactResult(null);
                setLookupError(null);
              }}
              hitSlop={8}
            >
              <X size={16} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {search.trim().length >= 3 && (lookupLoading || lookupContactResult || (filtered.length === 0 && lookupError)) ? (
          <GlassCard style={styles.lookupBanner} accentBorder={Boolean(lookupContactResult)}>
            {lookupLoading ? (
              <SettingsListSkeleton count={1} />
            ) : lookupContactResult ? (
              <View style={styles.lookupFoundRow}>
                <AvatarBadge
                  username={lookupContactResult.username}
                  displayName={lookupContactResult.displayName}
                  avatarUrl={lookupContactResult.avatarUrl}
                  size={42}
                  isOnline={lookupContactResult.isOnline}
                />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ fontSize: 14.5, fontWeight: '700', color: palette.textPrimary }}>
                    {getPrimaryDisplayName(lookupContactResult)}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <ShieldCheck size={12} color={palette.primary} />
                    <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                      {getAtHandle(lookupContactResult)} · Directory Match
                    </Text>
                  </View>
                </View>
                <Pressable
                  disabled={startingLookupChat}
                  onPress={() => void handleStartLookupChat(lookupContactResult)}
                  style={[styles.startChatChip, { backgroundColor: palette.primary }]}
                >
                  {startingLookupChat ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <UserPlus size={14} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>Chat</Text>
                    </>
                  )}
                </Pressable>
              </View>
            ) : (
              <Text style={{ fontSize: 12.5, color: palette.textMuted, textAlign: 'center' }}>
                {lookupError}
              </Text>
            )}
          </GlassCard>
        ) : null}

        <View style={styles.filterRow}>
          {(['all', 'unread'] as const).map((tab) => {
            const active = filterTab === tab;
            return (
              <Pressable
                key={tab}
                onPress={() => setFilterTab(tab)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? palette.primary : palette.bgElevated,
                    borderColor: active ? palette.primary : palette.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12.5,
                    fontWeight: '700',
                    color: active ? '#FFFFFF' : palette.textPrimary,
                  }}
                >
                  {tab === 'all' ? 'All Chats' : 'Unread'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshing={loadingConversations}
        onRefresh={() => void loadConversations()}
        contentContainerStyle={{
          paddingHorizontal: layout.horizontalPadding,
          paddingTop: 12,
          paddingBottom: 24,
          gap: 8,
        }}
        ListEmptyComponent={
          loadingConversations && conversations.length === 0 ? (
            <ConversationListSkeleton count={6} />
          ) : conversationsError && conversations.length === 0 ? (
            <SkeletonErrorState
              title="Couldn't Load Chats"
              message={conversationsError}
              onRetry={() => void loadConversations()}
            />
          ) : (
            <GlassCard style={styles.emptyCard} accentBorder>
              <Lock size={28} color={palette.primary} />
              <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                {filterTab === 'unread' ? 'No Unread Conversations' : 'Start Your First Encrypted Chat'}
              </Text>
              <Text style={{ fontSize: 13, color: palette.textSecondary, textAlign: 'center' }}>
                Look up any contact by @username or mobile number to exchange end-to-end encrypted
                messages.
              </Text>
              <PrimaryButton
                title="Find a Contact"
                onPress={() => router.push('/(tabs)/contacts')}
                style={{ marginTop: 4 }}
              />
            </GlassCard>
          )
        }
        renderItem={({ item }) => {
          const online = presenceByUser[item.peer.id]?.isOnline ?? Boolean(item.peer.isOnline);
          const selected = layout.showSplitPane && selectedTabletConvId === item.id;
          const isTyping = Boolean(typingByConv[item.id]);
          return (
            <ConversationRow
              item={item}
              preview={previews[item.id] ?? 'Encrypted chat'}
              isTyping={isTyping}
              online={online}
              selected={selected}
              myUserId={me?.id}
              palette={palette}
              onPress={() => handleOpenChat(item)}
              onLongPress={() => handleLongPressChat(item)}
            />
          );
        }}
      />
    </View>
  );

  return (
    <GlassBackground>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        {layout.showSplitPane ? (
          <View style={styles.splitRow}>
            {listPane}
            <View style={{ flex: 1 }}>
              {selectedTabletConvId ? (
                <ChatThreadView conversationId={selectedTabletConvId} embedded />
              ) : (
                <View style={styles.tabletPlaceholder}>
                  <HeyvoLogoMark size={64} />
                  <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                    Select a Conversation
                  </Text>
                  <Text style={{ fontSize: 13.5, color: palette.textSecondary }}>
                    All messages and attachments remain end-to-end encrypted locally.
                  </Text>
                </View>
              )}
            </View>
          </View>
        ) : (
          listPane
        )}
      </SafeAreaView>
    </GlassBackground>
  );
}

const ConversationRow = memo<{
  item: ConversationSummary;
  preview: string;
  isTyping: boolean;
  online: boolean;
  selected: boolean;
  myUserId?: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
  onPress: () => void;
  onLongPress: () => void;
}>(({ item, preview, isTyping, online, selected, myUserId, palette, onPress, onLongPress }) => {
  const showOutgoingTick = Boolean(myUserId && item.lastMessage?.senderId === myUserId);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.convRow,
        {
          backgroundColor: selected ? palette.primarySoft : palette.glassCard,
          borderColor: selected ? palette.primary : palette.glassBorder,
          opacity: pressed ? 0.84 : 1,
        },
      ]}
    >
      <AvatarBadge
        username={item.peer.username}
        displayName={item.peer.displayName}
        avatarUrl={item.peer.avatarUrl}
        size={48}
        isOnline={online}
        verified={item.peer.identityVerified}
      />
      <View style={{ flex: 1 }}>
        <View style={styles.convTop}>
          <Text numberOfLines={1} style={[styles.convName, { color: palette.textPrimary }]}>
            {getPrimaryDisplayName(item.peer)}
          </Text>
          <Text style={{ fontSize: 11.5, color: palette.textMuted }}>
            {formatConversationTimestamp(item.lastMessage?.sentAt ?? item.updatedAt)}
          </Text>
        </View>

        <View style={styles.convBottom}>
          {item.disappearingSettings.disappearingEnabled ? (
            <Timer size={12} color={palette.primary} />
          ) : null}
          {isTyping ? (
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TypingDots size={4.5} gap={3} color={palette.primary} />
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 13.5,
                  color: palette.primary,
                  fontWeight: '700',
                }}
              >
                typing…
              </Text>
            </View>
          ) : (
            <>
              {showOutgoingTick && item.lastMessage ? (
                <DeliveryTickIcon status={item.lastMessage.deliveryStatus} />
              ) : null}
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  fontSize: 13.5,
                  color: item.unreadCount > 0 ? palette.textPrimary : palette.textSecondary,
                  fontWeight: item.unreadCount > 0 ? '600' : '400',
                }}
              >
                {preview}
              </Text>
            </>
          )}
          {item.unreadCount > 0 ? (
            <View style={[styles.unreadBadge, { backgroundColor: palette.primary }]}>
              <Text style={styles.unreadText}>
                {item.unreadCount > 99 ? '99+' : item.unreadCount}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  splitRow: { flex: 1, flexDirection: 'row' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.md,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { fontSize: 22, fontWeight: '800', letterSpacing: 0.8 },
  newChatBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    marginBottom: 8,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 48,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  filterRow: { flexDirection: 'row', gap: 8 },
  lookupBanner: { paddingVertical: 10, paddingHorizontal: 12 },
  lookupLoadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 4 },
  lookupFoundRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  startChatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  convRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: SPACING.md,
    borderRadius: RADII.xl,
    borderWidth: 1,
  },
  convTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  convName: { fontSize: 15.5, fontWeight: '700', flex: 1 },
  convBottom: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  emptyCard: { padding: SPACING.xxl, alignItems: 'center', gap: 12, marginTop: 32 },
  emptyTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  tabletPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
});
