/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Phone, PhoneOff, ShieldCheck, Video } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';
import { getAtHandle, getPrimaryDisplayName } from '../utils/profile';
import { AvatarBadge } from './GlassPrimitives';

export const IncomingCallOverlay: React.FC = () => {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const incomingCall = useCallStore((s) => s.incomingCall);
  const acceptIncomingCall = useCallStore((s) => s.acceptIncomingCall);
  const rejectIncomingCall = useCallStore((s) => s.rejectIncomingCall);

  if (!incomingCall) return null;

  const handleAnswer = async () => {
    const callId = incomingCall.callId;
    const callType = incomingCall.callType;
    await acceptIncomingCall(callId);
    const active = useCallStore.getState().activeCall;
    if (active) {
      router.push(`/call/${callType}/${callId}`);
    }
  };

  return (
    <Modal visible animationType="fade" transparent={false}>
      <LinearGradient colors={palette.callBgGradient} style={[styles.container, { paddingTop: Math.max(64, insets.top + 24), paddingBottom: Math.max(48, insets.bottom + 24) }]}>
        <View style={styles.topInfo}>
          <View style={styles.encBadge}>
            <ShieldCheck size={14} color="#60A5FA" />
            <Text style={styles.encText}>End-to-End Encrypted {incomingCall.callType.toUpperCase()} Call</Text>
          </View>
        </View>

        <View style={styles.center}>
          <AvatarBadge
            username={incomingCall.peer.username}
            displayName={incomingCall.peer.displayName}
            avatarUrl={incomingCall.peer.avatarUrl}
            size={112}
          />
          <Text style={styles.callerName}>{getPrimaryDisplayName(incomingCall.peer)}</Text>
          {incomingCall.peer.displayName ? (
            <Text style={styles.callStatus}>{getAtHandle(incomingCall.peer)}</Text>
          ) : null}
          <Text style={styles.callStatus}>Incoming HEYVO {incomingCall.callType} call…</Text>
        </View>

        <View style={styles.actionsRow}>
          <View style={styles.actionCol}>
            <Pressable
              onPress={() => void rejectIncomingCall(incomingCall.callId, 'rejected')}
              style={[styles.circleBtn, { backgroundColor: '#EF4444' }]}
              accessibilityLabel="Decline Call"
            >
              <PhoneOff size={28} color="#FFFFFF" />
            </Pressable>
            <Text style={styles.actionLabel}>Decline</Text>
          </View>

          <View style={styles.actionCol}>
            <Pressable
              onPress={() => void handleAnswer()}
              style={[styles.circleBtn, { backgroundColor: '#22C55E' }]}
              accessibilityLabel="Answer Call"
            >
              {incomingCall.callType === 'video' ? (
                <Video size={28} color="#FFFFFF" />
              ) : (
                <Phone size={28} color="#FFFFFF" />
              )}
            </Pressable>
            <Text style={styles.actionLabel}>Accept</Text>
          </View>
        </View>
      </LinearGradient>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  topInfo: {
    alignItems: 'center',
  },
  encBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(59, 130, 246, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.35)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  encText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  center: {
    alignItems: 'center',
    gap: 14,
  },
  callerName: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
    marginTop: 8,
  },
  callStatus: {
    color: '#94A3B8',
    fontSize: 16,
    fontWeight: '500',
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingBottom: 24,
  },
  actionCol: {
    alignItems: 'center',
    gap: 10,
  },
  circleBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
  },
});
