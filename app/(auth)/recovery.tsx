/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { ArrowLeft, Check, Eye, EyeOff, KeyRound } from 'lucide-react-native';
import {
  GlassBackground,
  GlassCard,
  GlassInput,
  PrimaryButton,
  SecondaryButton,
} from '../../src/components/GlassPrimitives';
import { bindDeviceIdToLocalState, createPendingDeviceKeys } from '../../src/crypto/e2eeManager';
import { clearAllKeystoreData } from '../../src/crypto/keystore';
import { deriveRecoveryVerifier, generateRecoveryKey } from '../../src/crypto/protocol';
import { api, ApiError } from '../../src/services/api';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function RecoveryScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();

  const [step, setStep] = useState<'verify' | 'reset' | 'done'>('verify');
  const [identifier, setIdentifier] = useState('');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [revokeOtherDevices, setRevokeOtherDevices] = useState(true);
  const [rotateKey, setRotateKey] = useState(true);
  const [nextRecoveryKey, setNextRecoveryKey] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedNewKey, setCopiedNewKey] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'reset') {
        setStep('verify');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [step]);

  const handleVerifyKey = async () => {
    if (loading) return;
    setError(null);
    if (!identifier.trim() || !recoveryKeyInput.trim()) {
      setError('Enter both your account identifier and recovery key.');
      return;
    }
    setLoading(true);
    try {
      const verifier = deriveRecoveryVerifier(recoveryKeyInput);
      const res = await api.post<{ recoveryToken: string }>(
        '/auth/forgot-password',
        {
          identifier: identifier.trim().replace(/^@+/, ''),
          recoveryVerifier: verifier,
        },
        false,
      );
      setRecoveryToken(res.recoveryToken);
      setStep('reset');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Recovery key verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (loading) return;
    setError(null);
    if (newPassword.length < 12) {
      setError('New password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPw) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await clearAllKeystoreData();
      const { registrationPayload } = await createPendingDeviceKeys();
      let newKey: string | null = null;
      let newRecoveryVerifier: string | undefined;
      if (rotateKey) {
        const gen = generateRecoveryKey();
        newKey = gen.recoveryKey;
        newRecoveryVerifier = gen.recoveryVerifier;
      }

      const resetRes = await api.post<{ ok: boolean; enrolledDeviceId?: string | null }>(
        '/auth/reset-password',
        {
          recoveryToken,
          newPassword,
          newRecoveryVerifier,
          revokeAllOtherDevices: revokeOtherDevices,
          deviceKeys: registrationPayload,
        },
        false,
      );

      if (resetRes.enrolledDeviceId) {
        await bindDeviceIdToLocalState(resetRes.enrolledDeviceId);
      }

      setNextRecoveryKey(newKey);
      setStep('done');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <GlassBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.scroll,
              { paddingHorizontal: layout.horizontalPadding, alignItems: 'center' },
            ]}
          >
            <View style={[styles.container, { maxWidth: layout.maxFormWidth }]}>
              <Pressable
                onPress={() => {
                  if (step === 'reset') {
                    setError(null);
                    setStep('verify');
                  } else if (router.canGoBack()) {
                    router.back();
                  } else {
                    router.replace('/(auth)/login');
                  }
                }}
                style={({ pressed }) => [styles.backRow, { opacity: pressed ? 0.72 : 1 }]}
                hitSlop={8}
              >
                <View
                  style={[
                    styles.backCircle,
                    { backgroundColor: palette.glassCard, borderColor: palette.glassBorder },
                  ]}
                >
                  <ArrowLeft size={18} color={palette.textPrimary} />
                </View>
                <Text style={[styles.backText, { color: palette.textPrimary }]}>Back</Text>
              </Pressable>

              <GlassCard style={styles.card} accentBorder>
                <View style={styles.titleRow}>
                  <KeyRound size={22} color={palette.primary} />
                  <Text style={[styles.heading, { color: palette.textPrimary }]}>Account Recovery</Text>
                </View>

                {step === 'verify' ? (
                  <>
                    <Text style={[styles.desc, { color: palette.textSecondary }]}>
                      Resetting your password via recovery key sets a new password and enrolls fresh
                      device keys. Previous message history remains encrypted unless backed up on a
                      trusted device.
                    </Text>
                    <GlassInput
                      label="Username or E.164 Phone Number"
                      value={identifier}
                      onChangeText={setIdentifier}
                      autoCapitalize="none"
                      placeholder="@username or +14155550101"
                    />
                    <GlassInput
                      label="256-Bit Recovery Key"
                      value={recoveryKeyInput}
                      onChangeText={setRecoveryKeyInput}
                      autoCapitalize="characters"
                      placeholder="HEYVO-XXXX-XXXX-..."
                      multiline
                    />
                    {error ? <Text style={{ color: palette.error, fontSize: 13 }}>{error}</Text> : null}
                    <PrimaryButton title="Verify Recovery Key" onPress={handleVerifyKey} loading={loading} />
                  </>
                ) : null}

                {step === 'reset' ? (
                  <>
                    <GlassInput
                      label="New Password (minimum 12 characters)"
                      value={newPassword}
                      onChangeText={setNewPassword}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      rightElement={
                        <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
                          {showPassword ? (
                            <EyeOff size={18} color={palette.textMuted} />
                          ) : (
                            <Eye size={18} color={palette.textMuted} />
                          )}
                        </Pressable>
                      }
                    />
                    <GlassInput
                      label="Confirm New Password"
                      value={confirmPw}
                      onChangeText={setConfirmPw}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                    />
                    <View style={styles.switchRow}>
                      <Text style={{ flex: 1, fontSize: 13.5, color: palette.textPrimary }}>
                        Revoke all previously logged-in devices
                      </Text>
                      <Switch value={revokeOtherDevices} onValueChange={setRevokeOtherDevices} />
                    </View>
                    <View style={styles.switchRow}>
                      <Text style={{ flex: 1, fontSize: 13.5, color: palette.textPrimary }}>
                        Rotate and issue new recovery key
                      </Text>
                      <Switch value={rotateKey} onValueChange={setRotateKey} />
                    </View>
                    {error ? <Text style={{ color: palette.error, fontSize: 13 }}>{error}</Text> : null}
                    <PrimaryButton title="Reset Password" onPress={handleResetPassword} loading={loading} />
                  </>
                ) : null}

                {step === 'done' ? (
                  <>
                    <Text style={[styles.desc, { color: palette.success, fontWeight: '700' }]}>
                      Password updated cleanly.
                    </Text>
                    {nextRecoveryKey ? (
                      <>
                        <Text style={[styles.desc, { color: palette.textSecondary }]}>
                          Save your rotated recovery key safely offline:
                        </Text>
                        <View
                          style={[
                            styles.keyBox,
                            { backgroundColor: palette.bgSecondary, borderColor: palette.glassAccentBorder },
                          ]}
                        >
                          <Text selectable style={[styles.keyMono, { color: palette.textPrimary }]}>
                            {nextRecoveryKey}
                          </Text>
                        </View>
                        <SecondaryButton
                          title={copiedNewKey ? 'Copied to Clipboard!' : 'Copy New Recovery Key'}
                          icon={copiedNewKey ? <Check size={16} color={palette.primary} /> : undefined}
                          onPress={async () => {
                            await Clipboard.setStringAsync(nextRecoveryKey);
                            setCopiedNewKey(true);
                            setTimeout(() => setCopiedNewKey(false), 2200);
                          }}
                        />
                      </>
                    ) : null}
                    <PrimaryButton title="Sign In with New Password" onPress={() => router.replace('/(auth)/login')} />
                  </>
                ) : null}
              </GlassCard>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingVertical: SPACING.lg },
  container: { width: '100%', gap: SPACING.md },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  backCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: { fontSize: 15, fontWeight: '700' },
  card: { padding: SPACING.lg, gap: SPACING.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heading: { fontSize: 20, fontWeight: '800' },
  desc: { fontSize: 13.5, lineHeight: 19 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  keyBox: { padding: SPACING.md, borderRadius: RADII.lg, borderWidth: 1 },
  keyMono: { fontFamily: 'Courier', fontSize: 13.5, fontWeight: '700', lineHeight: 20 },
});
