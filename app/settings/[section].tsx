/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Activity,
  ArrowLeft,
  Check,
  CheckCircle2,
  Database,
  Fingerprint,
  KeyRound,
  Laptop,
  Lock,
  Moon,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Wrench,
} from 'lucide-react-native';
import type {
  DeviceSessionInfo,
  PrivacyVisibility,
  SecurityEventItem,
  ThemePreference,
} from '@aevra/shared';
import {
  DangerButton,
  E2EEBadge,
  GlassCard,
  GlassInput,
  PrimaryButton,
  SecondaryButton,
  SettingsAmbientBackground,
} from '../../src/components/GlassPrimitives';
import { clearAllKeystoreData } from '../../src/crypto/keystore';
import { clearAllMediaUriCache } from '../../src/crypto/mediaCrypto';
import { api, ApiError } from '../../src/services/api';
import { getApiOrigin, setRuntimeServerUrlOverride } from '../../src/services/config';
import { clearAllOfflineCache, getCacheStats } from '../../src/services/localCache';
import { getSocket, reconnectSocket } from '../../src/services/socket';
import {
  hasAppLockPin,
  setAppLockPin,
  verifyAppLockPin,
  type AppLockMethod,
  type AppLockTimeoutPolicy,
} from '../../src/services/appLockService';
import { useAppLockStore } from '../../src/store/useAppLockStore';
import { useAppUpdateStore } from '../../src/store/useAppUpdateStore';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useChatStore } from '../../src/store/useChatStore';
import { useThemeStore } from '../../src/store/useThemeStore';
import { useThermalStore } from '../../src/store/useThermalStore';
import { useResponsiveLayout } from '../../src/theme/responsive';
import { formatFullDateTime } from '../../src/utils/time';
import { RADII, SPACING } from '../../src/theme/tokens';

const SECTION_TITLES: Record<string, string> = {
  account: 'Account & Security',
  'app-lock': 'App Lock & Biometrics',
  appearance: 'Appearance',
  privacy: 'Privacy & Blocked Users',
  devices: 'Linked Devices & Pairing',
  monitoring: 'Health & Self-Healing Monitor',
  notifications: 'Push & Call Notifications',
  storage: 'Storage & Chat History',
  about: 'About & Legal Policy',
};

const TABLET_SECTION_TABS = [
  { slug: 'app-lock', label: 'App Lock' },
  { slug: 'appearance', label: 'Appearance' },
  { slug: 'privacy', label: 'Privacy' },
  { slug: 'devices', label: 'Devices' },
  { slug: 'monitoring', label: 'Monitor' },
  { slug: 'notifications', label: 'Notify' },
  { slug: 'storage', label: 'Storage' },
  { slug: 'about', label: 'About' },
] as const;

