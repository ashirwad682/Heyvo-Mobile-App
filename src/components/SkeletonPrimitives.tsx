/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { AlertCircle, RefreshCw } from 'lucide-react-native';
import { useThermalStore } from '../store/useThermalStore';
import { useThemeStore } from '../store/useThemeStore';
import { RADII, SPACING } from '../theme/tokens';
import { GlassCard, HeyvoLogoMark, PrimaryButton, SecondaryButton } from './GlassPrimitives';

/**
 * Shared native-driver opacity pulse hook so an entire skeleton tree animates
 * on a single driver loop and automatically stops under Reduce Motion or
 * thermal/low-power throttling.
 */
export function useSkeletonPulse(): Animated.Value | null {
  const throttled = useThermalStore((s) => s.shouldThrottleMedia());
  const [reduceMotion, setReduceMotion] = useState(false);
  const pulse = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    let active = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      void AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (active) setReduceMotion(Boolean(enabled));
        })
        .catch(() => undefined);
    }
    const sub =
      typeof AccessibilityInfo?.addEventListener === 'function'
        ? AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
            if (active) setReduceMotion(Boolean(enabled));
          })
        : null;
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (throttled || reduceMotion) {
      pulse.setValue(0.6);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 780,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.42,
          duration: 780,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion, throttled]);

  return throttled || reduceMotion ? null : pulse;
}

export const SkeletonBone: React.FC<{
  width?: DimensionValue;
  height: number;
  borderRadius?: number;
  pulse?: Animated.Value | null;
  tint?: string;
  style?: StyleProp<ViewStyle>;
}> = ({ width = '100%', height, borderRadius = 8, pulse, tint, style }) => {
  const palette = useThemeStore((s) => s.palette);
  const fill =
    tint ??
    (palette.mode === 'dark' ? 'rgba(148, 163, 184, 0.18)' : 'rgba(148, 163, 184, 0.28)');

  return (
    <Animated.View
      importantForAccessibility="no"
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: fill,
          opacity: pulse ?? 0.6,
        },
        style,
      ]}
    />
  );
};

export const SkeletonErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  onSecondaryAction?: () => void;
  secondaryLabel?: string;
}> = ({
  title = 'Unable to Load Content',
  message,
  onRetry,
  retryLabel = 'Retry',
  onSecondaryAction,
  secondaryLabel = 'Go Back',
}) => {
  const palette = useThemeStore((s) => s.palette);
  return (
    <GlassCard style={styles.errorCard} accentBorder>
      <View style={[styles.errorIconWrap, { backgroundColor: palette.errorSoft }]}>
        <AlertCircle size={24} color={palette.error} />
      </View>
      <Text style={[styles.errorTitle, { color: palette.textPrimary }]}>{title}</Text>
      <Text style={[styles.errorMessage, { color: palette.textSecondary }]}>{message}</Text>
      <View style={styles.errorActions}>
        {onRetry ? (
          <PrimaryButton
            title={retryLabel}
            onPress={onRetry}
            icon={<RefreshCw size={15} color="#FFFFFF" />}
            style={{ minWidth: 132 }}
          />
        ) : null}
        {onSecondaryAction ? (
          <SecondaryButton title={secondaryLabel} onPress={onSecondaryAction} />
        ) : null}
      </View>
    </GlassCard>
  );
};

export const AppBootSkeleton: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading HEYVO encrypted workspace"
      style={styles.bootWrap}
    >
      <HeyvoLogoMark size={68} />
      <Text style={[styles.bootBrand, { color: palette.textPrimary }]}>HEYVO</Text>
      <View style={styles.bootPreviewWrap}>
        <GlassCard style={styles.bootCard}>
          <View style={styles.rowGap}>
            <SkeletonBone width={42} height={42} borderRadius={21} pulse={pulse} />
            <View style={{ flex: 1, gap: 7 }}>
              <SkeletonBone width="52%" height={13} borderRadius={6} pulse={pulse} />
              <SkeletonBone width="78%" height={11} borderRadius={5} pulse={pulse} />
            </View>
          </View>
          <SkeletonBone width="90%" height={11} borderRadius={5} pulse={pulse} />
        </GlassCard>
      </View>
    </View>
  );
};

