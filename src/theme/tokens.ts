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
  accentIndigo: string;
  focusRing: string;
  outBubbleGradient: readonly [string, string];
  callBgGradient: readonly [string, string, string];
  vaultBgGradient: readonly [string, string, string];
  bgGradient: readonly [string, string, string];
  statusBarStyle: 'dark' | 'light';
}

export const LIGHT_PALETTE: HeyvoPalette = {
  mode: 'light',
  bgPrimary: '#F8FAFC',
  bgSecondary: '#EFF3F9',
  bgElevated: '#FFFFFF',
  bgCard: 'rgba(255, 255, 255, 0.94)',
  glassSurface: 'rgba(255, 255, 255, 0.78)',
  glassCard: 'rgba(255, 255, 255, 0.92)',
  glassStrong: 'rgba(255, 255, 255, 0.97)',
  glassBubbleIn: 'rgba(255, 255, 255, 0.96)',
  glassBubbleInBorder: 'rgba(15, 23, 42, 0.08)',
  glassBorder: 'rgba(15, 23, 42, 0.08)',
  glassAccentBorder: 'rgba(59, 130, 246, 0.30)',
  primary: '#2B7FFF',
  primaryDark: '#1E40AF',
  primaryHover: '#4F46E5',
  primarySoft: 'rgba(43, 127, 255, 0.10)',
  primaryMuted: 'rgba(79, 70, 229, 0.16)',
  onPrimary: '#FFFFFF',
  textPrimary: '#0B1220',
  textSecondary: '#475569',
  textMuted: '#64748B',
  borderSubtle: 'rgba(15, 23, 42, 0.09)',
  success: '#059669',
  successSoft: 'rgba(5, 150, 105, 0.11)',
  error: '#DC2626',
  errorSoft: 'rgba(220, 38, 38, 0.10)',
  warning: '#D97706',
  warningSoft: 'rgba(217, 119, 6, 0.12)',
  doodleTint: 'rgba(15, 23, 42, 0.045)',
  accentIndigo: '#4F46E5',
  focusRing: 'rgba(43, 127, 255, 0.24)',
  outBubbleGradient: ['#2563EB', '#4F46E5'],
  callBgGradient: ['#F7FAFF', '#F2F7FE', '#EBF3FD'],
  vaultBgGradient: ['#050814', '#0C1636', '#0A1024'],
  bgGradient: ['#F8FAFC', '#F1F5FB', '#EAEFF8'],
  statusBarStyle: 'dark',
};

export const DARK_PALETTE: HeyvoPalette = {
  mode: 'dark',
  bgPrimary: '#070B14',
  bgSecondary: '#0C1324',
  bgElevated: '#10192D',
  bgCard: 'rgba(16, 25, 45, 0.90)',
  glassSurface: 'rgba(16, 25, 45, 0.76)',
  glassCard: 'rgba(16, 25, 45, 0.88)',
  glassStrong: 'rgba(10, 16, 30, 0.96)',
  glassBubbleIn: 'rgba(23, 34, 58, 0.94)',
  glassBubbleInBorder: 'rgba(148, 163, 184, 0.16)',
  glassBorder: 'rgba(148, 163, 184, 0.14)',
  glassAccentBorder: 'rgba(99, 102, 241, 0.36)',
  primary: '#3B82F6',
  primaryDark: '#2563EB',
  primaryHover: '#6366F1',
  primarySoft: 'rgba(59, 130, 246, 0.15)',
  primaryMuted: 'rgba(99, 102, 241, 0.24)',
  onPrimary: '#FFFFFF',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  borderSubtle: 'rgba(148, 163, 184, 0.14)',
  success: '#34D399',
  successSoft: 'rgba(52, 211, 153, 0.14)',
  error: '#F87171',
  errorSoft: 'rgba(248, 113, 113, 0.14)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.14)',
  doodleTint: 'rgba(248, 250, 252, 0.04)',
  accentIndigo: '#6366F1',
  focusRing: 'rgba(99, 102, 241, 0.32)',
  outBubbleGradient: ['#3B82F6', '#6366F1'],
  callBgGradient: ['#040711', '#0C1736', '#060914'],
  vaultBgGradient: ['#03050D', '#0A1330', '#060A18'],
  bgGradient: ['#070B14', '#0A1121', '#0D1529'],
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
