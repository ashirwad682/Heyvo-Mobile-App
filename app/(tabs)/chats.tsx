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
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  Check,
  ListChecks,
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
import { useCallLogStore } from '../../src/store/useCallLogStore';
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
  const refreshingConversations = useChatStore((s) => s.refreshingConversations);
  const conversationsError = useChatStore((s) => s.conversationsError);
  const loadConversations = useChatStore((s) => s.loadConversations);
  const openOrCreateConversation = useChatStore((s) => s.openOrCreateConversation);
  const deleteConversationsFromList = useChatStore((s) => s.deleteConversationsFromList);
  const clearConversationsHistory = useChatStore((s) => s.clearConversationsHistory);
  const offlineQueueCount = useChatStore((s) => s.offlineQueueCount);
  const defaultDialCode = useMemo(
    () => getDefaultCountryCodeFromPhone(me?.phoneNumber),
    [me?.phoneNumber],
  );

  const [search, setSearch] = useState('');
  const [selectedTabletConvId, setSelectedTabletConvId] = useState<string | null>(null);
  const [selectionPurpose, setSelectionPurpose] = useState<'deleteList' | 'clearHistory' | null>(
    null,
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingIds, setDeletingIds] = useState<string[]>([]);
  const selectionMode = selectionPurpose !== null;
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

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Keep multi-select IDs synchronized with current conversations list
  useEffect(() => {
    if (conversations.length === 0) {
      if (selectionPurpose !== null) setSelectionPurpose(null);
      if (selectedIds.length > 0) setSelectedIds([]);
      return;
    }
    const existingSet = new Set(conversations.map((c) => c.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => existingSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [conversations, selectionPurpose, selectedIds.length]);

  // Android hardware Back exits selection mode or inline tablet thread cleanly
  useEffect(() => {
    if (!selectionMode && !(layout.showSplitPane && selectedTabletConvId)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selectionMode) {
        setSelectionPurpose(null);
        setSelectedIds([]);
        return true;
      }
      if (layout.showSplitPane && selectedTabletConvId) {
        setSelectedTabletConvId(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [layout.showSplitPane, selectedTabletConvId, selectionMode]);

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

  const executeSelectedAction = useCallback(
    async (
      purpose: 'deleteList' | 'clearHistory',
      ids: string[],
      scope: 'me' | 'everyone' = 'me',
    ) => {
      if (ids.length === 0 || deletingIds.length > 0) return;
      setDeletingIds(ids);
      try {
        if (purpose === 'clearHistory') {
          const result = await clearConversationsHistory(ids, scope);
          setSelectedIds((prev) => prev.filter((id) => result.failedIds.includes(id)));
          if (result.failedIds.length === 0) {
            setSelectionPurpose(null);
          } else {
            Alert.alert(
              'Partial Clear',
              `Cleared history for ${result.clearedCount} chat(s); ${result.failedIds.length} failed.`,
            );
          }
          return;
        }

        const result = await deleteConversationsFromList(ids, scope);
        if (selectedTabletConvId && ids.includes(selectedTabletConvId)) {
          const failedSet = new Set(result.failedIds);
          if (!failedSet.has(selectedTabletConvId)) {
            setSelectedTabletConvId(null);
          }
        }
        setSelectedIds((prev) => prev.filter((id) => result.failedIds.includes(id)));
        if (result.failedIds.length === 0) {
          setSelectionPurpose(null);
        } else {
          Alert.alert(
            'Partial Delete',
            `Deleted ${result.deletedCount} chat(s); ${result.failedIds.length} could not be deleted.`,
          );
        }
      } catch (err) {
        Alert.alert(
          purpose === 'clearHistory' ? 'Clear History Failed' : 'Delete Failed',
          err instanceof Error
            ? err.message
            : purpose === 'clearHistory'
              ? 'Unable to clear chat history.'
              : 'Unable to delete selected chat(s).',
        );
      } finally {
        setDeletingIds([]);
      }
    },
    [
      clearConversationsHistory,
      deleteConversationsFromList,
      deletingIds.length,
      selectedTabletConvId,
    ],
  );

  const handleOpenChat = useCallback(
    (conv: ConversationSummary) => {
      if (selectionMode) {
        setSelectedIds((prev) =>
          prev.includes(conv.id) ? prev.filter((id) => id !== conv.id) : [...prev, conv.id],
        );
        return;
      }
      if (layout.showSplitPane) {
        setSelectedTabletConvId(conv.id);
      } else {
        router.push(`/chat/${conv.id}`);
      }
    },
    [layout.showSplitPane, router, selectionMode],
  );

  const handleConfirmSelectedAction = useCallback(() => {
    if (!selectionPurpose || selectedIds.length === 0 || deletingIds.length > 0) return;
    const purpose = selectionPurpose;
    const targetIds = [...selectedIds];
    const isClearOnly = purpose === 'clearHistory';

    if (targetIds.length === 1) {
      const targetConv = conversations.find((c) => c.id === targetIds[0]);
      const peerLabel = targetConv ? getPrimaryDisplayName(targetConv.peer) : 'this contact';
      Alert.alert(
        isClearOnly ? `Clear History with ${peerLabel}` : `Delete Chat with ${peerLabel}`,
        isClearOnly
          ? 'Clear all messages with this contact while keeping them in your Chats list?'
          : 'Remove this chat from your Chats list and clear its message history?',
        [
          {
            text: isClearOnly ? 'Clear for Me' : 'Delete for Me',
            style: 'destructive',
            onPress: () => {
              void executeSelectedAction(purpose, targetIds, 'me');
            },
          },
          {
            text: isClearOnly ? 'Clear for Everyone' : 'Delete for Everyone',
            style: 'destructive',
            onPress: () => {
              void executeSelectedAction(purpose, targetIds, 'everyone');
            },
          },
          { text: 'Cancel', style: 'cancel' },
        ],
      );
      return;
    }

    Alert.alert(
      isClearOnly
        ? `Clear History for ${targetIds.length} Chats`
        : `Delete ${targetIds.length} Selected Chats`,
      isClearOnly
        ? `Clear messages for ${targetIds.length} selected chats while keeping all of them in your Chats list?`
        : `Remove ${targetIds.length} selected chats from your Chats list and clear history for you?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isClearOnly ? `Clear History (${targetIds.length})` : `Delete (${targetIds.length})`,
          style: 'destructive',
          onPress: () => {
            void executeSelectedAction(purpose, targetIds, 'me');
          },
        },
      ],
    );
  }, [conversations, deletingIds.length, executeSelectedAction, selectedIds, selectionPurpose]);

  const handleToggleSelectAllVisible = useCallback(() => {
    const visibleIds = filtered.map((c) => c.id);
    if (visibleIds.length === 0) return;
    const allVisibleSelected = visibleIds.every((id) => selectedSet.has(id));
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  }, [filtered, selectedSet]);

  const handleEnterSelectionMode = useCallback(
    (purpose: 'deleteList' | 'clearHistory', initialConvId?: string) => {
      setSelectionPurpose(purpose);
      if (initialConvId) {
        setSelectedIds((prev) => (prev.includes(initialConvId) ? prev : [...prev, initialConvId]));
      } else {
        setSelectedIds([]);
      }
    },
    [],
  );

  const handleExitSelectionMode = useCallback(() => {
    setSelectionPurpose(null);
    setSelectedIds([]);
  }, []);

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
      handleEnterSelectionMode('deleteList', conv.id);
    },
    [handleEnterSelectionMode],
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
    void loadConversations({ manual: true });
    void useCallLogStore.getState().refreshCounts();
    void useAuthStore.getState().ensureSocketConnected();
  }, [loadConversations]);
  const renderConvItem = useCallback(
    ({ item }: { item: ConversationSummary }) => {
      const online = presenceByUser[item.peer.id]?.isOnline ?? Boolean(item.peer.isOnline);
      const isChecked = selectedSet.has(item.id);
      const selected = selectionMode ? isChecked : highlightedConvId === item.id;
      const isTyping = Boolean(typingByConv[item.id]);
      return (
        <ConversationRow
          item={item}
          preview={previews[item.id] ?? 'Start encrypted conversation'}
          isTyping={isTyping}
          online={online}
          selected={selected}
          selectionMode={selectionMode}
          checked={isChecked}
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
      selectedSet,
      selectionMode,
      typingByConv,
    ],
  );

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((c) => selectedSet.has(c.id));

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
      {/* Website-matched Chats Sidebar Header (or Selection Mode Bar) */}
      <View
        style={[
          styles.header,
          {
            paddingHorizontal: layout.horizontalPadding,
            borderBottomColor: hairlineBorder,
          },
        ]}
      >
        {selectionMode ? (
          <>
            <View style={styles.brandRow}>
              <Pressable
                onPress={handleExitSelectionMode}
                style={({ pressed }) => [
                  styles.headerChipBtn,
                  {
                    backgroundColor: frostedChipBg,
                    borderColor: frostedChipBorder,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
                accessibilityLabel="Cancel chat selection"
                testID="chats-selection-cancel-btn"
              >
                <X size={18} color={isDark ? '#E2E8F0' : '#334155'} />
              </Pressable>
              <Text style={[styles.selectionCountTitle, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
                {selectionPurpose === 'clearHistory'
                  ? `Clear History · ${selectedIds.length}`
                  : `${selectedIds.length} selected`}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable
                onPress={handleToggleSelectAllVisible}
                disabled={filtered.length === 0 || deletingIds.length > 0}
                style={({ pressed }) => [
                  styles.selectAllChip,
                  {
                    backgroundColor: allVisibleSelected ? palette.primarySoft : frostedChipBg,
                    borderColor: allVisibleSelected ? palette.primary : frostedChipBorder,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
                accessibilityLabel={allVisibleSelected ? 'Deselect all chats' : 'Select all chats'}
                testID="chats-select-all-btn"
              >
                <Text
                  style={{
                    fontSize: 12.5,
                    fontWeight: '700',
                    color: allVisibleSelected ? palette.primary : isDark ? '#E2E8F0' : '#334155',
                  }}
                >
                  {allVisibleSelected ? 'Deselect All' : 'Select All'}
                </Text>
              </Pressable>

              <Pressable
                onPress={handleConfirmSelectedAction}
                disabled={selectedIds.length === 0 || deletingIds.length > 0}
                style={({ pressed }) => [
                  styles.headerDeleteChip,
                  {
                    backgroundColor:
                      selectedIds.length > 0 ? palette.errorSoft : frostedChipBg,
                    borderColor:
                      selectedIds.length > 0 ? palette.error : frostedChipBorder,
                    opacity: selectedIds.length === 0 ? 0.45 : pressed ? 0.75 : 1,
                  },
                ]}
                accessibilityLabel={
                  selectionPurpose === 'clearHistory'
                    ? `Clear chat history for ${selectedIds.length} selected chats`
                    : `Delete ${selectedIds.length} selected chats from list`
                }
                testID="chats-header-delete-selected-btn"
              >
                {deletingIds.length > 0 ? (
                  <ActivityIndicator size="small" color={palette.error} />
                ) : (
                  <Trash2 size={17} color={selectedIds.length > 0 ? palette.error : palette.textMuted} />
                )}
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <View style={styles.brandRow}>
              <HeyvoLogoMark size={26} />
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
                <>
                  <Pressable
                    onPress={() => handleEnterSelectionMode('deleteList')}
                    style={({ pressed }) => [
                      styles.headerChipBtn,
                      {
                        backgroundColor: frostedChipBg,
                        borderColor: frostedChipBorder,
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}
                    accessibilityLabel="Select chats to delete from list"
                    testID="chats-enter-select-btn"
                  >
                    <ListChecks size={17} color={isDark ? '#94A3B8' : '#475569'} />
                  </Pressable>

                  <Pressable
                    onPress={() => handleEnterSelectionMode('clearHistory')}
                    disabled={deletingIds.length > 0}
                    style={({ pressed }) => [
                      styles.headerChipBtn,
                      {
                        backgroundColor: frostedChipBg,
                        borderColor: frostedChipBorder,
                        opacity: pressed ? 0.72 : 1,
                      },
                    ]}
                    accessibilityLabel="Select chats to clear message history only"
                    testID="chats-delete-all-btn"
                  >
                    {deletingIds.length > 0 ? (
                      <ActivityIndicator size="small" color={palette.textSecondary} />
                    ) : (
                      <Trash2 size={17} color={isDark ? '#94A3B8' : '#475569'} />
                    )}
                  </Pressable>
                </>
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
          </>
        )}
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
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.92)',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(226, 232, 240, 0.92)',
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
        initialNumToRender={16}
        maxToRenderPerBatch={12}
        updateCellsBatchingPeriod={30}
        windowSize={9}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={refreshingConversations}
            onRefresh={handleRefreshConvs}
            tintColor={palette.primary}
            colors={[palette.primary]}
            progressBackgroundColor={palette.bgElevated}
          />
        }
        contentContainerStyle={{
          paddingHorizontal: Math.max(12, layout.horizontalPadding - 2),
          paddingTop: 12,
          paddingBottom:
            getFloatingTabBarBottomSpace(insets.bottom) +
            (selectionMode && selectedIds.length > 0 ? 72 : 0),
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
                onPress={() => router.push('/contacts')}
                style={{ marginTop: 4 }}
              />
            </GlassCard>
          )
        }
        renderItem={renderConvItem}
      />

      {selectionMode && selectedIds.length > 0 ? (
        <View
          style={[
            styles.selectionActionWrap,
            {
              bottom: getFloatingTabBarBottomSpace(insets.bottom) - 10,
              paddingHorizontal: layout.horizontalPadding,
            },
          ]}
        >
          <View
            style={[
              styles.selectionActionBar,
              {
                backgroundColor: isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.97)',
                borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : 'rgba(239, 68, 68, 0.25)',
              },
            ]}
          >
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: palette.textPrimary }}>
              {selectedIds.length} chat{selectedIds.length === 1 ? '' : 's'} selected
            </Text>
            <Pressable
              onPress={handleConfirmSelectedAction}
              disabled={deletingIds.length > 0}
              style={({ pressed }) => [
                styles.deleteSelectedBtn,
                {
                  backgroundColor: palette.error,
                  opacity: deletingIds.length > 0 ? 0.65 : pressed ? 0.86 : 1,
                },
              ]}
              testID="chats-bottom-delete-selected-btn"
            >
              {deletingIds.length > 0 ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Trash2 size={15} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                    {selectionPurpose === 'clearHistory'
                      ? `Clear History (${selectedIds.length})`
                      : `Delete (${selectedIds.length})`}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      ) : null}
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
  selectionMode: boolean;
  checked: boolean;
  myUserId?: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
  onPress: (conv: ConversationSummary) => void;
  onLongPress: (conv: ConversationSummary) => void;
}>(({
  item,
  preview,
  isTyping,
  online,
  selected,
  selectionMode,
  checked,
  myUserId,
  palette,
  onPress,
  onLongPress,
}) => {
  const showOutgoingTick = Boolean(myUserId && item.lastMessage?.senderId === myUserId);
  const isDark = palette.mode === 'dark';
  const activeBg = isDark ? 'rgba(43, 127, 255, 0.22)' : 'rgba(43, 127, 255, 0.12)';
  const activeBorder = isDark ? 'rgba(96, 165, 250, 0.42)' : 'rgba(43, 127, 255, 0.38)';
  const idleBg = isDark ? 'rgba(15, 23, 42, 0.56)' : 'rgba(255, 255, 255, 0.84)';
  const idleBorder = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(226, 232, 240, 0.85)';
  const pressedBg = isDark ? 'rgba(30, 41, 59, 0.78)' : 'rgba(241, 245, 249, 0.95)';
  const isEmptyPreview = preview === 'No messages yet' || preview === 'Start encrypted conversation';

  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={() => onLongPress(item)}
      style={({ pressed }) => [
        styles.convRow,
        {
          backgroundColor: selected ? activeBg : pressed ? pressedBg : idleBg,
          borderColor: selected ? activeBorder : idleBorder,
          shadowOpacity: isDark ? 0.16 : 0.04,
        },
      ]}
    >
      {selectionMode ? (
        <View
          style={[
            styles.checkboxCircle,
            checked
              ? { backgroundColor: palette.primary, borderColor: palette.primary }
              : {
                  backgroundColor: 'transparent',
                  borderColor: isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(148, 163, 184, 0.75)',
                },
          ]}
        >
          {checked ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}
        </View>
      ) : null}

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
                    : isEmptyPreview
                      ? isDark
                        ? '#64748B'
                        : '#94A3B8'
                      : isDark
                        ? '#CBD5E1'
                        : '#475569',
                  fontWeight: item.unreadCount > 0 ? '600' : '400',
                  fontStyle: isEmptyPreview ? 'italic' : 'normal',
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
  selectionCountTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  selectAllChip: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerDeleteChip: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectionActionWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  selectionActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  deleteSelectedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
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
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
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
    shadowColor: '#0F172A',
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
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