export const ConversationListSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading conversations"
      style={styles.listStack}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.convRowSkeleton,
            {
              backgroundColor: palette.glassCard,
              borderColor: palette.glassBorder,
            },
          ]}
        >
          <SkeletonBone width={48} height={48} borderRadius={24} pulse={pulse} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={styles.betweenRow}>
              <SkeletonBone width={idx % 2 === 0 ? '48%' : '38%'} height={14} borderRadius={6} pulse={pulse} />
              <SkeletonBone width={42} height={10} borderRadius={5} pulse={pulse} />
            </View>
            <View style={styles.betweenRow}>
              <SkeletonBone width={idx % 3 === 0 ? '72%' : '62%'} height={11} borderRadius={5} pulse={pulse} />
              {idx < 2 ? <SkeletonBone width={18} height={18} borderRadius={9} pulse={pulse} /> : null}
            </View>
          </View>
        </View>
      ))}
    </View>
  );
};

const MESSAGE_SKELETON_SPEC = [
  { mine: false, lines: ['68%', '46%'] },
  { mine: true, lines: ['56%'] },
  { mine: false, lines: ['74%', '60%'] },
  { mine: true, lines: ['66%', '38%'] },
  { mine: false, lines: ['52%'] },
  { mine: true, lines: ['70%', '50%'] },
] as const;

export const ChatMessagesSkeleton: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading encrypted messages"
      style={styles.messagesStack}
    >
      <SkeletonBone width={76} height={22} borderRadius={11} pulse={pulse} style={{ alignSelf: 'center', marginVertical: 4 }} />
      {MESSAGE_SKELETON_SPEC.map((spec, idx) => (
        <View
          key={idx}
          style={[
            styles.msgBubbleSkeleton,
            spec.mine
              ? {
                  alignSelf: 'flex-end',
                  backgroundColor: palette.primarySoft,
                  borderBottomRightRadius: 4,
                }
              : {
                  alignSelf: 'flex-start',
                  backgroundColor: palette.glassCard,
                  borderColor: palette.glassBorder,
                  borderWidth: 1,
                  borderBottomLeftRadius: 4,
                },
          ]}
        >
          {spec.lines.map((w, lineIdx) => (
            <SkeletonBone
              key={lineIdx}
              width={w}
              height={12}
              borderRadius={6}
              pulse={pulse}
              tint={
                spec.mine
                  ? palette.mode === 'dark'
                    ? 'rgba(96, 165, 250, 0.25)'
                    : 'rgba(37, 99, 235, 0.20)'
                  : undefined
              }
            />
          ))}
          <SkeletonBone width={42} height={8} borderRadius={4} pulse={pulse} style={{ alignSelf: 'flex-end', marginTop: 2 }} />
        </View>
      ))}
    </View>
  );
};

export const ChatThreadSkeleton: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading conversation thread"
      style={styles.threadShell}
    >
      <View
        style={[
          styles.threadHeaderSkeleton,
          { backgroundColor: palette.glassStrong, borderColor: palette.glassBorder },
        ]}
      >
        <SkeletonBone width={24} height={24} borderRadius={12} pulse={pulse} />
        <SkeletonBone width={38} height={38} borderRadius={19} pulse={pulse} />
        <View style={{ flex: 1, gap: 6 }}>
          <SkeletonBone width="52%" height={14} borderRadius={6} pulse={pulse} />
          <SkeletonBone width="34%" height={10} borderRadius={5} pulse={pulse} />
        </View>
        <SkeletonBone width={78} height={34} borderRadius={17} pulse={pulse} />
      </View>

      <View style={{ flex: 1, paddingHorizontal: SPACING.md, justifyContent: 'flex-end' }}>
        <ChatMessagesSkeleton />
      </View>

      <View
        style={[
          styles.threadComposerSkeleton,
          { backgroundColor: palette.glassStrong, borderTopColor: palette.borderSubtle },
        ]}
      >
        <SkeletonBone width={42} height={42} borderRadius={21} pulse={pulse} />
        <SkeletonBone width="68%" height={42} borderRadius={21} pulse={pulse} style={{ flex: 1 }} />
        <SkeletonBone width={42} height={42} borderRadius={21} pulse={pulse} />
      </View>
    </View>
  );
};

