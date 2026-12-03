/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  MessageSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Trash2,
  Video,
} from 'lucide-react-native';
import { formatCallLogDuration, type CallLogEntry } from '@aevra/shared';
import {
  AvatarBadge,
  DangerButton,
  GlassBackground,
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
} from '../../src/components/GlassPrimitives';
import { CallDetailSkeleton, SkeletonErrorState } from '../../src/components/SkeletonPrimitives';
import { api } from '../../src/services/api';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useCallLogStore } from '../../src/store/useCallLogStore';
import { useCallStore } from '../../src/store/useCallStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { RADII, SPACING } from '../../src/theme/tokens';
import { getAtHandle, getPrimaryDisplayName } from '../../src/utils/profile';
import { formatFullDateTime } from '../../src/utils/time';

export default function CallLogDetailScreen() {
  const { callLogId } = useLocalSearchParams<{ callLogId: string }>();
  const router = useRouter();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const palette = useThemeStore((s) => s.palette);
  const logs = useCallLogStore((s) => s.logs);
  const deleteSingleLog = useCallLogStore((s) => s.deleteSingleLog);
  const initiateCall = useCallStore((s) => s.initiateCall);

  const [entry, setEntry] = useState<CallLogEntry | null>(
    () => logs.find((l) => l.id === callLogId) ?? null,
  );
  const [loading, setLoading] = useState(!entry);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [callingType, setCallingType] = useState<'audio' | 'video' | null>(null);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)/calls');
      }
      return true;
    });
    return () => sub.remove();
  }, [router]);

  const loadEntry = useCallback(async () => {
    if (!callLogId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get<{ callLog: CallLogEntry }>(`/call-logs/${callLogId}`);
      setEntry(res.callLog);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load call details.');
    } finally {
      setLoading(false);
    }
  }, [callLogId]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadEntry();
    }
  }, [isAuthenticated, loadEntry]);

  if (!isHydrated) return null;
  if (!isAuthenticated) return <Redirect href="/(auth)/welcome" />;

  const handleDelete = () => {
    if (!entry || deleting) return;
    Alert.alert(
      'Delete Call Log',
      'Remove this entry strictly from your call history without affecting your messages?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteSingleLog(entry.id);
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/(tabs)/calls');
              }
            } catch (err) {
              Alert.alert('Unable to Delete', err instanceof Error ? err.message : 'Could not delete call log.');
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  const handleCallback = async (callType: 'audio' | 'video') => {
    if (!entry || callingType !== null) return;
    setCallingType(callType);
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
          Alert.alert('Call Unavailable', err);
          useCallStore.getState().clearError();
        }
      }
    } finally {
      setCallingType(null);
    }
  };

  return (
    <GlassBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <ScreenHeader
          title="Call Details"
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/calls'))}
          rightElement={
            entry ? (
              <Pressable
                disabled={deleting}
                onPress={handleDelete}
                hitSlop={8}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: palette.errorSoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: deleting ? 0.5 : 1,
                }}
                accessibilityLabel="Delete call log"
              >
                <Trash2 size={18} color={palette.error} />
              </Pressable>
            ) : null
          }
        />

        {loading && !entry ? (
          <CallDetailSkeleton />
        ) : !entry ? (
          <View style={{ padding: SPACING.lg }}>
            <SkeletonErrorState
              title="Call Log Unavailable"
              message={loadError ?? 'This call log entry could not be found.'}
              onRetry={() => void loadEntry()}
              onSecondaryAction={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/calls'))}
              secondaryLabel="Back to Calls"
            />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <GlassCard style={styles.profileCard} accentBorder>
              <AvatarBadge
                username={entry.contact.username}
                displayName={entry.contact.displayName}
                avatarUrl={entry.contact.avatarUrl}
                size={68}
                isOnline={entry.contact.isOnline}
              />
              <Text style={[styles.peerName, { color: palette.textPrimary }]}>
                {getPrimaryDisplayName(entry.contact)}
              </Text>
              {entry.contact.displayName && entry.contact.displayName !== entry.contact.username ? (
                <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: -6 }}>
                  {getAtHandle(entry.contact)}
                </Text>
              ) : null}
              <View style={styles.statusRow}>
                {entry.callStatus === 'missed' || entry.callStatus === 'declined' ? (
                  <PhoneMissed size={16} color={palette.error} />
                ) : entry.direction === 'incoming' ? (
                  <PhoneIncoming size={16} color={palette.success} />
                ) : (
                  <PhoneOutgoing size={16} color={palette.primary} />
                )}
                <Text style={{ color: palette.textSecondary, fontWeight: '600', fontSize: 14 }}>
                  {entry.direction.toUpperCase()} {entry.callType.toUpperCase()} · {entry.callStatus.toUpperCase()}
                </Text>
              </View>
            </GlassCard>

            <GlassCard style={styles.metaCard}>
              <DetailRow label="Started" value={formatFullDateTime(entry.startedAt)} palette={palette} />
              <DetailRow
                label="Answered"
                value={entry.answeredAt ? formatFullDateTime(entry.answeredAt) : 'Unanswered'}
                palette={palette}
              />
              <DetailRow label="Ended" value={formatFullDateTime(entry.endedAt)} palette={palette} />
              <DetailRow
                label="Duration"
                value={formatCallLogDuration(entry.durationSeconds)}
                palette={palette}
              />
            </GlassCard>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton
                title="Voice Call"
                onPress={() => void handleCallback('audio')}
                loading={callingType === 'audio'}
                disabled={callingType !== null}
                icon={<Phone size={16} color="#FFFFFF" />}
                style={{ flex: 1 }}
              />
              <SecondaryButton
                title="Video Call"
                onPress={() => void handleCallback('video')}
                loading={callingType === 'video'}
                disabled={callingType !== null}
                icon={<Video size={16} color={palette.primary} />}
                style={{ flex: 1 }}
              />
            </View>

            <SecondaryButton
              title="Open Encrypted Chat"
              onPress={() => router.push(`/chat/${entry.conversationId}`)}
              icon={<MessageSquare size={16} color={palette.primary} />}
            />

            <DangerButton title="Delete This Call Log" onPress={handleDelete} loading={deleting} />
          </ScrollView>
        )}
      </SafeAreaView>
    </GlassBackground>
  );
}

const DetailRow: React.FC<{
  label: string;
  value: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ label, value, palette }) => (
  <View style={styles.detailRow}>
    <Text style={{ fontSize: 13.5, color: palette.textSecondary, fontWeight: '600' }}>{label}</Text>
    <Text style={{ fontSize: 13.5, color: palette.textPrimary, fontWeight: '600' }}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { fontSize: 19, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  profileCard: { padding: SPACING.xl, alignItems: 'center', gap: 10 },
  peerName: { fontSize: 22, fontWeight: '800', marginTop: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaCard: { padding: SPACING.lg, gap: 12 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
