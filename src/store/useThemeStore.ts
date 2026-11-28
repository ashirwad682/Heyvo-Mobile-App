/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type { ThemePreference } from '@aevra/shared';
import { Appearance } from 'react-native';
import { create } from 'zustand';
import { getMeta, setMeta } from '../crypto/keystore';
import { api } from '../services/api';
import { getPalette, type HeyvoPalette, type ResolvedThemeMode } from '../theme/tokens';

const THEME_META_KEY = 'heyvo_theme_preference_v1';

function resolveMode(pref: ThemePreference, systemScheme: ResolvedThemeMode): ResolvedThemeMode {
  if (pref === 'system') return systemScheme;
  return pref;
}

function getCurrentSystemScheme(): ResolvedThemeMode {
  return Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
}

interface ThemeState {
  preference: ThemePreference;
  systemScheme: ResolvedThemeMode;
  resolvedMode: ResolvedThemeMode;
  palette: HeyvoPalette;
  hydrated: boolean;
  hydrateTheme: () => Promise<void>;
  setSystemScheme: (scheme: ResolvedThemeMode) => void;
  setPreference: (pref: ThemePreference, syncToServer?: boolean) => Promise<void>;
  applyServerPreference: (pref: ThemePreference) => void;
}

const initialSystem = getCurrentSystemScheme();

export const useThemeStore = create<ThemeState>((set, get) => ({
  preference: 'system',
  systemScheme: initialSystem,
  resolvedMode: initialSystem,
  palette: getPalette(initialSystem),
  hydrated: false,

  hydrateTheme: async () => {
    try {
      const saved = (await getMeta(THEME_META_KEY)) as ThemePreference | null;
      const pref: ThemePreference =
        saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
      const sys = getCurrentSystemScheme();
      const resolved = resolveMode(pref, sys);
      set({
        preference: pref,
        systemScheme: sys,
        resolvedMode: resolved,
        palette: getPalette(resolved),
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  setSystemScheme: (scheme) => {
    const pref = get().preference;
    const resolved = resolveMode(pref, scheme);
    set({
      systemScheme: scheme,
      resolvedMode: resolved,
      palette: getPalette(resolved),
    });
  },

  setPreference: async (pref, syncToServer = true) => {
    const resolved = resolveMode(pref, get().systemScheme);
    set({
      preference: pref,
      resolvedMode: resolved,
      palette: getPalette(resolved),
    });
    await setMeta(THEME_META_KEY, pref).catch(() => undefined);
    if (syncToServer) {
      await api.patch('/users/me/appearance', { themePreference: pref }).catch(() => undefined);
    }
  },

  applyServerPreference: (pref) => {
    if (pref !== 'light' && pref !== 'dark' && pref !== 'system') return;
    const resolved = resolveMode(pref, get().systemScheme);
    set({
      preference: pref,
      resolvedMode: resolved,
      palette: getPalette(resolved),
    });
    void setMeta(THEME_META_KEY, pref).catch(() => undefined);
  },
}));
