/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Trash2,
  Video,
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
  const layout = useResponsiveLayout();
  const {
    logs,
    counts,
    filter,
    search,
    loading,
    hasMore,
    setFilter,
    setSearch,
    loadCallLogs,
    loadMore,
    bulkDeleteLogs,
  } = useCallLogStore();
  const initiateCall = useCallStore((s) => s.initiateCall);

  const [clearModalVisible, setClearModalVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void loadCallLogs(true);
  }, [loadCallLogs]);

  const handleStartCall = async (entry: CallLogEntry, callType: 'audio' | 'video') => {
    const callId = await initiateCall({
      conversationId: entry.conversationId,
      peer: {
        id: entry.contact.id,
        username: entry.contact.username,
        phoneVerified: entry.contact.phoneVerified,
      },
      callType,
    });
    if (callId) {
      router.push(`/call/${callType}/${callId}`);
    }
  };

  const handleBulkClear = async () => {
    setDeleting(true);
    try {
      await bulkDeleteLogs(filter, search);
      setClearModalVisible(false);
    } finally {
      setDeleting(false);
    }
  };

  const renderCallIcon = (item: CallLogEntry) => {
    if (item.callStatus === 'missed' || item.callStatus === 'declined') {
      return <PhoneMissed size={15} color={palette.error} />;
    }
    if (item.direction === 'incoming') {
      return <PhoneIncoming size={15} color={palette.success} />;
    }
    return <PhoneOutgoing size={15} color={palette.primary} />;
  };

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
          keyExtractor={(item) => item.id}
          refreshing={loading}
          onRefresh={() => void loadCallLogs(true)}
          onEndReached={() => {
            if (hasMore) void loadMore();
          }}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{
            paddingHorizontal: layout.horizontalPadding,
            paddingTop: 12,
            paddingBottom: 32,
            gap: 8,
          }}
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator size="large" color={palette.primary} style={{ marginTop: 48 }} />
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
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push(`/calls/${item.id}`)}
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
                <Text style={[styles.peerName, { color: palette.textPrimary }]}>
                  {item.contact.displayName?.trim() || `@${item.contact.username}`}
                </Text>
                <View style={styles.metaRow}>
                  {renderCallIcon(item)}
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
                onPress={() => void handleStartCall(item, 'audio')}
                style={[styles.quickBtn, { backgroundColor: palette.primarySoft }]}
                hitSlop={6}
              >
                <Phone size={16} color={palette.primary} />
              </Pressable>
              <Pressable
                onPress={() => void handleStartCall(item, 'video')}
                style={[styles.quickBtn, { backgroundColor: palette.primarySoft }]}
                hitSlop={6}
              >
                <Video size={16} color={palette.primary} />
              </Pressable>
            </Pressable>
          )}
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
    width: 48,
    height: 48,
    borderRadius: 24,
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
