/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertCircle, Check, CheckCheck, Clock, Info, Lock, Pencil, Timer, Users, X } from 'lucide-react-native';
import type { MessageInfoResponse } from '@aevra/shared';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { useChatStore, type ChatMessageItem } from '../store/useChatStore';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import { formatFullDateTime } from '../utils/time';
import { GlassCard, SecondaryButton } from './GlassPrimitives';
import { ModalContentSkeleton, SkeletonErrorState } from './SkeletonPrimitives';

function resolveStatusBadge(
  status: string | null | undefined,
  palette: ReturnType<typeof useThemeStore.getState>['palette'],
): { label: 'Pending' | 'Sent' | 'Delivered' | 'Seen' | 'Failed'; color: string; bg: string } {
  switch (status) {
    case 'read':
    case 'seen':
      return { label: 'Seen', color: '#059669', bg: 'rgba(16, 185, 129, 0.14)' };
    case 'delivered':
      return { label: 'Delivered', color: palette.primary, bg: palette.primarySoft };
    case 'pending':
    case 'sending':
      return { label: 'Pending', color: palette.warning, bg: 'rgba(245, 158, 11, 0.14)' };
    case 'failed':
      return { label: 'Failed', color: palette.error, bg: 'rgba(239, 68, 68, 0.14)' };
    default:
      return { label: 'Sent', color: palette.textSecondary, bg: palette.bgSecondary };
  }
}

