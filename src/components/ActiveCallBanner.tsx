/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MessageSquare, Mic, MicOff, Phone, PhoneOff, Video } from 'lucide-react-native';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';
import { getPrimaryDisplayName } from '../utils/profile';
import { formatDurationClock } from '../utils/time';
import { AvatarBadge } from './GlassPrimitives';

export const ActiveCallBanner: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const palette = useThemeStore((s) => s.palette);
  const activeCall = useCallStore((s) => s.activeCall);
  const toggleMute = useCallStore((s) => s.toggleMute);
  const endActiveCall = useCallStore((s) => s.endActiveCall);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    if (!activeCall?.connectedAt) {
      setElapsedSec(0);
      return;
    }
    const base = new Date(activeCall.connectedAt).getTime();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - base) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCall?.connectedAt]);

  // Don't show banner when already on the call screen
  if (!activeCall || pathname.startsWith('/call/')) return null;

  const isReconnecting =
    activeCall.status === 'reconnecting' ||
    activeCall.peerReconnecting ||
    activeCall.recoveringConnection;

  const statusText = isReconnecting
    ? 'Reconnecting…'
    : activeCall.connectedAt
      ? formatDurationClock(elapsedSec)
      : activeCall.status === 'ringing'
        ? 'Ringing…'
        : 'Connecting…';

  const qualityDotColor = isReconnecting
    ? '#F59E0B'
    : activeCall.quality.quality === 'poor'
      ? '#EF4444'
      : activeCall.quality.quality === 'excellent'
        ? '#22C55E'
        : '#38BDF8';

  const showChatShortcut =
    Boolean(activeCall.conversationId) && pathname !== `/chat/${activeCall.conversationId}`;

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: palette.bgPrimary,
          paddingTop: Math.max(insets.top + 4, 8),
        },
      ]}
    >
      <Pressable
        onPress={() => router.push(`/call/${activeCall.callType}/${activeCall.callId}`)}
        style={({ pressed }) => [styles.hudPressable, pressed && { opacity: 0.9 }]}
        accessibilityLabel="Return to active call"
      >
        <LinearGradient
          colors={
            palette.mode === 'dark'
              ? ['rgba(15, 23, 42, 0.96)', 'rgba(30, 41, 59, 0.94)']
              : ['rgba(15, 23, 42, 0.94)', 'rgba(30, 58, 138, 0.92)']
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hudCard}
        >
          <View style={styles.avatarWrap}>
            <AvatarBadge
              username={activeCall.peer.username}
              displayName={activeCall.peer.displayName}
              avatarUrl={activeCall.peer.avatarUrl}
              size={34}
            />
            <View style={[styles.qualityDot, { backgroundColor: qualityDotColor }]} />
          </View>

          <View style={styles.infoCol}>
            <View style={styles.titleRow}>
              {activeCall.callType === 'video' ? (
                <Video size={13} color="#93C5FD" />
              ) : (
                <Phone size={13} color="#34D399" />
              )}
              <Text style={styles.peerName} numberOfLines={1}>
                {getPrimaryDisplayName(activeCall.peer)}
              </Text>
            </View>
            <Text style={styles.subStatus} numberOfLines={1}>
              {statusText}
              {activeCall.quality.rttMs !== null && activeCall.quality.rttMs !== undefined
                ? ` · ${activeCall.quality.rttMs} ms`
                : ''}
              {' · Tap to return'}
            </Text>
          </View>

          <View style={styles.actionsRow}>
            {showChatShortcut ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation?.();
                  router.push(`/chat/${activeCall.conversationId}`);
                }}
                hitSlop={6}
                style={styles.iconBtn}
                accessibilityLabel="Open call chat"
              >
                <MessageSquare size={15} color="#E2E8F0" />
              </Pressable>
            ) : null}

            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                void toggleMute();
              }}
              hitSlop={6}
              style={[styles.iconBtn, activeCall.muted && styles.iconBtnActive]}
              accessibilityLabel={activeCall.muted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {activeCall.muted ? (
                <MicOff size={15} color="#FFFFFF" />
              ) : (
                <Mic size={15} color="#E2E8F0" />
              )}
            </Pressable>

            <Pressable
              disabled={ending}
              onPress={async (e) => {
                e.stopPropagation?.();
                if (ending) return;
                setEnding(true);
                try {
                  await endActiveCall('completed');
                } finally {
                  setEnding(false);
                }
              }}
              hitSlop={6}
              style={[styles.endBtn, { opacity: ending ? 0.6 : 1 }]}
              accessibilityLabel="End active call"
            >
              <PhoneOff size={15} color="#FFFFFF" />
            </Pressable>
          </View>
        </LinearGradient>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 10,
    paddingBottom: 6,
  },
  hudPressable: {
    borderRadius: 18,
  },
  hudCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    shadowColor: '#020617',
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  avatarWrap: {
    position: 'relative',
  },
  qualityDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#0F172A',
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  peerName: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 13.5,
    fontWeight: '700',
  },
  subStatus: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  iconBtnActive: {
    backgroundColor: '#2563EB',
  },
  endBtn: {
    width: 34,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EF4444',
  },
});
