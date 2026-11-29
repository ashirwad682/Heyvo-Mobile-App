/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { HeyvoLogoMark } from './GlassPrimitives';
import { useAppLockStore } from '../store/useAppLockStore';
import { useThemeStore } from '../store/useThemeStore';

/**
 * PrivacyCurtainOverlay
 * Renders instantly when app transitions to inactive or background,
 * preventing the OS app switcher from capturing snapshots of private messages.
 */
export function PrivacyCurtainOverlay() {
  const isPrivacyCurtainVisible = useAppLockStore((s) => s.isPrivacyCurtainVisible);
  const palette = useThemeStore((s) => s.palette);

  if (!isPrivacyCurtainVisible) return null;

  return (
    <View style={[styles.container, { backgroundColor: palette.bgPrimary }]} pointerEvents="box-none">
      <BlurView intensity={90} tint={palette.mode === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill}>
        <View style={styles.center}>
          <HeyvoLogoMark size={72} />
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
  },
});
