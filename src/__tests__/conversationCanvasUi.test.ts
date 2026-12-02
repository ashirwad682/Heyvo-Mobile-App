/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MOBILE_ROOT = path.resolve(__dirname, '../..');

describe('Mobile Conversation Page Animated Doodle Wallpaper & Translucent Controls', () => {
  it('renders full animated SVG doodle wallpaper inside ChatDoodleBackground with native-driver loop', () => {
    const glassSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/GlassPrimitives.tsx'),
      'utf8',
    );

    expect(glassSrc).toContain('ChatDoodleTileSvg');
    expect(glassSrc).toContain('ChatDoodleBackground');
    expect(glassSrc).toContain('Animated.loop');
    expect(glassSrc).toContain('useNativeDriver: true');
    // Verifies key motifs from chat-doodle-pattern.svg are present in ChatDoodleTileSvg
    expect(glassSrc).toContain('Voice waveform speech bubble');
    expect(glassSrc).toContain('PIN *** pill badge');
    expect(glassSrc).toContain('Lab Erlenmeyer flask');
    expect(glassSrc).toContain('Flip-flop sandals pair');
    expect(glassSrc).toContain('Storefront awning shop');
    expect(glassSrc).toContain('Four-point sparkles');
  });

  it('uses transparent floating controls and animated canvas exclusively in ChatThreadView conversation UI', () => {
    const threadSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/ChatThreadView.tsx'),
      'utf8',
    );

    expect(threadSrc).toContain('animated={!isPowerThrottled}');
    expect(threadSrc).toContain("backgroundColor: 'transparent'");
    expect(threadSrc).toContain('translucentCircleBtn');
    expect(threadSrc).toContain('<Plus size={20}');
    expect(threadSrc).toContain("placeholder={editTarget ? 'Update message…' : 'Message'}");
    expect(threadSrc).toContain("rgba(136, 179, 250, 0.52)");
    expect(threadSrc).toContain('Send or long press for voice note');
  });
});