export const CallLogListSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading call history"
      style={styles.listStack}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.callRowSkeleton,
            { backgroundColor: palette.glassCard, borderColor: palette.glassBorder },
          ]}
        >
          <SkeletonBone width={44} height={44} borderRadius={22} pulse={pulse} />
          <View style={{ flex: 1, gap: 7 }}>
            <SkeletonBone width={idx % 2 === 0 ? '46%' : '56%'} height={14} borderRadius={6} pulse={pulse} />
            <SkeletonBone width="64%" height={11} borderRadius={5} pulse={pulse} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <SkeletonBone width={36} height={36} borderRadius={18} pulse={pulse} />
            <SkeletonBone width={36} height={36} borderRadius={18} pulse={pulse} />
          </View>
        </View>
      ))}
    </View>
  );
};

export const CallDetailSkeleton: React.FC = () => {
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading call details"
      style={styles.detailWrap}
    >
      <GlassCard style={styles.detailCard} accentBorder>
        <SkeletonBone width={68} height={68} borderRadius={34} pulse={pulse} />
        <SkeletonBone width={148} height={18} borderRadius={7} pulse={pulse} />
        <SkeletonBone width={96} height={12} borderRadius={6} pulse={pulse} />
        <SkeletonBone width={180} height={12} borderRadius={6} pulse={pulse} />
      </GlassCard>

      <GlassCard style={styles.detailInfoCard}>
        <SkeletonBone width="60%" height={13} borderRadius={6} pulse={pulse} />
        <SkeletonBone width="82%" height={13} borderRadius={6} pulse={pulse} />
        <SkeletonBone width="52%" height={13} borderRadius={6} pulse={pulse} />
      </GlassCard>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <SkeletonBone width="48%" height={46} borderRadius={14} pulse={pulse} style={{ flex: 1 }} />
        <SkeletonBone width="48%" height={46} borderRadius={14} pulse={pulse} style={{ flex: 1 }} />
      </View>
    </View>
  );
};

export const ContactLookupSkeleton: React.FC = () => {
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Searching HEYVO directory"
    >
      <GlassCard style={styles.lookupCard} accentBorder>
        <View style={styles.rowGap}>
          <SkeletonBone width={54} height={54} borderRadius={27} pulse={pulse} />
          <View style={{ flex: 1, gap: 7 }}>
            <SkeletonBone width="52%" height={16} borderRadius={6} pulse={pulse} />
            <SkeletonBone width="34%" height={12} borderRadius={5} pulse={pulse} />
            <SkeletonBone width="68%" height={11} borderRadius={5} pulse={pulse} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SkeletonBone width="44%" height={42} borderRadius={12} pulse={pulse} style={{ flex: 2 }} />
          <SkeletonBone width="24%" height={42} borderRadius={12} pulse={pulse} style={{ flex: 1 }} />
          <SkeletonBone width="24%" height={42} borderRadius={12} pulse={pulse} style={{ flex: 1 }} />
        </View>
      </GlassCard>
    </View>
  );
};

