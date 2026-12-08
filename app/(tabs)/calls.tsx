/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Trash2,
  Video,
  X,
} from 'lucide-react-native';
import {
  CALL_LOG_FILTER_LABELS,
  formatCallLogDuration,
  type CallLogEntry,
  type CallLogFilter,
} from '@aevra/shared';
import {
  AvatarBadge,
  DangerButton,
  GlassBackground,
  GlassCard,
  SecondaryButton,
} from '../../src/components/GlassPrimitives';
import { CallLogListSkeleton, SkeletonErrorState } from '../../src/components/SkeletonPrimitives';
import { getFloatingTabBarBottomSpace } from '../../src/components/FloatingGlassTabBar';
import { useCallLogStore } from '../../src/store/useCallLogStore';
import { useCallStore } from '../../src/store/useCallStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { formatConversationTimestamp } from '../../src/utils/time';
import { RADII, SPACING } from '../../src/theme/tokens';

const FILTERS: CallLogFilter[] = ['all', 'incoming', 'outgoing', 'missed', 'audio', 'video'];

export default function CallsScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const logs = useCallLogStore((s) => s.logs);
  const counts = useCallLogStore((s) => s.counts);
  const filter = useCallLogStore((s) => s.filter);
  const search = useCallLogStore((s) => s.search);
  const loading = useCallLogStore((s) => s.loading);
  const refreshing = useCallLogStore((s) => s.refreshing);
  const loadingMore = useCallLogStore((s) => s.loadingMore);
  const error = useCallLogStore((s) => s.error);
  const hasMore = useCallLogStore((s) => s.hasMore);
  const setFilter = useCallLogStore((s) => s.setFilter);
  const setSearch = useCallLogStore((s) => s.setSearch);
  const loadCallLogs = useCallLogStore((s) => s.loadCallLogs);
  const refreshCallLogs = useCallLogStore((s) => s.refreshCallLogs);
  const loadMore = useCallLogStore((s) => s.loadMore);
  const bulkDeleteLogs = useCallLogStore((s) => s.bulkDeleteLogs);
  const initiateCall = useCallStore((s) => s.initiateCall);

  const [clearModalVisible, setClearModalVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [startingCallId, setStartingCallId] = useState<string | null>(null);

  useEffect(() => {
    void loadCallLogs(true);
  }, [loadCallLogs]);

  const handleStartCall = useCallback(
    async (entry: CallLogEntry, callType: 'audio' | 'video') => {
      if (startingCallId) return;
      setStartingCallId(`${entry.id}:${callType}`);
      try {
        const callId = await initiateCall({
          conversationId: entry.conversationId,
          peer: {
            id: entry.contact.id,
            username: entry.contact.username,
            displayName: entry.contact.displayName,
            avatarUrl: entry.contact.avatarUrl ?? null,
            phoneVerified: entry.contact.phoneVerified,
          },
          callType,
        });
        if (callId) {
          router.push(`/call/${callType}/${callId}`);
        } else {
          const err = useCallStore.getState().callError;
          if (err) {
            Alert.alert('Unable to Start Call', err);
            useCallStore.getState().clearError();
          }
        }
      } finally {
        setStartingCallId(null);
      }
    },
    [initiateCall, router, startingCallId],
  );

  const handleBulkClear = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await bulkDeleteLogs(filter, search);
      setClearModalVisible(false);
    } catch (err) {
      Alert.alert(
        'Clear Call Logs Failed',
        err instanceof Error ? err.message : 'Unable to clear call logs. Please try again.',
      );
    } finally {
      setDeleting(false);
    }
  };

  const keyExtractorCall = useCallback((item: CallLogEntry) => item.id, []);
  const handleRefreshCalls = useCallback(() => {
    void refreshCallLogs();
  }, [refreshCallLogs]);
  const handleEndReachedCalls = useCallback(() => {
    if (hasMore && !loading) void loadMore();
  }, [hasMore, loading, loadMore]);
  const handleOpenCallDetail = useCallback(
    (entry: CallLogEntry) => {
      router.push(`/calls/${entry.id}`);
    },
    [router],
  );
  const handleStartAudioCall = useCallback(
    (entry: CallLogEntry) => {
      void handleStartCall(entry, 'audio');
    },
    [handleStartCall],
  );
  const handleStartVideoCall = useCallback(
    (entry: CallLogEntry) => {
      void handleStartCall(entry, 'video');
    },
    [handleStartCall],
  );
  const renderCallItem = useCallback(
    ({ item }: { item: CallLogEntry }) => (
      <CallLogRow
        item={item}
        palette={palette}
        busyCall={startingCallId}
        onPressRow={handleOpenCallDetail}
        onPressAudio={handleStartAudioCall}
        onPressVideo={handleStartVideoCall}
      />
    ),
    [handleOpenCallDetail, handleStartAudioCall, handleStartVideoCall, palette, startingCallId],
  );

  const currentFilterCount = counts[filter] ?? logs.length;

  return (
    <GlassBackground>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <View style={[styles.header, { paddingHorizontal: layout.horizontalPadding }]}>
          <Text style={[styles.title, { color: palette.textPrimary }]}>Call Logs</Text>
          {logs.length > 0 ? (
            <Pressable
              onPress={() => setClearModalVisible(true)}
              style={[styles.clearChip, { backgroundColor: palette.errorSoft }]}
            >
              <Trash2 size={15} color={palette.error} />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.error }}>
                Clear ({currentFilterCount})
              </Text>
            </Pressable>
          ) : null}
        </View>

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
              placeholder="Search contact in calls…"
              placeholderTextColor={palette.textMuted}
              style={[styles.searchInput, { color: palette.textPrimary }]}
            />
            {search.length > 0 ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8} accessibilityLabel="Clear call search">
                <X size={16} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {FILTERS.map((f) => {
              const active = filter === f;
              return (
                <Pressable
                  key={f}
                  onPress={() => setFilter(f)}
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
                    {CALL_LOG_FILTER_LABELS[f]} ({counts[f] ?? 0})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <FlatList
          data={logs}
          keyExtractor={keyExtractorCall}
          initialNumToRender={16}
          maxToRenderPerBatch={12}
          updateCellsBatchingPeriod={30}
          windowSize={9}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={Platform.OS === 'android'}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefreshCalls}
              tintColor={palette.primary}
              colors={[palette.primary]}
              progressBackgroundColor={palette.bgElevated}
            />
          }
          onEndReached={handleEndReachedCalls}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? (
              <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={palette.primary} />
              </View>
            ) : undefined
          }
          contentContainerStyle={{
            paddingHorizontal: layout.horizontalPadding,
            paddingTop: 12,
            paddingBottom: getFloatingTabBarBottomSpace(insets.bottom),
            gap: 8,
          }}
          ListEmptyComponent={
            loading && logs.length === 0 ? (
              <CallLogListSkeleton count={6} />
            ) : error && logs.length === 0 ? (
              <SkeletonErrorState
                title="Couldn't Load Call Logs"
                message={error}
                onRetry={handleRefreshCalls}
              />
            ) : (
              <GlassCard style={styles.emptyCard}>
                <Phone size={28} color={palette.textMuted} />
                <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                  No calls matching “{CALL_LOG_FILTER_LABELS[filter]}”
                </Text>
                <Text style={{ fontSize: 13, color: palette.textSecondary, textAlign: 'center' }}>
                  Start an encrypted voice or video call from any conversation or contact.
                </Text>
              </GlassCard>
            )
          }
          renderItem={renderCallItem}
        />

        <Modal
          visible={clearModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setClearModalVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <GlassCard style={[styles.modalCard, { backgroundColor: palette.bgElevated }]} accentBorder>
              <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>
                Delete {CALL_LOG_FILTER_LABELS[filter]}?
              </Text>
              <Text style={{ fontSize: 13.5, color: palette.textSecondary, lineHeight: 20 }}>
                This removes {currentFilterCount} call log(s) strictly from your account without
                deleting chats or peer history.
              </Text>
              <View style={{ gap: 10, marginTop: 8 }}>
                <DangerButton
                  title={`Delete ${currentFilterCount} Call Log(s)`}
                  onPress={handleBulkClear}
                  loading={deleting}
                />
                <SecondaryButton title="Cancel" onPress={() => setClearModalVisible(false)} />
              </View>
            </GlassCard>
          </View>
        </Modal>
      </SafeAreaView>
    </GlassBackground>
  );
}

