/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect } from 'react';
import {
  BackHandler,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react-native';
import { useAppUpdateStore } from '../store/useAppUpdateStore';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import {
  GlassCard,
  HeyvoLogoMark,
  PrimaryButton,
  SecondaryButton,
} from './GlassPrimitives';

function formatReleaseDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export const AppUpdateModal: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();

  const visible = useAppUpdateStore((s) => s.modalVisible);
  const update = useAppUpdateStore((s) => s.availableUpdate);
  const installStep = useAppUpdateStore((s) => s.installStep);
  const installProgress = useAppUpdateStore((s) => s.installProgress);
  const installMessage = useAppUpdateStore((s) => s.installMessage);
  const errorMessage = useAppUpdateStore((s) => s.errorMessage);
  const dismissLater = useAppUpdateStore((s) => s.dismissLater);
  const startInstall = useAppUpdateStore((s) => s.startInstall);
  const cancelInstall = useAppUpdateStore((s) => s.cancelInstall);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (update?.isMandatory) {
        return true; // Mandatory update cannot be dismissed via back button
      }
      void dismissLater();
      return true;
    });
    return () => sub.remove();
  }, [visible, update?.isMandatory, dismissLater]);

  if (!visible || !update) return null;

  const isBusy =
    installStep === 'downloading' || installStep === 'verifying';
  const progressPct = Math.round(installProgress * 100);
  const maxCardWidth = layout.isTablet ? 500 : Math.min(440, layout.width - 28);
  const maxCardHeight = Math.round(layout.height * 0.86);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!update.isMandatory) void dismissLater();
      }}
    >
      <View
        style={[
          styles.backdrop,
          {
            paddingTop: Math.max(20, insets.top + 12),
            paddingBottom: Math.max(20, insets.bottom + 12),
            paddingHorizontal: Math.max(14, insets.left, insets.right),
          },
        ]}
      >
        <GlassCard
          accentBorder
          style={[
            styles.card,
            {
              width: maxCardWidth,
              maxHeight: maxCardHeight,
              backgroundColor: palette.glassStrong,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <HeyvoLogoMark size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.badgeRow}>
                {update.isMandatory ? (
                  <View style={[styles.badge, { backgroundColor: palette.errorSoft }]}>
                    <AlertTriangle size={12} color={palette.error} />
                    <Text style={[styles.badgeText, { color: palette.error }]}>
                      REQUIRED UPDATE
                    </Text>
                  </View>
                ) : (
                  <View style={[styles.badge, { backgroundColor: palette.primarySoft }]}>
                    <Sparkles size={12} color={palette.primary} />
                    <Text style={[styles.badgeText, { color: palette.primary }]}>
                      UPDATE AVAILABLE
                    </Text>
                  </View>
                )}
              </View>
              <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={2}>
                {update.releaseName || `HEYVO v${update.latestVersion}`}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.versionCompareBox,
              { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
            ]}
          >
            <View style={styles.versionCol}>
              <Text style={[styles.versionLabel, { color: palette.textMuted }]}>Installed</Text>
              <Text style={[styles.versionVal, { color: palette.textPrimary }]}>
                v{update.installedVersion}
              </Text>
            </View>
            <ArrowRight size={16} color={palette.primary} />
            <View style={styles.versionCol}>
              <Text style={[styles.versionLabel, { color: palette.textMuted }]}>Latest</Text>
              <Text style={[styles.versionVal, { color: palette.primary }]}>
                v{update.latestVersion}
              </Text>
            </View>
            <View style={[styles.dateCol, { borderLeftColor: palette.borderSubtle }]}>
              <Text style={[styles.versionLabel, { color: palette.textMuted }]}>Released</Text>
              <Text style={[styles.dateVal, { color: palette.textSecondary }]}>
                {formatReleaseDate(update.releaseDate)}
              </Text>
            </View>
          </View>

          <ScrollView
            style={styles.notesScroll}
            contentContainerStyle={{ gap: 10 }}
            showsVerticalScrollIndicator
          >
            <Text style={{ fontSize: 13.5, lineHeight: 19, color: palette.textSecondary }}>
              {update.summary}
            </Text>

            {update.features.length > 0 ? (
              <View style={{ gap: 6 }}>
                <View style={styles.sectionHead}>
                  <CheckCircle2 size={14} color={palette.primary} />
                  <Text style={[styles.sectionLabel, { color: palette.textPrimary }]}>
                    What&apos;s New
                  </Text>
                </View>
                {update.features.map((feat, i) => (
                  <Text
                    key={`feat-${i}`}
                    style={[styles.bulletText, { color: palette.textSecondary }]}
                  >
                    • {feat}
                  </Text>
                ))}
              </View>
            ) : null}

            {update.fixes.length > 0 ? (
              <View style={{ gap: 6 }}>
                <View style={styles.sectionHead}>
                  <Wrench size={14} color={palette.success} />
                  <Text style={[styles.sectionLabel, { color: palette.textPrimary }]}>
                    Fixes & Security
                  </Text>
                </View>
                {update.fixes.map((fix, i) => (
                  <Text
                    key={`fix-${i}`}
                    style={[styles.bulletText, { color: palette.textSecondary }]}
                  >
                    • {fix}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={[styles.safetyNote, { backgroundColor: palette.primarySoft }]}>
              <ShieldCheck size={14} color={palette.primary} />
              <Text style={{ flex: 1, fontSize: 12, color: palette.textSecondary, lineHeight: 16 }}>
                {Platform.OS === 'android'
                  ? 'Verified via package signature check & Android installer. Accounts, chats, and settings stay intact.'
                  : 'Redirects to the official Apple distribution channel. Accounts, chats, and settings stay intact.'}
              </Text>
            </View>
          </ScrollView>

          {isBusy || installMessage ? (
            <View style={{ gap: 6 }}>
              <View style={styles.progressHeader}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: palette.textPrimary, flex: 1 }}>
                  {installMessage ?? 'Preparing update…'}
                </Text>
                {installStep === 'downloading' ? (
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.primary }}>
                    {progressPct}%
                  </Text>
                ) : null}
              </View>
              {installStep === 'downloading' ? (
                <View style={[styles.progressTrack, { backgroundColor: palette.bgSecondary }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: palette.primary,
                        width: `${Math.max(4, progressPct)}%`,
                      },
                    ]}
                  />
                </View>
              ) : null}
            </View>
          ) : null}

          {errorMessage ? (
            <View style={[styles.errBox, { backgroundColor: palette.errorSoft }]}>
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: palette.error }}>
                {errorMessage}
              </Text>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            {!update.isMandatory ? (
              <SecondaryButton
                title={isBusy ? 'Cancel' : 'Later'}
                onPress={() => (isBusy ? void cancelInstall() : void dismissLater())}
                style={{ flex: 1 }}
              />
            ) : isBusy ? (
              <SecondaryButton
                title="Cancel"
                onPress={() => void cancelInstall()}
                style={{ flex: 1 }}
              />
            ) : null}

            <PrimaryButton
              title={
                errorMessage
                  ? 'Retry Update'
                  : installStep === 'permission_required'
                    ? 'Continue Install'
                    : 'Update Now'
              }
              icon={
                errorMessage ? (
                  <RefreshCw size={16} color="#FFFFFF" />
                ) : (
                  <Download size={16} color="#FFFFFF" />
                )
              }
              loading={isBusy}
              disabled={isBusy}
              onPress={() => void startInstall()}
              style={{ flex: 1.4 }}
            />
          </View>
        </GlassCard>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  badgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  versionCompareBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 8,
  },
  versionCol: {
    gap: 2,
  },
  dateCol: {
    borderLeftWidth: 1,
    paddingLeft: 10,
    gap: 2,
  },
  versionLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  versionVal: {
    fontSize: 14,
    fontWeight: '800',
  },
  dateVal: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  notesScroll: {
    maxHeight: 230,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  bulletText: {
    fontSize: 13,
    lineHeight: 18,
    paddingLeft: 4,
  },
  safetyNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADII.md,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  errBox: {
    padding: 10,
    borderRadius: RADII.md,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
});
