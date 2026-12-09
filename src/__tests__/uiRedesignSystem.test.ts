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
    // Borderless transparent top header with elevated circular back button matching settings style
    const headerBlock = primitives.slice(
      primitives.indexOf('export const ScreenHeader'),
      primitives.indexOf('export const HeyvoLogoMark'),
    );
    expect(headerBlock).toContain('styles.screenHeaderBackBtn');
    expect(headerBlock).not.toContain('palette.glassStrong');
    expect(headerBlock).not.toContain('borderBottomColor');

    for (const relPath of [
      'src/components/AccountProfileView.tsx',
      'app/contacts.tsx',
      'app/help.tsx',
      'app/calls/[callLogId].tsx',
      'app/settings/[section].tsx',
    ]) {
      const src = fs.readFileSync(path.join(mobileRoot, relPath), 'utf8');
      expect(src).toContain('ScreenHeader');
    }
  });

  it('uses a floating frosted-glass bottom tab bar with Chats, Calls, Profile, and Settings tabs', () => {
    const layoutSrc = fs.readFileSync(path.join(mobileRoot, 'app/(tabs)/_layout.tsx'), 'utf8');
    const barSrc = fs.readFileSync(
      path.join(mobileRoot, 'src/components/FloatingGlassTabBar.tsx'),
      'utf8',
    );
    const profileTabSrc = fs.readFileSync(path.join(mobileRoot, 'app/(tabs)/profile.tsx'), 'utf8');

    expect(layoutSrc).toContain('FloatingGlassTabBar');
    expect(layoutSrc).toContain("name=\"chats\"");
    expect(layoutSrc).toContain("name=\"calls\"");
    expect(layoutSrc).toContain("name=\"profile\"");
    expect(layoutSrc).toContain("title: 'Profile'");
    expect(layoutSrc).toContain("name=\"settings\"");
    expect(layoutSrc).not.toContain("name=\"contacts\"");
    expect(layoutSrc).not.toContain('as unknown as FloatingGlassTabBarProps');
    expect(barSrc).toContain('BlurView');
    expect(barSrc).toContain('LinearGradient');
    expect(barSrc).toContain('navigateToTab');
    expect(barSrc).toContain('emitter ?? navigation');
    expect(profileTabSrc).toContain('AccountProfileView');

    const contactsSrc = fs.readFileSync(path.join(mobileRoot, 'app/contacts.tsx'), 'utf8');
    const firstReturnIdx = contactsSrc.indexOf('if (!isHydrated) return null;');
    const lastUseStateIdx = contactsSrc.lastIndexOf('useState(');
    expect(firstReturnIdx).toBeGreaterThan(-1);
    expect(lastUseStateIdx).toBeLessThan(firstReturnIdx);
  });

  it('implements the redesigned Video Call screen with floating PiP controls, 5-button charcoal dock, and Bluetooth audio routing', () => {
    const callSrc = fs.readFileSync(
      path.join(mobileRoot, 'app/call/[type]/[callId].tsx'),
      'utf8',
    );
    expect(callSrc).toContain('videoTopBar');
    expect(callSrc).toContain('videoLocalPip');
    expect(callSrc).toContain('pipOverlayActions');
    expect(callSrc).toContain('SwitchCamera');
    expect(callSrc).toContain('videoDock');
    expect(callSrc).toContain('Ellipsis');
    expect(callSrc).toContain('More call options');
    expect(callSrc).toContain('Audio Output');
    expect(callSrc).toContain('layout.isLandscape');
    expect(callSrc).toContain('viewSwapped');
    expect(callSrc).toContain('pipPanResponder');
    expect(callSrc).toContain('Swap main and small video views');
    expect(callSrc).toContain('isMainLocal');
    // Audio light surface stays intact for audio-only calls
    expect(callSrc).toContain('const isLightAudioSurface = palette.mode === \'light\' && !isVideoLayout');
  });

  it('renders minimized compact call banner in-flow above stack routes so chat headers stay visible', () => {
    const bannerSrc = fs.readFileSync(
      path.join(mobileRoot, 'src/components/ActiveCallBanner.tsx'),
      'utf8',
    );
    const rootLayoutSrc = fs.readFileSync(path.join(mobileRoot, 'app/_layout.tsx'), 'utf8');
    expect(bannerSrc).toContain('onCompactLayoutChange');
    expect(bannerSrc).not.toMatch(/wrapper:\s*\{[^}]*position:\s*'absolute'/);
    expect(bannerSrc).not.toContain('pipTopBar');
    expect(bannerSrc).not.toContain('pipBottomDock');
    expect(rootLayoutSrc).toContain('SafeAreaInsetsContext.Provider');
    expect(rootLayoutSrc).toContain('compactBannerReserved ? 4 : insets.top');
  });

  it('implements the redesigned Audio Call UI with light doodle gradient, 2x3 glass controls, video switch, and screen share', () => {
    const callSrc = fs.readFileSync(
      path.join(mobileRoot, 'app/call/[type]/[callId].tsx'),
      'utf8',
    );
    const bannerSrc = fs.readFileSync(
      path.join(mobileRoot, 'src/components/ActiveCallBanner.tsx'),
      'utf8',
    );
    expect(callSrc).toContain('ChatDoodleBackground');
    expect(callSrc).toContain('palette.callBgGradient');
    expect(callSrc).toContain('audioTopBar');
    expect(callSrc).toContain('audioGridCard');
    expect(callSrc).toContain('audioGridCardLight');
    expect(callSrc).toContain('audio-switch-video-btn');
    expect(callSrc).toContain('audio-share-screen-btn');
    expect(callSrc).toContain('audio-video-upgrade-prompt');
    expect(callSrc).toContain('requestVideoUpgrade');
    expect(callSrc).toContain('acceptVideoUpgrade');
    expect(callSrc).toContain('declineVideoUpgrade');
    expect(bannerSrc).toContain('upgradeConsentRow');
  });

  it('uses full-screen WhatsApp-style video call capture layout with scrims, stacked top-right controls, and contain default', () => {
    const callSrc = fs.readFileSync(
      path.join(mobileRoot, 'app/call/[type]/[callId].tsx'),
      'utf8',
    );
    const bannerSrc = fs.readFileSync(
      path.join(mobileRoot, 'src/components/ActiveCallBanner.tsx'),
      'utf8',
    );
    expect(callSrc).toContain('const [containVideoFit, setContainVideoFit] = useState(true)');
    expect(callSrc).toContain('videoTopScrim');
    expect(callSrc).toContain('videoBottomScrim');
    expect(callSrc).toContain('videoTopRightStack');
    expect(callSrc).toContain('StyleSheet.absoluteFill');
    expect(callSrc).toContain('mobile-video-main-stage');
    expect(bannerSrc).toContain('objectFit="contain"');
  });

  it('implements the redesigned premium Profile layout using HEYVO palette colors', () => {
    const profileSrc = fs.readFileSync(
      path.join(mobileRoot, 'src/components/AccountProfileView.tsx'),
      'utf8',
    );
    expect(profileSrc).toContain('heroCover');
    expect(profileSrc).toContain('palette.outBubbleGradient');
    expect(profileSrc).toContain('cameraFloatingBadge');
    expect(profileSrc).toContain('statsStrip');
    expect(profileSrc).toContain('handleCopyHandle');
    expect(profileSrc).toContain('IconInfoRow');
    expect(profileSrc).toContain('passwordDrawer');
    expect(profileSrc).toContain('SettingsAmbientBackground');
  });
});
