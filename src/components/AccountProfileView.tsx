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
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  AtSign,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Phone,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react-native';
import {
  AvatarBadge,
  DangerButton,
  GlassCard,
  GlassInput,
  HeyvoLogoMark,
  PrimaryButton,
  ScreenHeader,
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
  const isDark = palette.mode === 'dark';
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const user = useAuthStore((s) => s.user);
  const deviceId = useAuthStore((s) => s.deviceId);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const logout = useAuthStore((s) => s.logout);
  const resetChatStore = useChatStore((s) => s.resetStore);
  const conversationCount = useChatStore((s) => s.conversations.length);

  const [displayNameInput, setDisplayNameInput] = useState(user?.displayName ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [handleCopied, setHandleCopied] = useState(false);

  const [passwordSectionOpen, setPasswordSectionOpen] = useState(false);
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

  const atHandle = getAtHandle(user);
  const primaryName = getPrimaryDisplayName(user, 'HEYVO Member');
  const trimmedDraft = displayNameInput.trim();
  const savedDisplayName = (user?.displayName ?? '').trim();
  const hasUnsavedName = trimmedDraft !== savedDisplayName;

  const handleCopyHandle = async () => {
    if (!atHandle) return;
    try {
      await Clipboard.setStringAsync(atHandle);
      setHandleCopied(true);
      setTimeout(() => setHandleCopied(false), 1800);
    } catch {
      // Best-effort clipboard copy
    }
  };

  const handleSaveDisplayName = async () => {
    if (savingProfile) return;
    setSavingProfile(true);
    setProfileNotice(null);
    try {
      await updateProfile({ displayName: trimmedDraft || null });
      setProfileNotice('Profile saved and synced across devices.');
    } catch (err) {
      Alert.alert(
        'Profile Update Failed',
        err instanceof Error ? err.message : 'Unable to save profile.',
      );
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
      Alert.alert(
        'Photo Upload Failed',
        err instanceof Error ? err.message : 'Unable to upload photo.',
      );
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
            Alert.alert(
              'Remove Photo Failed',
              err instanceof Error ? err.message : 'Unable to remove photo.',
            );
          } finally {
            setPhotoBusy(false);
          }
        },
      },
    ]);
  };

  const handleOpenPhotoActions = () => {
    if (photoBusy) return;
    const buttons: Array<{
      text: string;
      style?: 'default' | 'cancel' | 'destructive';
      onPress?: () => void;
    }> = [
      { text: 'Choose from Gallery', onPress: () => void handlePickLibraryPhoto() },
      { text: 'Take Photo', onPress: () => void handleTakeCameraPhoto() },
    ];
    if (user?.avatarUrl) {
      buttons.push({ text: 'Remove Photo', style: 'destructive', onPress: handleRemovePhoto });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert('Update Profile Photo', 'Select how you would like to update your avatar.', buttons);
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
      setPasswordSectionOpen(false);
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
      Alert.alert(
        'Sign Out Failed',
        err instanceof Error ? err.message : 'Unable to sign out cleanly.',
      );
    } finally {
      setSigningOut(false);
    }
  };

  const scrollPaddingBottom = embeddedTab ? getFloatingTabBarBottomSpace(insets.bottom) : 40;
  const frostedActionBg = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(241, 245, 251, 0.92)';
  const frostedActionBorder = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.08)';

  return (
    <SettingsAmbientBackground>
      <SafeAreaView style={{ flex: 1 }} edges={embeddedTab ? ['top'] : ['top', 'bottom']}>
        {embeddedTab ? (
          <View style={[styles.tabHeader, { paddingHorizontal: layout.horizontalPadding }]}>
            <View style={styles.tabTitleRow}>
              <HeyvoLogoMark size={28} />
              <Text style={[styles.tabTitle, { color: palette.textPrimary }]}>Profile</Text>
              <View style={[styles.liveStatusBadge, { backgroundColor: palette.successSoft }]}>
                <View style={[styles.liveDot, { backgroundColor: palette.success }]} />
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: palette.success }}>
                  Active
                </Text>
              </View>
            </View>
            <Pressable
              onPress={() => router.push('/(tabs)/settings')}
              hitSlop={8}
              style={({ pressed }) => [
                styles.headerIconBtn,
                {
                  backgroundColor: isDark ? palette.glassCard : 'rgba(255, 255, 255, 0.94)',
                  borderColor: palette.glassBorder,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
              accessibilityLabel="Open Settings"
            >
              <Settings size={18} color={palette.textPrimary} />
            </Pressable>
          </View>
        ) : (
          <ScreenHeader
            title="My Account"
            subtitle={atHandle || 'Identity & Security'}
            onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))}
          />
        )}

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView
            showsVerticalScrollIndicator={false}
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
              {/* Premium Hero Identity Cover Card */}
              <GlassCard style={styles.heroCard} accentBorder>
                <LinearGradient
                  colors={palette.outBubbleGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.heroCover}
                >
                  <View style={styles.coverOrbOne} />
                  <View style={styles.coverOrbTwo} />
                  <View style={styles.coverTopRow}>
                    <View style={styles.coverE2eeBadge}>
                      <ShieldCheck size={12.5} color="#FFFFFF" />
                      <Text style={styles.coverE2eeText}>End-to-End Encrypted</Text>
                    </View>
                  </View>
                </LinearGradient>

                <View style={styles.heroBody}>
                  <View style={styles.avatarRingWrap}>
                    <Pressable
                      onPress={handleOpenPhotoActions}
                      disabled={photoBusy}
                      style={[
                        styles.avatarOuterRing,
                        {
                          backgroundColor: palette.bgElevated,
                          shadowColor: isDark ? '#000000' : '#0F172A',
                        },
                      ]}
                      accessibilityLabel="Change profile photo"
                    >
                      <AvatarBadge
                        username={user?.username ?? 'User'}
                        displayName={user?.displayName}
                        avatarUrl={user?.avatarUrl}
                        size={92}
                        isOnline
                      />
                      <LinearGradient
                        colors={palette.outBubbleGradient}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={[styles.cameraFloatingBadge, { borderColor: palette.bgElevated }]}
                      >
                        {photoBusy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Camera size={14} color="#FFFFFF" />
                        )}
                      </LinearGradient>
                    </Pressable>
                  </View>

                  <View style={styles.heroIdentityCenter}>
                    <Text
                      numberOfLines={1}
                      style={[styles.profileHeading, { color: palette.textPrimary }]}
                    >
                      {primaryName}
                    </Text>

                    <View style={styles.handlePillRow}>
                      {atHandle ? (
                        <Pressable
                          onPress={() => void handleCopyHandle()}
                          style={({ pressed }) => [
                            styles.handlePill,
                            {
                              backgroundColor: palette.primarySoft,
                              borderColor: palette.glassAccentBorder,
                              opacity: pressed ? 0.78 : 1,
                            },
                          ]}
                          accessibilityLabel="Copy username handle"
                        >
                          <Text style={{ fontSize: 13, fontWeight: '700', color: palette.primary }}>
                            {handleCopied ? 'Copied!' : atHandle}
                          </Text>
                          {handleCopied ? (
                            <Check size={12.5} color={palette.primary} />
                          ) : (
                            <Copy size={12.5} color={palette.primary} />
                          )}
                        </Pressable>
                      ) : null}

                      {user?.phoneVerified ? (
                        <View style={[styles.verifiedChip, { backgroundColor: palette.successSoft }]}>
                          <ShieldCheck size={12.5} color={palette.success} />
                          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.success }}>
                            Verified
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {user?.phoneNumber ? (
                      <Text style={{ fontSize: 12.5, fontWeight: '500', color: palette.textSecondary }}>
                        {user.phoneNumber}
                      </Text>
                    ) : null}
                  </View>

                  {/* Compact Photo Quick Actions */}
                  <View style={styles.photoActionStrip}>
                    <Pressable
                      onPress={() => void handlePickLibraryPhoto()}
                      disabled={photoBusy}
                      style={({ pressed }) => [
                        styles.photoQuickBtn,
                        {
                          backgroundColor: frostedActionBg,
                          borderColor: frostedActionBorder,
                          opacity: photoBusy ? 0.55 : pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <ImagePlus size={15} color={palette.primary} />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>
                        Gallery Crop
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => void handleTakeCameraPhoto()}
                      disabled={photoBusy}
                      style={({ pressed }) => [
                        styles.photoQuickBtn,
                        {
                          backgroundColor: frostedActionBg,
                          borderColor: frostedActionBorder,
                          opacity: photoBusy ? 0.55 : pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Camera size={15} color={palette.primary} />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>
                        Camera
                      </Text>
                    </Pressable>

                    {user?.avatarUrl ? (
                      <Pressable
                        onPress={handleRemovePhoto}
                        disabled={photoBusy}
                        style={({ pressed }) => [
                          styles.photoRemoveIconBtn,
                          {
                            backgroundColor: palette.errorSoft,
                            borderColor: isDark
                              ? 'rgba(248, 113, 113, 0.28)'
                              : 'rgba(220, 38, 38, 0.18)',
                            opacity: photoBusy ? 0.55 : pressed ? 0.75 : 1,
                          },
                        ]}
                        accessibilityLabel="Remove profile photo"
                      >
                        <Trash2 size={15} color={palette.error} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                {/* 3-Column Identity Summary Strip */}
                <View style={[styles.statsStrip, { borderTopColor: palette.borderSubtle }]}>
                  <View style={styles.statCell}>
                    <Text style={[styles.statValue, { color: palette.textPrimary }]}>
                      {conversationCount}
                    </Text>
                    <Text style={[styles.statLabel, { color: palette.textMuted }]}>Chats</Text>
                  </View>
                  <View style={[styles.statDivider, { backgroundColor: palette.borderSubtle }]} />
                  <View style={styles.statCell}>
                    <Text style={[styles.statValue, { color: palette.success }]}>Online</Text>
                    <Text style={[styles.statLabel, { color: palette.textMuted }]}>Presence</Text>
                  </View>
                  <View style={[styles.statDivider, { backgroundColor: palette.borderSubtle }]} />
                  <View style={styles.statCell}>
                    <Text style={[styles.statValue, { color: palette.primary }]}>
                      {user?.phoneVerified ? 'Verified' : 'Encrypted'}
                    </Text>
                    <Text style={[styles.statLabel, { color: palette.textMuted }]}>Identity</Text>
                  </View>
                </View>
              </GlassCard>

              {/* Public Profile Editor Card */}
              <GlassCard style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardTitleGroup}>
                    <View style={[styles.sectionIconBadge, { backgroundColor: palette.primarySoft }]}>
                      <Sparkles size={15} color={palette.primary} />
                    </View>
                    <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                      Public Display Name
                    </Text>
                  </View>
                  <View style={[styles.charCounterPill, { backgroundColor: frostedActionBg }]}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: palette.textMuted }}>
                      {displayNameInput.length}/64
                    </Text>
                  </View>
                </View>

                <GlassInput
                  label="Display Name"
                  placeholder="How others see your name (up to 64 chars)"
                  value={displayNameInput}
                  onChangeText={setDisplayNameInput}
                  maxLength={64}
                  rightElement={
                    displayNameInput.length > 0 ? (
                      <Pressable onPress={() => setDisplayNameInput('')} hitSlop={8}>
                        <X size={16} color={palette.textMuted} />
                      </Pressable>
                    ) : null
                  }
                />

                {profileNotice ? (
                  <View style={[styles.noticeRow, { backgroundColor: palette.successSoft }]}>
                    <Check size={14} color={palette.success} />
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.success }}>
                      {profileNotice}
                    </Text>
                  </View>
                ) : null}

                <PrimaryButton
                  title={hasUnsavedName ? 'Save Display Profile' : 'Profile Up to Date'}
                  loading={savingProfile}
                  onPress={() => void handleSaveDisplayName()}
                  icon={<User size={16} color="#FFFFFF" />}
                />
              </GlassCard>

              {/* Structured Account & Key Info Card */}
              <GlassCard style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardTitleGroup}>
                    <View style={[styles.sectionIconBadge, { backgroundColor: palette.primarySoft }]}>
                      <ShieldCheck size={15} color={palette.primary} />
                    </View>
                    <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                      Identity & Device Record
                    </Text>
                  </View>
                </View>

                <View style={{ gap: 2 }}>
                  <IconInfoRow
                    icon={<AtSign size={15} color={palette.primary} />}
                    iconBg={palette.primarySoft}
                    label="Username"
                    value={atHandle || '—'}
                    onPress={() => void handleCopyHandle()}
                    palette={palette}
                  />
                  <IconInfoRow
                    icon={<Phone size={15} color={palette.success} />}
                    iconBg={palette.successSoft}
                    label="Phone"
                    value={user?.phoneNumber ?? '—'}
                    palette={palette}
                  />
                  <IconInfoRow
                    icon={<Calendar size={15} color={palette.primary} />}
                    iconBg={palette.primarySoft}
                    label="Member Since"
                    value={user?.createdAt ? formatFullDateTime(user.createdAt) : '—'}
                    palette={palette}
                  />
                  <IconInfoRow
                    icon={<Smartphone size={15} color={palette.accentIndigo} />}
                    iconBg={palette.primaryMuted}
                    label="Current Device"
                    value={deviceId ? `${deviceId.slice(0, 12)}…` : '—'}
                    isLast
                    palette={palette}
                  />
                </View>
              </GlassCard>

              {/* Security, Password Drawer & Quick Navigation */}
              <GlassCard style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <View style={styles.cardTitleGroup}>
                    <View style={[styles.sectionIconBadge, { backgroundColor: palette.primarySoft }]}>
                      <Lock size={15} color={palette.primary} />
                    </View>
                    <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                      Security & Access
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => setPasswordSectionOpen((v) => !v)}
                  style={({ pressed }) => [
                    styles.actionNavRow,
                    {
                      borderBottomColor: palette.borderSubtle,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <View style={[styles.rowIconBox, { backgroundColor: palette.primarySoft }]}>
                    <KeyRound size={16} color={palette.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: '700', color: palette.textPrimary }}>
                      Change Password
                    </Text>
                    <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 1 }}>
                      Update your 12+ character account password
                    </Text>
                  </View>
                  {passwordSectionOpen ? (
                    <ChevronUp size={18} color={palette.textMuted} />
                  ) : (
                    <ChevronDown size={18} color={palette.textMuted} />
                  )}
                </Pressable>

                {passwordSectionOpen ? (
                  <View
                    style={[
                      styles.passwordDrawer,
                      {
                        backgroundColor: frostedActionBg,
                        borderColor: frostedActionBorder,
                      },
                    ]}
                  >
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
                  </View>
                ) : null}

                <Pressable
                  onPress={() => router.push('/settings/app-lock')}
                  style={({ pressed }) => [
                    styles.actionNavRow,
                    {
                      borderBottomColor: palette.borderSubtle,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <View style={[styles.rowIconBox, { backgroundColor: palette.primarySoft }]}>
                    <Fingerprint size={16} color={palette.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: '700', color: palette.textPrimary }}>
                      App Lock & Biometrics
                    </Text>
                    <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 1 }}>
                      Face ID, Fingerprint, and Passcode lock
                    </Text>
                  </View>
                  <ChevronRight size={17} color={palette.textMuted} />
                </Pressable>

                <Pressable
                  onPress={() => router.push('/settings/devices')}
                  style={({ pressed }) => [
                    styles.actionNavRow,
                    { borderBottomWidth: 0, paddingBottom: 2, opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <View style={[styles.rowIconBox, { backgroundColor: palette.primaryMuted }]}>
                    <Smartphone size={16} color={palette.accentIndigo} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: '700', color: palette.textPrimary }}>
                      Linked Devices & Pairing
                    </Text>
                    <Text style={{ fontSize: 12, color: palette.textSecondary, marginTop: 1 }}>
                      Review and manage signed-in sessions
                    </Text>
                  </View>
                  <ChevronRight size={17} color={palette.textMuted} />
                </Pressable>
              </GlassCard>

              {/* Session & Sign Out Card */}
              <GlassCard
                style={[
                  styles.card,
                  {
                    borderColor: isDark ? 'rgba(248, 113, 113, 0.24)' : 'rgba(220, 38, 38, 0.16)',
                  },
                ]}
              >
                <Text style={{ fontSize: 13, color: palette.textSecondary, lineHeight: 19 }}>
                  Signing out revokes this device session and clears local encrypted cache from this phone.
                </Text>
                <DangerButton
                  title="Sign Out"
                  loading={signingOut}
                  icon={<LogOut size={16} color={palette.error} />}
                  onPress={() =>
                    Alert.alert(
                      'Log Out of HEYVO?',
                      'Your device session and local cache will be cleared.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Log Out',
                          style: 'destructive',
                          onPress: () => void handleLogout(),
                        },
                      ],
                    )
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