const CallLogRow = memo<{
  item: CallLogEntry;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
  busyCall: string | null;
  onPressRow: (entry: CallLogEntry) => void;
  onPressAudio: (entry: CallLogEntry) => void;
  onPressVideo: (entry: CallLogEntry) => void;
}>(({ item, palette, busyCall, onPressRow, onPressAudio, onPressVideo }) => {
  const callIcon =
    item.callStatus === 'missed' || item.callStatus === 'declined' ? (
      <PhoneMissed size={15} color={palette.error} />
    ) : item.direction === 'incoming' ? (
      <PhoneIncoming size={15} color={palette.success} />
    ) : (
      <PhoneOutgoing size={15} color={palette.primary} />
    );
  return (
  <Pressable
    onPress={() => onPressRow(item)}
    style={({ pressed }) => [
      styles.callRow,
      {
        backgroundColor: palette.glassCard,
        borderColor: palette.glassBorder,
        opacity: pressed ? 0.85 : 1,
      },
    ]}
  >
    <AvatarBadge
      username={item.contact.username}
      displayName={item.contact.displayName}
      avatarUrl={item.contact.avatarUrl}
      size={44}
      isOnline={item.contact.isOnline}
    />
    <View style={{ flex: 1 }}>
      <Text numberOfLines={1} style={[styles.peerName, { color: palette.textPrimary }]}>
        {item.contact.displayName?.trim() || `@${item.contact.username}`}
      </Text>
      <View style={styles.metaRow}>
        {callIcon}
        <Text
          style={{
            fontSize: 12.5,
            color:
              item.callStatus === 'missed' || item.callStatus === 'declined'
                ? palette.error
                : palette.textSecondary,
            fontWeight: '600',
          }}
        >
          {item.callStatus === 'completed'
            ? `${item.callType === 'video' ? 'Video' : 'Audio'} · ${formatCallLogDuration(item.durationSeconds)}`
            : `${item.callType === 'video' ? 'Video' : 'Audio'} · ${item.callStatus}`}
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted }}>
          · {formatConversationTimestamp(item.startedAt)}
        </Text>
      </View>
    </View>

    <Pressable
      disabled={busyCall !== null}
      onPress={() => onPressAudio(item)}
      style={[
        styles.quickBtn,
        { backgroundColor: palette.primarySoft, opacity: busyCall !== null ? 0.6 : 1 },
      ]}
      hitSlop={6}
      accessibilityLabel="Voice Call Back"
    >
      <Phone size={16} color={palette.primary} />
    </Pressable>
    <Pressable
      disabled={busyCall !== null}
      onPress={() => onPressVideo(item)}
      style={[
        styles.quickBtn,
        { backgroundColor: palette.primarySoft, opacity: busyCall !== null ? 0.6 : 1 },
      ]}
      hitSlop={6}
      accessibilityLabel="Video Call Back"
    >
      <Video size={16} color={palette.primary} />
    </Pressable>
  </Pressable>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.md,
  },
  title: { fontSize: 24, fontWeight: '800' },
  clearChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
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
  searchInput: { flex: 1, fontSize: 14 },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  callRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: SPACING.md,
    borderRadius: RADII.xl,
    borderWidth: 1,
  },
  peerName: { fontSize: 15, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  quickBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCard: { padding: SPACING.xxl, alignItems: 'center', gap: 10, marginTop: 32 },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { padding: SPACING.lg, gap: SPACING.md },
  modalTitle: { fontSize: 18, fontWeight: '800' },
});
