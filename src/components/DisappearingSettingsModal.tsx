/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Timer, X } from 'lucide-react-native';
import {
  MAX_CUSTOM_DISAPPEARING_HOURS,
  MIN_CUSTOM_DISAPPEARING_HOURS,
  type DisappearingPresetMode,
  type DisappearingSettings,
} from '@aevra/shared';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import { RADII, SPACING } from '../theme/tokens';
import { GlassCard, PrimaryButton, SecondaryButton } from './GlassPrimitives';

const PRESETS: Array<{ mode: DisappearingPresetMode; title: string; desc: string }> = [
  { mode: 'off', title: 'Off', desc: 'Messages stay until deleted manually.' },
  {
    mode: 'after_viewing',
    title: 'After Viewing (30s)',
    desc: 'Disappears 30 seconds after the recipient views it.',
  },
  { mode: '1h', title: '1 Hour', desc: 'Expires 1 hour after sending.' },
  { mode: '2h', title: '2 Hours', desc: 'Expires 2 hours after sending.' },
  { mode: '24h', title: '24 Hours', desc: 'Expires 24 hours after sending.' },
  { mode: 'custom_hours', title: 'Custom Timer', desc: 'Set any duration between 1 and 720 hours.' },
];

export const DisappearingSettingsModal: React.FC<{
  visible: boolean;
  currentSettings: DisappearingSettings | null;
  onSave: (mode: DisappearingPresetMode, customHours?: number) => Promise<void>;
  onClose: () => void;
}> = ({ visible, currentSettings, onSave, onClose }) => {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const [selectedMode, setSelectedMode] = useState<DisappearingPresetMode>('off');
  const [customHours, setCustomHours] = useState('12');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible && currentSettings) {
      setSelectedMode(currentSettings.mode);
      if (currentSettings.durationHours) {
        setCustomHours(String(currentSettings.durationHours));
      }
      setError(null);
    }
  }, [visible, currentSettings]);

  const handleSave = async () => {
    setError(null);
    let parsedCustom: number | undefined;
    if (selectedMode === 'custom_hours') {
      const n = Number.parseInt(customHours, 10);
      if (
        !Number.isFinite(n) ||
        n < MIN_CUSTOM_DISAPPEARING_HOURS ||
        n > MAX_CUSTOM_DISAPPEARING_HOURS
      ) {
        setError(
          `Custom hours must be between ${MIN_CUSTOM_DISAPPEARING_HOURS} and ${MAX_CUSTOM_DISAPPEARING_HOURS}.`,
        );
        return;
      }
      parsedCustom = n;
    }

    setSaving(true);
    try {
      await onSave(selectedMode, parsedCustom);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save disappearing timer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.backdrop}
      >
        <GlassCard
          style={[
            styles.sheet,
            {
              backgroundColor: palette.bgElevated,
              paddingBottom: Math.max(SPACING.xl, insets.bottom + 12),
              maxWidth: layout.isTablet ? 540 : undefined,
              width: '100%',
              alignSelf: 'center',
            },
          ]}
          accentBorder
        >
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Timer size={20} color={palette.primary} />
              <Text style={[styles.title, { color: palette.textPrimary }]}>Disappearing Messages</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <X size={22} color={palette.textSecondary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              Changes notify both participants and apply strictly to messages sent from now onward.
            </Text>

            {PRESETS.map((preset) => {
              const active = selectedMode === preset.mode;
              return (
                <Pressable
                  key={preset.mode}
                  onPress={() => setSelectedMode(preset.mode)}
                  style={[
                    styles.optionCard,
                    {
                      backgroundColor: active ? palette.primarySoft : palette.bgSecondary,
                      borderColor: active ? palette.primary : palette.borderSubtle,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optionTitle, { color: palette.textPrimary }]}>
                      {preset.title}
                    </Text>
                    <Text style={[styles.optionDesc, { color: palette.textSecondary }]}>
                      {preset.desc}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.radioOuter,
                      { borderColor: active ? palette.primary : palette.textMuted },
                    ]}
                  >
                    {active ? (
                      <View style={[styles.radioInner, { backgroundColor: palette.primary }]} />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}

            {selectedMode === 'custom_hours' ? (
              <View style={styles.customRow}>
                <Text style={[styles.customLabel, { color: palette.textPrimary }]}>Hours (1–720):</Text>
                <TextInput
                  value={customHours}
                  onChangeText={(t) => setCustomHours(t.replace(/\D/g, '').slice(0, 3))}
                  keyboardType="number-pad"
                  style={[
                    styles.customInput,
                    {
                      color: palette.textPrimary,
                      backgroundColor: palette.bgSecondary,
                      borderColor: palette.glassAccentBorder,
                    },
                  ]}
                />
              </View>
            ) : null}

            {error ? <Text style={{ color: palette.error, fontSize: 13 }}>{error}</Text> : null}

            <View style={{ gap: 10, marginTop: 8 }}>
              <PrimaryButton title="Apply Disappearing Timer" onPress={handleSave} loading={saving} />
              <SecondaryButton title="Cancel" onPress={onClose} />
            </View>
          </ScrollView>
        </GlassCard>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.62)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderTopLeftRadius: RADII.xxl,
    borderTopRightRadius: RADII.xxl,
    maxHeight: '88%',
    paddingBottom: SPACING.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.lg,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 17, fontWeight: '700' },
  content: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xl, gap: 10 },
  subtitle: { fontSize: 13, lineHeight: 18, marginBottom: 4 },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: SPACING.md,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
  },
  optionTitle: { fontSize: 15, fontWeight: '700' },
  optionDesc: { fontSize: 12, marginTop: 2 },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: { width: 11, height: 11, borderRadius: 6 },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  customLabel: { fontSize: 14, fontWeight: '600' },
  customInput: {
    width: 96,
    height: 44,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
  },
});
