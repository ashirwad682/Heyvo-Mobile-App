/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
import { MicOff, Phone, PhoneOff } from 'lucide-react-native';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';
import { getPrimaryDisplayName } from '../utils/profile';
import { formatDurationClock } from '../utils/time';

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

  const statusText = activeCall.connectedAt
    ? formatDurationClock(elapsedSec)
    : activeCall.status === 'ringing'
      ? 'Ringing…'
      : 'Connecting…';

  return (
    <Pressable
      onPress={() => router.push(`/call/${activeCall.callType}/${activeCall.callId}`)}
      style={[
        styles.banner,
        {
          backgroundColor: '#22C55E',
          paddingTop: Math.max(4, insets.top > 0 ? 2 : 4),
        },
      ]}
    >
      <View style={styles.row}>
        <Phone size={14} color="#FFFFFF" />
        <Text style={styles.text} numberOfLines={1}>
          {getPrimaryDisplayName(activeCall.peer)} · {statusText}
        </Text>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            void toggleMute();
          }}
          hitSlop={8}
          style={styles.action}
        >
          {activeCall.muted ? (
            <MicOff size={16} color="#FFFFFF" />
          ) : (
            <Text style={styles.actionText}>Mute</Text>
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
          hitSlop={8}
          style={[styles.action, { backgroundColor: '#EF4444', opacity: ending ? 0.6 : 1 }]}
        >
          <PhoneOff size={14} color="#FFFFFF" />
        </Pressable>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  banner: {
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  text: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  action: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
