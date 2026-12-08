/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Check,
  CheckCircle2,
  Delete,
  Fingerprint,
  KeyRound,
  Lock,
  RotateCcw,
  Shield,
  ShieldCheck,
} from 'lucide-react-native';
import {
  DangerButton,
  GlassCard,
  HeyvoLogoMark,
  PrimaryButton,
  SecondaryButton,
} from './GlassPrimitives';
import {
  authenticateNativeBiometric,
  type AppLockMethod,
} from '../services/appLockService';
import { useAppLockStore } from '../store/useAppLockStore';
import { useAuthStore } from '../store/useAuthStore';
import { useThemeStore } from '../store/useThemeStore';
import { RADII, SPACING } from '../theme/tokens';

export function FirstTimeSecuritySetupModal() {
  const palette = useThemeStore((s) => s.palette);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isSetupComplete = useAppLockStore((s) => s.isSetupComplete);
  const isInitializing = useAppLockStore((s) => s.isInitializing);
  const capabilities = useAppLockStore((s) => s.capabilities);
  const setupMethod = useAppLockStore((s) => s.setupMethod);

  const getDefaultMethod = (): AppLockMethod => {
    if (capabilities?.isEnrolled) return 'biometric';
    if (capabilities?.supportsDeviceCredentials) return 'device_credential';
    return 'pin';
  };

  const [selectedMethod, setSelectedMethod] = useState<AppLockMethod>(getDefaultMethod);
  const [selectedPinLength, setSelectedPinLength] = useState<4 | 6>(6);
  const [pinStep, setPinStep] = useState<'initial' | 'confirm'>('initial');
  const [firstPin, setFirstPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  React.useEffect(() => {
    if (!capabilities) return;
    setSelectedMethod((current) => {
      if (current === 'biometric' && !capabilities.isEnrolled) {
        return capabilities.supportsDeviceCredentials ? 'device_credential' : 'pin';
      }
      if (current === 'device_credential' && !capabilities.supportsDeviceCredentials) {
        return capabilities.isEnrolled ? 'biometric' : 'pin';
      }
      return current;
    });
  }, [capabilities]);

  // Intercept back button so setup cannot be cancelled or bypassed
  React.useEffect(() => {
    if (!isAuthenticated || isSetupComplete || isInitializing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      return true;
    });
    return () => sub.remove();
  }, [isAuthenticated, isSetupComplete, isInitializing]);

  if (!isAuthenticated || isSetupComplete || isInitializing) {
    return null;
  }

  const biometricName =
    capabilities?.biometricType === 'face'
      ? Platform.OS === 'ios'
        ? 'Face ID'
        : 'Face Unlock'
      : capabilities?.biometricType === 'fingerprint'
        ? Platform.OS === 'ios'
          ? 'Touch ID'
          : 'Fingerprint'
        : 'Biometrics';

  const handleDigitPress = (digit: string) => {
    setErrorMessage(null);
    if (pinStep === 'initial') {
      if (firstPin.length < selectedPinLength) {
        setFirstPin((p) => p + digit);
      }
    } else {
      if (confirmPin.length < selectedPinLength) {
        setConfirmPin((p) => p + digit);
      }
    }
  };

  const handleBackspace = () => {
    setErrorMessage(null);
    if (pinStep === 'initial') {
      setFirstPin((p) => p.slice(0, -1));
    } else {
      setConfirmPin((p) => p.slice(0, -1));
    }
  };

  const handleProceedWithMethod = async () => {
    setErrorMessage(null);
    if (selectedMethod === 'biometric' || selectedMethod === 'device_credential') {
      const methodLabel = selectedMethod === 'device_credential' ? 'Device Passcode' : biometricName;
      setIsSubmitting(true);
      try {
        const testRes = await authenticateNativeBiometric({
          promptMessage: `Verify ${methodLabel} for HEYVO`,
          fallbackLabel: 'Use Device Passcode',
        });
        if (testRes.success) {
          await setupMethod(selectedMethod);
          Alert.alert('App Lock Configured', `${methodLabel} is now active as your mandatory lock method.`);
        } else {
          setErrorMessage(testRes.error ?? `${methodLabel} verification failed. Please try again or choose an App PIN.`);
        }
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : `${methodLabel} setup failed.`);
      } finally {
        setIsSubmitting(false);
      }
    } else if (selectedMethod === 'pin') {
      if (pinStep === 'initial') {
        if (firstPin.length !== selectedPinLength) {
          setErrorMessage(`PIN must be exactly ${selectedPinLength} digits.`);
          return;
        }
        setPinStep('confirm');
      } else {
        if (confirmPin.length !== selectedPinLength) {
          setErrorMessage(`PIN must be exactly ${selectedPinLength} digits.`);
          return;
        }
        if (confirmPin !== firstPin) {
          setErrorMessage('PINs do not match. Please re-enter.');
          setConfirmPin('');
          return;
        }
        setIsSubmitting(true);
        try {
          await setupMethod('pin', confirmPin);
          Alert.alert('App Lock Configured', `Your ${selectedPinLength}-digit PIN is now active.`);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'PIN setup failed.');
        } finally {
          setIsSubmitting(false);
        }
      }
    }
  };

  return (
    <Modal visible animationType="fade" transparent={false} onRequestClose={() => {}}>
      <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bgPrimary }]}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.header}>
            <HeyvoLogoMark size={48} />
            <View style={styles.mandatoryBadge}>
              <ShieldCheck size={16} color={palette.primary} />
              <Text style={[styles.mandatoryBadgeText, { color: palette.primary }]}>
                MANDATORY SECURITY SETUP
              </Text>
            </View>
            <Text style={[styles.title, { color: palette.textPrimary }]}>
              Protect Your Conversations
            </Text>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              HEYVO end-to-end encrypted chats and cryptographic keys are guarded by mandatory local authentication whenever you open the app.
            </Text>
          </View>

          {/* Method Selection Options */}
          {selectedMethod !== 'pin' || pinStep === 'initial' ? (
            <View style={styles.optionsList}>
              {/* Option 1: Native Biometrics */}
              {capabilities?.isEnrolled ? (
                <Pressable
                  onPress={() => {
                    setSelectedMethod('biometric');
                    setErrorMessage(null);
                  }}
                  style={({ pressed }) => [
                    styles.methodCard,
                    {
                      backgroundColor: palette.bgCard,
                      borderColor: selectedMethod === 'biometric' ? palette.primary : palette.borderSubtle,
                      borderWidth: selectedMethod === 'biometric' ? 2 : 1,
                      transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                  ]}
                >
                  <View style={styles.methodIconWrap}>
                    <Fingerprint size={28} color={palette.primary} />
                  </View>
                  <View style={styles.methodInfo}>
                    <View style={styles.methodTitleRow}>
                      <Text style={[styles.methodTitle, { color: palette.textPrimary }]}>
                        {biometricName}
                      </Text>
                      <View style={styles.recommendedBadge}>
                        <Text style={styles.recommendedText}>RECOMMENDED</Text>
                      </View>
                    </View>
                    <Text style={[styles.methodDesc, { color: palette.textSecondary }]}>
                      Fast, native hardware authentication via Android BiometricPrompt or Apple LocalAuthentication.
                    </Text>
                  </View>
                  {selectedMethod === 'biometric' ? (
                    <CheckCircle2 size={22} color={palette.primary} />
                  ) : null}
                </Pressable>
              ) : null}

              {/* Option 2: Device Credential */}
              {capabilities?.supportsDeviceCredentials ? (
                <Pressable
                  onPress={() => {
                    setSelectedMethod('device_credential');
                    setErrorMessage(null);
                  }}
                  style={({ pressed }) => [
                    styles.methodCard,
                    {
                      backgroundColor: palette.bgCard,
                      borderColor:
                        selectedMethod === 'device_credential' ? palette.primary : palette.borderSubtle,
                      borderWidth: selectedMethod === 'device_credential' ? 2 : 1,
                      transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                  ]}
                >
                  <View style={styles.methodIconWrap}>
                    <Lock size={28} color={palette.primary} />
                  </View>
                  <View style={styles.methodInfo}>
                    <Text style={[styles.methodTitle, { color: palette.textPrimary }]}>
                      Device Passcode / Pattern
                    </Text>
                    <Text style={[styles.methodDesc, { color: palette.textSecondary }]}>
                      Use your phone's native lock screen passcode, PIN, or pattern.
                    </Text>
                  </View>
                  {selectedMethod === 'device_credential' ? (
                    <CheckCircle2 size={22} color={palette.primary} />
                  ) : null}
                </Pressable>
              ) : null}

              {/* Option 3: App-Specific PIN */}
              <Pressable
                onPress={() => {
                  setSelectedMethod('pin');
                  setErrorMessage(null);
                }}
                style={({ pressed }) => [
                  styles.methodCard,
                  {
                    backgroundColor: palette.bgCard,
                    borderColor: selectedMethod === 'pin' ? palette.primary : palette.borderSubtle,
                    borderWidth: selectedMethod === 'pin' ? 2 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <View style={styles.methodIconWrap}>
                  <KeyRound size={28} color={palette.primary} />
                </View>
                <View style={styles.methodInfo}>
                  <Text style={[styles.methodTitle, { color: palette.textPrimary }]}>
                    App-Specific PIN
                  </Text>
                  <Text style={[styles.methodDesc, { color: palette.textSecondary }]}>
                    Create a custom 4 to 6-digit numeric PIN secured with salted PBKDF2 hashing.
                  </Text>
                </View>
                {selectedMethod === 'pin' ? (
                  <CheckCircle2 size={22} color={palette.primary} />
                ) : null}
              </Pressable>
            </View>
          ) : null}

          {/* PIN Setup Keypad UI */}
          {selectedMethod === 'pin' ? (
            <View style={styles.pinConfigSection}>
              <Text style={[styles.pinPromptTitle, { color: palette.textPrimary }]}>
                {pinStep === 'initial'
                  ? `Create a ${selectedPinLength}-digit PIN`
                  : `Confirm your ${selectedPinLength}-digit PIN`}
              </Text>
              <Text style={[styles.pinPromptDesc, { color: palette.textSecondary }]}>
                {pinStep === 'initial'
                  ? 'Enter a memorable PIN that will be required to unlock HEYVO.'
                  : 'Re-enter your PIN to confirm.'}
              </Text>

              {/* Segmented Length Selector */}
              {pinStep === 'initial' ? (
                <View style={[styles.lengthSelectorRow, { backgroundColor: palette.bgSecondary }]}>
                  {([4, 6] as const).map((len) => {
                    const active = selectedPinLength === len;
                    return (
                      <Pressable
                        key={len}
                        onPress={() => {
                          setSelectedPinLength(len);
                          setFirstPin('');
                          setConfirmPin('');
                          setErrorMessage(null);
                        }}
                        style={[
                          styles.lengthOption,
                          active && { backgroundColor: palette.primary },
                        ]}
                      >
                        <Text
                          style={[
                            styles.lengthOptionText,
                            { color: active ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          {len} Digits
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {/* Dots */}
              <View style={styles.pinDotsRow}>
                {Array.from({ length: selectedPinLength }).map((_, index) => {
                  const currentStr = pinStep === 'initial' ? firstPin : confirmPin;
                  const isFilled = currentStr.length > index;
                  return (
                    <View
                      key={index}
                      style={[
                        styles.pinDot,
                        {
                          borderColor: isFilled ? palette.primary : palette.borderSubtle,
                          backgroundColor: isFilled ? palette.primary : palette.bgElevated,
                          transform: [{ scale: isFilled ? 1.12 : 1 }],
                        },
                      ]}
                    />
                  );
                })}
              </View>

              {/* Circular Vault Keypad */}
              <View style={styles.keypadGrid}>
                {[
                  ['1', '2', '3'],
                  ['4', '5', '6'],
                  ['7', '8', '9'],
                ].map((row, rIdx) => (
                  <View key={rIdx} style={styles.keypadRow}>
                    {row.map((digit) => (
                      <Pressable
                        key={digit}
                        onPress={() => handleDigitPress(digit)}
                        style={({ pressed }) => [
                          styles.keypadKey,
                          {
                            backgroundColor: pressed ? palette.primarySoft : palette.bgElevated,
                            borderColor: pressed ? palette.primary : palette.glassBorder,
                            transform: [{ scale: pressed ? 0.93 : 1 }],
                          },
                        ]}
                      >
                        <Text style={[styles.keypadDigit, { color: palette.textPrimary }]}>{digit}</Text>
                      </Pressable>
                    ))}
                  </View>
                ))}
                <View style={styles.keypadRow}>
                  <Pressable
                    onPress={() => {
                      if (pinStep === 'initial') setFirstPin('');
                      else setConfirmPin('');
                    }}
                    style={({ pressed }) => [
                      styles.keypadGhostKey,
                      { opacity: pressed ? 0.65 : 1 },
                    ]}
                  >
                    <RotateCcw size={18} color={palette.textSecondary} />
                    <Text style={[styles.keypadActionText, { color: palette.textSecondary }]}>Clear</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleDigitPress('0')}
                    style={({ pressed }) => [
                      styles.keypadKey,
                      {
                        backgroundColor: pressed ? palette.primarySoft : palette.bgElevated,
                        borderColor: pressed ? palette.primary : palette.glassBorder,
                        transform: [{ scale: pressed ? 0.93 : 1 }],
                      },
                    ]}
                  >
                    <Text style={[styles.keypadDigit, { color: palette.textPrimary }]}>0</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleBackspace}
                    style={({ pressed }) => [
                      styles.keypadGhostKey,
                      { opacity: pressed ? 0.65 : 1 },
                    ]}
                  >
                    <Delete size={22} color={palette.textPrimary} />
                  </Pressable>
                </View>
              </View>

              {pinStep === 'confirm' ? (
                <Pressable
                  onPress={() => {
                    setPinStep('initial');
                    setConfirmPin('');
                    setErrorMessage(null);
                  }}
                  style={{ marginTop: 8 }}
                >
                  <Text style={{ fontSize: 13, color: palette.primary, fontWeight: '600' }}>
                    ← Back to change PIN
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {errorMessage ? (
            <Text style={[styles.errorText, { color: palette.error }]}>{errorMessage}</Text>
          ) : null}

          {/* Action Button */}
          <View style={styles.actionSection}>
            <PrimaryButton
              title={
                isSubmitting
                  ? 'Configuring Security…'
                  : selectedMethod === 'pin'
                    ? pinStep === 'initial'
                      ? 'Continue with PIN'
                      : 'Confirm & Enable App Lock'
                    : selectedMethod === 'device_credential'
                      ? 'Enable & Verify Device Passcode'
                      : `Enable & Verify ${biometricName}`
              }
              onPress={handleProceedWithMethod}
              disabled={
                isSubmitting ||
                (selectedMethod === 'pin' &&
                  (pinStep === 'initial'
                    ? firstPin.length !== selectedPinLength
                    : confirmPin.length !== selectedPinLength))
              }
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.lg,
  },
  header: {
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.md,
  },
  mandatoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    marginTop: SPACING.sm,
  },
  mandatoryBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 4,
  },
  subtitle: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: SPACING.sm,
  },
  optionsList: {
    width: '100%',
    gap: SPACING.md,
    marginTop: SPACING.sm,
  },
  methodCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: RADII.xl,
    gap: SPACING.md,
  },
  methodIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodInfo: {
    flex: 1,
    gap: 3,
  },
  methodTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  methodTitle: {
    fontSize: 15.5,
    fontWeight: '700',
  },
  recommendedBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.sm,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  recommendedText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#10B981',
  },
  methodDesc: {
    fontSize: 12,
    lineHeight: 16,
  },
  pinConfigSection: {
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  pinPromptTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  pinPromptDesc: {
    fontSize: 13,
    textAlign: 'center',
  },
  pinDotsRow: {
    flexDirection: 'row',
    gap: 14,
    marginVertical: SPACING.md,
  },
  pinDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
  },
  keypadGrid: {
    width: '100%',
    maxWidth: 280,
    gap: 12,
    marginTop: SPACING.xs,
  },
  keypadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  keypadKey: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  keypadGhostKey: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  keypadDigit: {
    fontSize: 24,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  keypadActionText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 4,
  },
  actionSection: {
    width: '100%',
    marginTop: SPACING.md,
    marginBottom: SPACING.xl,
  },
  lengthSelectorRow: {
    flexDirection: 'row',
    borderRadius: RADII.lg,
    padding: 4,
    gap: 4,
    width: '100%',
    marginBottom: SPACING.xs,
  },
  lengthOption: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lengthOptionText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
