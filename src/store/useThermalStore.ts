/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { create } from 'zustand';
import { secureStore } from '../crypto/secureStorage';

export type DeviceThermalState = 'nominal' | 'fair' | 'serious' | 'critical';

const POWER_SAVER_STORAGE_KEY = 'heyvo_power_saver_mode_v1';

interface ThermalState {
  thermalState: DeviceThermalState;
  isPowerSaverEnabled: boolean;
  setThermalState: (state: DeviceThermalState) => void;
  setPowerSaverEnabled: (enabled: boolean) => Promise<void>;
  togglePowerSaver: () => Promise<void>;
  loadPersistedSettings: () => Promise<void>;
  shouldThrottleVisuals: () => boolean;
  shouldThrottleMedia: () => boolean;
}

export const useThermalStore = create<ThermalState>((set, get) => ({
  thermalState: 'nominal',
  isPowerSaverEnabled: false,

  setThermalState: (thermalState) => set({ thermalState }),

  setPowerSaverEnabled: async (enabled) => {
    set({ isPowerSaverEnabled: enabled });
    await secureStore.setItem(POWER_SAVER_STORAGE_KEY, enabled ? 'true' : 'false').catch(() => null);
  },

  togglePowerSaver: async () => {
    const next = !get().isPowerSaverEnabled;
    set({ isPowerSaverEnabled: next });
    await secureStore.setItem(POWER_SAVER_STORAGE_KEY, next ? 'true' : 'false').catch(() => null);
  },

  loadPersistedSettings: async () => {
    try {
      const saved = await secureStore.getItem(POWER_SAVER_STORAGE_KEY);
      if (saved === 'true') {
        set({ isPowerSaverEnabled: true });
      }
    } catch {
      // Non-fatal
    }
  },

  shouldThrottleVisuals: () => {
    const s = get();
    return s.isPowerSaverEnabled || s.thermalState === 'serious' || s.thermalState === 'critical';
  },

  shouldThrottleMedia: () => {
    const s = get();
    return s.isPowerSaverEnabled || s.thermalState === 'serious' || s.thermalState === 'critical';
  },
}));