export const SettingsListSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading settings items"
      style={{ gap: 10 }}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.settingsRowSkeleton,
            { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
          ]}
        >
          <SkeletonBone width={28} height={28} borderRadius={8} pulse={pulse} />
          <View style={{ flex: 1, gap: 6 }}>
            <SkeletonBone width={idx % 2 === 0 ? '48%' : '58%'} height={13} borderRadius={6} pulse={pulse} />
            <SkeletonBone width="72%" height={10} borderRadius={5} pulse={pulse} />
          </View>
        </View>
      ))}
    </View>
  );
};

export const MetricGridSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Checking connection status"
      style={styles.metricsGrid}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.metricTileSkeleton,
            { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
          ]}
        >
          <SkeletonBone width="58%" height={11} borderRadius={5} pulse={pulse} />
          <SkeletonBone width="44%" height={16} borderRadius={6} pulse={pulse} />
          <SkeletonBone width="74%" height={10} borderRadius={5} pulse={pulse} />
        </View>
      ))}
    </View>
  );
};

export const ModalContentSkeleton: React.FC<{ variant: 'safety' | 'info' }> = ({ variant }) => {
  const palette = useThemeStore((s) => s.palette);
  const pulse = useSkeletonPulse();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading details"
      style={{ gap: 14, paddingVertical: 8 }}
    >
      {variant === 'safety' ? (
        <>
          <SkeletonBone width={132} height={132} borderRadius={18} pulse={pulse} style={{ alignSelf: 'center' }} />
          <View style={[styles.modalBoxSkeleton, { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle }]}>
            <SkeletonBone width="85%" height={14} borderRadius={6} pulse={pulse} style={{ alignSelf: 'center' }} />
            <SkeletonBone width="70%" height={14} borderRadius={6} pulse={pulse} style={{ alignSelf: 'center' }} />
          </View>
          <SkeletonBone width="100%" height={46} borderRadius={14} pulse={pulse} />
        </>
      ) : (
        <>
          <View style={[styles.modalBoxSkeleton, { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle }]}>
            <SkeletonBone width="52%" height={13} borderRadius={6} pulse={pulse} />
            <SkeletonBone width="74%" height={13} borderRadius={6} pulse={pulse} />
            <SkeletonBone width="66%" height={13} borderRadius={6} pulse={pulse} />
          </View>
          <View style={[styles.modalBoxSkeleton, { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle }]}>
            <SkeletonBone width="60%" height={12} borderRadius={6} pulse={pulse} />
            <SkeletonBone width="48%" height={11} borderRadius={5} pulse={pulse} />
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  betweenRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  listStack: { gap: 8, paddingTop: 4 },
  errorCard: {
    padding: SPACING.xl,
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
  },
  errorIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: { fontSize: 16.5, fontWeight: '800', textAlign: 'center' },
  errorMessage: { fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  errorActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  bootWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 10,
  },
  bootBrand: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  bootPreviewWrap: { width: '100%', maxWidth: 340, marginTop: 10 },
  bootCard: { padding: SPACING.md, gap: 12 },
  convRowSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: RADII.xl,
    borderWidth: 1,
  },
  messagesStack: { gap: 12, paddingVertical: 12 },
  msgBubbleSkeleton: {
    width: '72%',
    maxWidth: 270,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 7,
  },
  threadShell: { flex: 1 },
  threadHeaderSkeleton: {
    marginHorizontal: SPACING.sm,
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  threadComposerSkeleton: {
    borderTopWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  callRowSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: RADII.xl,
    borderWidth: 1,
  },
  detailWrap: { padding: SPACING.lg, gap: SPACING.md },
  detailCard: { padding: SPACING.lg, alignItems: 'center', gap: 10 },
  detailInfoCard: { padding: SPACING.lg, gap: 12 },
  lookupCard: { padding: SPACING.lg, gap: SPACING.md },
  settingsRowSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  metricsGrid: { gap: 8 },
  metricTileSkeleton: {
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 6,
  },
  modalBoxSkeleton: {
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 10,
  },
});
