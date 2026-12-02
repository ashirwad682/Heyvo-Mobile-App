/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CheckCircle2, Globe, Server, X } from 'lucide-react-native';
import {
  GlassCard,
  GlassInput,
  PrimaryButton,
  SecondaryButton,
} from './GlassPrimitives';
import {
  getApiOrigin,
  setRuntimeServerUrlOverride,
  validateServerUrl,
} from '../services/config';
import { useThemeStore } from '../store/useThemeStore';
import { RADII, SPACING } from '../theme/tokens';

interface ServerConfigModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved?: (newUrl: string) => void;
}

const OFFICIAL_CLOUD_URL = 'https://heyvo.onrender.com';

export const ServerConfigModal: React.FC<ServerConfigModalProps> = ({
  visible,
  onClose,
  onSaved,
}) => {
  const palette = useThemeStore((s) => s.palette);
  const [urlInput, setUrlInput] = useState(getApiOrigin());
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setUrlInput(getApiOrigin());
      setTestResult(null);
      setError(null);
    }
  }, [visible]);

  const handleTest = async (testTarget: string) => {
    setTesting(true);
    setTestResult(null);
    setError(null);
    const start = Date.now();
    try {
      const validated = validateServerUrl(testTarget);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(`${validated}/api/health`, {
        method: 'GET',
        signal: controller.signal,
      }).catch(async () => {
        // Fallback to /health root
        return await fetch(`${validated}/health`, {
          method: 'GET',
          signal: controller.signal,
        });
      });
      clearTimeout(timer);
      const latency = Date.now() - start;
      if (res && res.status < 500) {
        setTestResult({
          ok: true,
          message: `Server reachable! Response in ${latency}ms (HTTP ${res.status})`,
        });
      } else {
        setTestResult({
          ok: false,
          message: `Server returned HTTP ${res?.status ?? 'error'}`,
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof Error
            ? `Connection failed: ${err.message}`
            : 'Connection timed out or failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    setSaving(true);
    try {
      const trimmed = urlInput.trim();
      if (!trimmed || trimmed === OFFICIAL_CLOUD_URL) {
        await setRuntimeServerUrlOverride(null);
        onSaved?.(OFFICIAL_CLOUD_URL);
      } else {
        const validated = validateServerUrl(trimmed);
        await setRuntimeServerUrlOverride(validated);
        onSaved?.(validated);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid server URL format.');
    } finally {
      setSaving(false);
    }
  };

  const handleUseOfficial = () => {
    setUrlInput(OFFICIAL_CLOUD_URL);
    setTestResult(null);
    setError(null);
    void handleTest(OFFICIAL_CLOUD_URL);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.backdrop}>
        <GlassCard style={[styles.card, { backgroundColor: palette.bgElevated }]} accentBorder>
          <View style={styles.headerRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Server size={20} color={palette.primary} />
              <Text style={[styles.title, { color: palette.textPrimary }]}>
                HEYVO Server Settings
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <X size={20} color={palette.textSecondary} />
            </Pressable>
          </View>

          <Text style={[styles.desc, { color: palette.textSecondary }]}>
            Current active server:
          </Text>
          <Text style={[styles.currentUrl, { color: palette.primary }]}>
            {getApiOrigin()}
          </Text>

          <GlassInput
            label="Server URL (HTTPS or local LAN IP)"
            value={urlInput}
            onChangeText={(t) => {
              setUrlInput(t);
              setTestResult(null);
              setError(null);
            }}
            placeholder="https://heyvo.onrender.com"
            autoCapitalize="none"
            autoCorrect={false}
          />

          {testResult ? (
            <View
              style={[
                styles.testBanner,
                {
                  backgroundColor: testResult.ok ? palette.primarySoft : palette.errorSoft,
                },
              ]}
            >
              {testResult.ok ? (
                <CheckCircle2 size={16} color={palette.primary} />
              ) : (
                <Globe size={16} color={palette.error} />
              )}
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: '600',
                  color: testResult.ok ? palette.primary : palette.error,
                  flex: 1,
                }}
              >
                {testResult.message}
              </Text>
            </View>
          ) : null}

          {error ? (
            <Text style={{ color: palette.error, fontSize: 12.5, fontWeight: '600' }}>
              {error}
            </Text>
          ) : null}

          <View style={styles.btnRow}>
            <SecondaryButton
              title={testing ? 'Testing…' : 'Test Connection'}
              onPress={() => void handleTest(urlInput)}
              disabled={testing || saving}
              style={{ flex: 1 }}
            />
            <SecondaryButton
              title="Official Cloud"
              onPress={handleUseOfficial}
              disabled={testing || saving}
              style={{ flex: 1 }}
            />
          </View>

          <PrimaryButton
            title="Save & Connect"
            onPress={handleSave}
            loading={saving}
            disabled={saving || testing}
          />
        </GlassCard>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  desc: {
    fontSize: 12,
  },
  currentUrl: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: -8,
  },
  testBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADII.md,
  },
  btnRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
});
