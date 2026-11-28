/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Ban,
  CheckCircle2,
  Lock,
  Phone,
  ShieldCheck,
  Trash2,
  UserCheck,
  Video,
  X,
} from 'lucide-react-native';
import type { UserPublicProfile } from '@aevra/shared';
import { api } from '../services/api';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import { formatTimeShort } from '../utils/time';
import { getAtHandle, getPrimaryDisplayName } from '../utils/profile';
import { AvatarBadge } from './GlassPrimitives';

export const ContactProfileModal: React.FC<{
  visible: boolean;
  peer: UserPublicProfile | null;
  onClose: () => void;
  onStartCall: (callType: 'audio' | 'video') => void;
  onOpenSafety: () => void;
  onToggleBlock: () => Promise<void>;
  onClearChat: () => void;
}> = ({
  visible,
  peer,
  onClose,
  onStartCall,
  onOpenSafety,
  onToggleBlock,
  onClearChat,
}) => {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const [freshProfile, setFreshProfile] = useState<UserPublicProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);

  useEffect(() => {
    if (!visible || !peer?.id) {
      setFreshProfile(null);
      return;
    }
    let mounted = true;
    setLoading(true);
    api
      .get<{ profile: UserPublicProfile }>(`/users/${peer.id}/public-profile`)
      .then((res) => {
        if (mounted && res?.profile) {
          setFreshProfile(res.profile);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [visible, peer?.id]);

  if (!peer) return null;
  const activePeer = freshProfile ?? peer;
  const isBlocked = Boolean(activePeer.isBlocked);
  const presenceLabel = isBlocked
    ? 'Account blocked'
    : activePeer.isOnline
      ? 'Online now'
      : activePeer.lastSeenAt
        ? `Last seen ${formatTimeShort(activePeer.lastSeenAt)}`
        : 'Privacy protected';

  const confirmBlockToggle = () => {
    Alert.alert(
      isBlocked ? 'Unblock Account' : 'Block Account',
      isBlocked
        ? `Allow ${getPrimaryDisplayName(activePeer)} to message and call you again?`
        : `Block ${getPrimaryDisplayName(activePeer)}? They will not be able to send messages or call you across any device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isBlocked ? 'Unblock' : 'Block',
          style: isBlocked ? 'default' : 'destructive',
          onPress: async () => {
            setBlockBusy(true);
            try {
              await onToggleBlock();
              setFreshProfile((prev) =>
                prev ? { ...prev, isBlocked: !isBlocked } : { ...activePeer, isBlocked: !isBlocked },
              );
            } catch (err) {
              Alert.alert(
                'Action Failed',
                err instanceof Error ? err.message : 'Unable to update block status.',
              );
            } finally {
              setBlockBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={[
          styles.backdrop,
          {
            paddingTop: Math.max(SPACING.lg, insets.top + 8),
            paddingBottom: Math.max(SPACING.lg, insets.bottom + 8),
            paddingHorizontal: Math.max(SPACING.lg, insets.left, insets.right),
          },
        ]}
        onPress={onClose}
      >
        <Pressable
          style={[
            styles.card,
            {
              backgroundColor: palette.bgElevated,
              borderColor: palette.glassBorder,
              maxHeight: Math.round(layout.height * 0.88),
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.topRow}>
            <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>Contact Info</Text>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={10}>
              <X size={20} color={palette.textSecondary} />
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>

          <View style={styles.profileCenter}>
            <AvatarBadge
              username={activePeer.username}
              displayName={activePeer.displayName}
              avatarUrl={activePeer.avatarUrl}
              size={84}
              isOnline={!isBlocked && Boolean(activePeer.isOnline)}
            />
            <Text style={[styles.displayName, { color: palette.textPrimary }]}>
              {getPrimaryDisplayName(activePeer)}
            </Text>
            <Text style={[styles.handle, { color: palette.textSecondary }]}>
              {getAtHandle(activePeer)}
            </Text>
            {activePeer.phoneNumberMasked ? (
              <Text style={[styles.phoneMasked, { color: palette.textMuted }]}>
                {activePeer.phoneNumberMasked}
              </Text>
            ) : null}
            <Text
              style={[
                styles.presenceText,
                { color: isBlocked ? palette.error : activePeer.isOnline ? palette.success : palette.textMuted },
              ]}
            >
              {loading ? 'Refreshing profile…' : presenceLabel}
            </Text>
          </View>

          <View style={styles.quickActions}>
            <Pressable
              disabled={isBlocked}
              onPress={() => {
                onClose();
                onStartCall('audio');
              }}
              style={[
                styles.quickActionBtn,
                {
                  backgroundColor: palette.primarySoft,
                  borderColor: palette.glassAccentBorder,
                  opacity: isBlocked ? 0.45 : 1,
                },
              ]}
            >
              <Phone size={18} color={palette.primary} />
              <Text style={[styles.quickActionLabel, { color: palette.primary }]}>Audio Call</Text>
            </Pressable>

            <Pressable
              disabled={isBlocked}
              onPress={() => {
                onClose();
                onStartCall('video');
              }}
              style={[
                styles.quickActionBtn,
                {
                  backgroundColor: palette.primarySoft,
                  borderColor: palette.glassAccentBorder,
                  opacity: isBlocked ? 0.45 : 1,
                },
              ]}
            >
              <Video size={18} color={palette.primary} />
              <Text style={[styles.quickActionLabel, { color: palette.primary }]}>Video Call</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              onClose();
              onOpenSafety();
            }}
            style={[
              styles.e2eeCard,
              { backgroundColor: palette.glassCard, borderColor: palette.glassBorder },
            ]}
          >
            <View style={[styles.e2eeIcon, { backgroundColor: palette.primarySoft }]}>
              {activePeer.identityVerified ? (
                <CheckCircle2 size={18} color={palette.success} />
              ) : (
                <Lock size={18} color={palette.primary} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.e2eeTitle, { color: palette.textPrimary }]}>
                {activePeer.identityVerified ? 'Verified Encryption' : 'End-to-End Encrypted'}
              </Text>
              <Text style={[styles.e2eeSub, { color: palette.textSecondary }]}>
                Messages & calls use Signal-grade X3DH + Double Ratchet. Tap to compare safety numbers.
              </Text>
            </View>
            <ShieldCheck size={16} color={palette.textMuted} />
          </Pressable>

          <View style={styles.actionStack}>
            <Pressable
              onPress={() => {
                onClose();
                onClearChat();
              }}
              style={[
                styles.listRow,
                { backgroundColor: palette.glassCard, borderColor: palette.glassBorder },
              ]}
            >
              <Trash2 size={18} color={palette.textSecondary} />
              <Text style={[styles.listRowText, { color: palette.textPrimary }]}>Clear Chat History</Text>
            </Pressable>

            <Pressable
              disabled={blockBusy}
              onPress={confirmBlockToggle}
              style={[
                styles.listRow,
                {
                  backgroundColor: isBlocked ? palette.primarySoft : palette.errorSoft,
                  borderColor: isBlocked ? palette.glassAccentBorder : palette.error + '44',
                },
              ]}
            >
              {blockBusy ? (
                <ActivityIndicator size="small" color={isBlocked ? palette.primary : palette.error} />
              ) : isBlocked ? (
                <UserCheck size={18} color={palette.primary} />
              ) : (
                <Ban size={18} color={palette.error} />
              )}
              <Text
                style={[
                  styles.listRowText,
                  { color: isBlocked ? palette.primary : palette.error },
                ]}
              >
                {isBlocked ? 'Unblock Account' : 'Block Account'}
              </Text>
            </Pressable>
          </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: RADII.xxl,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileCenter: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  displayName: {
    fontSize: 21,
    fontWeight: '800',
    marginTop: 8,
    textAlign: 'center',
  },
  handle: {
    fontSize: 14,
    fontWeight: '600',
  },
  phoneMasked: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  presenceText: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 2,
  },
  quickActions: {
    flexDirection: 'row',
    gap: 10,
  },
  quickActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  quickActionLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  e2eeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  e2eeIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  e2eeTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  e2eeSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  actionStack: {
    gap: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  listRowText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
});
