/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import {
  AlertTriangle,
  Fingerprint,
  KeyRound,
  Lock,
  RotateCcw,
  Shield,
  ShieldCheck,
} from 'lucide-react-native';
import {
  AvatarBadge,
  GlassCard,
  GlassInput,
  HeyvoLogoMark,
  PrimaryButton,
  SecondaryButton,
} from './GlassPrimitives';
import { api, ApiError } from '../services/api';
import { hasAppLockPin } from '../services/appLockService';
import { useAppLockStore } from '../store/useAppLockStore';
import { useAuthStore } from '../store/useAuthStore';
import { useThemeStore } from '../store/useThemeStore';
import { RADII, SPACING } from '../theme/tokens';
import { getAtHandle, getPrimaryDisplayName } from '../utils/profile';

export function AppLockOverlay() {
  const palette = useThemeStore((s) => s.palette);
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const isLocked = useAppLockStore((s) => s.isLocked);
  const isSetupComplete = useAppLockStore((s) => s.isSetupComplete);
  const method = useAppLockStore((s) => s.method);
  const capabilities = useAppLockStore((s) => s.capabilities);
  const rateLimit = useAppLockStore((s) => s.rateLimit);
  const promptUnlock = useAppLockStore((s) => s.promptUnlock);
  const verifyPin = useAppLockStore((s) => s.verifyPin);
  const unlock = useAppLockStore((s) => s.unlock);

  const [enteredPin, setEnteredPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [hasPinConfigured, setHasPinConfigured] = useState(false);
  const [showPinPad, setShowPinPad] = useState(false);

  // Password Recovery Modal for forgotten PIN
  const [showPasswordRecovery, setShowPasswordRecovery] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [isRecovering, setIsRecovering] = useState(false);

  // Prevent hardware back button from closing lock screen
  useEffect(() => {
    if (!isLocked || !isAuthenticated || !isSetupComplete) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      return true; // Consume event, do not back out
    });
    return () => sub.remove();
  }, [isLocked, isAuthenticated, isSetupComplete]);

  // Check if PIN is configured
  useEffect(() => {
    void hasAppLockPin().then(setHasPinConfigured);
  }, [isLocked]);

  // If method is PIN or no biometric enrolled, default to showing PIN pad
  useEffect(() => {
    if (method === 'pin' || !capabilities?.isEnrolled) {
      setShowPinPad(true);
    }
  }, [method, capabilities]);

  // Handle PIN input
  const handleDigitPress = async (digit: string) => {
    if (rateLimit.isLockedOut || isVerifying) return;
    const nextPin = enteredPin + digit;
    setEnteredPin(nextPin);
    setPinError(null);

    // If reached 4 or 6 digits, verify automatically
    if (nextPin.length === 6 || (nextPin.length === 4 && hasPinConfigured)) {
      setIsVerifying(true);
      try {
        const ok = await verifyPin(nextPin);
        if (ok) {
          setEnteredPin('');
        } else {
          setEnteredPin('');
          setPinError('Incorrect PIN. Please try again.');
        }
      } catch (err) {
        setEnteredPin('');
        setPinError(err instanceof Error ? err.message : 'Incorrect PIN.');
      } finally {
        setIsVerifying(false);
      }
    }
  };

  const handleBackspace = () => {
    setEnteredPin((p) => p.slice(0, -1));
    setPinError(null);
  };

  const handleClear = () => {
    setEnteredPin('');
    setPinError(null);
  };

  const handleTriggerBiometric = async () => {
    const success = await promptUnlock({ forceNativePrompt: true });
    if (!success) {
      // If biometric was cancelled or failed, allow PIN pad
      setShowPinPad(true);
    }
  };

  // Recover via Account Password
  const handleVerifyAccountPassword = async () => {
    if (!recoveryPassword) {
      setRecoveryError('Enter your account password.');
      return;
    }
    setIsRecovering(true);
    setRecoveryError(null);
    try {
      if (!user) throw new Error('No user profile found.');
      // Verify password against auth endpoint
      await api.post('/auth/login', {
        identifier: user.username,
        password: recoveryPassword,
      });
      // Correct password! Reset lock and let user into app
      setShowPasswordRecovery(false);
      setRecoveryPassword('');
      unlock();
      Alert.alert('Unlocked Successfully', 'You can update your App Lock PIN under Settings > Security.');
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Invalid password.');
    } finally {
      setIsRecovering(false);
    }
  };

  if (!isAuthenticated || !isLocked || !isSetupComplete) {
    return null;
  }

  const biometricName =
    capabilities?.biometricType === 'face'
      ? 'Face ID'
      : capabilities?.biometricType === 'fingerprint'
        ? 'Fingerprint'
        : 'Biometrics';

  return (
    <View style={[styles.overlay, { backgroundColor: palette.bgPrimary }]}>
      <BlurView intensity={70} tint={palette.mode === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill}>
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.container}>
            {/* Header branding */}
            <View style={styles.brandRow}>
              <HeyvoLogoMark size={36} />
              <View style={styles.lockBadge}>
                <Lock size={14} color={palette.primary} />
                <Text style={[styles.lockBadgeText, { color: palette.primary }]}>MANDATORY APP LOCK</Text>
              </View>
            </View>

            {/* Profile preview */}
            <View style={styles.profileSection}>
              <AvatarBadge
                username={user?.username ?? 'user'}
                displayName={getPrimaryDisplayName(user)}
                avatarUrl={user?.avatarUrl}
                size={76}
              />
              <Text style={[styles.userName, { color: palette.textPrimary }]}>
                {getPrimaryDisplayName(user)}
              </Text>
              <Text style={[styles.userHandle, { color: palette.textSecondary }]}>
                {getAtHandle(user)}
              </Text>
            </View>

            {/* Lock status message */}
            {rateLimit.isLockedOut ? (
              <GlassCard style={styles.lockoutBox}>
                <AlertTriangle size={20} color={palette.error} />
                <Text style={[styles.lockoutText, { color: palette.error }]}>
                  App locked out due to repeated attempts. Wait {rateLimit.remainingSeconds}s.
                </Text>
              </GlassCard>
            ) : null}

            {/* Unlock content: Biometric Button OR PIN Pad */}
            {!showPinPad && capabilities?.isEnrolled ? (
              <View style={styles.biometricPromptSection}>
                <Pressable
                  onPress={handleTriggerBiometric}
                  style={({ pressed }) => [
                    styles.biometricCircle,
                    {
                      backgroundColor: palette.bgCard,
                      borderColor: palette.borderSubtle,
                      transform: [{ scale: pressed ? 0.96 : 1 }],
                    },
                  ]}
                >
                  <Fingerprint size={56} color={palette.primary} />
                </Pressable>
                <Text style={[styles.biometricPromptText, { color: palette.textPrimary }]}>
                  Tap to unlock with {biometricName}
                </Text>

                <View style={styles.biometricActionButtons}>
                  <PrimaryButton
                    title={`Unlock with ${biometricName}`}
                    icon={<Fingerprint size={18} color="#FFFFFF" />}
                    onPress={handleTriggerBiometric}
                  />
                  <SecondaryButton
                    title="Enter App PIN instead"
                    icon={<KeyRound size={18} color={palette.primary} />}
                    onPress={() => setShowPinPad(true)}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.pinSection}>
                <Text style={[styles.pinTitle, { color: palette.textPrimary }]}>
                  Enter App Lock PIN
                </Text>

                {/* PIN bullet dots */}
                <View style={styles.pinDotsRow}>
                  {[0, 1, 2, 3, 4, 5].map((index) => {
                    const isFilled = enteredPin.length > index;
                    return (
                      <View
                        key={index}
                        style={[
                          styles.pinDot,
                          {
                            borderColor: palette.primary,
                            backgroundColor: isFilled ? palette.primary : 'transparent',
                          },
                        ]}
                      />
                    );
                  })}
                </View>

                {pinError ? (
                  <Text style={[styles.pinErrorText, { color: palette.error }]}>{pinError}</Text>
                ) : null}

                {/* Keypad */}
                <View style={styles.keypadGrid}>
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                    <Pressable
                      key={digit}
                      onPress={() => handleDigitPress(digit)}
                      disabled={rateLimit.isLockedOut}
                      style={({ pressed }) => [
                        styles.keypadKey,
                        {
                          backgroundColor: pressed ? palette.primarySoft : palette.bgCard,
                          borderColor: palette.borderSubtle,
                        },
                      ]}
                    >
                      <Text style={[styles.keypadDigit, { color: palette.textPrimary }]}>{digit}</Text>
                    </Pressable>
                  ))}
                  <Pressable
                    onPress={handleClear}
                    style={({ pressed }) => [
                      styles.keypadKey,
                      {
                        backgroundColor: pressed ? palette.primarySoft : palette.bgCard,
                        borderColor: palette.borderSubtle,
                      },
                    ]}
                  >
                    <Text style={[styles.keypadActionText, { color: palette.textSecondary }]}>C</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleDigitPress('0')}
                    disabled={rateLimit.isLockedOut}
                    style={({ pressed }) => [
                      styles.keypadKey,
                      {
                        backgroundColor: pressed ? palette.primarySoft : palette.bgCard,
                        borderColor: palette.borderSubtle,
                      },
                    ]}
                  >
                    <Text style={[styles.keypadDigit, { color: palette.textPrimary }]}>0</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleBackspace}
                    style={({ pressed }) => [
                      styles.keypadKey,
                      {
                        backgroundColor: pressed ? palette.primarySoft : palette.bgCard,
                        borderColor: palette.borderSubtle,
                      },
                    ]}
                  >
                    <RotateCcw size={20} color={palette.textSecondary} />
                  </Pressable>
                </View>

                {capabilities?.isEnrolled ? (
                  <Pressable
                    onPress={() => {
                      setShowPinPad(false);
                      void handleTriggerBiometric();
                    }}
                    style={styles.switchMethodPressable}
                  >
                    <Fingerprint size={16} color={palette.primary} />
                    <Text style={[styles.switchMethodText, { color: palette.primary }]}>
                      Switch to {biometricName}
                    </Text>
                  </Pressable>
                ) : null}

                {/* Forgot PIN fallback */}
                <Pressable
                  onPress={() => setShowPasswordRecovery(true)}
                  style={styles.forgotPinPressable}
                >
                  <Text style={[styles.forgotPinText, { color: palette.textSecondary }]}>
                    Forgot App PIN? Verify with account password
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </SafeAreaView>
      </BlurView>

      {/* Forgot PIN Recovery Modal */}
      <Modal visible={showPasswordRecovery} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <GlassCard style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <ShieldCheck size={28} color={palette.primary} />
              <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>
                Recover App Lock
              </Text>
              <Text style={[styles.modalSubtitle, { color: palette.textSecondary }]}>
                Enter your HEYVO account password to unlock the app and reset your PIN.
              </Text>
            </View>

            <GlassInput
              value={recoveryPassword}
              onChangeText={setRecoveryPassword}
              placeholder="Account password"
              secureTextEntry
              autoCapitalize="none"
              style={{ marginVertical: SPACING.md }}
            />

            {recoveryError ? (
              <Text style={[styles.pinErrorText, { color: palette.error, marginBottom: SPACING.md }]}>
                {recoveryError}
              </Text>
            ) : null}

            <View style={styles.modalActions}>
              <SecondaryButton
                title="Cancel"
                onPress={() => {
                  setShowPasswordRecovery(false);
                  setRecoveryPassword('');
                  setRecoveryError(null);
                }}
                disabled={isRecovering}
              />
              <PrimaryButton
                title={isRecovering ? 'Verifying…' : 'Unlock App'}
                onPress={handleVerifyAccountPassword}
                disabled={isRecovering || !recoveryPassword}
              />
            </View>
          </GlassCard>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 99999,
    elevation: 99999,
  },
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
  },
  lockBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  profileSection: {
    alignItems: 'center',
    gap: 6,
    marginVertical: SPACING.md,
  },
  userName: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 4,
  },
  userHandle: {
    fontSize: 13,
    fontWeight: '500',
  },
  lockoutBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADII.lg,
  },
  lockoutText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  biometricPromptSection: {
    alignItems: 'center',
    gap: SPACING.lg,
    width: '100%',
    maxWidth: 360,
  },
  biometricCircle: {
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 4,
  },
  biometricPromptText: {
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  biometricActionButtons: {
    width: '100%',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  pinSection: {
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
    gap: SPACING.md,
  },
  pinTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  pinDotsRow: {
    flexDirection: 'row',
    gap: 14,
    marginVertical: SPACING.sm,
  },
  pinDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
  },
  pinErrorText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  keypadGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    width: '100%',
    gap: 12,
    marginTop: SPACING.sm,
  },
  keypadKey: {
    width: '30%',
    aspectRatio: 1.4,
    borderRadius: RADII.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadDigit: {
    fontSize: 24,
    fontWeight: '700',
  },
  keypadActionText: {
    fontSize: 16,
    fontWeight: '700',
  },
  switchMethodPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.xs,
  },
  switchMethodText: {
    fontSize: 13,
    fontWeight: '600',
  },
  forgotPinPressable: {
    marginTop: SPACING.xs,
    paddingVertical: 4,
  },
  forgotPinText: {
    fontSize: 12,
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    padding: SPACING.xl,
    borderRadius: RADII.xl,
  },
  modalHeader: {
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalSubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  modalActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'flex-end',
    marginTop: SPACING.sm,
  },
});
