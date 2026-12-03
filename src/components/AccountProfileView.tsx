/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import {
  Camera,
  Check,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Trash2,
  User,
} from 'lucide-react-native';
import {
  AvatarBadge,
  DangerButton,
  GlassCard,
  GlassInput,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  SettingsAmbientBackground,
} from './GlassPrimitives';
import { getFloatingTabBarBottomSpace } from './FloatingGlassTabBar';
import { api, ApiError } from '../services/api';
import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import { getAtHandle, getPrimaryDisplayName } from '../utils/profile';
import { formatFullDateTime } from '../utils/time';

const MAX_AVATAR_DATA_URI_CHARS = 250_000;

export const AccountProfileView: React.FC<{ embeddedTab?: boolean }> = ({ embeddedTab = false }) => {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const user = useAuthStore((s) => s.user);
  const deviceId = useAuthStore((s) => s.deviceId);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const logout = useAuthStore((s) => s.logout);
  const resetChatStore = useChatStore((s) => s.resetStore);

  const [displayNameInput, setDisplayNameInput] = useState(user?.displayName ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [revokeOther, setRevokeOther] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setDisplayNameInput(user?.displayName ?? '');
  }, [user?.displayName]);

  useEffect(() => {
    if (embeddedTab) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) {
        router.back();
        return true;
      }
      router.replace('/(tabs)/settings');
      return true;
    });
    return () => sub.remove();
  }, [embeddedTab, router]);

  const handleSaveDisplayName = async () => {
    if (savingProfile) return;
    setSavingProfile(true);
    setProfileNotice(null);
    try {
      const cleaned = displayNameInput.trim();
      await updateProfile({ displayName: cleaned || null });
      setProfileNotice('Profile saved and synced across devices.');
    } catch (err) {
      Alert.alert('Profile Update Failed', err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const applyPickedAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    if (!asset.base64) {
      Alert.alert('Unsupported Photo', 'Could not read image data. Please try another photo.');
      return;
    }
    const mime =
      asset.mimeType === 'image/png'
        ? 'image/png'
        : asset.mimeType === 'image/webp'
          ? 'image/webp'
          : 'image/jpeg';
    const dataUri = `data:${mime};base64,${asset.base64}`;
    if (dataUri.length > MAX_AVATAR_DATA_URI_CHARS) {
      Alert.alert(
        'Image Too Large',
        'Please crop closer or select a smaller photo (under ~185 KB after compression).',
      );
      return;
    }
    await updateProfile({ avatarUrl: dataUri });
    setProfileNotice('Profile photo updated.');
  };

  const handlePickLibraryPhoto = async () => {
    if (photoBusy) return;
    setPhotoBusy(true);
    setProfileNotice(null);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Please allow photo library access to choose an avatar.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.35,
        base64: true,
      });
      if (!res.canceled && res.assets[0]) {
        await applyPickedAsset(res.assets[0]);
      }
    } catch (err) {
      Alert.alert('Photo Upload Failed', err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleTakeCameraPhoto = async () => {
    if (photoBusy) return;
    setPhotoBusy(true);
    setProfileNotice(null);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Please allow camera access to take a profile photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.3,
        base64: true,
      });
      if (!res.canceled && res.assets[0]) {
        await applyPickedAsset(res.assets[0]);
      }
    } catch (err) {
      Alert.alert('Camera Error', err instanceof Error ? err.message : 'Unable to capture photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = () => {
    if (photoBusy) return;
    Alert.alert('Remove Profile Photo', 'Revert your avatar back to your initials badge?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setPhotoBusy(true);
          try {
            await updateProfile({ avatarUrl: null });
            setProfileNotice('Profile photo removed.');
          } catch (err) {
            Alert.alert('Remove Photo Failed', err instanceof Error ? err.message : 'Unable to remove photo.');
          } finally {
            setPhotoBusy(false);
          }
        },
      },
    ]);
  };

  const handleChangePassword = async () => {
    if (savingPassword) return;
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
    setSavingPassword(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOther,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPw('');
      Alert.alert('Password Changed', 'Your account password has been updated securely.');
    } catch (err) {
      Alert.alert('Error', err instanceof ApiError ? err.message : 'Unable to change password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      resetChatStore();
      router.replace('/(auth)/welcome');
    } catch (err) {
      Alert.alert('Sign Out Failed', err instanceof Error ? err.message : 'Unable to sign out cleanly.');
    } finally {
      setSigningOut(false);
    }
  };

  const scrollPaddingBottom = embeddedTab
    ? getFloatingTabBarBottomSpace(insets.bottom)
    : 40;

  return (
    <SettingsAmbientBackground>
      <SafeAreaView style={{ flex: 1 }} edges={embeddedTab ? ['top'] : ['top', 'bottom']}>
        {embeddedTab ? (
          <View style={[styles.tabHeader, { paddingHorizontal: layout.horizontalPadding }]}>
            <Text style={[styles.tabTitle, { color: palette.textPrimary }]}>Profile</Text>
            <Text style={{ fontSize: 13, fontWeight: '600', color: palette.primary }}>
              {getAtHandle(user) || 'My Account'}
            </Text>
          </View>
        ) : (
          <ScreenHeader
            title="My Account"
            subtitle={getAtHandle(user) || 'Profile & Security'}
            onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))}
          />
        )}

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView
            contentContainerStyle={[
              styles.scroll,
              {
                paddingHorizontal: layout.horizontalPadding,
                paddingBottom: scrollPaddingBottom,
                alignItems: 'center',
              },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={{ width: '100%', maxWidth: 680, gap: SPACING.md }}>
              {/* Identity & Profile Photo */}
              <GlassCard style={styles.card} accentBorder>
                <View style={styles.avatarCenter}>
                  <AvatarBadge
                    username={user?.username ?? 'User'}
                    displayName={user?.displayName}
                    avatarUrl={user?.avatarUrl}
                    size={92}
                    isOnline
                  />
                  <Text style={[styles.profileHeading, { color: palette.textPrimary }]}>
                    {getPrimaryDisplayName(user)}
                  </Text>
                  <Text style={{ fontSize: 13.5, fontWeight: '600', color: palette.primary }}>
                    {getAtHandle(user)}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: palette.textMuted }}>
                    {user?.phoneNumber ?? ''}
                  </Text>
                </View>

                <View style={styles.photoBtnRow}>
                  <SecondaryButton
                    title="Gallery Crop"
                    onPress={() => void handlePickLibraryPhoto()}
                    disabled={photoBusy}
                    icon={
                      photoBusy ? (
                        <ActivityIndicator size="small" color={palette.primary} />
                      ) : (
                        <ImagePlus size={16} color={palette.primary} />
                      )
                    }
                    style={{ flex: 1 }}
                  />
                  <SecondaryButton
                    title="Camera"
                    onPress={() => void handleTakeCameraPhoto()}
                    disabled={photoBusy}
                    icon={<Camera size={16} color={palette.primary} />}
                    style={{ flex: 1 }}
                  />
                </View>

                {user?.avatarUrl ? (
                  <Pressable
                    disabled={photoBusy}
                    onPress={handleRemovePhoto}
                    style={[styles.removePhotoBtn, photoBusy && { opacity: 0.55 }]}
                  >
                    <Trash2 size={14} color={palette.error} />
                    <Text style={{ color: palette.error, fontSize: 13, fontWeight: '700' }}>
                      Remove Profile Photo
                    </Text>
                  </Pressable>
                ) : null}

                <GlassInput
                  label="Display Name"
                  placeholder="How others see your name (up to 64 chars)"
                  value={displayNameInput}
                  onChangeText={setDisplayNameInput}
                  maxLength={64}
                />

                {profileNotice ? (
                  <View style={[styles.noticeRow, { backgroundColor: palette.primarySoft }]}>
                    <Check size={14} color={palette.primary} />
                    <Text style={{ fontSize: 12.5, fontWeight: '600', color: palette.primary }}>
                      {profileNotice}
                    </Text>
                  </View>
                ) : null}

                <PrimaryButton
                  title="Save Display Profile"
                  loading={savingProfile}
                  onPress={() => void handleSaveDisplayName()}
                  icon={<User size={16} color="#FFFFFF" />}
                />
              </GlassCard>

              {/* Registered Details */}
              <GlassCard style={styles.card}>
                <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Account Record</Text>
                <MetaRow label="Username" value={getAtHandle(user)} palette={palette} />
                <MetaRow label="Phone" value={user?.phoneNumber ?? '—'} palette={palette} />
                <MetaRow
                  label="Member Since"
                  value={user?.createdAt ? formatFullDateTime(user.createdAt) : '—'}
                  palette={palette}
                />
                <MetaRow
                  label="Current Device"
                  value={deviceId ? `${deviceId.slice(0, 12)}…` : '—'}
                  palette={palette}
                />
              </GlassCard>

              {/* Change Password */}
              <GlassCard style={styles.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <KeyRound size={17} color={palette.primary} />
                  <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>Change Password</Text>
                </View>
                <GlassInput
                  label="Current Password"
                  secureTextEntry={!showCurrentPw}
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  rightElement={
                    <Pressable onPress={() => setShowCurrentPw((v) => !v)} hitSlop={8}>
                      {showCurrentPw ? (
                        <EyeOff size={18} color={palette.textMuted} />
                      ) : (
                        <Eye size={18} color={palette.textMuted} />
                      )}
                    </Pressable>
                  }
                />
                <GlassInput
                  label="New Password (12+ chars)"
                  secureTextEntry={!showNewPw}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  rightElement={
                    <Pressable onPress={() => setShowNewPw((v) => !v)} hitSlop={8}>
                      {showNewPw ? (
                        <EyeOff size={18} color={palette.textMuted} />
                      ) : (
                        <Eye size={18} color={palette.textMuted} />
                      )}
                    </Pressable>
                  }
                />
                <GlassInput
                  label="Confirm New Password"
                  secureTextEntry={!showNewPw}
                  value={confirmPw}
                  onChangeText={setConfirmPw}
                />
                <View style={styles.switchRow}>
                  <Text style={{ color: palette.textSecondary, flex: 1, fontSize: 13 }}>
                    Log out other linked devices
                  </Text>
                  <Switch
                    value={revokeOther}
                    onValueChange={setRevokeOther}
                    trackColor={{ true: palette.primary }}
                  />
                </View>
                <PrimaryButton
                  title="Update Password"
                  loading={savingPassword}
                  onPress={() => void handleChangePassword()}
                />
              </GlassCard>

              {/* Sign Out */}
              <GlassCard style={styles.card}>
                <Text style={{ fontSize: 13, color: palette.textSecondary }}>
                  Signing out revokes this device session and clears local encrypted cache from this phone.
                </Text>
                <DangerButton
                  title="Sign Out"
                  loading={signingOut}
                  onPress={() =>
                    Alert.alert('Log Out of HEYVO?', 'Your device session and local cache will be cleared.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Log Out', style: 'destructive', onPress: () => void handleLogout() },
                    ])
                  }
                />
              </GlassCard>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SettingsAmbientBackground>
  );
};

const MetaRow: React.FC<{
  label: string;
  value: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ label, value, palette }) => (
  <View style={[styles.metaRow, { borderBottomColor: palette.borderSubtle }]}>
    <Text style={{ fontSize: 13, color: palette.textMuted }}>{label}</Text>
    <Text style={{ fontSize: 13.5, fontWeight: '600', color: palette.textPrimary }}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  tabHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xs,
  },
  tabTitle: { fontSize: 24, fontWeight: '800' },
  scroll: { paddingVertical: SPACING.md, gap: SPACING.md },
  card: { padding: SPACING.lg, gap: SPACING.md },
  avatarCenter: { alignItems: 'center', gap: 4, paddingVertical: 6 },
  profileHeading: { fontSize: 21, fontWeight: '800', marginTop: 8 },
  photoBtnRow: { flexDirection: 'row', gap: 10 },
  removePhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADII.md,
  },
  cardTitle: { fontSize: 16.5, fontWeight: '800' },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