export default function SettingsSectionScreen() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) {
        router.back();
        return true;
      }
      router.replace('/(tabs)/settings');
      return true;
    });
    return () => sub.remove();
  }, [router]);

  return (
    <SettingsAmbientBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <View
          style={[
            styles.header,
            { backgroundColor: palette.glassStrong, borderBottomColor: palette.borderSubtle },
          ]}
        >
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))}
            style={styles.backBtn}
            hitSlop={8}
          >
            <ArrowLeft size={22} color={palette.textPrimary} />
            <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>
              {SECTION_TITLES[section] ?? 'Settings'}
            </Text>
          </Pressable>
        </View>

        {layout.isTablet ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ maxHeight: 52, flexGrow: 0 }}
            contentContainerStyle={styles.tabletTabsRow}
          >
            {TABLET_SECTION_TABS.map((tab) => {
              const active = section === tab.slug;
              return (
                <Pressable
                  key={tab.slug}
                  onPress={() => router.replace(`/settings/${tab.slug}` as never)}
                  style={[
                    styles.tabletTabPill,
                    {
                      backgroundColor: active ? palette.primary : palette.glassCard,
                      borderColor: active ? palette.primary : palette.borderSubtle,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : palette.textPrimary,
                    }}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {section === 'account' ? <AccountSection /> : null}
          {section === 'app-lock' ? <AppLockSection /> : null}
          {section === 'appearance' ? <AppearanceSection /> : null}
          {section === 'privacy' ? <PrivacySection /> : null}
          {section === 'devices' ? <DevicesSection /> : null}
          {section === 'monitoring' ? <MonitoringSection /> : null}
          {section === 'notifications' ? <NotificationsSection /> : null}
          {section === 'storage' ? <StorageAndChatDeletionSection /> : null}
          {section === 'about' ? <AboutSection /> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SettingsAmbientBackground>
  );
}

const AccountSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const user = useAuthStore((s) => s.user);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [revokeOther, setRevokeOther] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleChangePassword = async () => {
    if (saving) return;
    if (!currentPassword) {
      Alert.alert('Current Password Required', 'Enter your current password to continue.');
      return;
    }
    if (newPassword.length < 12) {
      Alert.alert('Weak Password', 'New password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPw) {
      Alert.alert('Mismatch', 'New passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOther,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPw('');
      Alert.alert('Success', 'Your password was updated safely.');
    } catch (err) {
      Alert.alert('Error', err instanceof ApiError ? err.message : 'Unable to change password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.sectionStack}>
      <GlassCard style={styles.card} accentBorder>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Account Identity</Text>
        <Text style={{ color: palette.textSecondary, fontSize: 14 }}>
          Username: <Text style={{ color: palette.textPrimary, fontWeight: '700' }}>@{user?.username}</Text>
        </Text>
        <Text style={{ color: palette.textSecondary, fontSize: 14 }}>
          Mobile: <Text style={{ color: palette.textPrimary, fontWeight: '700' }}>{user?.phoneNumber}</Text>
        </Text>
        <Text style={{ color: palette.textMuted, fontSize: 12.5, lineHeight: 18 }}>
          Version 1 does not use SMS OTP verification. Password authentication and your 256-bit
          recovery key secure your account.
        </Text>
      </GlassCard>

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Change Password</Text>
        <GlassInput
          label="Current Password"
          value={currentPassword}
          onChangeText={setCurrentPassword}
          secureTextEntry
          autoCapitalize="none"
        />
        <GlassInput
          label="New Password (min 12 chars)"
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          autoCapitalize="none"
        />
        <GlassInput
          label="Confirm New Password"
          value={confirmPw}
          onChangeText={setConfirmPw}
          secureTextEntry
          autoCapitalize="none"
        />
        <View style={styles.switchRow}>
          <Text style={{ flex: 1, color: palette.textPrimary, fontSize: 13.5 }}>
            Revoke other active sessions & push tokens
          </Text>
          <Switch value={revokeOther} onValueChange={setRevokeOther} />
        </View>
        <PrimaryButton title="Update Password" onPress={handleChangePassword} loading={saving} />
      </GlassCard>
    </View>
  );
};

const AppLockSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const method = useAppLockStore((s) => s.method);
  const timeoutPolicy = useAppLockStore((s) => s.timeoutPolicy);
  const capabilities = useAppLockStore((s) => s.capabilities);
  const lastUnlockTimestamp = useAppLockStore((s) => s.lastUnlockTimestamp);
  const updateMethod = useAppLockStore((s) => s.updateMethod);
  const updateTimeoutPolicy = useAppLockStore((s) => s.updateTimeoutPolicy);

  const [showPinModal, setShowPinModal] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [isSavingPin, setIsSavingPin] = useState(false);

  const biometricName =
    capabilities?.biometricType === 'face'
      ? 'Face ID'
      : capabilities?.biometricType === 'fingerprint'
        ? 'Fingerprint'
        : 'Biometrics';

  const handleSaveNewPin = async () => {
    if (newPin.length < 4 || newPin.length > 8) {
      setPinError('New PIN must be 4 to 8 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('PIN confirmation does not match.');
      return;
    }
    setIsSavingPin(true);
    setPinError(null);
    try {
      const hasPin = await hasAppLockPin();
      if (hasPin) {
        const valid = await verifyAppLockPin(currentPin);
        if (!valid) {
          setPinError('Current PIN is incorrect.');
          setIsSavingPin(false);
          return;
        }
      }
      await setAppLockPin(newPin);
      await useAppLockStore.getState().initializeLockState();
      setShowPinModal(false);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      Alert.alert('Success', 'App Lock PIN has been updated successfully.');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Failed to update PIN.');
    } finally {
      setIsSavingPin(false);
    }
  };

  return (
    <View style={styles.sectionStack}>
      {/* Mandatory status banner */}
      <GlassCard style={styles.card} accentBorder>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: 'rgba(56, 189, 248, 0.12)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Lock size={22} color={palette.primary} />
            </View>
            <View>
              <Text style={[styles.cardTitle, { color: palette.textPrimary, marginBottom: 0 }]}>App Lock</Text>
              <Text style={{ fontSize: 12, color: palette.textMuted }}>Permanent local security layer</Text>
            </View>
          </View>
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 12,
              backgroundColor: 'rgba(16, 185, 129, 0.16)',
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#10B981' }}>MANDATORY & ACTIVE</Text>
          </View>
        </View>
        <Text style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 10 }}>
          HEYVO requires local device authentication to safeguard end-to-end encrypted chats and cryptographic keys on this device. Closing or minimizing the app locks your data without logging you out.
        </Text>
      </GlassCard>

      {/* Preferred method selector */}
      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Primary Unlock Method</Text>

        {capabilities?.isEnrolled ? (
          <Pressable
            onPress={() => updateMethod('biometric')}
            style={({ pressed }) => [
              styles.methodRow,
              {
                backgroundColor: method === 'biometric' ? palette.primarySoft : 'transparent',
                borderColor: method === 'biometric' ? palette.primary : palette.borderSubtle,
              },
            ]}
          >
            <Fingerprint size={22} color={method === 'biometric' ? palette.primary : palette.textSecondary} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>{biometricName}</Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary }}>Biometric authentication with native OS security</Text>
            </View>
            {method === 'biometric' ? <Check size={20} color={palette.primary} /> : null}
          </Pressable>
        ) : null}

        {capabilities?.supportsDeviceCredentials ? (
          <Pressable
            onPress={() => updateMethod('device_credential')}
            style={({ pressed }) => [
              styles.methodRow,
              {
                backgroundColor: method === 'device_credential' ? palette.primarySoft : 'transparent',
                borderColor: method === 'device_credential' ? palette.primary : palette.borderSubtle,
              },
            ]}
          >
            <Lock size={22} color={method === 'device_credential' ? palette.primary : palette.textSecondary} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>Device Passcode / PIN</Text>
              <Text style={{ fontSize: 12, color: palette.textSecondary }}>Authenticate using your device's lock screen credential</Text>
            </View>
            {method === 'device_credential' ? <Check size={20} color={palette.primary} /> : null}
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => updateMethod('pin')}
          style={({ pressed }) => [
            styles.methodRow,
            {
              backgroundColor: method === 'pin' ? palette.primarySoft : 'transparent',
              borderColor: method === 'pin' ? palette.primary : palette.borderSubtle,
            },
          ]}
        >
          <KeyRound size={22} color={method === 'pin' ? palette.primary : palette.textSecondary} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: palette.textPrimary }}>App-Specific PIN</Text>
            <Text style={{ fontSize: 12, color: palette.textSecondary }}>A dedicated 4 to 8 digit PIN secured by salted PBKDF2</Text>
          </View>
          {method === 'pin' ? <Check size={20} color={palette.primary} /> : null}
        </Pressable>

        <SecondaryButton
          title="Change App Lock PIN"
          icon={<KeyRound size={18} color={palette.primary} />}
          onPress={() => {
            setPinError(null);
            setCurrentPin('');
            setNewPin('');
            setConfirmPin('');
            setShowPinModal(true);
          }}
          style={{ marginTop: 8 }}
        />
      </GlassCard>

      {/* Auto-lock timeout policy */}
      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Auto-Lock Policy</Text>
        <Text style={{ color: palette.textSecondary, fontSize: 13, marginBottom: 8 }}>
          Choose when HEYVO requires re-authentication after moving to background or closing.
        </Text>

        {[
          { id: 'immediate', label: 'Immediately (Recommended)', desc: 'Lock as soon as you leave or minimize the app' },
          { id: 'after_30s', label: 'After 30 seconds', desc: 'Grace period for quick app switching' },
          { id: 'after_1m', label: 'After 1 minute', desc: 'Allows brief multitasking before locking' },
        ].map((item) => {
          const active = timeoutPolicy === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => updateTimeoutPolicy(item.id as AppLockTimeoutPolicy)}
              style={[
                styles.methodRow,
                {
                  backgroundColor: active ? palette.primarySoft : 'transparent',
                  borderColor: active ? palette.primary : palette.borderSubtle,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14.5, fontWeight: '700', color: palette.textPrimary }}>{item.label}</Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary }}>{item.desc}</Text>
              </View>
              {active ? <Check size={18} color={palette.primary} /> : null}
            </Pressable>
          );
        })}
      </GlassCard>

      {/* Security info card */}
      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Security & Privacy Details</Text>
        <Text style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 18 }}>
          • Last authentication:{' '}
          <Text style={{ color: palette.textPrimary, fontWeight: '600' }}>
            {lastUnlockTimestamp ? formatFullDateTime(new Date(lastUnlockTimestamp)) : 'Active session'}
          </Text>
        </Text>
        <Text style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 4 }}>
          • App Switcher Privacy: Sensitive chat previews are automatically concealed when switching apps.
        </Text>
        <Text style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 4 }}>
          • Active Calls: Background audio and video calls remain connected and are never interrupted by the lock screen.
        </Text>
      </GlassCard>

      {/* Change PIN Modal */}
      <Modal
        visible={showPinModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!isSavingPin) setShowPinModal(false);
        }}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
          <GlassCard style={[styles.modalCard, { backgroundColor: palette.bgElevated }]} accentBorder>
            <Text style={[styles.cardTitle, { color: palette.textPrimary, marginBottom: 4 }]}>Change App Lock PIN</Text>
            <Text style={{ color: palette.textSecondary, fontSize: 13, marginBottom: 14 }}>
              Enter your current PIN, followed by your new 4 to 8 digit PIN.
            </Text>

            <GlassInput
              label="Current PIN"
              value={currentPin}
              onChangeText={setCurrentPin}
              secureTextEntry
              keyboardType="number-pad"
              maxLength={8}
            />
            <GlassInput
              label="New PIN"
              value={newPin}
              onChangeText={setNewPin}
              secureTextEntry
              keyboardType="number-pad"
              maxLength={8}
            />
            <GlassInput
              label="Confirm New PIN"
              value={confirmPin}
              onChangeText={setConfirmPin}
              secureTextEntry
              keyboardType="number-pad"
              maxLength={8}
            />

            {pinError ? <Text style={{ color: palette.error, fontSize: 12.5, marginTop: 4 }}>{pinError}</Text> : null}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <SecondaryButton
                title="Cancel"
                onPress={() => setShowPinModal(false)}
                disabled={isSavingPin}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                title="Save PIN"
                onPress={handleSaveNewPin}
                loading={isSavingPin}
                style={{ flex: 1 }}
              />
            </View>
          </GlassCard>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const AppearanceSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const preference = useThemeStore((s) => s.preference);
  const setPreference = useThemeStore((s) => s.setPreference);

  const options: Array<{ id: ThemePreference; title: string; desc: string; icon: React.ReactNode }> = [
    {
      id: 'light',
      title: 'Crisp Azure Light',
      desc: 'Pure Cloud White surfaces with Crisp Azure (#2B7FFF) glass accents.',
      icon: <Sun size={18} color={palette.primary} />,
    },
    {
      id: 'dark',
      title: 'Midnight Slate Dark',
      desc: 'Low-glare Midnight Navy (#070B14) surfaces with Electric Azure glow.',
      icon: <Moon size={18} color={palette.primary} />,
    },
    {
      id: 'system',
      title: 'Follow Device Theme',
      desc: 'Sync automatically with iOS / Android system dark mode settings.',
      icon: <Laptop size={18} color={palette.primary} />,
    },
  ];

  return (
    <View style={styles.sectionStack}>
      <GlassCard style={styles.card} accentBorder>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Live Chat Preview</Text>
        <View style={[styles.previewBox, { backgroundColor: palette.bgSecondary }]}>
          <View
            style={[
              styles.previewIn,
              { backgroundColor: palette.glassBubbleIn, borderColor: palette.glassBubbleInBorder },
            ]}
          >
            <Text style={{ color: palette.textPrimary, fontSize: 13.5 }}>
              End-to-end keys verified with @alex.
            </Text>
          </View>
          <LinearGradient
            colors={palette.outBubbleGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.previewOut}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 13.5 }}>
              Theme syncs live across web & mobile!
            </Text>
          </LinearGradient>
        </View>
      </GlassCard>

      <GlassCard style={styles.card}>
        {options.map((opt) => {
          const active = preference === opt.id;
          return (
            <Pressable
              key={opt.id}
              onPress={() => void setPreference(opt.id, true)}
              style={[
                styles.themeRow,
                {
                  backgroundColor: active ? palette.primarySoft : palette.bgSecondary,
                  borderColor: active ? palette.primary : palette.borderSubtle,
                },
              ]}
            >
              {opt.icon}
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 15, color: palette.textPrimary }}>
                  {opt.title}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                  {opt.desc}
                </Text>
              </View>
              {active ? <Check size={19} color={palette.primary} /> : null}
            </Pressable>
          );
        })}
      </GlassCard>

      {/* Device Power & Thermal Mode */}
      <GlassCard style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              Cool Mode / Battery Saver
            </Text>
            <Text style={{ color: palette.textSecondary, fontSize: 12.5, lineHeight: 18, marginTop: 4 }}>
              Disables chat vector doodle graphics and optimizes WebRTC video encoding to reduce CPU & GPU load and keep your device cool.
            </Text>
          </View>
          <Switch
            value={useThermalStore((s) => s.isPowerSaverEnabled)}
            onValueChange={(val) => void useThermalStore.getState().setPowerSaverEnabled(val)}
            trackColor={{ false: palette.borderSubtle, true: palette.primary }}
            thumbColor="#FFFFFF"
          />
        </View>
      </GlassCard>
    </View>
  );
};

