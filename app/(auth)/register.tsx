/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { ArrowLeft, CheckCircle2, Copy, Eye, EyeOff, KeyRound, Server, Share2 } from 'lucide-react-native';
import {
  GlassBackground,
  GlassCard,
  GlassInput,
  PrimaryButton,
  SecondaryButton,
} from '../../src/components/GlassPrimitives';
import { ServerConfigModal } from '../../src/components/ServerConfigModal';
import {
  applyBloomSnapshot,
  checkUsernameLocally,
  getLocalBloomVersion,
  loadCachedBloomFilter,
  type ServerUsernameFilterPayload,
} from '../../src/crypto/bloomFilter';
import { api, ApiError } from '../../src/services/api';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { COUNTRY_CODES, resolvePhoneInput, sanitize10DigitPhone, sanitizeNationalDigits } from '../../src/utils/phone';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function RegisterScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const checkPhone = useAuthStore((s) => s.checkPhone);
  const registerAccount = useAuthStore((s) => s.registerAccount);
  const clearPendingRecoveryKey = useAuthStore((s) => s.clearPendingRecoveryKey);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [phoneExistsError, setPhoneExistsError] = useState(false);

  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [recoveryKey, setRecoveryKey] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmedSaved, setConfirmedSaved] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 2) {
        setStep(1);
        return true;
      }
      if (step === 3) {
        return true; // Require user to acknowledge saving recovery key
      }
      return false;
    });
    return () => sub.remove();
  }, [step]);

  useEffect(() => {
    void (async () => {
      const localVersion = await loadCachedBloomFilter();
      try {
        const verRes = await api.get<{ version: string }>('/public/username-filter/version', false);
        if (verRes.version !== localVersion) {
          const snap = await api.get<ServerUsernameFilterPayload>('/public/username-filter', false);
          await applyBloomSnapshot(snap);
        }
      } catch {
        // Offline/non-fatal
      }
    })();
  }, []);

  useEffect(() => {
    if (step !== 2) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!username.trim()) {
      setUsernameStatus({ state: 'idle', message: '' });
      return;
    }

    const local = checkUsernameLocally(username);
    if (!local.valid) {
      setUsernameStatus({
        state: 'invalid',
        message: local.validationError ?? 'Invalid username',
      });
      return;
    }

    if (local.mightExistInBloom) {
      setUsernameStatus({ state: 'checking', message: 'Verifying username availability…' });
    } else {
      setUsernameStatus({ state: 'checking', message: 'Checking server availability…' });
    }

    debounceRef.current = setTimeout(async () => {
      try {
        const res = await api.get<{ available: boolean; reason?: string; error?: string; code?: string }>(
          `/users/check-username?username=${encodeURIComponent(local.normalized)}`,
          false,
        );
        if (res.available) {
          setUsernameStatus({ state: 'available', message: `@${local.normalized} is available` });
        } else {
          setUsernameStatus({
            state: 'taken',
            message: res.reason ?? res.error ?? `@${local.normalized} is unavailable.`,
          });
        }
      } catch (err) {
        setUsernameStatus({
          state: 'error',
          message:
            err instanceof ApiError
              ? err.message
              : 'Could not verify username availability with server.',
        });
      }
    }, 260);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [username, step]);

  const handleCheckPhoneStep = async () => {
    if (loading) return;
    setError(null);
    setPhoneExistsError(false);
    const cleanDigits = sanitize10DigitPhone(phoneNumber);
    if (!cleanDigits) {
      setError('Please enter your 10-digit mobile number.');
      return;
    }
    if (cleanDigits.length !== 10) {
      setError('Mobile number must be exactly 10 digits.');
      return;
    }
    setLoading(true);
    try {
      const res = await checkPhone(countryCode, cleanDigits);
      if (res.exists) {
        setPhoneExistsError(true);
        // Automatically redirect to the login page carrying the mobile number
        router.replace({
          pathname: '/(auth)/login',
          params: {
            countryCode,
            prefillPhone: cleanDigits,
            notice: 'This mobile number is already registered. Please log in to your existing account.',
          },
        });
        return;
      } else {
        setNormalizedPhone(res.normalizedPhone);
        setStep(2);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to verify mobile number. Check connection.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterAccount = async () => {
    if (loading) return;
    setError(null);
    const local = checkUsernameLocally(username);
    if (!local.valid) {
      setError(local.validationError ?? 'Choose a valid username.');
      return;
    }
    if (usernameStatus.state === 'taken') {
      setError('This username is already taken.');
      return;
    }
    if (password.length < 12) {
      setError('Use a strong password of at least 12 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      // Authoritative live server username verification before creating account or recovery key (commit c12beeb)
      setUsernameStatus({ state: 'checking', message: 'Verifying username availability with server…' });
      const availability = await api.get<{ available: boolean; reason?: string; error?: string }>(
        `/users/check-username?username=${encodeURIComponent(local.normalized)}`,
        false,
      );
      if (!availability.available) {
        const msg = availability.reason ?? availability.error ?? 'This username is already taken.';
        setUsernameStatus({ state: 'taken', message: msg });
        setError(msg);
        setLoading(false);
        return;
      }
      setUsernameStatus({ state: 'available', message: `@${local.normalized} is available` });

      const cleanDigits = sanitize10DigitPhone(phoneNumber);
      const res = await registerAccount({
        countryCode,
        phoneNumber: cleanDigits,
        username: local.normalized,
        password,
      });
      setRecoveryKey(res.recoveryKey);
      setStep(3);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PHONE_EXISTS') {
        router.replace({
          pathname: '/(auth)/login',
          params: {
            countryCode,
            prefillPhone: sanitize10DigitPhone(phoneNumber),
            notice: 'This mobile number is already registered. Please log in to your existing account.',
          },
        });
        return;
      }
      if (err instanceof ApiError && (err.code === 'USERNAME_TAKEN' || err.status === 409)) {
        setStep(2);
        setUsernameStatus({ state: 'taken', message: err.message });
      }
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not verify username or create account. Check connection.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFinish = () => {
    clearPendingRecoveryKey();
    router.replace('/(tabs)/chats');
  };

  return (
    <GlassBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.scroll,
              { paddingHorizontal: layout.horizontalPadding, alignItems: 'center' },
            ]}
          >
            <View style={[styles.container, { maxWidth: layout.maxFormWidth }]}>
              {step < 3 ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                  <Pressable onPress={() => (step === 2 ? setStep(1) : router.back())} style={styles.backRow}>
                    <ArrowLeft size={20} color={palette.textPrimary} />
                    <Text style={[styles.backText, { color: palette.textPrimary }]}>
                      {step === 2 ? 'Phone Number' : 'Back'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setServerModalOpen(true)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingVertical: 5,
                      paddingHorizontal: 10,
                      borderRadius: RADII.pill,
                      backgroundColor: palette.bgSecondary,
                      borderColor: palette.borderSubtle,
                      borderWidth: StyleSheet.hairlineWidth,
                    }}
                  >
                    <Server size={13} color={palette.textSecondary} />
                    <Text style={{ fontSize: 11.5, color: palette.textSecondary, fontWeight: '600' }}>
                      Server
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              <View style={styles.stepBar}>
                {[1, 2, 3].map((n) => (
                  <View
                    key={n}
                    style={[
                      styles.stepDot,
                      { backgroundColor: step >= n ? palette.primary : palette.borderSubtle },
                    ]}
                  />
                ))}
              </View>

              {step === 1 ? (
                <GlassCard style={styles.card} accentBorder>
                  <Text style={[styles.heading, { color: palette.textPrimary }]}>
                    Step 1 · Mobile Number
                  </Text>
                  <Text style={[styles.desc, { color: palette.textSecondary }]}>
                    Version 1 creates your account directly without SMS OTP and uses your recovery
                    key for password recovery.
                  </Text>

                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {COUNTRY_CODES.map((c) => {
                      const active = countryCode === c.code;
                      return (
                        <Pressable
                          key={c.code}
                          onPress={() => setCountryCode(c.code)}
                          style={[
                            styles.codePill,
                            {
                              backgroundColor: active ? palette.primary : palette.bgSecondary,
                              borderColor: active ? palette.primary : palette.borderSubtle,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 12.5,
                              fontWeight: '600',
                              color: active ? '#FFFFFF' : palette.textPrimary,
                            }}
                          >
                            {c.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <GlassInput
                    label="Mobile Number (10 digits)"
                    value={phoneNumber}
                    onChangeText={(t) => {
                      const digitsOnly = sanitize10DigitPhone(t);
                      setPhoneNumber(digitsOnly);
                      if (error) setError(null);
                      if (phoneExistsError) setPhoneExistsError(false);
                    }}
                    keyboardType="number-pad"
                    maxLength={10}
                    placeholder="10-digit mobile number"
                  />

                  {error ? (
                    <View style={[styles.errBox, { backgroundColor: palette.errorSoft }]}>
                      <Text style={{ color: palette.error, fontSize: 13, fontWeight: '600' }}>{error}</Text>
                      {phoneExistsError ? (
                        <Pressable
                          onPress={() =>
                            router.replace({
                              pathname: '/(auth)/login',
                              params: {
                                countryCode,
                                prefillPhone: sanitize10DigitPhone(phoneNumber),
                                notice: 'This mobile number is already registered. Please log in to your existing account.',
                              },
                            })
                          }
                          style={{ marginTop: 6 }}
                        >
                          <Text style={{ color: palette.primary, fontWeight: '700', fontSize: 13 }}>
                            Go to Sign In →
                          </Text>
                        </Pressable>
                      ) : null}
                      {error.includes('Unable to reach HEYVO server') || error.includes('server URL') || error.includes('timed out') || error.includes('waking up') || error.includes('cold start') ? (
                        <View style={{ gap: 6 }}>
                          <Pressable
                            onPress={() => {
                              setError(null);
                              void handleCheckPhoneStep();
                            }}
                            style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                          >
                            <Text style={{ color: palette.primary, fontWeight: '700', fontSize: 13 }}>
                              🔄 Retry (server may be waking up from sleep)
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => setServerModalOpen(true)}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                          >
                            <Server size={14} color={palette.primary} />
                            <Text style={{ color: palette.primary, fontWeight: '700', fontSize: 13 }}>
                              Configure Server URL / Test Connection →
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  <PrimaryButton
                    title="Continue"
                    onPress={handleCheckPhoneStep}
                    loading={loading}
                    disabled={loading}
                  />
                </GlassCard>
              ) : null}

              {step === 2 ? (
                <GlassCard style={styles.card} accentBorder>
                  <Text style={[styles.heading, { color: palette.textPrimary }]}>
                    Step 2 · Username & Password
                  </Text>
                  <Text style={[styles.desc, { color: palette.textSecondary }]}>
                    Number verified: {normalizedPhone || `${countryCode}${phoneNumber}`} · Bloom v
                    {getLocalBloomVersion()}
                  </Text>

                  <GlassInput
                    label="Unique Username (letters, digits, underscore)"
                    value={username}
                    onChangeText={setUsername}
                    placeholder="your_username"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {usernameStatus.message ? (
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: '600',
                        color:
                          usernameStatus.state === 'available'
                            ? palette.success
                            : usernameStatus.state === 'taken' ||
                                usernameStatus.state === 'invalid' ||
                                usernameStatus.state === 'error'
                              ? palette.error
                              : palette.textSecondary,
                      }}
                    >
                      {usernameStatus.message}
                    </Text>
                  ) : null}

                  <GlassInput
                    label="Password (minimum 12 characters)"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!showPw}
                    placeholder="Create strong passphrase"
                    autoCapitalize="none"
                    rightElement={
                      <Pressable onPress={() => setShowPw((v) => !v)}>
                        {showPw ? (
                          <EyeOff size={18} color={palette.textMuted} />
                        ) : (
                          <Eye size={18} color={palette.textMuted} />
                        )}
                      </Pressable>
                    }
                  />

                  <GlassInput
                    label="Confirm Password"
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showPw}
                    placeholder="Re-enter password"
                    autoCapitalize="none"
                  />

                  {error ? (
                    <View style={[styles.errBox, { backgroundColor: palette.errorSoft }]}>
                      <Text style={{ color: palette.error, fontSize: 13, fontWeight: '600' }}>{error}</Text>
                    </View>
                  ) : null}

                  <PrimaryButton
                    title="Create Account & Generate E2EE Keys"
                    onPress={handleRegisterAccount}
                    loading={loading}
                    disabled={loading}
                  />
                </GlassCard>
              ) : null}

              {step === 3 ? (
                <GlassCard style={styles.card} accentBorder>
                  <View style={styles.keyHeader}>
                    <KeyRound size={24} color={palette.primary} />
                    <Text style={[styles.heading, { color: palette.textPrimary }]}>
                      Save Your 256-Bit Recovery Key
                    </Text>
                  </View>
                  <Text style={[styles.desc, { color: palette.textSecondary }]}>
                    Store this key offline in a password manager or safe location. HEYVO never stores
                    this key and cannot recover your password without it.
                  </Text>

                  <View
                    style={[
                      styles.keyBox,
                      { backgroundColor: palette.bgSecondary, borderColor: palette.glassAccentBorder },
                    ]}
                  >
                    <Text selectable style={[styles.keyMono, { color: palette.textPrimary }]}>
                      {recoveryKey}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <SecondaryButton
                      title={copied ? 'Copied!' : 'Copy Key'}
                      onPress={async () => {
                        await Clipboard.setStringAsync(recoveryKey);
                        setCopied(true);
                      }}
                      icon={<Copy size={16} color={palette.primary} />}
                      style={{ flex: 1 }}
                    />
                    <SecondaryButton
                      title="Share / Backup"
                      onPress={() =>
                        void Share.share({
                          message: `HEYVO Account Recovery Key (Keep Private):\n${recoveryKey}`,
                        })
                      }
                      icon={<Share2 size={16} color={palette.primary} />}
                      style={{ flex: 1 }}
                    />
                  </View>

                  <Pressable
                    onPress={() => setConfirmedSaved((v) => !v)}
                    style={[styles.checkRow, { borderColor: palette.borderSubtle }]}
                  >
                    <CheckCircle2
                      size={22}
                      color={confirmedSaved ? palette.primary : palette.textMuted}
                    />
                    <Text style={{ flex: 1, fontSize: 13.5, color: palette.textPrimary, fontWeight: '600' }}>
                      I have saved my recovery key safely offline.
                    </Text>
                  </Pressable>

                  <PrimaryButton
                    title="Continue to Encrypted Chats"
                    onPress={handleFinish}
                    disabled={!confirmedSaved}
                  />
                </GlassCard>
              ) : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <ServerConfigModal
        visible={serverModalOpen}
        onClose={() => setServerModalOpen(false)}
        onSaved={() => setError(null)}
      />
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingVertical: SPACING.lg },
  container: { width: '100%', gap: SPACING.md },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  stepBar: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  stepDot: { flex: 1, height: 5, borderRadius: 3 },
  card: { padding: SPACING.lg, gap: SPACING.md },
  heading: { fontSize: 20, fontWeight: '800' },
  desc: { fontSize: 13.5, lineHeight: 19 },
  codePill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  errBox: { padding: SPACING.md, borderRadius: RADII.md },
  keyHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  keyBox: { padding: SPACING.md, borderRadius: RADII.lg, borderWidth: 1.5 },
  keyMono: { fontFamily: 'Courier', fontSize: 14, fontWeight: '700', lineHeight: 22, textAlign: 'center' },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: SPACING.md,
    borderWidth: 1,
    borderRadius: RADII.lg,
  },
});
