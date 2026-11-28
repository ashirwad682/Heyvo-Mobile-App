/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useState } from 'react';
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
import { useRouter } from 'expo-router';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react-native';
import {
  GlassBackground,
  GlassCard,
  GlassInput,
  HeyvoLogoMark,
  PrimaryButton,
} from '../../src/components/GlassPrimitives';
import { ApiError } from '../../src/services/api';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { COUNTRY_CODES, normalizeToE164, resolvePhoneInput } from '../../src/utils/phone';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function LoginScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const loginAccount = useAuthStore((s) => s.loginAccount);

  const [mode, setMode] = useState<'username' | 'phone'>('username');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    setError(null);
    let identifier = '';
    if (mode === 'username') {
      identifier = username.trim().replace(/^@+/, '');
      if (identifier.length < 3) {
        setError('Enter your HEYVO username.');
        return;
      }
    } else {
      const e164 = normalizeToE164(countryCode, phoneDigits);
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
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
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
              <Pressable onPress={() => router.back()} style={styles.backRow}>
                <ArrowLeft size={20} color={palette.textPrimary} />
                <Text style={[styles.backText, { color: palette.textPrimary }]}>Back</Text>
              </Pressable>

              <View style={styles.header}>
                <HeyvoLogoMark size={56} />
                <Text style={[styles.title, { color: palette.textPrimary }]}>Sign In to HEYVO</Text>
                <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                  Sign in with your existing HEYVO username or registered mobile number.
                </Text>
              </View>

              <GlassCard style={styles.card} accentBorder>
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
                      label="Mobile Number"
                      value={phoneDigits}
                      onChangeText={(t) => {
                        const resolved = resolvePhoneInput(countryCode, t);
                        if (resolved.countryCode !== countryCode) {
                          setCountryCode(resolved.countryCode);
                        }
                        setPhoneDigits(resolved.nationalDigits);
                      }}
                      keyboardType="phone-pad"
                      placeholder="6204938005 or +916204938005"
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
                  </View>
                ) : null}

                <PrimaryButton title="Sign In & Enroll Device" onPress={handleLogin} loading={loading} />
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
  footerLinks: { alignItems: 'center', gap: 12, marginTop: 4 },
});