export const MessageInfoModal: React.FC<{
  visible: boolean;
  messageId: string | null;
  conversationId?: string | null;
  onClose: () => void;
}> = ({ visible, messageId, conversationId, onClose }) => {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const messagesByConversation = useChatStore((s) => s.messagesByConversation);

  const liveItem: ChatMessageItem | null = useMemo(() => {
    if (!messageId) return null;
    if (conversationId) {
      return (messagesByConversation[conversationId] ?? []).find((m) => m.record.id === messageId) ?? null;
    }
    for (const items of Object.values(messagesByConversation)) {
      const found = items.find((m) => m.record.id === messageId);
      if (found) return found;
    }
    return null;
  }, [messageId, conversationId, messagesByConversation]);

  const liveRecord = liveItem?.record ?? null;
  const isLocalOnly =
    Boolean(messageId && messageId.startsWith('local-')) ||
    (liveRecord?.deliveryStatus as string | undefined) === 'pending' ||
    (liveRecord?.deliveryStatus as string | undefined) === 'sending' ||
    (liveRecord?.deliveryStatus as string | undefined) === 'failed';

  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<MessageInfoResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadInfo = useCallback(
    (background = false) => {
      if (!visible || !messageId) return;
      if (isLocalOnly) {
        setLoading(false);
        setError(null);
        setInfo(null);
        return;
      }
      if (!background) setLoading(true);
      setError(null);
      api
        .get<MessageInfoResponse>(`/messages/${messageId}/info`)
        .then((res) => setInfo(res))
        .catch((err) => {
          if (!background) {
            setError(err instanceof Error ? err.message : 'Unable to fetch message info.');
          }
        })
        .finally(() => {
          if (!background) setLoading(false);
        });
    },
    [visible, messageId, isLocalOnly],
  );

  // Initial fetch & automatic refresh whenever the store's live record changes (status, edits, deletes)
  useEffect(() => {
    if (!visible || !messageId) {
      setInfo(null);
      setError(null);
      return;
    }
    loadInfo(Boolean(info && info.messageId === messageId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visible,
    messageId,
    isLocalOnly,
    liveRecord?.deliveryStatus,
    liveRecord?.deliveredAt,
    liveRecord?.readAt,
    liveRecord?.seenAt,
    liveRecord?.editedAt,
    liveRecord?.deletedAt,
  ]);

  // Direct Socket.IO updates while Message Info modal is open
  useEffect(() => {
    if (!visible || !messageId || isLocalOnly) return;
    const sock = getSocket();
    if (!sock) return;

    const refreshOnMatch = (payload?: { messageId?: string }) => {
      if (payload?.messageId === messageId) {
        loadInfo(true);
      }
    };

    sock.on('message:delivered', refreshOnMatch);
    sock.on('message:read', refreshOnMatch);
    sock.on('message:seen', refreshOnMatch);
    sock.on('message:read-receipt', refreshOnMatch);
    sock.on('message:edited', refreshOnMatch);
    sock.on('message:deleted', refreshOnMatch);

    return () => {
      sock.off('message:delivered', refreshOnMatch);
      sock.off('message:read', refreshOnMatch);
      sock.off('message:seen', refreshOnMatch);
      sock.off('message:read-receipt', refreshOnMatch);
      sock.off('message:edited', refreshOnMatch);
      sock.off('message:deleted', refreshOnMatch);
    };
  }, [visible, messageId, isLocalOnly, loadInfo]);

  const effectiveStatus = info?.deliveryStatus ?? liveRecord?.deliveryStatus ?? 'sent';
  const statusMeta = resolveStatusBadge(effectiveStatus, palette);
  const sentAt = isLocalOnly ? null : info?.sentAt ?? liveRecord?.sentAt ?? null;
  const deliveredAt = info?.deliveredAt ?? liveRecord?.deliveredAt ?? null;
  const seenAt = info?.seenAt ?? liveRecord?.seenAt ?? liveRecord?.readAt ?? null;
  const isEdited = info?.isEdited ?? liveRecord?.isEdited ?? false;
  const editedAt = info?.editedAt ?? liveRecord?.editedAt ?? null;
  const editCount = info?.editCount ?? liveRecord?.editCount ?? 0;
  const expiresAt = info?.expiresAt ?? liveRecord?.expiresAt ?? null;
  const participants = info?.participants ?? [];
  const showParticipantBreakdown = participants.length > 1 || info?.conversationType === 'group';

  const previewText = liveRecord?.deletedAt || liveRecord?.messageMetadata?.isDeletedForEveryone
    ? 'This message was deleted'
    : liveItem?.decrypted?.text ||
      (liveItem?.decrypted?.attachments?.length ? 'Encrypted media attachment' : null);

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <GlassCard
          style={[
            styles.sheet,
            {
              backgroundColor: palette.bgElevated,
              paddingBottom: Math.max(SPACING.xl, insets.bottom + 12),
              maxWidth: layout.isTablet ? 540 : undefined,
              width: '100%',
              alignSelf: 'center',
            },
          ]}
          accentBorder
        >
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Info size={20} color={palette.primary} />
              <Text style={[styles.title, { color: palette.textPrimary }]}>Message Info</Text>
              <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                <Text style={[styles.statusBadgeText, { color: statusMeta.color }]}>
                  {statusMeta.label}
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close message info">
              <X size={22} color={palette.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            {previewText ? (
              <View
                style={[
                  styles.card,
                  { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
                ]}
              >
                <Text
                  numberOfLines={3}
                  style={{ fontSize: 13.5, lineHeight: 19, color: palette.textPrimary }}
                >
                  {previewText}
                </Text>
              </View>
            ) : null}

            {loading ? (
              <ModalContentSkeleton variant="info" />
            ) : error ? (
              <SkeletonErrorState
                title="Message Info Unavailable"
                message={error}
                onRetry={() => loadInfo(false)}
              />
            ) : info || isLocalOnly ? (
              <>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
                  ]}
                >
                  <Row
                    icon={
                      <CheckCheck
                        size={16}
                        color={seenAt ? '#059669' : palette.textMuted}
                      />
                    }
                    label="Read / Seen"
                    value={seenAt ? formatFullDateTime(seenAt) : 'Not read yet'}
                    badgeLabel={seenAt ? 'Seen' : 'Not read yet'}
                    badgeBg={seenAt ? 'rgba(16, 185, 129, 0.14)' : palette.bgElevated}
                    badgeColor={seenAt ? '#059669' : palette.textMuted}
                    palette={palette}
                  />
                  <Row
                    icon={
                      <CheckCheck
                        size={16}
                        color={deliveredAt ? palette.primary : palette.textMuted}
                      />
                    }
                    label="Delivered"
                    value={
                      deliveredAt
                        ? formatFullDateTime(deliveredAt)
                        : (effectiveStatus as string) === 'failed'
                          ? 'Failed to deliver'
                          : 'Pending delivery'
                    }
                    badgeLabel={
                      deliveredAt
                        ? 'Delivered'
                        : (effectiveStatus as string) === 'failed'
                          ? 'Failed'
                          : 'Pending delivery'
                    }
                    badgeBg={
                      deliveredAt
                        ? palette.primarySoft
                        : (effectiveStatus as string) === 'failed'
                          ? 'rgba(239, 68, 68, 0.14)'
                          : palette.bgElevated
                    }
                    badgeColor={
                      deliveredAt
                        ? palette.primary
                        : (effectiveStatus as string) === 'failed'
                          ? palette.error
                          : palette.textMuted
                    }
                    palette={palette}
                  />
                  <Row
                    icon={
                      (effectiveStatus as string) === 'failed' ? (
                        <AlertCircle size={16} color={palette.error} />
                      ) : isLocalOnly ? (
                        <Clock size={16} color={palette.warning} />
                      ) : (
                        <Check size={16} color={palette.textSecondary} />
                      )
                    }
                    label="Sent"
                    value={
                      sentAt
                        ? formatFullDateTime(sentAt)
                        : (effectiveStatus as string) === 'failed'
                          ? 'Failed to send'
                          : 'Pending server confirmation'
                    }
                    palette={palette}
                  />
                  {isEdited ? (
                    <Row
                      icon={<Pencil size={15} color={palette.primary} />}
                      label={`Edited (${editCount || 1}×)`}
                      value={editedAt ? formatFullDateTime(editedAt) : 'Edited'}
                      palette={palette}
                    />
                  ) : null}
                  {expiresAt ? (
                    <Row
                      icon={<Timer size={15} color={palette.warning} />}
                      label="Expires At"
                      value={formatFullDateTime(expiresAt)}
                      palette={palette}
                    />
                  ) : null}
                </View>

                {showParticipantBreakdown ? (
                  <View style={{ gap: 8 }}>
                    <View style={styles.sectionHeaderRow}>
                      <Users size={13} color={palette.textMuted} />
                      <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
                        PARTICIPANTS ({participants.length})
                      </Text>
                    </View>
                    {participants.map((p) => (
                      <View
                        key={p.userId}
                        style={[
                          styles.card,
                          {
                            backgroundColor: palette.bgSecondary,
                            borderColor: palette.borderSubtle,
                          },
                        ]}
                      >
                        <Text style={[styles.deviceTitle, { color: palette.textPrimary }]}>
                          {p.displayName || `@${p.username}`}
                        </Text>
                        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                          Read / Seen: {p.seenAt ? formatFullDateTime(p.seenAt) : 'Not read yet'}
                        </Text>
                        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                          Delivered: {p.deliveredAt ? formatFullDateTime(p.deliveredAt) : 'Pending delivery'}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {info && Array.isArray(info.receipts) && info.receipts.length > 0 ? (
                  <View style={{ gap: 8 }}>
                    <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
                      RECIPIENT DEVICE RECEIPTS ({info.receipts.length})
                    </Text>
                    {info.receipts.map((r) => (
                      <View
                        key={r.recipientDeviceId}
                        style={[
                          styles.card,
                          {
                            backgroundColor: palette.bgSecondary,
                            borderColor: palette.borderSubtle,
                          },
                        ]}
                      >
                        <Text style={[styles.deviceTitle, { color: palette.textPrimary }]}>
                          @{r.recipientUsername} · {String(r.recipientDeviceId || '').slice(0, 8)}…
                        </Text>
                        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                          Delivered: {r.deliveredAt ? formatFullDateTime(r.deliveredAt) : 'Pending delivery'}
                        </Text>
                        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                          Read: {r.seenAt ? formatFullDateTime(r.seenAt) : 'Not read yet'}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                <View style={styles.cipherBadge}>
                  <Lock size={14} color={palette.primary} />
                  <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                    Server stores ciphertext metadata only (`aevra-x3dh-dr-v1`).
                  </Text>
                </View>
              </>
            ) : null}
            <SecondaryButton title="Close" onPress={onClose} style={{ marginTop: 8 }} />
          </ScrollView>
        </GlassCard>
      </View>
    </Modal>
  );
};

const Row: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  badgeLabel?: string;
  badgeBg?: string;
  badgeColor?: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ icon, label, value, badgeLabel, badgeBg, badgeColor, palette }) => (
  <View style={styles.rowWrap}>
    <View style={styles.row}>
      <View style={styles.rowLeft}>
        {icon}
        <Text style={[styles.rowLabel, { color: palette.textSecondary }]}>{label}</Text>
      </View>
      {badgeLabel ? (
        <View style={[styles.miniBadge, { backgroundColor: badgeBg }]}>
          <Text style={[styles.miniBadgeText, { color: badgeColor }]}>{badgeLabel}</Text>
        </View>
      ) : null}
    </View>
    <Text style={[styles.rowValueLeft, { color: palette.textPrimary }]}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.62)', justifyContent: 'flex-end' },
  sheet: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderTopLeftRadius: RADII.xxl,
    borderTopRightRadius: RADII.xxl,
    maxHeight: '85%',
    paddingBottom: SPACING.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.lg,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { fontSize: 17, fontWeight: '700' },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: RADII.pill },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  content: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xl, gap: 12 },
  card: {
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 10,
  },
  rowWrap: { gap: 3 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { fontSize: 13.5, fontWeight: '700' },
  rowValueLeft: { fontSize: 12.5, fontWeight: '500', paddingLeft: 24 },
  miniBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADII.pill },
  miniBadgeText: { fontSize: 10.5, fontWeight: '700' },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  deviceTitle: { fontSize: 14, fontWeight: '700' },
  cipherBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
});