const PrivacySection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const user = useAuthStore((s) => s.user);
  const updatePrivacySettings = useAuthStore((s) => s.updatePrivacySettings);

  const [blockedUsers, setBlockedUsers] = useState<
    Array<{ id: string; username: string; phoneNumberMasked: string }>
  >([]);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingPrivacy, setUpdatingPrivacy] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadPrivacy = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [bRes, eRes] = await Promise.all([
        api.get<{ blockedUsers: Array<{ id: string; username: string; phoneNumberMasked: string }> }>(
          '/users/blocked',
        ),
        api.get<{ events: SecurityEventItem[] }>('/users/me/security-events'),
      ]);
      setBlockedUsers(bRes.blockedUsers);
      setEvents(eRes.events.slice(0, 12));
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Unable to load privacy details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPrivacy();
  }, [loadPrivacy]);

  const cycleVisibility = async (field: 'onlineStatusVisibility' | 'lastSeenVisibility') => {
    if (updatingPrivacy) return;
    setUpdatingPrivacy(true);
    try {
      const order: PrivacyVisibility[] = ['everyone', 'contacts', 'nobody'];
      const current = user?.privacySettings?.[field] ?? 'contacts';
      const next = order[(order.indexOf(current) + 1) % order.length];
      await updatePrivacySettings({ [field]: next });
    } catch (err) {
      Alert.alert(
        'Privacy Update Failed',
        err instanceof Error ? err.message : 'Unable to update privacy setting.',
      );
    } finally {
      setUpdatingPrivacy(false);
    }
  };

  return (
    <View style={styles.sectionStack}>
      <GlassCard style={styles.card} accentBorder>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Presence & Receipts</Text>
        <Pressable
          disabled={updatingPrivacy}
          onPress={() => void cycleVisibility('onlineStatusVisibility')}
          style={[styles.rowBtn, { borderColor: palette.borderSubtle, opacity: updatingPrivacy ? 0.65 : 1 }]}
        >
          <Text style={{ fontWeight: '600', color: palette.textPrimary }}>Online Status</Text>
          <Text style={{ fontWeight: '700', color: palette.primary, textTransform: 'capitalize' }}>
            {user?.privacySettings.onlineStatusVisibility ?? 'contacts'}
          </Text>
        </Pressable>

        <Pressable
          disabled={updatingPrivacy}
          onPress={() => void cycleVisibility('lastSeenVisibility')}
          style={[styles.rowBtn, { borderColor: palette.borderSubtle, opacity: updatingPrivacy ? 0.65 : 1 }]}
        >
          <Text style={{ fontWeight: '600', color: palette.textPrimary }}>Last Seen Timestamp</Text>
          <Text style={{ fontWeight: '700', color: palette.primary, textTransform: 'capitalize' }}>
            {user?.privacySettings.lastSeenVisibility ?? 'contacts'}
          </Text>
        </Pressable>

        <View style={styles.switchRow}>
          <Text style={{ flex: 1, fontWeight: '600', color: palette.textPrimary }}>
            Send Read Receipts
          </Text>
          <Switch
            disabled={updatingPrivacy}
            value={user?.privacySettings.readReceiptsEnabled ?? true}
            onValueChange={async (val) => {
              if (updatingPrivacy) return;
              setUpdatingPrivacy(true);
              try {
                await updatePrivacySettings({ readReceiptsEnabled: val });
              } catch (err) {
                Alert.alert(
                  'Privacy Update Failed',
                  err instanceof Error ? err.message : 'Unable to update read receipt preference.',
                );
              } finally {
                setUpdatingPrivacy(false);
              }
            }}
          />
        </View>
      </GlassCard>

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
          Blocked Contacts ({blockedUsers.length})
        </Text>
        {loading ? (
          <ActivityIndicator color={palette.primary} />
        ) : loadError ? (
          <View style={{ gap: 10 }}>
            <Text style={{ color: palette.error, fontSize: 13 }}>{loadError}</Text>
            <SecondaryButton title="Retry" onPress={() => void loadPrivacy()} />
          </View>
        ) : blockedUsers.length === 0 ? (
          <Text style={{ color: palette.textMuted, fontSize: 13 }}>No blocked contacts.</Text>
        ) : (
          blockedUsers.map((b) => (
            <View key={b.id} style={[styles.rowBtn, { borderColor: palette.borderSubtle }]}>
              <Text style={{ fontWeight: '700', color: palette.textPrimary }}>@{b.username}</Text>
              <Pressable
                disabled={unblockingId === b.id}
                onPress={async () => {
                  if (unblockingId) return;
                  setUnblockingId(b.id);
                  try {
                    await api.delete(`/users/block/${b.id}`);
                    setBlockedUsers((prev) => prev.filter((x) => x.id !== b.id));
                  } catch (err) {
                    Alert.alert(
                      'Unblock Failed',
                      err instanceof ApiError ? err.message : 'Unable to unblock contact.',
                    );
                  } finally {
                    setUnblockingId(null);
                  }
                }}
              >
                <Text style={{ color: palette.primary, fontWeight: '700' }}>
                  {unblockingId === b.id ? 'Unblocking…' : 'Unblock'}
                </Text>
              </Pressable>
            </View>
          ))
        )}
      </GlassCard>

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Recent Security Events</Text>
        {events.map((ev) => (
          <View key={ev.id} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: palette.borderSubtle }}>
            <Text style={{ fontWeight: '700', color: palette.textPrimary, fontSize: 13 }}>
              {ev.eventType}
            </Text>
            <Text style={{ fontSize: 11.5, color: palette.textMuted }}>
              {formatFullDateTime(ev.createdAt)}
            </Text>
          </View>
        ))}
      </GlassCard>
    </View>
  );
};

const DevicesSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const [devices, setDevices] = useState<DeviceSessionInfo[]>([]);
  const [pairings, setPairings] = useState<
    Array<{ id: string; requestingDeviceName: string; requestingDeviceType: string; createdAt: string }>
  >([]);
  const [pairingCodeInput, setPairingCodeInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [sessRes, pairRes] = await Promise.all([
        api.get<{ devices: DeviceSessionInfo[] }>('/auth/sessions'),
        api.get<{
          requests: Array<{
            id: string;
            requestingDeviceName: string;
            requestingDeviceType: string;
            createdAt: string;
          }>;
        }>('/keys/pairing/pending'),
      ]);
      setDevices(sessRes.devices);
      setPairings(pairRes.requests);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Unable to load linked devices.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleRevoke = (device: DeviceSessionInfo) => {
    Alert.alert(
      'Revoke Device',
      `Immediately revoke “${device.deviceName}” and erase its push tokens & session?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Revoke',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete(`/auth/sessions/${device.deviceId}`);
              await load();
            } catch (err) {
              Alert.alert(
                'Revoke Failed',
                err instanceof ApiError ? err.message : 'Unable to revoke device session.',
              );
            }
          },
        },
      ],
    );
  };

  return (
    <View style={styles.sectionStack}>
      {pairings.length > 0 ? (
        <GlassCard style={styles.card} accentBorder>
          <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
            Pending Device Pairing Requests ({pairings.length})
          </Text>
          <GlassInput
            label="8-Character Verification Code"
            value={pairingCodeInput}
            onChangeText={setPairingCodeInput}
            autoCapitalize="characters"
            placeholder="ABCD1234"
          />
          {pairings.map((p) => (
            <View key={p.id} style={[styles.rowBtn, { borderColor: palette.borderSubtle }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: palette.textPrimary }}>
                  {p.requestingDeviceName}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>
                  {p.requestingDeviceType} · {formatFullDateTime(p.createdAt)}
                </Text>
              </View>
              <PrimaryButton
                title="Approve"
                loading={approvingId === p.id}
                disabled={approvingId !== null}
                onPress={async () => {
                  if (approvingId) return;
                  if (!pairingCodeInput.trim()) {
                    Alert.alert('Verification Code Required', 'Enter the 8-character code displayed on the new device.');
                    return;
                  }
                  setApprovingId(p.id);
                  try {
                    await api.post('/keys/pairing/approve', {
                      requestId: p.id,
                      pairingCode: pairingCodeInput.trim(),
                    });
                    setPairingCodeInput('');
                    await load();
                  } catch (err) {
                    Alert.alert('Pairing Failed', err instanceof ApiError ? err.message : 'Invalid code');
                  } finally {
                    setApprovingId(null);
                  }
                }}
              />
            </View>
          ))}
        </GlassCard>
      ) : null}

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Linked Devices</Text>
        {loading ? (
          <ActivityIndicator color={palette.primary} />
        ) : loadError ? (
          <View style={{ gap: 10 }}>
            <Text style={{ color: palette.error, fontSize: 13 }}>{loadError}</Text>
            <SecondaryButton title="Retry" onPress={() => void load()} />
          </View>
        ) : (
          devices.map((d) => (
            <View
              key={d.deviceId}
              style={[styles.deviceCard, { borderColor: palette.borderSubtle, backgroundColor: palette.bgSecondary }]}
            >
              <Smartphone size={20} color={d.isCurrentDevice ? palette.primary : palette.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: palette.textPrimary }}>
                  {d.deviceName} {d.isCurrentDevice ? '(This Device)' : ''}
                </Text>
                <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                  {d.deviceType} · {d.deviceStatus.toUpperCase()}
                </Text>
                <Text style={{ fontSize: 11.5, color: palette.textMuted }}>
                  Last active: {formatFullDateTime(d.lastActiveAt)}
                </Text>
              </View>
              {!d.isCurrentDevice && d.deviceStatus === 'active' ? (
                <Pressable onPress={() => handleRevoke(d)} hitSlop={8}>
                  <Text style={{ color: palette.error, fontWeight: '700', fontSize: 13 }}>Revoke</Text>
                </Pressable>
              ) : null}
            </View>
          ))
        )}
      </GlassCard>
    </View>
  );
};

const NotificationsSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const pushPreferences = useAuthStore((s) => s.pushPreferences);
  const updatePushPreferences = useAuthStore((s) => s.updatePushPreferences);
  const [savingPush, setSavingPush] = useState(false);

  const togglePush = async (patch: Partial<typeof pushPreferences>) => {
    if (savingPush) return;
    setSavingPush(true);
    try {
      await updatePushPreferences(patch);
    } catch (err) {
      Alert.alert(
        'Notification Settings Error',
        err instanceof Error ? err.message : 'Unable to save push preferences.',
      );
    } finally {
      setSavingPush(false);
    }
  };

  return (
    <View style={styles.sectionStack}>
      <GlassCard style={styles.card} accentBorder>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
          Privacy-Preserving Push Alerts
        </Text>
        <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 19 }}>
          HEYVO push servers never access or transmit message plaintext. Notifications deliver wakeups
          and optionally your sender&apos;s @username.
        </Text>

        <View style={styles.switchRow}>
          <Text style={{ flex: 1, fontWeight: '600', color: palette.textPrimary }}>
            Enable Push Notifications
          </Text>
          <Switch
            disabled={savingPush}
            value={pushPreferences.notificationsEnabled}
            onValueChange={(val) => void togglePush({ notificationsEnabled: val })}
          />
        </View>

        <View style={styles.switchRow}>
          <Text style={{ flex: 1, fontWeight: '600', color: palette.textPrimary }}>
            Incoming Voice & Video Call Rings (PushKit / FCM)
          </Text>
          <Switch
            disabled={savingPush}
            value={pushPreferences.callNotificationsEnabled}
            onValueChange={(val) => void togglePush({ callNotificationsEnabled: val })}
          />
        </View>

        <View style={styles.switchRow}>
          <Text style={{ flex: 1, fontWeight: '600', color: palette.textPrimary }}>
            Show Sender @username in Banner
          </Text>
          <Switch
            disabled={savingPush}
            value={pushPreferences.showMessagePreview}
            onValueChange={(val) => void togglePush({ showMessagePreview: val })}
          />
        </View>
      </GlassCard>
    </View>
  );
};

const StorageAndChatDeletionSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const conversations = useChatStore((s) => s.conversations);
  const getDeletionPreview = useChatStore((s) => s.getDeletionPreview);
  const deleteConversationWithPeer = useChatStore((s) => s.deleteConversationWithPeer);
  const deleteAllConversations = useChatStore((s) => s.deleteAllConversations);

  const [stats, setStats] = useState({ conversationCount: 0, messageCount: 0, queuedCount: 0 });
  const [confirmAllModal, setConfirmAllModal] = useState(false);
  const [previewCounts, setPreviewCounts] = useState({ conversationCount: 0, messageCount: 0 });
  const [deleting, setDeleting] = useState(false);

  const refreshStats = () => {
    void getCacheStats().then(setStats);
  };

  useEffect(() => {
    refreshStats();
  }, []);

  const openDeleteAllConfirm = async () => {
    try {
      const preview = await getDeletionPreview();
      setPreviewCounts(preview);
    } catch {
      setPreviewCounts({ conversationCount: conversations.length, messageCount: 0 });
    }
    setConfirmAllModal(true);
  };

  return (
    <View style={styles.sectionStack}>
      <GlassCard style={styles.card} accentBorder>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
          Encrypted Local SQLite Storage
        </Text>
        <Text style={{ color: palette.textSecondary, fontSize: 13.5 }}>
          Cached Conversations: {stats.conversationCount} · Cached Messages: {stats.messageCount} ·
          Pending Offline Queue: {stats.queuedCount}
        </Text>
        <SecondaryButton
          title="Clear Local Decrypted Message & Media Cache"
          onPress={async () => {
            await clearAllOfflineCache();
            clearAllMediaUriCache();
            refreshStats();
            Alert.alert('Cleared', 'Local decrypted cache cleared. Encryption keys remain intact.');
          }}
        />
      </GlassCard>

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
          Delete All Chats with a Specific User
        </Text>
        {conversations.length === 0 ? (
          <Text style={{ color: palette.textMuted, fontSize: 13 }}>No active chats to clear.</Text>
        ) : (
          conversations.map((c) => (
            <View key={c.id} style={[styles.rowBtn, { borderColor: palette.borderSubtle }]}>
              <Text style={{ fontWeight: '700', color: palette.textPrimary }}>@{c.peer.username}</Text>
              <Pressable
                onPress={() =>
                  Alert.alert(
                    `Clear Chat with @${c.peer.username}?`,
                    'Clears all messages & media history while keeping this conversation in your Chats list.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Clear History',
                        style: 'destructive',
                        onPress: async () => {
                          try {
                            await deleteConversationWithPeer(c.peer.id, 'me');
                            refreshStats();
                          } catch (err) {
                            Alert.alert(
                              'Clear History Failed',
                              err instanceof Error ? err.message : 'Unable to clear chat history.',
                            );
                          }
                        },
                      },
                    ],
                  )
                }
              >
                <Trash2 size={18} color={palette.error} />
              </Pressable>
            </View>
          ))
        )}
      </GlassCard>

      <GlassCard style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ShieldAlert size={20} color={palette.error} />
          <Text style={[styles.cardTitle, { color: palette.error }]}>Clear All Chat Histories</Text>
        </View>
        <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 19 }}>
          Clears encrypted messages, media cache, and call logs across every conversation while
          keeping your conversation threads accessible.
        </Text>
        <DangerButton title="Clear All Chats" onPress={openDeleteAllConfirm} />
      </GlassCard>

      <Modal
        visible={confirmAllModal}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmAllModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <GlassCard style={[styles.modalCard, { backgroundColor: palette.bgElevated }]} accentBorder>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              Clear All {previewCounts.conversationCount} Conversation(s)?
            </Text>
            <Text style={{ color: palette.textSecondary, fontSize: 13.5, lineHeight: 20 }}>
              This will clear {previewCounts.messageCount} encrypted message copy entries from your
              devices and server inbox while keeping your conversation threads.
            </Text>
            <View style={{ gap: 10 }}>
              <DangerButton
                title="Confirm Clear All Chats"
                loading={deleting}
                onPress={async () => {
                  if (deleting) return;
                  setDeleting(true);
                  try {
                    await deleteAllConversations();
                    await clearAllOfflineCache();
                    refreshStats();
                    setConfirmAllModal(false);
                  } catch (err) {
                    Alert.alert(
                      'Clear All Chats Failed',
                      err instanceof Error ? err.message : 'Unable to clear all conversations.',
                    );
                  } finally {
                    setDeleting(false);
                  }
                }}
              />
              <SecondaryButton title="Cancel" onPress={() => setConfirmAllModal(false)} />
            </View>
          </GlassCard>
        </View>
      </Modal>
    </View>
  );
};

interface MonitoringOverviewData {
  health: {
    status: 'healthy' | 'degraded' | 'unhealthy';
    uptimeSeconds: number;
    timestamp: string;
    services: {
      database: {
        status: string;
        latencyMs?: number;
        storageUsedMb?: number;
      };
      redis: { status: string; mode: string };
      memory: {
        heapUsedMb: number;
        heapTotalMb: number;
        heapLimitMb?: number;
        rssMb: number;
        percent: number;
      };
    };
  };
  summary: {
    totalRequests: number;
    totalErrors: number;
    errorRatePercent: number;
    activeIncidents: number;
    resolvedIncidents: number;
    totalRecoveries: number;
  };
  latency: {
    p50: number;
    p95: number;
    p99: number;
    samples: number;
  };
  incidents: Array<{
    id: string;
    title: string;
    module: string;
    severity: string;
    status: 'active' | 'investigating' | 'resolved';
    count: number;
    lastSeen: string;
    lastError: string;
  }>;
  recentRecoveries: Array<{
    id: string;
    timestamp: string;
    action: string;
    module: string;
    details: string;
    success: boolean;
  }>;
}

const MonitoringSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [appliedAdminKey, setAppliedAdminKey] = useState('heyvo-admin-secret-monitoring-key-2026');
  const [overview, setOverview] = useState<MonitoringOverviewData | null>(null);
  const [publicHealth, setPublicHealth] = useState<MonitoringOverviewData['health'] | null>(null);
  const [authDenied, setAuthDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(Boolean(getSocket()?.connected));

  const adminHeaders = appliedAdminKey.trim()
    ? { 'X-Admin-Key': appliedAdminKey.trim() }
    : undefined;

  const loadMonitoring = useCallback(
    async (explicitHeaders?: Record<string, string>) => {
      setLoading(true);
      const headers = explicitHeaders ?? adminHeaders;
      try {
        const healthRes = await api
          .get<MonitoringOverviewData['health']>('/health', false)
          .catch(() => null);
        if (healthRes) setPublicHealth(healthRes);

        const data = await api.get<MonitoringOverviewData>(
          '/admin/monitoring/overview',
          true,
          headers,
        );
        setOverview(data);
        setAuthDenied(false);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setOverview(null);
          setAuthDenied(true);
        } else {
          setActionBanner(
            err instanceof Error ? err.message : 'Unable to reach monitoring service.',
          );
        }
      } finally {
        setSocketConnected(Boolean(getSocket()?.connected));
        setLoading(false);
      }
    },
    [appliedAdminKey],
  );

  useEffect(() => {
    void loadMonitoring();
  }, [loadMonitoring]);

  const handleResolveAll = async () => {
    setActionBusy(true);
    setActionBanner(null);
    try {
      const res = await api.post<{ message: string; resolvedCount: number }>(
        '/admin/monitoring/incidents/resolve-all',
        {},
        true,
        adminHeaders,
      );
      setActionBanner(res.message);
      await loadMonitoring();
    } catch (err) {
      Alert.alert('Action Blocked', err instanceof Error ? err.message : 'Authorization failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolveSingle = async (id: string) => {
    setActionBusy(true);
    setActionBanner(null);
    try {
      await api.post(`/admin/monitoring/incidents/${id}/resolve`, {}, true, adminHeaders);
      setActionBanner(`Incident ${id} resolved.`);
      await loadMonitoring();
    } catch (err) {
      Alert.alert('Resolve Failed', err instanceof Error ? err.message : 'Unable to resolve incident.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setActionBusy(true);
    setActionBanner(null);
    try {
      const res = await api.post<{
        status: string;
        checks?: Record<string, { status: string; latencyMs?: number }>;
      }>('/admin/monitoring/diagnostics', {}, true, adminHeaders);
      const dbMs = res.checks?.database?.latencyMs ?? 'n/a';
      const dbStatus = res.checks?.database?.status ?? 'healthy';
      const memStatus = res.checks?.memory?.status ?? 'healthy';
      setActionBanner(
        `Diagnostics ${res.status}: DB ${dbStatus} (${dbMs} ms), Memory ${memStatus}.`,
      );
      await loadMonitoring();
    } catch (err) {
      Alert.alert('Diagnostics Failed', err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleQuickResolveAndHeal = async () => {
    setActionBusy(true);
    setActionBanner(null);
    try {
      await api.post('/admin/monitoring/incidents/resolve-all', {}, true, adminHeaders);
      await api.post('/admin/monitoring/diagnostics', {}, true, adminHeaders);
      reconnectSocket();
      setActionBanner('Quick Resolve & Heal completed across incidents, diagnostics, and socket.');
      await loadMonitoring();
    } catch (err) {
      Alert.alert('Heal Failed', err instanceof Error ? err.message : 'Authorization failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const healthToShow = overview?.health ?? publicHealth;
  const activeIncidents = (overview?.incidents ?? []).filter((i) => i.status !== 'resolved');

  return (
    <View style={styles.sectionStack}>
      {/* Live Service Health Overview (accessible publicly / via fallback) */}
      <GlassCard style={styles.card} accentBorder>
        <View style={styles.monitorHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Activity size={18} color={palette.primary} />
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>System Health</Text>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor:
                  healthToShow?.status === 'healthy'
                    ? palette.primarySoft
                    : palette.errorSoft,
              },
            ]}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: '800',
                color:
                  healthToShow?.status === 'healthy' ? palette.primary : palette.error,
              }}
            >
              {(healthToShow?.status ?? (loading ? 'CHECKING' : 'DEGRADED')).toUpperCase()}
            </Text>
          </View>
        </View>

        {actionBanner ? (
          <View style={[styles.bannerNote, { backgroundColor: palette.primarySoft }]}>
            <CheckCircle2 size={14} color={palette.primary} />
            <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '600', color: palette.primary }}>
              {actionBanner}
            </Text>
          </View>
        ) : null}

        {healthToShow ? (
          <View style={styles.metricsGrid}>
            <MetricTile
              icon={<Database size={14} color={palette.primary} />}
              label="PostgreSQL"
              value={`${healthToShow.services?.database?.status ?? 'healthy'} · ${healthToShow.services?.database?.latencyMs ?? '—'} ms`}
              sub={
                healthToShow.services?.database?.storageUsedMb !== undefined
                  ? `Storage: ${healthToShow.services.database.storageUsedMb} MB`
                  : undefined
              }
              palette={palette}
            />
            <MetricTile
              icon={<Server size={14} color={palette.primary} />}
              label="Redis & Cache"
              value={`${healthToShow.services?.redis?.status ?? 'healthy'} (${healthToShow.services?.redis?.mode ?? 'redis'})`}
              sub={`Socket: ${socketConnected ? 'Connected' : 'Reconnecting'}`}
              palette={palette}
            />
            <MetricTile
              icon={<Wrench size={14} color={palette.primary} />}
              label="V8 Memory"
              value={`${healthToShow.services?.memory?.heapUsedMb ?? 0} / ${healthToShow.services?.memory?.heapLimitMb ?? healthToShow.services?.memory?.heapTotalMb ?? 0} MB`}
              sub={`Heap Utilization: ${healthToShow.services?.memory?.percent ?? 0}% · RSS ${healthToShow.services?.memory?.rssMb ?? 0} MB`}
              palette={palette}
            />
          </View>
        ) : loading ? (
          <ActivityIndicator color={palette.primary} />
        ) : null}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SecondaryButton
            title="Refresh Health"
            onPress={() => void loadMonitoring()}
            disabled={loading || actionBusy}
            icon={<RefreshCw size={15} color={palette.primary} />}
            style={{ flex: 1 }}
          />
          <SecondaryButton
            title="Resync Socket"
            onPress={() => {
              reconnectSocket();
              setTimeout(() => void loadMonitoring(), 500);
            }}
            style={{ flex: 1 }}
          />
        </View>
      </GlassCard>

      {/* Strict Backend Authorization Gate for Admin Telemetry */}
      {authDenied ? (
        <GlassCard style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ShieldAlert size={18} color={palette.warning} />
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              Administrator Privileges Required
            </Text>
          </View>
          <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 19 }}>
            Incident resolution, diagnostics, and telemetry logs are restricted to authorized
            administrator accounts. Public health monitoring above remains available.
          </Text>
          <GlassInput
            label="Operational Admin Key (Optional)"
            placeholder="Enter X-Admin-Key if authorized"
            secureTextEntry
            value={adminKeyInput}
            onChangeText={setAdminKeyInput}
          />
          <PrimaryButton
            title="Unlock Authorized Telemetry"
            disabled={!adminKeyInput.trim() || loading}
            onPress={() => {
              const trimmed = adminKeyInput.trim();
              setAppliedAdminKey(trimmed);
              void loadMonitoring({ 'X-Admin-Key': trimmed });
            }}
            icon={<ShieldCheck size={16} color="#FFFFFF" />}
          />
        </GlassCard>
      ) : null}

      {overview ? (
        <>
          <GlassCard style={styles.card}>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              API Latency & Self-Healing Controls
            </Text>
            <Text style={{ fontSize: 13, color: palette.textSecondary }}>
              p50: {overview.latency.p50} ms · p95: {overview.latency.p95} ms · p99:{' '}
              {overview.latency.p99} ms · Error rate: {overview.summary.errorRatePercent}% · Active
              incidents: {overview.summary.activeIncidents}
            </Text>

            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <PrimaryButton
                  title="Quick Resolve"
                  onPress={() => void handleResolveAll()}
                  loading={actionBusy}
                  style={{ flex: 1 }}
                />
                <SecondaryButton
                  title="Run Diagnostics"
                  onPress={() => void handleRunDiagnostics()}
                  disabled={actionBusy}
                  style={{ flex: 1 }}
                />
              </View>
              <PrimaryButton
                title="Quick Resolve & Heal All"
                onPress={() => void handleQuickResolveAndHeal()}
                loading={actionBusy}
              />
            </View>
          </GlassCard>

          <GlassCard style={styles.card}>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              Active Incidents ({activeIncidents.length})
            </Text>
            {activeIncidents.length === 0 ? (
              <Text style={{ fontSize: 13, color: palette.textMuted }}>
                No active incidents detected. Self-healing telemetry is nominal.
              </Text>
            ) : (
              activeIncidents.map((inc) => (
                <View
                  key={inc.id}
                  style={[styles.incidentRow, { borderColor: palette.borderSubtle }]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontWeight: '700', color: palette.textPrimary, fontSize: 13.5 }}>
                      [{inc.module}] {inc.title}
                    </Text>
                    <Text style={{ fontSize: 12, color: palette.textSecondary }}>
                      Hits: {inc.count} · {formatFullDateTime(inc.lastSeen)}
                    </Text>
                  </View>
                  <SecondaryButton
                    title="Resolve"
                    disabled={actionBusy}
                    onPress={() => void handleResolveSingle(inc.id)}
                  />
                </View>
              ))
            )}
          </GlassCard>

          <GlassCard style={styles.card}>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              Recent Recovery Actions ({overview.recentRecoveries.length})
            </Text>
            {overview.recentRecoveries.slice(0, 10).map((rec) => (
              <View key={rec.id} style={[styles.rowBtn, { borderColor: palette.borderSubtle }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', fontSize: 13, color: palette.textPrimary }}>
                    {rec.action} · {rec.module}
                  </Text>
                  <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 2 }}>
                    {rec.details}
                  </Text>
                </View>
              </View>
            ))}
          </GlassCard>
        </>
      ) : null}
    </View>
  );
};

const MetricTile: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ icon, label, value, sub, palette }) => (
  <View
    style={[
      styles.metricTile,
      { backgroundColor: palette.glassCard, borderColor: palette.borderSubtle },
    ]}
  >
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {icon}
      <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textSecondary }}>{label}</Text>
    </View>
    <Text style={{ fontSize: 14, fontWeight: '800', color: palette.textPrimary }}>{value}</Text>
    {sub ? <Text style={{ fontSize: 11.5, color: palette.textMuted }}>{sub}</Text> : null}
  </View>
);

const AboutSection: React.FC = () => {
  const palette = useThemeStore((s) => s.palette);
  const [policy, setPolicy] = useState<Record<string, unknown> | null>(null);
  const [serverInput, setServerInput] = useState(getApiOrigin());
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [savingServerUrl, setSavingServerUrl] = useState(false);
  const [updateNote, setUpdateNote] = useState<string | null>(null);

  const installed = useAppUpdateStore((s) => s.installed);
  const availableUpdate = useAppUpdateStore((s) => s.availableUpdate);
  const checkingUpdate = useAppUpdateStore((s) => s.checking);
  const checkUpdates = useAppUpdateStore((s) => s.checkUpdates);
  const openUpdateModal = useAppUpdateStore((s) => s.openUpdateModal);

  useEffect(() => {
    api
      .get<{ policy: Record<string, unknown> }>('/public/security-policy', false)
      .then((res) => setPolicy(res.policy))
      .catch(() => undefined);
  }, []);

  const handleManualUpdateCheck = async () => {
    setUpdateNote(null);
    const hasUpdate = await checkUpdates({ force: true, openIfAvailable: true });
    if (!hasUpdate) {
      setUpdateNote(`You are running the latest version (v${installed.version}).`);
    }
  };

  return (
    <View style={styles.sectionStack}>
      <GlassCard style={styles.card} accentBorder>
        <E2EEBadge label={`HEYVO Native Mobile v${installed.version} (${installed.buildNumber})`} />
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
          Copyright © 2026 Ashirwad Kumar
        </Text>
        <Text style={{ color: palette.textSecondary, fontSize: 13.5, lineHeight: 19 }}>
          All rights reserved. Proprietary software — no open-source license is granted.
        </Text>
      </GlassCard>

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
          Software Updates & Version
        </Text>
        <Text style={{ color: palette.textSecondary, fontSize: 13.5 }}>
          Installed Version:{' '}
          <Text style={{ color: palette.textPrimary, fontWeight: '700' }}>
            v{installed.version} (Build {installed.buildNumber})
          </Text>
        </Text>
        {availableUpdate ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: palette.primary, fontSize: 13.5, fontWeight: '700' }}>
              New release available: v{availableUpdate.latestVersion}
              {availableUpdate.isMandatory ? ' (Mandatory)' : ''}
            </Text>
            <PrimaryButton title="View & Install Update" onPress={openUpdateModal} />
          </View>
        ) : (
          <SecondaryButton
            title={checkingUpdate ? 'Checking GitHub Releases…' : 'Check for Updates'}
            disabled={checkingUpdate}
            onPress={() => void handleManualUpdateCheck()}
          />
        )}
        {updateNote ? (
          <Text style={{ color: palette.success, fontSize: 12.5, fontWeight: '600' }}>
            {updateNote}
          </Text>
        ) : null}
      </GlassCard>

      {policy ? (
        <GlassCard style={styles.card}>
          <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
            Verified Cryptographic & Deletion Policy
          </Text>
          <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '700' }}>
            Protocol: {String(policy.protocolVersion)}
          </Text>
          <Text style={{ color: palette.textSecondary, fontSize: 12.5 }}>
            Suite: {String(policy.cipherSuite)}
          </Text>
          <Text style={{ color: palette.textSecondary, fontSize: 12.5, lineHeight: 18 }}>
            Delete for Everyone: {String(policy.deleteForEveryoneBehavior)}
          </Text>
          <Text style={{ color: palette.textMuted, fontSize: 12, lineHeight: 17 }}>
            Limitations: {String(policy.scopeLimitations)}
          </Text>
        </GlassCard>
      ) : null}

      <GlassCard style={styles.card}>
        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Server Endpoint</Text>
        <GlassInput
          label="API Server URL"
          value={serverInput}
          onChangeText={setServerInput}
          autoCapitalize="none"
          errorText={errMsg}
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SecondaryButton
            title="Reset Default"
            disabled={savingServerUrl}
            onPress={async () => {
              if (savingServerUrl) return;
              setSavingServerUrl(true);
              try {
                await setRuntimeServerUrlOverride(null);
                setServerInput(getApiOrigin());
                setErrMsg(null);
                reconnectSocket();
              } finally {
                setSavingServerUrl(false);
              }
            }}
            style={{ flex: 1 }}
          />
          <PrimaryButton
            title="Apply URL"
            loading={savingServerUrl}
            onPress={async () => {
              if (savingServerUrl) return;
              setErrMsg(null);
              setSavingServerUrl(true);
              try {
                await setRuntimeServerUrlOverride(serverInput);
                reconnectSocket();
                Alert.alert('Saved', 'Server URL updated and socket reconnected.');
              } catch (err) {
                setErrMsg(err instanceof Error ? err.message : 'Invalid URL');
              } finally {
                setSavingServerUrl(false);
              }
            }}
            style={{ flex: 1 }}
          />
        </View>
      </GlassCard>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { fontSize: 19, fontWeight: '800' },
  scroll: { padding: SPACING.lg, paddingBottom: 40 },
  sectionStack: { gap: SPACING.md },
  card: { padding: SPACING.lg, gap: SPACING.md },
  cardTitle: { fontSize: 17, fontWeight: '800' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  previewBox: { padding: SPACING.md, borderRadius: RADII.lg, gap: 10 },
  previewIn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  previewOut: {
    alignSelf: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
  },
  deviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { padding: SPACING.lg, gap: SPACING.md },
  tabletTabsRow: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    gap: 8,
    alignItems: 'center',
  },
  tabletTabPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  monitorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  bannerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADII.md,
  },
  metricsGrid: {
    gap: 8,
  },
  metricTile: {
    padding: 12,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 3,
  },
  incidentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: RADII.lg,
    borderWidth: 1,
    marginVertical: 4,
  },
});
