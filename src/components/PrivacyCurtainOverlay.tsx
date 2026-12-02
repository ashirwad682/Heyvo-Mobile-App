/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { ShieldCheck } from 'lucide-react-native';
import { HeyvoLogoMark } from './GlassPrimitives';
import { useAppLockStore } from '../store/useAppLockStore';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';

/**
 * PrivacyCurtainOverlay
 * Renders instantly when app transitions to inactive or background,
 * preventing the OS app switcher from capturing snapshots of private messages.
 */
export function PrivacyCurtainOverlay() {
  const isPrivacyCurtainVisible = useAppLockStore((s) => s.isPrivacyCurtainVisible);
  const inSystemPip = useCallStore((s) => s.inSystemPip);
  const palette = useThemeStore((s) => s.palette);

  if (!isPrivacyCurtainVisible || inSystemPip) return null;

  return (
    <View style={styles.container} pointerEvents="box-none">
      <LinearGradient
        colors={palette.mode === 'dark' ? palette.vaultBgGradient : palette.bgGradient}
        style={StyleSheet.absoluteFill}
      />
      <BlurView
        intensity={90}
        tint={palette.mode === 'dark' ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
      >
        <View style={styles.center}>
          <HeyvoLogoMark size={74} />
          <View style={styles.captionRow}>
            <ShieldCheck size={14} color={palette.primary} />
            <Text style={[styles.captionText, { color: palette.textSecondary }]}>
              End-to-End Encrypted Privacy Shield
            </Text>
          </View>
        </View>
      </BlurView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    zIndex: 99998,
    elevation: 99998,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  captionText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
