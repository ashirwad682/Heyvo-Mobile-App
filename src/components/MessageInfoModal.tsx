/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, CheckCheck, Info, Lock, Pencil, Timer, X } from 'lucide-react-native';
import type { MessageInfoResponse } from '@aevra/shared';
import { api } from '../services/api';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import { formatFullDateTime } from '../utils/time';
import { GlassCard, SecondaryButton } from './GlassPrimitives';
import { ModalContentSkeleton, SkeletonErrorState } from './SkeletonPrimitives';

export const MessageInfoModal: React.FC<{
  visible: boolean;
  messageId: string | null;
  onClose: () => void;
}> = ({ visible, messageId, onClose }) => {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<MessageInfoResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadInfo = useCallback(() => {
    if (!visible || !messageId) return;
    setLoading(true);
    setError(null);
    api
      .get<MessageInfoResponse>(`/messages/${messageId}/info`)
      .then((res) => setInfo(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to fetch message info.'))
      .finally(() => setLoading(false));
  }, [visible, messageId]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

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
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <X size={22} color={palette.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            {loading ? (
              <ModalContentSkeleton variant="info" />
            ) : error ? (
              <SkeletonErrorState
                title="Message Info Unavailable"
                message={error}
                onRetry={loadInfo}
              />
            ) : info ? (
              <>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
                  ]}
                >
                  <Row
                    icon={<Check size={16} color={palette.textSecondary} />}
                    label="Sent"
                    value={formatFullDateTime(info.sentAt)}
                    palette={palette}
                  />
                  <Row
                    icon={<CheckCheck size={16} color={palette.textSecondary} />}
                    label="Delivered"
                    value={info.deliveredAt ? formatFullDateTime(info.deliveredAt) : 'Pending'}
                    palette={palette}
                  />
                  <Row
                    icon={<CheckCheck size={16} color={palette.primary} />}
                    label="Read"
                    value={info.seenAt ? formatFullDateTime(info.seenAt) : 'Not read yet'}
                    palette={palette}
                  />
                  {info.isEdited ? (
                    <Row
                      icon={<Pencil size={15} color={palette.primary} />}
                      label={`Edited (${info.editCount}×)`}
                      value={formatFullDateTime(info.editedAt)}
                      palette={palette}
                    />
                  ) : null}
                  {info.expiresAt ? (
                    <Row
                      icon={<Timer size={15} color={palette.warning} />}
                      label="Expires At"
                      value={formatFullDateTime(info.expiresAt)}
                      palette={palette}
                    />
                  ) : null}
                </View>

                {info.receipts.length > 0 ? (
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
                          @{r.recipientUsername} · {r.recipientDeviceId.slice(0, 8)}…
                        </Text>
                        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                          Delivered: {r.deliveredAt ? formatFullDateTime(r.deliveredAt) : 'Pending'}
                        </Text>
                        <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                          Read: {r.seenAt ? formatFullDateTime(r.seenAt) : 'Pending'}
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
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ icon, label, value, palette }) => (
  <View style={styles.row}>
    <View style={styles.rowLeft}>
      {icon}
      <Text style={[styles.rowLabel, { color: palette.textSecondary }]}>{label}</Text>
    </View>
    <Text style={[styles.rowValue, { color: palette.textPrimary }]}>{value}</Text>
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
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 17, fontWeight: '700' },
  content: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xl, gap: 12 },
  card: {
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 10,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { fontSize: 14, fontWeight: '600' },
  rowValue: { fontSize: 13, fontWeight: '500', textAlign: 'right', flexShrink: 1 },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  deviceTitle: { fontSize: 14, fontWeight: '700' },
  cipherBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
});