const IconInfoRow: React.FC<{
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  onPress?: () => void;
  isLast?: boolean;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ icon, iconBg, label, value, onPress, isLast = false, palette }) => (
  <Pressable
    disabled={!onPress}
    onPress={onPress}
    style={({ pressed }) => [
      styles.metaRow,
      {
        borderBottomColor: isLast ? 'transparent' : palette.borderSubtle,
        borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
        opacity: pressed && onPress ? 0.72 : 1,
      },
    ]}
  >
    <View style={styles.metaLabelGroup}>
      <View style={[styles.rowIconBoxSmall, { backgroundColor: iconBg }]}>{icon}</View>
      <Text style={{ fontSize: 13.5, fontWeight: '600', color: palette.textSecondary }}>{label}</Text>
    </View>
    <Text
      numberOfLines={1}
      style={{
        fontSize: 13.5,
        fontWeight: '700',
        color: palette.textPrimary,
        maxWidth: '56%',
      }}
    >
      {value}
    </Text>
  </Pressable>
);

const styles = StyleSheet.create({
  tabHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  tabTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tabTitle: {
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  liveStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  scroll: {
    paddingTop: SPACING.xs,
    gap: SPACING.md,
  },
  heroCard: {
    padding: 0,
    overflow: 'hidden',
  },
  heroCover: {
    height: 98,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    overflow: 'hidden',
  },
  coverOrbOne: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    top: -48,
    right: -28,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  coverOrbTwo: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    bottom: -36,
    left: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
  },
  coverTopRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  coverE2eeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.20)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.30)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  coverE2eeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  heroBody: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.lg,
    alignItems: 'center',
  },
  avatarRingWrap: {
    marginTop: -46,
    alignItems: 'center',
  },
  avatarOuterRing: {
    padding: 4,
    borderRadius: 54,
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  cameraFloatingBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroIdentityCenter: {
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  profileHeading: {
    fontSize: 22.5,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  handlePillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  handlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  verifiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  photoActionStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    marginTop: SPACING.md,
  },
  photoQuickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  photoRemoveIconBtn: {
    width: 40,
    height: 40,
    borderRadius: RADII.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: SPACING.md,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontSize: 15,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
  },
  card: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  sectionIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  charCounterPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADII.md,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  metaLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowIconBoxSmall: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowIconBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passwordDrawer: {
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
});
