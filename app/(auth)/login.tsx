/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Eye, EyeOff, Info, Server } from 'lucide-react-native';
import {
  GlassBackground,
  GlassCard,
  GlassInput,
  HeyvoLogoMark,
  PrimaryButton,
} from '../../src/components/GlassPrimitives';
import { ServerConfigModal } from '../../src/components/ServerConfigModal';
import { ApiError } from '../../src/services/api';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { COUNTRY_CODES, normalizeToE164, resolvePhoneInput, sanitize10DigitPhone } from '../../src/utils/phone';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    countryCode?: string;
    prefillPhone?: string;
    notice?: string;
  }>();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const loginAccount = useAuthStore((s) => s.loginAccount);

  const [mode, setMode] = useState<'username' | 'phone'>(params.prefillPhone ? 'phone' : 'username');
  const [countryCode, setCountryCode] = useState(params.countryCode || '+91');
  const [phoneDigits, setPhoneDigits] = useState(params.prefillPhone ? sanitize10DigitPhone(params.prefillPhone) : '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(params.notice ?? null);
  const [serverModalOpen, setServerModalOpen] = useState(false);

  useEffect(() => {
    if (params.prefillPhone) {
      setMode('phone');
      setPhoneDigits(sanitize10DigitPhone(params.prefillPhone));
      if (params.countryCode) {
        setCountryCode(params.countryCode);
      }
    }
    if (params.notice) {
      setNotice(params.notice);
    }
  }, [params.prefillPhone, params.countryCode, params.notice]);

  const handleLogin = async () => {
    if (loading) return;
    setError(null);
    let identifier = '';
    if (mode === 'username') {
      identifier = username.trim().replace(/^@+/, '');
      if (identifier.length < 3) {
        setError('Enter your HEYVO username.');
        return;
      }
    } else {
      const cleanDigits = sanitize10DigitPhone(phoneDigits);
      if (!cleanDigits) {
        setError('Please enter your 10-digit mobile number.');
        return;
      }
      if (cleanDigits.length !== 10) {
        setError('Mobile number must be exactly 10 digits.');
        return;
      }
      const e164 = normalizeToE164(countryCode, cleanDigits);
      if (!e164) {
        setError('Enter a valid mobile number for the selected country code.');
        return;
      }
      identifier = e164;
    }

    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      await loginAccount({ identifier, password });
      router.replace('/(tabs)/chats');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to sign in.';
      setError(msg);
    } finally {
      setLoading(false);
    }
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
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                <Pressable onPress={() => router.back()} style={styles.backRow}>
                  <ArrowLeft size={20} color={palette.textPrimary} />
                  <Text style={[styles.backText, { color: palette.textPrimary }]}>Back</Text>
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

              <View style={styles.header}>
                <HeyvoLogoMark size={56} />
                <Text style={[styles.title, { color: palette.textPrimary }]}>Sign In to HEYVO</Text>
                <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                  Sign in with your existing HEYVO username or registered mobile number.
                </Text>
              </View>

              <GlassCard style={styles.card} accentBorder>
                {notice ? (
                  <View style={[styles.noticeBox, { backgroundColor: 'rgba(59, 130, 246, 0.12)', borderColor: '#3B82F6' }]}>
                    <Info size={16} color="#3B82F6" style={{ marginTop: 2 }} />
                    <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '600', flex: 1, lineHeight: 18 }}>
                      {notice}
                    </Text>
                  </View>
                ) : null}

                <View style={[styles.segmentWrap, { backgroundColor: palette.bgSecondary }]}>
                  {(['username', 'phone'] as const).map((tab) => {
                    const active = mode === tab;
                    return (
                      <Pressable
                        key={tab}
                        onPress={() => {
                          setMode(tab);
                          setError(null);
                        }}
                        style={[
                          styles.segmentBtn,
                          active ? { backgroundColor: palette.primary } : null,
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 13.5,
                            fontWeight: '700',
                            color: active ? '#FFFFFF' : palette.textSecondary,
                          }}
                        >
                          {tab === 'username' ? 'Username' : 'Mobile Number'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {mode === 'username' ? (
                  <GlassInput
                    label="Username"
                    value={username}
                    onChangeText={setUsername}
                    placeholder="@your_username"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                ) : (
                  <View style={{ gap: 8 }}>
                    <Text style={[styles.chipLabel, { color: palette.textSecondary }]}>
                      Country Code
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                      {COUNTRY_CODES.map((c) => {
                        const selected = countryCode === c.code;
                        return (
                          <Pressable
                            key={c.code}
                            onPress={() => setCountryCode(c.code)}
                            style={[
                              styles.codePill,
                              {
                                backgroundColor: selected ? palette.primary : palette.bgSecondary,
                                borderColor: selected ? palette.primary : palette.borderSubtle,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                fontSize: 12.5,
                                fontWeight: '600',
                                color: selected ? '#FFFFFF' : palette.textPrimary,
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
                      value={phoneDigits}
                      onChangeText={(t) => {
                        const digitsOnly = sanitize10DigitPhone(t);
                        setPhoneDigits(digitsOnly);
                        if (error) setError(null);
                      }}
                      keyboardType="number-pad"
                      maxLength={10}
                      placeholder="10-digit mobile number"
                    />
                  </View>
                )}

                <GlassInput
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  placeholder="Enter your password"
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

                {error ? (
                  <View style={[styles.errorBox, { backgroundColor: palette.errorSoft }]}>
                    <Text style={{ color: palette.error, fontSize: 13, fontWeight: '600' }}>
                      {error}
                    </Text>
                    {error.includes('Unable to reach HEYVO server') || error.includes('server URL') || error.includes('timed out') || error.includes('waking up') || error.includes('cold start') ? (
                      <View style={{ gap: 6 }}>
                        <Pressable
                          onPress={() => {
                            setError(null);
                            void handleLogin();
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
                  title="Sign In & Enroll Device"
                  onPress={handleLogin}
                  loading={loading}
                  disabled={loading}
                />
              </GlassCard>

              <View style={styles.footerLinks}>
                <Pressable onPress={() => router.push('/(auth)/recovery')}>
                  <Text style={{ color: palette.primary, fontWeight: '600', fontSize: 14 }}>
                    Forgot password? Recover with key
                  </Text>
                </Pressable>
                <Pressable onPress={() => router.replace('/(auth)/register')}>
                  <Text style={{ color: palette.textSecondary, fontSize: 13.5 }}>
                    New to HEYVO?{' '}
                    <Text style={{ color: palette.primary, fontWeight: '700' }}>Create Account</Text>
                  </Text>
                </Pressable>
              </View>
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
  container: { width: '100%', gap: SPACING.lg },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  header: { alignItems: 'center', gap: 8 },
  title: { fontSize: 24, fontWeight: '800' },
  subtitle: { fontSize: 13.5, textAlign: 'center', lineHeight: 19 },
  card: { padding: SPACING.lg, gap: SPACING.md },
  segmentWrap: {
    flexDirection: 'row',
    borderRadius: RADII.lg,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: RADII.md,
    alignItems: 'center',
  },
  chipLabel: { fontSize: 13, fontWeight: '600' },
  codePill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  errorBox: { padding: SPACING.md, borderRadius: RADII.md },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  footerLinks: { alignItems: 'center', gap: 12, marginTop: 4 },
});
