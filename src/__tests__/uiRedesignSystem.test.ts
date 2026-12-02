/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DARK_PALETTE, LIGHT_PALETTE } from '../theme/tokens';

const mobileRoot = path.resolve(__dirname, '../..');

describe('HEYVO UI Redesign System & App Lock Vault Checks', () => {
  it('exposes complete redesigned palette gradients and focus tokens in Light and Dark themes', () => {
    for (const palette of [LIGHT_PALETTE, DARK_PALETTE]) {
      expect(palette.vaultBgGradient).toHaveLength(3);
      expect(palette.bgGradient).toHaveLength(3);
      expect(palette.outBubbleGradient).toHaveLength(2);
      expect(palette.accentIndigo).toBeTruthy();
      expect(palette.focusRing).toBeTruthy();
    }
  });

  it('replaces the legacy App Lock screen and Setup keypad completely', () => {
    const appLock = fs.readFileSync(path.join(mobileRoot, 'src/components/AppLockOverlay.tsx'), 'utf8');
    expect(appLock).toContain('Encrypted Vault');
    expect(appLock).toContain('ScanFace');
    expect(appLock).toContain('Delete');
    expect(appLock).toContain('shakeAnim');
    expect(appLock).not.toContain('MANDATORY APP LOCK');
    expect(appLock).not.toContain('aspectRatio: 1.4');

    const setupModal = fs.readFileSync(
      path.join(mobileRoot, 'src/components/FirstTimeSecuritySetupModal.tsx'),
      'utf8',
    );
    expect(setupModal).toContain('Delete');
    expect(setupModal).not.toContain('aspectRatio: 1.4');
  });

  it('uses unified ScreenHeader and redesigned GlassPrimitives across sub-screens', () => {
    const primitives = fs.readFileSync(path.join(mobileRoot, 'src/components/GlassPrimitives.tsx'), 'utf8');
    expect(primitives).toContain('export const ScreenHeader');

    for (const relPath of ['app/account.tsx', 'app/help.tsx', 'app/calls/[callLogId].tsx', 'app/settings/[section].tsx']) {
      const src = fs.readFileSync(path.join(mobileRoot, relPath), 'utf8');
      expect(src).toContain('ScreenHeader');
    }
  });
});
