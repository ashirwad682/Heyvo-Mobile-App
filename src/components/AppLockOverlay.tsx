/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { usePathname } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import {
  AlertTriangle,
  Delete,
  Fingerprint,
  KeyRound,
  Lock,
  RotateCcw,
  ScanFace,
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
import { hasAppLockPin, shouldRenderAppLockOverlay, shouldUseNativeLockPrompt } from '../services/appLockService';
import { useAppLockStore } from '../store/useAppLockStore';
import { useAuthStore } from '../store/useAuthStore';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import { getAtHandle, getPrimaryDisplayName } from '../utils/profile';

const KEYPAD_ROWS: Array<Array<{ digit: string; sub: string }>> = [
  [
    { digit: '1', sub: '' },
    { digit: '2', sub: 'ABC' },
    { digit: '3', sub: 'DEF' },
  ],
  [
    { digit: '4', sub: 'GHI' },
    { digit: '5', sub: 'JKL' },
    { digit: '6', sub: 'MNO' },
  ],
  [
    { digit: '7', sub: 'PQRS' },
    { digit: '8', sub: 'TUV' },
    { digit: '9', sub: 'WXYZ' },
  ],
];

export function AppLockOverlay() {
  const pathname = usePathname();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const isLocked = useAppLockStore((s) => s.isLocked);
  const isSetupComplete = useAppLockStore((s) => s.isSetupComplete);
  const hasIncomingCall = useCallStore((s) => Boolean(s.incomingCall));
  const hasActiveCall = useCallStore((s) => Boolean(s.activeCall));
  const method = useAppLockStore((s) => s.method);
  const capabilities = useAppLockStore((s) => s.capabilities);
  const rateLimit = useAppLockStore((s) => s.rateLimit);
  const pinLength = useAppLockStore((s) => s.pinLength);
  const promptUnlock = useAppLockStore((s) => s.promptUnlock);
  const verifyPin = useAppLockStore((s) => s.verifyPin);
  const unlock = useAppLockStore((s) => s.unlock);

  const [targetPinLength, setTargetPinLength] = useState<number>(pinLength || 6);
  const [enteredPin, setEnteredPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [, setHasPinConfigured] = useState(false);
  const [showPinPad, setShowPinPad] = useState(false);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const bioPulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (pinLength && (pinLength === 4 || pinLength === 6)) {
      setTargetPinLength(pinLength);
    }
  }, [pinLength]);

  // Password Recovery & PIN Reset Modal for forgotten PIN
  const [showPasswordRecovery, setShowPasswordRecovery] = useState(false);
  const [recoveryStage, setRecoveryStage] = useState<'verify_password' | 'set_new_pin'>('verify_password');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [isRecovering, setIsRecovering] = useState(false);

  const [resetPinLength, setResetPinLength] = useState<4 | 6>(6);
  const [newResetPin, setNewResetPin] = useState('');
  const [confirmResetPin, setConfirmResetPin] = useState('');
  const [resetPinError, setResetPinError] = useState<string | null>(null);
  const [isSavingResetPin, setIsSavingResetPin] = useState(false);

  useEffect(() => {
    if (!isLocked || !isAuthenticated || !isSetupComplete) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [isLocked, isAuthenticated, isSetupComplete, pathname]);

  useEffect(() => {
    void hasAppLockPin().then(setHasPinConfigured);
  }, [isLocked]);

  useEffect(() => {
    if (!shouldUseNativeLockPrompt({ method, capabilities })) {
      setShowPinPad(true);
    }
  }, [method, capabilities]);

  useEffect(() => {
    if (!isLocked || showPinPad || !capabilities?.isEnrolled) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bioPulseAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(bioPulseAnim, {
          toValue: 0,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [bioPulseAnim, capabilities?.isEnrolled, isLocked, showPinPad]);

  const triggerShake = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
    shakeAnim.setValue(0);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 7, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -7, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
  };

  // Live countdown for lockout timer
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState(0);
  const lockoutTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (rateLimit.isLockedOut && rateLimit.remainingSeconds > 0) {
      setLockoutSecondsLeft(rateLimit.remainingSeconds);
      if (lockoutTimerRef.current) clearInterval(lockoutTimerRef.current);
      lockoutTimerRef.current = setInterval(() => {
        setLockoutSecondsLeft((prev) => {
          if (prev <= 1) {
            if (lockoutTimerRef.current) clearInterval(lockoutTimerRef.current);
            lockoutTimerRef.current = null;
            void useAppLockStore.getState().initializeLockState();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      setLockoutSecondsLeft(0);
      if (lockoutTimerRef.current) {
        clearInterval(lockoutTimerRef.current);
        lockoutTimerRef.current = null;
      }
    }
    return () => {
      if (lockoutTimerRef.current) {
        clearInterval(lockoutTimerRef.current);
        lockoutTimerRef.current = null;
      }
    };
  }, [rateLimit.isLockedOut, rateLimit.remainingSeconds]);

  const handleDigitPress = async (digit: string) => {
    if (rateLimit.isLockedOut || isVerifying) return;
    if (enteredPin.length >= targetPinLength) return;

    void Haptics.selectionAsync().catch(() => undefined);
    const nextPin = enteredPin + digit;
    setEnteredPin(nextPin);
    setPinError(null);

    if (nextPin.length === targetPinLength) {
      setIsVerifying(true);
      try {
        const ok = await verifyPin(nextPin);
        if (ok) {
          setEnteredPin('');
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        } else {
          setEnteredPin('');
          setPinError('Incorrect PIN. Please try again.');
          triggerShake();
        }
      } catch (err) {
        setEnteredPin('');
        setPinError(err instanceof Error ? err.message : 'Incorrect PIN.');
        triggerShake();
      } finally {
        setIsVerifying(false);
      }
    }
  };

  const handleBackspace = () => {
    if (isVerifying || enteredPin.length === 0) return;
    void Haptics.selectionAsync().catch(() => undefined);
    setEnteredPin((p) => p.slice(0, -1));
    setPinError(null);
  };

  const handleClear = () => {
    if (isVerifying) return;
    void Haptics.selectionAsync().catch(() => undefined);
    setEnteredPin('');
    setPinError(null);
  };

  const handleTriggerBiometric = async () => {
    const success = await promptUnlock({ forceNativePrompt: true });
    if (!success) {
      setShowPinPad(true);
    }
  };

  const handleVerifyAccountPassword = async () => {
    if (!recoveryPassword) {
      setRecoveryError('Enter your account password.');
      return;
    }
    setIsRecovering(true);
    setRecoveryError(null);
    try {
      if (!user) throw new Error('No user profile found.');
      const userIdentifier = user.phoneNumber || user.username;
      let verified = false;

      try {
        const resp = await api.post<{ verified: boolean }>('/auth/verify-password', {
          password: recoveryPassword,
          ...(userIdentifier ? { identifier: userIdentifier } : {}),
        });
        if (resp?.verified) {
          verified = true;
        }
      } catch (apiErr) {
        if (apiErr instanceof ApiError && apiErr.status === 404 && userIdentifier) {
          try {
            await api.post(
              '/auth/login',
              { identifier: userIdentifier, password: recoveryPassword },
              false,
            );
            verified = true;
          } catch (loginErr) {
            if (loginErr instanceof ApiError && (loginErr.status === 401 || loginErr.code === 'INVALID_CREDENTIALS')) {
              throw new Error('Incorrect account password. Please try again.');
            }
            if (
              loginErr instanceof ApiError &&
              ['DEVICE_REVOKED', 'DEVICE_NOT_ACTIVE', 'DEVICE_NOT_FOUND', 'DEVICE_KEYS_REQUIRED'].includes(loginErr.code)
            ) {
              verified = true;
            } else {
              throw loginErr;
            }
          }
        } else if (apiErr instanceof ApiError && apiErr.status === 401) {
          throw new Error('Incorrect account password. Please try again.');
        } else {
          throw apiErr;
        }
      }

      if (verified) {
        setRecoveryStage('set_new_pin');
        setRecoveryPassword('');
        setRecoveryError(null);
        setNewResetPin('');
        setConfirmResetPin('');
        setResetPinError(null);
      }
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Invalid password.');
    } finally {
      setIsRecovering(false);
    }
  };

  const handleApplyNewResetPin = async () => {
    if (newResetPin.length !== resetPinLength) {
      setResetPinError(`PIN must be exactly ${resetPinLength} digits.`);
      return;
    }
    if (newResetPin !== confirmResetPin) {
      setResetPinError('PIN confirmation does not match.');
      return;
    }
    setIsSavingResetPin(true);
    setResetPinError(null);
    try {
      await useAppLockStore.getState().resetPin(newResetPin);
      setTargetPinLength(resetPinLength);
      setShowPasswordRecovery(false);
      setRecoveryStage('verify_password');
      setNewResetPin('');
      setConfirmResetPin('');
      setEnteredPin('');
      setPinError(null);
      Alert.alert('App Lock PIN Updated', `Your new ${resetPinLength}-digit PIN is now active.`);
    } catch (err) {
      setResetPinError(err instanceof Error ? err.message : 'Failed to update PIN.');
    } finally {
      setIsSavingResetPin(false);
    }
  };

  if (
    !shouldRenderAppLockOverlay({
      isAuthenticated,
      isLocked,
      isSetupComplete,
      hasIncomingCall,
      hasActiveCall,
      pathname,
    })
  ) {
    return null;
  }

  const isDark = palette.mode === 'dark';
  const isFaceBio = capabilities?.biometricType === 'face';
  const supportsNativePrompt = shouldUseNativeLockPrompt({ method, capabilities });
  const biometricName =
    method === 'device_credential'
      ? Platform.OS === 'ios'
        ? 'Device Passcode'
        : 'Device PIN / Pattern'
      : isFaceBio
        ? Platform.OS === 'ios'
          ? 'Face ID'
          : 'Face Unlock'
        : capabilities?.biometricType === 'fingerprint'
          ? Platform.OS === 'ios'
            ? 'Touch ID'
            : 'Fingerprint'
          : 'Biometrics';
  const BiometricIcon = method === 'device_credential' ? Lock : isFaceBio ? ScanFace : Fingerprint;

  const keyDiameter = layout.isShortScreen || layout.isCompactPhone ? 62 : 74;
  const keypadRowGap = layout.isShortScreen ? 10 : 14;

  return (
    <View style={styles.overlay}>
      <LinearGradient
        colors={
          isDark
            ? ['#040712', '#0A132C', '#070B17']
            : ['#EEF3FC', '#F8FAFF', '#E5ECF9']
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        style={[
          styles.orbTop,
          {
            backgroundColor: isDark
              ? 'rgba(59, 130, 246, 0.14)'
              : 'rgba(79, 70, 229, 0.10)',
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.orbBottom,
          {
            backgroundColor: isDark
              ? 'rgba(99, 102, 241, 0.12)'
              : 'rgba(43, 127, 255, 0.11)',
          },
        ]}
      />

      <BlurView
        intensity={Platform.OS === 'ios' ? 42 : 16}
        tint={isDark ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
      >
        <SafeAreaView style={styles.safeArea}>
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.scrollContainer,
              { paddingHorizontal: layout.horizontalPadding },
            ]}
          >
            <View style={styles.innerWrap}>
              {/* Top Vault Status Header */}
              <View style={styles.topHeader}>
                <View style={styles.brandGroup}>
                  <HeyvoLogoMark size={30} />
                  <View>
                    <Text style={[styles.brandName, { color: palette.textPrimary }]}>HEYVO</Text>
                    <Text style={[styles.brandSub, { color: palette.textMuted }]}>Encrypted Vault</Text>
                  </View>
                </View>

                <View
                  style={[
                    styles.securityChip,
                    {
                      backgroundColor: isDark ? 'rgba(52, 211, 153, 0.12)' : 'rgba(5, 150, 105, 0.10)',
                      borderColor: isDark ? 'rgba(52, 211, 153, 0.28)' : 'rgba(5, 150, 105, 0.24)',
                    },
                  ]}
                >
                  <ShieldCheck size={13} color={palette.success} />
                  <Text style={[styles.securityChipText, { color: palette.success }]}>Protected</Text>
                </View>
              </View>

              {/* Compact Identity Card */}
              <GlassCard style={styles.identityCard} accentBorder>
                <AvatarBadge
                  username={user?.username ?? 'user'}
                  displayName={getPrimaryDisplayName(user)}
                  avatarUrl={user?.avatarUrl}
                  size={48}
                  verified
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={[styles.userName, { color: palette.textPrimary }]}>
                    {getPrimaryDisplayName(user)}
                  </Text>
                  <Text numberOfLines={1} style={[styles.userHandle, { color: palette.textSecondary }]}>
                    {getAtHandle(user)}
                  </Text>
                </View>
                <View style={[styles.lockCircle, { backgroundColor: palette.primarySoft }]}>
                  <Lock size={16} color={palette.primary} />
                </View>
              </GlassCard>

              {/* Lockout Alert Banner */}
              {rateLimit.isLockedOut ? (
                <View
                  style={[
                    styles.lockoutBanner,
                    {
                      backgroundColor: palette.errorSoft,
                      borderColor: palette.error,
                    },
                  ]}
                >
                  <AlertTriangle size={18} color={palette.error} />
                  <Text style={[styles.lockoutText, { color: palette.error }]}>
                    Too many failed attempts. Unlock resets in {lockoutSecondsLeft}s.
                  </Text>
                </View>
              ) : null}

              {/* Biometric / Device Lock Unlock Stage OR Circular PIN Keypad */}
              {!showPinPad && supportsNativePrompt ? (
                <GlassCard style={styles.biometricCard} accentBorder>
                  <View style={styles.bioHaloWrap}>
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.bioHaloRing,
                        {
                          borderColor: palette.primary,
                          opacity: bioPulseAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0.45, 0.10],
                          }),
                          transform: [
                            {
                              scale: bioPulseAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [0.95, 1.24],
                              }),
                            },
                          ],
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handleTriggerBiometric}
                      style={({ pressed }) => [
                        styles.bioMedallion,
                        {
                          backgroundColor: palette.primarySoft,
                          borderColor: palette.glassAccentBorder,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Unlock with ${biometricName}`}
                    >
                      <BiometricIcon size={46} color={palette.primary} />
                    </Pressable>
                  </View>

                  <Text style={[styles.bioTitle, { color: palette.textPrimary }]}>
                    Unlock with {biometricName}
                  </Text>
                  <Text style={[styles.bioSubtitle, { color: palette.textSecondary }]}>
                    Verify your identity to decrypt conversations and active keys.
                  </Text>

                  <View style={{ width: '100%', gap: 10, marginTop: 6 }}>
                    <PrimaryButton
                      title={`Verify ${biometricName}`}
                      icon={<BiometricIcon size={18} color="#FFFFFF" />}
                      onPress={handleTriggerBiometric}
                    />
                    <SecondaryButton
                      title="Use App Lock PIN"
                      icon={<KeyRound size={17} color={palette.primary} />}
                      onPress={() => setShowPinPad(true)}
                    />
                  </View>
                </GlassCard>
              ) : (
                <View style={styles.pinStage}>
                  <View style={styles.pinHeaderRow}>
                    <View>
                      <Text style={[styles.pinHeading, { color: palette.textPrimary }]}>
                        Enter Passcode
                      </Text>
                      <Text style={[styles.pinSub, { color: palette.textSecondary }]}>
                        {targetPinLength}-digit security PIN
                      </Text>
                    </View>

                    {/* Segmented 6 / 4 Digit Pill Toggle */}
                    <View
                      style={[
                        styles.lengthSegment,
                        {
                          backgroundColor: palette.bgElevated,
                          borderColor: palette.borderSubtle,
                        },
                      ]}
                    >
                      {([6, 4] as const).map((len) => {
                        const active = targetPinLength === len;
                        return (
                          <Pressable
                            key={len}
                            onPress={() => {
                              if (targetPinLength === len) return;
                              setTargetPinLength(len);
                              setEnteredPin('');
                              setPinError(null);
                            }}
                            style={[
                              styles.lengthSegBtn,
                              active && { backgroundColor: palette.primary },
                            ]}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '700',
                                color: active ? '#FFFFFF' : palette.textSecondary,
                              }}
                            >
                              {len}D
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {/* Animated Shake PIN Indicators */}
                  <Animated.View
                    style={[
                      styles.dotsContainer,
                      { transform: [{ translateX: shakeAnim }] },
                    ]}
                  >
                    {Array.from({ length: targetPinLength }).map((_, idx) => {
                      const filled = enteredPin.length > idx;
                      const isCurrent = enteredPin.length === idx && !isVerifying;
                      return (
                        <View
                          key={idx}
                          style={[
                            styles.dotSlot,
                            {
                              borderColor: pinError
                                ? palette.error
                                : filled || isCurrent
                                  ? palette.primary
                                  : palette.borderSubtle,
                              backgroundColor: filled
                                ? palette.primary
                                : palette.bgElevated,
                              transform: [{ scale: filled ? 1.14 : 1 }],
                            },
                          ]}
                        />
                      );
                    })}
                  </Animated.View>

                  {/* Feedback / Verifying / Error Banner */}
                  <View style={styles.feedbackSlot}>
                    {isVerifying ? (
                      <View style={styles.verifyingRow}>
                        <ActivityIndicator size="small" color={palette.primary} />
                        <Text style={{ fontSize: 12.5, fontWeight: '600', color: palette.primary }}>
                          Unlocking vault…
                        </Text>
                      </View>
                    ) : pinError ? (
                      <Text style={[styles.pinErrorText, { color: palette.error }]}>{pinError}</Text>
                    ) : null}
                  </View>

                  {/* Refined Circular Glass Keypad */}
                  <View style={[styles.keypadStack, { gap: keypadRowGap }]}>
                    {KEYPAD_ROWS.map((row, rIdx) => (
                      <View key={rIdx} style={styles.keypadRow}>
                        {row.map((item) => (
                          <Pressable
                            key={item.digit}
                            onPress={() => void handleDigitPress(item.digit)}
                            disabled={rateLimit.isLockedOut || isVerifying}
                            style={({ pressed }) => [
                              styles.circleKey,
                              {
                                width: keyDiameter,
                                height: keyDiameter,
                                borderRadius: keyDiameter / 2,
                                backgroundColor: pressed
                                  ? palette.primarySoft
                                  : isDark
                                    ? 'rgba(255, 255, 255, 0.08)'
                                    : 'rgba(255, 255, 255, 0.92)',
                                borderColor: pressed ? palette.primary : palette.glassBorder,
                                transform: [{ scale: pressed ? 0.93 : 1 }],
                              },
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel={item.digit}
                          >
                            <Text style={[styles.keyNumeral, { color: palette.textPrimary }]}>
                              {item.digit}
                            </Text>
                            {item.sub ? (
                              <Text style={[styles.keyAlpha, { color: palette.textMuted }]}>
                                {item.sub}
                              </Text>
                            ) : null}
                          </Pressable>
                        ))}
                      </View>
                    ))}

                    {/* Bottom Row: Biometric/Clear | 0 | Delete */}
                    <View style={styles.keypadRow}>
                      {enteredPin.length > 0 ? (
                        <Pressable
                          onPress={handleClear}
                          disabled={isVerifying}
                          style={({ pressed }) => [
                            styles.ghostKey,
                            {
                              width: keyDiameter,
                              height: keyDiameter,
                              borderRadius: keyDiameter / 2,
                              opacity: pressed ? 0.65 : 1,
                            },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel="Clear PIN"
                        >
                          <RotateCcw size={20} color={palette.textSecondary} />
                          <Text style={[styles.ghostKeyLabel, { color: palette.textSecondary }]}>
                            Clear
                          </Text>
                        </Pressable>
                      ) : capabilities?.isEnrolled ? (
                        <Pressable
                          onPress={() => void handleTriggerBiometric()}
                          disabled={isVerifying}
                          style={({ pressed }) => [
                            styles.circleKey,
                            {
                              width: keyDiameter,
                              height: keyDiameter,
                              borderRadius: keyDiameter / 2,
                              backgroundColor: palette.primarySoft,
                              borderColor: palette.glassAccentBorder,
                              transform: [{ scale: pressed ? 0.93 : 1 }],
                            },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Unlock with ${biometricName}`}
                        >
                          <BiometricIcon size={25} color={palette.primary} />
                        </Pressable>
                      ) : (
                        <View style={{ width: keyDiameter, height: keyDiameter }} />
                      )}

                      <Pressable
                        onPress={() => void handleDigitPress('0')}
                        disabled={rateLimit.isLockedOut || isVerifying}
                        style={({ pressed }) => [
                          styles.circleKey,
                          {
                            width: keyDiameter,
                            height: keyDiameter,
                            borderRadius: keyDiameter / 2,
                            backgroundColor: pressed
                              ? palette.primarySoft
                              : isDark
                                ? 'rgba(255, 255, 255, 0.08)'
                                : 'rgba(255, 255, 255, 0.92)',
                            borderColor: pressed ? palette.primary : palette.glassBorder,
                            transform: [{ scale: pressed ? 0.93 : 1 }],
                          },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="0"
                      >
                        <Text style={[styles.keyNumeral, { color: palette.textPrimary }]}>0</Text>
                      </Pressable>

                      <Pressable
                        onPress={handleBackspace}
                        disabled={isVerifying || enteredPin.length === 0}
                        style={({ pressed }) => [
                          styles.ghostKey,
                          {
                            width: keyDiameter,
                            height: keyDiameter,
                            borderRadius: keyDiameter / 2,
                            opacity: enteredPin.length === 0 ? 0.35 : pressed ? 0.65 : 1,
                          },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Delete digit"
                      >
                        <Delete size={24} color={palette.textPrimary} />
                      </Pressable>
                    </View>
                  </View>
                </View>
              )}

              {/* Bottom Vault Recovery Bar */}
              <View style={styles.footerBar}>
                {showPinPad && capabilities?.isEnrolled ? (
                  <Pressable
                    onPress={() => {
                      setShowPinPad(false);
                      void handleTriggerBiometric();
                    }}
                    style={[
                      styles.footerPillBtn,
                      { backgroundColor: palette.primarySoft, borderColor: palette.glassAccentBorder },
                    ]}
                  >
                    <BiometricIcon size={15} color={palette.primary} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: palette.primary }}>
                      Use {biometricName}
                    </Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => setShowPasswordRecovery(true)}
                  hitSlop={8}
                  style={styles.forgotBtn}
                >
                  <KeyRound size={13} color={palette.textSecondary} />
                  <Text style={[styles.forgotText, { color: palette.textSecondary }]}>
                    Forgot PIN? Verify via Account Password
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </SafeAreaView>
      </BlurView>

      {/* Redesigned Forgot PIN Recovery Modal */}
      <Modal
        visible={showPasswordRecovery}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => {
          if (!isRecovering && !isSavingResetPin) setShowPasswordRecovery(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalBackdrop}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: 'center',
              alignItems: 'center',
              width: '100%',
            }}
            style={{ width: '100%' }}
          >
          <GlassCard
            style={[styles.modalCard, { backgroundColor: palette.bgElevated }]}
            accentBorder
          >
            <View style={styles.modalStepBadge}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: palette.primary, letterSpacing: 0.6 }}>
                {recoveryStage === 'verify_password' ? 'STEP 1 OF 2 · VERIFY IDENTITY' : 'STEP 2 OF 2 · NEW PASSCODE'}
              </Text>
            </View>

            {recoveryStage === 'verify_password' ? (
              <>
                <View style={styles.modalHeader}>
                  <View style={[styles.modalIconBox, { backgroundColor: palette.primarySoft }]}>
                    <ShieldCheck size={24} color={palette.primary} />
                  </View>
                  <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>
                    Verify Account Password
                  </Text>
                  <Text style={[styles.modalSubtitle, { color: palette.textSecondary }]}>
                    Enter your HEYVO password to authenticate securely and set a new App Lock PIN.
                  </Text>
                </View>

                <GlassInput
                  label="Account Password"
                  value={recoveryPassword}
                  onChangeText={setRecoveryPassword}
                  placeholder="Enter your password"
                  secureTextEntry
                  autoCapitalize="none"
                  containerStyle={{ marginTop: SPACING.sm, marginBottom: SPACING.md }}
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
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="Continue"
                    loading={isRecovering}
                    onPress={handleVerifyAccountPassword}
                    disabled={isRecovering || !recoveryPassword}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : (
              <>
                <View style={styles.modalHeader}>
                  <View style={[styles.modalIconBox, { backgroundColor: palette.primarySoft }]}>
                    <KeyRound size={24} color={palette.primary} />
                  </View>
                  <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>
                    Set New App PIN
                  </Text>
                  <Text style={[styles.modalSubtitle, { color: palette.textSecondary }]}>
                    Identity verified. Choose a 4 or 6-digit PIN to protect this device.
                  </Text>
                </View>

                <View style={[styles.lengthSelectorRow, { backgroundColor: palette.bgSecondary }]}>
                  {([4, 6] as const).map((len) => {
                    const active = resetPinLength === len;
                    return (
                      <Pressable
                        key={len}
                        onPress={() => {
                          setResetPinLength(len);
                          setNewResetPin('');
                          setConfirmResetPin('');
                          setResetPinError(null);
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

                <GlassInput
                  label={`New ${resetPinLength}-Digit PIN`}
                  value={newResetPin}
                  onChangeText={(val) => setNewResetPin(val.replace(/\D/g, '').slice(0, resetPinLength))}
                  placeholder={`Enter ${resetPinLength} digits`}
                  secureTextEntry
                  keyboardType="number-pad"
                  maxLength={resetPinLength}
                  containerStyle={{ marginTop: SPACING.sm }}
                />

                <GlassInput
                  label="Confirm New PIN"
                  value={confirmResetPin}
                  onChangeText={(val) => setConfirmResetPin(val.replace(/\D/g, '').slice(0, resetPinLength))}
                  placeholder={`Re-enter ${resetPinLength} digits`}
                  secureTextEntry
                  keyboardType="number-pad"
                  maxLength={resetPinLength}
                  containerStyle={{ marginTop: SPACING.sm, marginBottom: SPACING.md }}
                />

                {resetPinError ? (
                  <Text style={[styles.pinErrorText, { color: palette.error, marginBottom: SPACING.md }]}>
                    {resetPinError}
                  </Text>
                ) : null}

                <View style={styles.modalActions}>
                  <SecondaryButton
                    title="Unlock Now"
                    onPress={() => {
                      setShowPasswordRecovery(false);
                      setRecoveryStage('verify_password');
                      unlock();
                    }}
                    disabled={isSavingResetPin}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="Save & Unlock"
                    loading={isSavingResetPin}
                    onPress={handleApplyNewResetPin}
                    disabled={
                      isSavingResetPin ||
                      newResetPin.length !== resetPinLength ||
                      confirmResetPin.length !== resetPinLength
                    }
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            )}
          </GlassCard>
          </ScrollView>
        </KeyboardAvoidingView>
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
  orbTop: {
    position: 'absolute',
    top: -110,
    right: -70,
    width: 300,
    height: 300,
    borderRadius: 150,
  },
  orbBottom: {
    position: 'absolute',
    bottom: -120,
    left: -80,
    width: 320,
    height: 320,
    borderRadius: 160,
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
  innerWrap: {
    flex: 1,
    width: '100%',
    maxWidth: 400,
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandName: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  brandSub: {
    fontSize: 11,
    fontWeight: '600',
  },
  securityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  securityChipText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 20,
  },
  userName: {
    fontSize: 16.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  userHandle: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 1,
  },
  lockCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockoutBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  lockoutText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  biometricCard: {
    alignItems: 'center',
    padding: SPACING.xl,
    gap: 12,
    marginVertical: SPACING.md,
  },
  bioHaloWrap: {
    width: 124,
    height: 124,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bioHaloRing: {
    position: 'absolute',
    width: 118,
    height: 118,
    borderRadius: 59,
    borderWidth: 2,
  },
  bioMedallion: {
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bioTitle: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  bioSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  pinStage: {
    alignItems: 'center',
    width: '100%',
    gap: 12,
  },
  pinHeaderRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  pinHeading: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  pinSub: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 1,
  },
  lengthSegment: {
    flexDirection: 'row',
    borderRadius: RADII.pill,
    borderWidth: 1,
    padding: 3,
    gap: 3,
  },
  lengthSegBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  dotsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingVertical: 8,
  },
  dotSlot: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 2,
  },
  feedbackSlot: {
    minHeight: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  verifyingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pinErrorText: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  keypadStack: {
    width: '100%',
    maxWidth: 310,
    alignItems: 'center',
  },
  keypadRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  circleKey: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  keyNumeral: {
    fontSize: 26,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    lineHeight: 30,
  },
  keyAlpha: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginTop: 1,
  },
  ghostKey: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  ghostKeyLabel: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  footerBar: {
    alignItems: 'center',
    gap: 10,
    paddingTop: 4,
    paddingBottom: 6,
  },
  footerPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  forgotBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  forgotText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 390,
    padding: SPACING.xl,
  },
  modalStepBadge: {
    alignSelf: 'center',
    marginBottom: SPACING.sm,
  },
  modalHeader: {
    alignItems: 'center',
    gap: 6,
    marginBottom: SPACING.sm,
  },
  modalIconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  modalSubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  modalActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  lengthSelectorRow: {
    flexDirection: 'row',
    borderRadius: RADII.lg,
    padding: 4,
    gap: 4,
    marginTop: SPACING.xs,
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
    fontSize: 13.5,
    fontWeight: '700',
  },
});
