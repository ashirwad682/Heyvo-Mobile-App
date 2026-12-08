/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect } from 'react';
import {
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Sparkles,
  X,
} from 'lucide-react-native';
import { GlassCard, PrimaryButton, SecondaryButton } from './GlassPrimitives';
import { useAppLockStore } from '../store/useAppLockStore';
import { useAuthStore } from '../store/useAuthStore';
import { useCallStore } from '../store/useCallStore';
import {
  MOBILE_PRODUCT_TOUR_STEPS,
  useOnboardingStore,
} from '../store/useOnboardingStore';
import { useThemeStore } from '../store/useThemeStore';
import { RADII, SPACING } from '../theme/tokens';

export const OnboardingTourModal: React.FC = () => {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isSetupComplete = useAppLockStore((s) => s.isSetupComplete);
  const isAppInitializing = useAppLockStore((s) => s.isInitializing);
  const isAppLocked = useAppLockStore((s) => s.isLocked);
  const incomingCall = useCallStore((s) => s.incomingCall);
  const activeCall = useCallStore((s) => s.activeCall);

  const tourOpen = useOnboardingStore((s) => s.tourOpen);
  const currentStepIndex = useOnboardingStore((s) => s.currentStepIndex);
  const nextStep = useOnboardingStore((s) => s.nextStep);
  const prevStep = useOnboardingStore((s) => s.prevStep);
  const goToStep = useOnboardingStore((s) => s.goToStep);
  const skipTour = useOnboardingStore((s) => s.skipTour);
  const finishTour = useOnboardingStore((s) => s.finishTour);

  const shouldShow = Boolean(
    tourOpen &&
      isAuthenticated &&
      !isAppInitializing &&
      isSetupComplete &&
      !isAppLocked &&
      !incomingCall &&
      !activeCall,
  );

  useEffect(() => {
    if (!shouldShow) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      skipTour();
      return true;
    });
    return () => sub.remove();
  }, [shouldShow, skipTour]);

  if (!shouldShow) {
    return null;
  }

  const safeIndex = Math.max(
    0,
    Math.min(MOBILE_PRODUCT_TOUR_STEPS.length - 1, currentStepIndex),
  );
  const step = MOBILE_PRODUCT_TOUR_STEPS[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === MOBILE_PRODUCT_TOUR_STEPS.length - 1;

  const handleOpenSection = () => {
    useOnboardingStore.setState({ tourOpen: false });
    router.push(step.route as never);
  };

  return (
    <Modal
      visible={shouldShow}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={skipTour}
    >
      <View style={styles.backdrop} testID="onboarding-tour-modal">
        <GlassCard style={styles.card} accentBorder>
          <View style={styles.headerRow}>
            <View
              style={[
                styles.categoryBadge,
                {
                  backgroundColor: palette.primarySoft,
                  borderColor: palette.glassAccentBorder,
                },
              ]}
            >
              <Sparkles size={13} color={palette.primary} />
              <Text style={[styles.categoryText, { color: palette.primary }]}>
                {step.category}
              </Text>
            </View>
            <View style={styles.headerRight}>
              <Text style={[styles.counterText, { color: palette.textMuted }]}>
                {safeIndex + 1} / {MOBILE_PRODUCT_TOUR_STEPS.length}
              </Text>
              <Pressable
                onPress={skipTour}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Skip product tour"
                testID="onboarding-skip-btn"
                style={[
                  styles.closeBtn,
                  {
                    backgroundColor: palette.bgSecondary,
                    borderColor: palette.borderSubtle,
                  },
                ]}
              >
                <X size={16} color={palette.textSecondary} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.title, { color: palette.textPrimary }]}>
              {step.title}
            </Text>
            <Text style={[styles.description, { color: palette.textSecondary }]}>
              {step.description}
            </Text>

            <View style={styles.highlightsWrap}>
              {step.highlights.map((item, idx) => (
                <View key={idx} style={styles.highlightRow}>
                  <CheckCircle2
                    size={16}
                    color={palette.primary}
                    style={styles.highlightIcon}
                  />
                  <Text
                    style={[styles.highlightText, { color: palette.textPrimary }]}
                  >
                    {item}
                  </Text>
                </View>
              ))}
            </View>

            <Pressable
              onPress={handleOpenSection}
              testID="onboarding-open-tab-btn"
              style={({ pressed }) => [
                styles.jumpBtn,
                {
                  backgroundColor: palette.bgSecondary,
                  borderColor: palette.borderSubtle,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Compass size={15} color={palette.primary} />
              <Text style={[styles.jumpText, { color: palette.primary }]}>
                Open {step.category}
              </Text>
              <ChevronRight size={14} color={palette.primary} />
            </Pressable>
          </ScrollView>

          <View style={styles.dotsRow}>
            {MOBILE_PRODUCT_TOUR_STEPS.map((tourStep, idx) => {
              const active = idx === safeIndex;
              return (
                <Pressable
                  key={tourStep.id}
                  onPress={() => goToStep(idx)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Jump to step ${idx + 1}: ${tourStep.title}`}
                  style={[
                    styles.dot,
                    {
                      width: active ? 22 : 8,
                      backgroundColor: active
                        ? palette.primary
                        : palette.borderSubtle,
                    },
                  ]}
                />
              );
            })}
          </View>

          <View style={styles.footerRow}>
            {isFirst ? (
              <SecondaryButton
                title="Skip"
                onPress={skipTour}
                style={styles.footerSecondaryBtn}
              />
            ) : (
              <SecondaryButton
                title="Back"
                onPress={prevStep}
                icon={<ChevronLeft size={16} color={palette.primary} />}
                style={styles.footerSecondaryBtn}
              />
            )}
            <PrimaryButton
              title={isLast ? 'Done' : 'Next'}
              onPress={isLast ? finishTour : nextStep}
              icon={
                isLast ? undefined : <ChevronRight size={16} color="#FFFFFF" />
              }
              style={styles.footerPrimaryBtn}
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
    backgroundColor: 'rgba(5, 10, 24, 0.74)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '84%',
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  categoryText: {
    fontSize: 12,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  counterText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    maxHeight: 340,
  },
  bodyContent: {
    gap: SPACING.sm,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 26,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
  },
  highlightsWrap: {
    gap: 10,
    marginTop: 6,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  highlightIcon: {
    marginTop: 2,
  },
  highlightText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
  },
  jumpBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  jumpText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 2,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  footerSecondaryBtn: {
    flex: 1,
  },
  footerPrimaryBtn: {
    flex: 1.4,
  },
});
