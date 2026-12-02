/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from 'lucide-react-native';
import Svg, { Rect } from 'react-native-svg';
import { getContactSafetyInfo, markContactDevicesVerified } from '../crypto/e2eeManager';
import { useAuthStore } from '../store/useAuthStore';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import { GlassCard, PrimaryButton, SecondaryButton } from './GlassPrimitives';
import { ModalContentSkeleton, SkeletonErrorState } from './SkeletonPrimitives';

export const SafetyVerificationModal: React.FC<{
  visible: boolean;
  peerUserId: string;
  peerUsername: string;
  onClose: () => void;
  onVerified?: () => void;
}> = ({ visible, peerUserId, peerUsername, onClose, onVerified }) => {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const myUserId = useAuthStore((s) => s.user?.id);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof getContactSafetyInfo>> | null>(null);

  const loadSafetyInfo = useCallback(() => {
    if (!visible || !myUserId || !peerUserId) return;
    setLoading(true);
    setError(null);
    getContactSafetyInfo(myUserId, peerUserId)
      .then((res) => setInfo(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load safety number.'))
      .finally(() => setLoading(false));
  }, [visible, myUserId, peerUserId]);

  useEffect(() => {
    loadSafetyInfo();
  }, [loadSafetyInfo]);

  const handleMarkVerified = async () => {
    if (!myUserId) return;
    setVerifying(true);
    try {
      await markContactDevicesVerified(myUserId, peerUserId);
      const updated = await getContactSafetyInfo(myUserId, peerUserId);
      setInfo(updated);
      onVerified?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  // Build deterministic 8x8 visual identity pattern from compactHex
  const hex = info?.compactHex ?? '0'.repeat(32);
  const cells: Array<{ x: number; y: number; active: boolean; shade: string }> = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const idx = (row * 4 + (col % 4)) % hex.length;
      const nibble = Number.parseInt(hex[idx] || '0', 16);
      cells.push({
        x: col * 14,
        y: row * 14,
        active: nibble % 2 === 1,
        shade: nibble >= 10 ? palette.primary : palette.primaryDark,
      });
    }
  }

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
              <ShieldCheck size={20} color={palette.primary} />
              <Text style={[styles.title, { color: palette.textPrimary }]}>
                Safety Number · @{peerUsername}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <X size={22} color={palette.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            {loading ? (
              <ModalContentSkeleton variant="safety" />
            ) : error ? (
              <SkeletonErrorState
                title="Safety Number Unavailable"
                message={error}
                onRetry={loadSafetyInfo}
              />
            ) : info ? (
              <>
                <View style={styles.qrCenter}>
                  <View
                    style={[
                      styles.qrFrame,
                      {
                        backgroundColor: palette.bgSecondary,
                        borderColor: palette.glassAccentBorder,
                      },
                    ]}
                  >
                    <Svg width={112} height={112} viewBox="0 0 112 112">
                      {cells.map((c, idx) =>
                        c.active ? (
                          <Rect
                            key={idx}
                            x={c.x + 1}
                            y={c.y + 1}
                            width={12}
                            height={12}
                            rx={3}
                            fill={c.shade}
                          />
                        ) : null,
                      )}
                    </Svg>
                  </View>
                </View>

                <View
                  style={[
                    styles.digitsBox,
                    { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
                  ]}
                >
                  <Text selectable style={[styles.digitsText, { color: palette.textPrimary }]}>
                    {info.safetyNumber}
                  </Text>
                </View>

                <Text style={[styles.helper, { color: palette.textSecondary }]}>
                  Compare these 60 digits or the visual pattern with @{peerUsername} on another
                  channel to verify end-to-end encryption keys.
                </Text>

                {info.peerDevices.some((d) => d.identityChanged) ? (
                  <View style={[styles.alertBanner, { backgroundColor: palette.warningSoft }]}>
                    <AlertTriangle size={18} color={palette.warning} />
                    <Text style={[styles.alertText, { color: palette.warning }]}>
                      Security key changed on one or more devices. Verify before continuing.
                    </Text>
                  </View>
                ) : null}

                <View style={{ gap: 8 }}>
                  <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>
                    ACTIVE PEER DEVICES ({info.peerDevices.length})
                  </Text>
                  {info.peerDevices.map((dev) => (
                    <View
                      key={dev.deviceId}
                      style={[
                        styles.deviceRow,
                        { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.devName, { color: palette.textPrimary }]}>
                          {dev.deviceName}
                        </Text>
                        <Text style={[styles.devFp, { color: palette.textMuted }]}>
                          {dev.deviceType} · {dev.fingerprint.slice(0, 16)}…
                        </Text>
                      </View>
                      {dev.verified ? (
                        <CheckCircle2 size={18} color={palette.success} />
                      ) : (
                        <Text style={{ fontSize: 12, color: palette.textMuted }}>Unverified</Text>
                      )}
                    </View>
                  ))}
                </View>

                <View style={styles.actions}>
                  <PrimaryButton
                    title={info.allVerified ? 'All Devices Verified' : 'Mark Contact Verified'}
                    onPress={handleMarkVerified}
                    loading={verifying}
                    disabled={info.allVerified}
                  />
                  <SecondaryButton title="Close" onPress={onClose} />
                </View>
              </>
            ) : null}
          </ScrollView>
        </GlassCard>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.62)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderTopLeftRadius: RADII.xxl,
    borderTopRightRadius: RADII.xxl,
    maxHeight: '88%',
    paddingBottom: SPACING.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.lg,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.xl,
    gap: SPACING.md,
  },
  qrCenter: {
    alignItems: 'center',
    marginVertical: 4,
  },
  qrFrame: {
    padding: 14,
    borderRadius: RADII.xl,
    borderWidth: 1,
  },
  digitsBox: {
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  digitsText: {
    fontFamily: 'Courier',
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 24,
    textAlign: 'center',
    letterSpacing: 1,
  },
  helper: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADII.md,
  },
  alertText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 10,
  },
  devName: {
    fontSize: 14,
    fontWeight: '600',
  },
  devFp: {
    fontSize: 12,
    marginTop: 2,
  },
  actions: {
    gap: 10,
    marginTop: 8,
  },
});
