/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { Phone, PhoneOff, ShieldCheck, Video } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { getAtHandle, getPrimaryDisplayName } from '../utils/profile';
import { AvatarBadge } from './GlassPrimitives';

export const IncomingCallOverlay: React.FC = () => {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const incomingCall = useCallStore((s) => s.incomingCall);
  const acceptIncomingCall = useCallStore((s) => s.acceptIncomingCall);
  const rejectIncomingCall = useCallStore((s) => s.rejectIncomingCall);
  const [busyAction, setBusyAction] = useState<'accept' | 'decline' | null>(null);
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setBusyAction(null);
  }, [incomingCall?.callId]);

  useEffect(() => {
    if (!incomingCall) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1100,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1100,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [incomingCall, pulseAnim]);

  useEffect(() => {
    if (!incomingCall) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [incomingCall]);

  if (!incomingCall) return null;

  const handleDecline = async () => {
    if (busyAction) return;
    setBusyAction('decline');
    try {
      await rejectIncomingCall(incomingCall.callId, 'rejected');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnswer = async () => {
    if (busyAction) return;
    setBusyAction('accept');
    try {
      const callId = incomingCall.callId;
      const callType = incomingCall.callType;
      await acceptIncomingCall(callId);
      const state = useCallStore.getState();
      if (state.activeCall) {
        router.push(`/call/${callType}/${callId}`);
      } else if (state.callError) {
        const { Alert } = await import('react-native');
        Alert.alert('Unable to Answer Call', state.callError);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const isLightAudio = palette.mode === 'light' && incomingCall.callType === 'audio';
  const bgGradientColors = isLightAudio
    ? palette.callBgGradient
    : (['#060914', '#0F1B3D', '#090D1A'] as const);

  return (
    <View style={[StyleSheet.absoluteFill, styles.overlayRoot]}>
      <StatusBar style={isLightAudio ? 'dark' : 'light'} />
      <LinearGradient
        colors={bgGradientColors}
        style={[
          styles.container,
          {
            paddingTop: Math.max(24, insets.top + 16),
            paddingBottom: Math.max(24, insets.bottom + 16),
            paddingLeft: Math.max(24, insets.left + 16),
            paddingRight: Math.max(24, insets.right + 16),
          },
        ]}
      >
        <View style={styles.topInfo}>
          <View
            style={[
              styles.encBadge,
              isLightAudio && {
                backgroundColor: 'rgba(255, 255, 255, 0.88)',
                borderColor: 'rgba(43, 127, 255, 0.24)',
              },
            ]}
          >
            <ShieldCheck size={14} color={isLightAudio ? '#2563EB' : '#60A5FA'} />
            <Text style={[styles.encText, isLightAudio && { color: '#0F172A' }]}>
              End-to-End Encrypted {incomingCall.callType.toUpperCase()} Call
            </Text>
          </View>
        </View>

        <View style={styles.center}>
          <View style={{ alignItems: 'center', justifyContent: 'center' }}>
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                width: (layout.isLandscape || layout.isShortScreen ? 76 : 112) + 32,
                height: (layout.isLandscape || layout.isShortScreen ? 76 : 112) + 32,
                borderRadius: 999,
                borderWidth: 2,
                borderColor: isLightAudio ? 'rgba(43, 127, 255, 0.40)' : 'rgba(96, 165, 250, 0.55)',
                opacity: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0.1] }),
                transform: [
                  {
                    scale: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.18] }),
                  },
                ],
              }}
            />
            <AvatarBadge
              username={incomingCall.peer.username}
              displayName={incomingCall.peer.displayName}
              avatarUrl={incomingCall.peer.avatarUrl}
              size={layout.isLandscape || layout.isShortScreen ? 76 : 112}
            />
          </View>
          <Text style={[styles.callerName, isLightAudio && { color: '#0B1220' }]}>
            {getPrimaryDisplayName(incomingCall.peer)}
          </Text>
          {incomingCall.peer.displayName ? (
            <Text style={[styles.callStatus, isLightAudio && { color: '#475569' }]}>
              {getAtHandle(incomingCall.peer)}
            </Text>
          ) : null}
          <Text style={[styles.callStatus, isLightAudio && { color: '#475569' }]}>
            Incoming HEYVO {incomingCall.callType} call…
          </Text>
        </View>

        <View style={styles.actionsRow}>
          <View style={styles.actionCol}>
            <Pressable
              disabled={busyAction !== null}
              onPress={() => void handleDecline()}
              style={[styles.circleBtn, { backgroundColor: '#EF4444', opacity: busyAction === 'accept' ? 0.5 : 1 }]}
              accessibilityLabel="Decline Call"
            >
              {busyAction === 'decline' ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <PhoneOff size={28} color="#FFFFFF" />
              )}
            </Pressable>
            <Text style={[styles.actionLabel, isLightAudio && { color: '#0F172A' }]}>Decline</Text>
          </View>

          <View style={styles.actionCol}>
            <Pressable
              disabled={busyAction !== null}
              onPress={() => void handleAnswer()}
              style={[styles.circleBtn, { backgroundColor: '#22C55E', opacity: busyAction === 'decline' ? 0.5 : 1 }]}
              accessibilityLabel="Answer Call"
            >
              {busyAction === 'accept' ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : incomingCall.callType === 'video' ? (
                <Video size={28} color="#FFFFFF" />
              ) : (
                <Phone size={28} color="#FFFFFF" />
              )}
            </Pressable>
            <Text style={[styles.actionLabel, isLightAudio && { color: '#0F172A' }]}>Accept</Text>
          </View>
        </View>
      </LinearGradient>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayRoot: {
    zIndex: 9999,
    elevation: 9999,
  },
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
