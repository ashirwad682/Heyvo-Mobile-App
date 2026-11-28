/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

export type ResolvedThemeMode = 'light' | 'dark';

export interface HeyvoPalette {
  mode: ResolvedThemeMode;
  bgPrimary: string;
  bgSecondary: string;
  bgElevated: string;
  bgCard: string;
  glassSurface: string;
  glassCard: string;
  glassStrong: string;
  glassBubbleIn: string;
  glassBubbleInBorder: string;
  glassBorder: string;
  glassAccentBorder: string;
  primary: string;
  primaryDark: string;
  primaryHover: string;
  primarySoft: string;
  primaryMuted: string;
  onPrimary: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  success: string;
  successSoft: string;
  error: string;
  errorSoft: string;
  warning: string;
  warningSoft: string;
  doodleTint: string;
  outBubbleGradient: readonly [string, string];
  callBgGradient: readonly [string, string, string];
  statusBarStyle: 'dark' | 'light';
}

export const LIGHT_PALETTE: HeyvoPalette = {
  mode: 'light',
  bgPrimary: '#F8FAFC',
  bgSecondary: '#F1F5F9',
  bgElevated: '#FFFFFF',
  bgCard: 'rgba(255, 255, 255, 0.90)',
  glassSurface: 'rgba(255, 255, 255, 0.72)',
  glassCard: 'rgba(255, 255, 255, 0.86)',
  glassStrong: 'rgba(255, 255, 255, 0.95)',
  glassBubbleIn: 'rgba(255, 255, 255, 0.94)',
  glassBubbleInBorder: 'rgba(148, 163, 184, 0.25)',
  glassBorder: 'rgba(255, 255, 255, 0.85)',
  glassAccentBorder: 'rgba(43, 127, 255, 0.34)',
  primary: '#2B7FFF',
  primaryDark: '#1A6AE5',
  primaryHover: '#448EFF',
  primarySoft: 'rgba(43, 127, 255, 0.11)',
  primaryMuted: 'rgba(43, 127, 255, 0.18)',
  onPrimary: '#FFFFFF',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  borderSubtle: '#E2E8F0',
  success: '#2E7D4F',
  successSoft: 'rgba(46, 125, 79, 0.12)',
  error: '#C93B3B',
  errorSoft: 'rgba(201, 59, 59, 0.12)',
  warning: '#D97706',
  warningSoft: 'rgba(217, 119, 6, 0.13)',
  doodleTint: 'rgba(15, 23, 42, 0.055)',
  outBubbleGradient: ['#2B7FFF', '#1A6AE5'],
  callBgGradient: ['#0F172A', '#13274A', '#0A0F1D'],
  statusBarStyle: 'dark',
};

export const DARK_PALETTE: HeyvoPalette = {
  mode: 'dark',
  bgPrimary: '#070B14',
  bgSecondary: '#0B1222',
  bgElevated: '#111827',
  bgCard: 'rgba(15, 23, 42, 0.88)',
  glassSurface: 'rgba(15, 23, 42, 0.72)',
  glassCard: 'rgba(15, 23, 42, 0.86)',
  glassStrong: 'rgba(11, 18, 34, 0.95)',
  glassBubbleIn: 'rgba(30, 41, 59, 0.92)',
  glassBubbleInBorder: 'rgba(148, 163, 184, 0.22)',
  glassBorder: 'rgba(148, 163, 184, 0.18)',
  glassAccentBorder: 'rgba(59, 130, 246, 0.42)',
  primary: '#3B82F6',
  primaryDark: '#2563EB',
  primaryHover: '#60A5FA',
  primarySoft: 'rgba(59, 130, 246, 0.16)',
  primaryMuted: 'rgba(59, 130, 246, 0.26)',
  onPrimary: '#FFFFFF',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  borderSubtle: '#1E293B',
  success: '#5CD68D',
  successSoft: 'rgba(92, 214, 141, 0.14)',
  error: '#F87171',
  errorSoft: 'rgba(248, 113, 113, 0.14)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.14)',
  doodleTint: 'rgba(248, 250, 252, 0.045)',
  outBubbleGradient: ['#2563EB', '#1D4ED8'],
  callBgGradient: ['#04070E', '#0B1A33', '#070B14'],
  statusBarStyle: 'light',
};

export function getPalette(mode: ResolvedThemeMode): HeyvoPalette {
  return mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 999,
} as const;
