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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  Lock,
  MessageSquarePlus,
  Search,
  ShieldCheck,
  Timer,
  Trash2,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react-native';
import type { ConversationSummary, UserPublicProfile } from '@aevra/shared';
import { ChatThreadView } from '../../src/components/ChatThreadView';
import { getFloatingTabBarBottomSpace } from '../../src/components/FloatingGlassTabBar';
import {
  AvatarBadge,
  DeliveryTickIcon,
  GlassCard,
  HeyvoLogoMark,
  PrimaryButton,
  SettingsAmbientBackground,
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
import { resolvePhoneInput, getDefaultCountryCodeFromPhone } from '../../src/utils/phone';
import { getAtHandle, getPrimaryDisplayName } from '../../src/utils/profile';
import { formatConversationTimestamp } from '../../src/utils/time';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function ChatsTabScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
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
  const deleteAllConversations = useChatStore((s) => s.deleteAllConversations);
  const offlineQueueCount = useChatStore((s) => s.offlineQueueCount);
  const defaultDialCode = useMemo(
    () => getDefaultCountryCodeFromPhone(me?.phoneNumber),
    [me?.phoneNumber],
  );

  const [search, setSearch] = useState('');
  const [selectedTabletConvId, setSelectedTabletConvId] = useState<string | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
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
            const resolved = resolvePhoneInput(defaultDialCode, clean);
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
  }, [search, isOfflineSession, defaultDialCode]);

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

  const handleConfirmDeleteAll = useCallback(() => {
    if (deletingAll || conversations.length === 0) return;
    Alert.alert(
      'Delete All Chats',
      'Clear all conversations from your local encrypted store?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            setDeletingAll(true);
            try {
              await deleteAllConversations();
              setSelectedTabletConvId(null);
            } catch (err) {
              Alert.alert(
                'Delete Failed',
                err instanceof Error ? err.message : 'Unable to clear conversations.',
              );
            } finally {
              setDeletingAll(false);
            }
          },
        },
      ],
    );
  }, [conversations.length, deleteAllConversations, deletingAll]);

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

  const isDark = palette.mode === 'dark';
  const totalUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations],
  );
  const hairlineBorder = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(226, 232, 240, 0.65)';
  const frostedChipBg = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.72)';
  const frostedChipBorder = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(226, 232, 240, 0.78)';
  const highlightedConvId = layout.showSplitPane ? selectedTabletConvId : null;

  const keyExtractorConv = useCallback((item: ConversationSummary) => item.id, []);
  const handleRefreshConvs = useCallback(() => {
    void loadConversations();
  }, [loadConversations]);
  const renderConvItem = useCallback(
    ({ item }: { item: ConversationSummary }) => {
      const online = presenceByUser[item.peer.id]?.isOnline ?? Boolean(item.peer.isOnline);
      const selected = highlightedConvId === item.id;
      const isTyping = Boolean(typingByConv[item.id]);
      return (
        <ConversationRow
          item={item}
          preview={previews[item.id] ?? 'Start encrypted conversation'}
          isTyping={isTyping}
          online={online}
          selected={selected}
          myUserId={me?.id}
          palette={palette}
          onPress={handleOpenChat}
          onLongPress={handleLongPressChat}
        />
      );
    },
    [
      handleLongPressChat,
      handleOpenChat,
      highlightedConvId,
      me?.id,
      palette,
      presenceByUser,
      previews,
      typingByConv,
    ],
  );

  const listPane = (
    <View
      style={[
        { flex: 1 },
        layout.showSplitPane
          ? {
            maxWidth: layout.listPaneWidth,
            borderRightWidth: 1,
            borderRightColor: hairlineBorder,
          }
          : null,
      ]}
    >
      {/* Website-matched Chats Sidebar Header */}
      <View
        style={[
          styles.header,
          {
            paddingHorizontal: layout.horizontalPadding,
            borderBottomColor: hairlineBorder,
          },
        ]}
      >
        <View style={styles.brandRow}>
          <Text style={[styles.headerTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
            Chats
          </Text>
          {conversations.length > 0 ? (
            <View
              style={[
                styles.countPill,
                {
                  backgroundColor: isDark ? 'rgba(43, 127, 255, 0.22)' : 'rgba(43, 127, 255, 0.12)',
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: isDark ? '#60A5FA' : '#1A6AE5',
                }}
              >
                {conversations.length}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {conversations.length > 0 ? (
            <Pressable
              onPress={handleConfirmDeleteAll}
              disabled={deletingAll}
              style={({ pressed }) => [
                styles.headerChipBtn,
                {
                  backgroundColor: frostedChipBg,
                  borderColor: frostedChipBorder,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
              accessibilityLabel="Delete all conversations"
            >
              {deletingAll ? (
                <ActivityIndicator size="small" color={palette.textSecondary} />
              ) : (
                <Trash2 size={17} color={isDark ? '#94A3B8' : '#475569'} />
              )}
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => router.push('/contacts')}
            style={({ pressed }) => [styles.newChatShadow, { opacity: pressed ? 0.85 : 1 }]}
            accessibilityLabel="New encrypted chat"
          >
            <LinearGradient
              colors={isDark ? ['#3B82F6', '#2563EB'] : ['#2B7FFF', '#1A6AE5']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.newChatBtn}
            >
              <MessageSquarePlus size={18} color="#FFFFFF" />
            </LinearGradient>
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

      {/* Website-matched Translucent Search Bar & Filter Pills */}
      <View
        style={[
          styles.searchSection,
          {
            paddingHorizontal: layout.horizontalPadding,
            borderBottomColor: hairlineBorder,
          },
        ]}
      >
        <View
          style={[
            styles.searchWrap,
            {
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.62)' : 'rgba(255, 255, 255, 0.76)',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.92)',
            },
          ]}
        >
          <Search size={17} color={isDark ? '#64748B' : '#94A3B8'} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search chats or find @username / phone…"
            placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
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
                  variant="soft"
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
            const label =
              tab === 'all'
                ? conversations.length > 0
                  ? `All (${conversations.length})`
                  : 'All'
                : totalUnread > 0
                  ? `Unread (${totalUnread})`
                  : 'Unread';
            return (
              <Pressable key={tab} onPress={() => setFilterTab(tab)}>
                {active ? (
                  <LinearGradient
                    colors={isDark ? ['#3B82F6', '#2563EB'] : ['#2B7FFF', '#1A6AE5']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.filterPill, { borderColor: 'transparent' }]}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' }}>
                      {label}
                    </Text>
                  </LinearGradient>
                ) : (
                  <View
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: frostedChipBg,
                        borderColor: frostedChipBorder,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: '600',
                        color: isDark ? '#94A3B8' : '#334155',
                      }}
                    >
                      {label}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={keyExtractorConv}
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshing={loadingConversations}
        onRefresh={handleRefreshConvs}
        contentContainerStyle={{
          paddingHorizontal: Math.max(10, layout.horizontalPadding - 4),
          paddingTop: 10,
          paddingBottom: getFloatingTabBarBottomSpace(insets.bottom),
          gap: 4,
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
                onPress={() => router.push('/contacts')}
                style={{ marginTop: 4 }}
              />
            </GlassCard>
          )
        }
        renderItem={renderConvItem}
      />
    </View>
  );

  return (
    <SettingsAmbientBackground>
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
    </SettingsAmbientBackground>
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
  onPress: (conv: ConversationSummary) => void;
  onLongPress: (conv: ConversationSummary) => void;
}>(({ item, preview, isTyping, online, selected, myUserId, palette, onPress, onLongPress }) => {
  const showOutgoingTick = Boolean(myUserId && item.lastMessage?.senderId === myUserId);
  const isDark = palette.mode === 'dark';
  const activeBg = isDark ? 'rgba(43, 127, 255, 0.22)' : 'rgba(43, 127, 255, 0.12)';
  const activeBorder = isDark ? 'rgba(96, 165, 250, 0.42)' : 'rgba(43, 127, 255, 0.38)';
  const pressedBg = isDark ? 'rgba(30, 41, 59, 0.65)' : 'rgba(241, 245, 249, 0.72)';

  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={() => onLongPress(item)}
      style={({ pressed }) => [
        styles.convRow,
        {
          backgroundColor: selected ? activeBg : pressed ? pressedBg : 'transparent',
          borderColor: selected ? activeBorder : 'transparent',
        },
      ]}
    >
      <AvatarBadge
        username={item.peer.username}
        displayName={item.peer.displayName}
        avatarUrl={item.peer.avatarUrl}
        size={46}
        isOnline={online}
        verified={item.peer.identityVerified}
        variant="soft"
      />
      <View style={{ flex: 1 }}>
        <View style={styles.convTop}>
          <Text numberOfLines={1} style={[styles.convName, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
            {getPrimaryDisplayName(item.peer)}
          </Text>
          <Text
            style={{
              fontSize: 11.5,
              fontWeight: item.unreadCount > 0 ? '600' : '500',
              color: item.unreadCount > 0 ? '#2B7FFF' : isDark ? '#64748B' : '#64748B',
            }}
          >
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
                  fontSize: 13,
                  color: item.unreadCount > 0
                    ? palette.textPrimary
                    : isDark
                      ? '#94A3B8'
                      : '#475569',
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
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  countPill: {
    minWidth: 24,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerChipBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newChatShadow: {
    shadowColor: '#2B7FFF',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  newChatBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    marginBottom: 4,
  },
  searchSection: {
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: 1,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterRow: { flexDirection: 'row', gap: 7 },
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
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  convRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  convTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  convName: { fontSize: 15, fontWeight: '700', flex: 1 },
  convBottom: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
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
