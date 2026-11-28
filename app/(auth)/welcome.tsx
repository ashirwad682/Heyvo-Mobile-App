/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { KeyRound, Lock, PhoneCall, Server, ShieldCheck, Timer, X } from 'lucide-react-native';
import {
  E2EEBadge,
  GlassBackground,
  GlassCard,
  GlassInput,
  HeyvoLogoMark,
  PrimaryButton,
  SecondaryButton,
} from '../../src/components/GlassPrimitives';
import { getApiOrigin, setRuntimeServerUrlOverride } from '../../src/services/config';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { RADII, SPACING } from '../../src/theme/tokens';

export default function WelcomeScreen() {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const [serverModal, setServerModal] = useState(false);
  const [serverUrl, setServerUrl] = useState(getApiOrigin());
  const [serverErr, setServerErr] = useState<string | null>(null);

  const handleSaveServerUrl = async () => {
    setServerErr(null);
    try {
      await setRuntimeServerUrlOverride(serverUrl.trim() || null);
      setServerModal(false);
    } catch (err) {
      setServerErr(err instanceof Error ? err.message : 'Invalid server URL');
    }
  };

  return (
    <GlassBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingHorizontal: layout.horizontalPadding, alignItems: 'center' },
          ]}
        >
          <View style={[styles.inner, { maxWidth: layout.maxFormWidth }]}>
            <View style={styles.hero}>
              <HeyvoLogoMark size={74} />
              <E2EEBadge label="Zero-Knowledge X3DH + Double Ratchet" />
              <Text style={[styles.title, { color: palette.textPrimary }]}>HEYVO</Text>
              <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                Private encrypted messaging and DTLS-SRTP voice & video calling with synchronized
                devices, disappearing timers, and strict local key isolation.
              </Text>
            </View>

            <GlassCard style={styles.featuresCard} accentBorder>
              <FeatureRow
                icon={<Lock size={18} color={palette.primary} />}
                title="True End-to-End Encryption"
                desc="Messages and media encrypt on-device with unique X3DH + Double Ratchet keys."
                palette={palette}
              />
              <FeatureRow
                icon={<PhoneCall size={18} color={palette.primary} />}
                title="Native Audio & Video Calling"
                desc="Encrypted WebRTC calling with CallKit, PushKit, and Android Telecom integration."
                palette={palette}
              />
              <FeatureRow
                icon={<Timer size={18} color={palette.primary} />}
                title="Disappearing Timers & Auditability"
                desc="Shared expiration policies, 60-digit safety numbers, and multi-device controls."
                palette={palette}
              />
              <FeatureRow
                icon={<KeyRound size={18} color={palette.primary} />}
                title="No-OTP v1 · 256-Bit Recovery Key"
                desc="Accounts verify via password + offline cryptographic recovery key in v1."
                palette={palette}
              />
            </GlassCard>

            <View style={styles.ctaStack}>
              <PrimaryButton
                title="Create Encrypted Account"
                onPress={() => router.push('/(auth)/register')}
              />
              <SecondaryButton
                title="Sign In to Existing Account"
                onPress={() => router.push('/(auth)/login')}
              />
              <Pressable
                onPress={() => router.push('/(auth)/recovery')}
                style={styles.textLinkBtn}
              >
                <Text style={[styles.textLink, { color: palette.primary }]}>
                  Recover Account with 256-Bit Recovery Key
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => {
                setServerUrl(getApiOrigin());
                setServerErr(null);
                setServerModal(true);
              }}
              style={[styles.serverPill, { borderColor: palette.borderSubtle }]}
            >
              <Server size={14} color={palette.textMuted} />
              <Text style={[styles.serverText, { color: palette.textMuted }]}>
                Server: {getApiOrigin()}
              </Text>
            </Pressable>

            <Text style={[styles.footerCopyright, { color: palette.textMuted }]}>
              Copyright © 2026 Ashirwad Kumar. All rights reserved.
            </Text>
          </View>
        </ScrollView>

        <Modal visible={serverModal} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setServerModal(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
            <GlassCard style={[styles.modalBox, { backgroundColor: palette.bgElevated, maxWidth: 460, width: '100%', alignSelf: 'center' }]} accentBorder>
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: palette.textPrimary }]}>Backend Server URL</Text>
                <Pressable onPress={() => setServerModal(false)}>
                  <X size={20} color={palette.textSecondary} />
                </Pressable>
              </View>
              <GlassInput
                label="HEYVO Backend Origin"
                value={serverUrl}
                onChangeText={setServerUrl}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://api.yourdomain.com"
                errorText={serverErr}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <SecondaryButton
                  title="Reset Default"
                  onPress={async () => {
                    await setRuntimeServerUrlOverride(null);
                    setServerUrl(getApiOrigin());
                    setServerModal(false);
                  }}
                  style={{ flex: 1 }}
                />
                <PrimaryButton title="Save" onPress={handleSaveServerUrl} style={{ flex: 1 }} />
              </View>
            </GlassCard>
          </KeyboardAvoidingView>
        </Modal>
      </SafeAreaView>
    </GlassBackground>
  );
}

const FeatureRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  desc: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ icon, title, desc, palette }) => (
  <View style={styles.featureRow}>
    <View style={[styles.featureIcon, { backgroundColor: palette.primarySoft }]}>{icon}</View>
    <View style={{ flex: 1 }}>
      <Text style={[styles.featureTitle, { color: palette.textPrimary }]}>{title}</Text>
      <Text style={[styles.featureDesc, { color: palette.textSecondary }]}>{desc}</Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: SPACING.xl },
  inner: { width: '100%', gap: SPACING.lg },
  hero: { alignItems: 'center', gap: 10 },
  title: { fontSize: 32, fontWeight: '800', letterSpacing: 1.5, marginTop: 2 },
  subtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  featuresCard: { padding: SPACING.lg, gap: SPACING.md },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  featureIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: { fontSize: 14, fontWeight: '700' },
  featureDesc: { fontSize: 12.5, lineHeight: 18, marginTop: 2 },
  ctaStack: { gap: 12 },
  textLinkBtn: { alignItems: 'center', paddingVertical: 6 },
  textLink: { fontSize: 13.5, fontWeight: '600' },
  serverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    paddingVertical: 7,
    alignSelf: 'center',
  },
  serverText: { fontSize: 12 },
  footerCopyright: { fontSize: 11.5, textAlign: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  modalBox: { padding: SPACING.lg, gap: SPACING.md },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 17, fontWeight: '700' },
});
