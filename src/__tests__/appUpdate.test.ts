/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-application', () => ({
  nativeApplicationVersion: '1.0.0',
  nativeBuildVersion: '1',
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0' } },
}));
vi.mock('../crypto/keystore', () => ({
  getMeta: vi.fn(async () => null),
  setMeta: vi.fn(async () => undefined),
}));

import {
  compareSemver,
  isNewerVersion,
  isVersionBelowMinimum,
  parseReleaseDirectives,
  parseSemver,
} from '../services/semver';
import { isTrustedReleaseUrl } from '../services/appUpdateService';

describe('Semantic Versioning & App Update Detection', () => {
  it('parses valid semantic versions with or without v prefix', () => {
    expect(parseSemver('1.0.0')).toEqual({ major: 1, minor: 0, patch: 0, prerelease: null });
    expect(parseSemver('v2.4.11')).toEqual({ major: 2, minor: 4, patch: 11, prerelease: null });
    expect(parseSemver('1.2.0-rc.1')).toEqual({
      major: 1,
      minor: 2,
      patch: 0,
      prerelease: 'rc.1',
    });
    expect(parseSemver('invalid')).toBeNull();
  });

  it('compares semantic versions accurately across MAJOR.MINOR.PATCH', () => {
    expect(compareSemver('1.1.0', '1.0.0')).toBe(1);
    expect(compareSemver('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0-beta.1', '1.0.0')).toBe(-1);

    expect(isNewerVersion('1.1.0', '1.0.0')).toBe(true);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('0.9.9', '1.0.0')).toBe(false);
  });

  it('enforces minimum supported version policies', () => {
    expect(isVersionBelowMinimum('1.0.0', '1.1.0')).toBe(true);
    expect(isVersionBelowMinimum('1.1.0', '1.1.0')).toBe(false);
    expect(isVersionBelowMinimum('1.2.0', '1.1.0')).toBe(false);
    expect(isVersionBelowMinimum('1.0.0', null)).toBe(false);
  });

  it('parses release directives, mandatory flags, and categorized notes', () => {
    const body = `
<!-- HEYVO_MIN_VERSION: 1.1.0 -->
[MANDATORY] Critical security fix for encrypted media verification.
APK_SHA256: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef

### Changes
- feat: Add automatic GitHub Release update checker
- fix: Resolve WebRTC reconnection edge case on network switch
`;
    const parsed = parseReleaseDirectives(body);
    expect(parsed.minSupportedVersion).toBe('1.1.0');
    expect(parsed.isMandatory).toBe(true);
    expect(parsed.apkSha256).toBe(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    );
    expect(parsed.features).toContain('feat: Add automatic GitHub Release update checker');
    expect(parsed.fixes).toContain('fix: Resolve WebRTC reconnection edge case on network switch');
  });

  it('allows only trusted HTTPS release & store URLs', () => {
    expect(
      isTrustedReleaseUrl(
        'https://github.com/ashirwad682/Heyvo-Mobile-App/releases/download/v1.0.0/HEYVO-Android-v1.0.0.apk',
      ),
    ).toBe(true);
    expect(isTrustedReleaseUrl('https://apps.apple.com/app/heyvo/id123456')).toBe(true);
    expect(isTrustedReleaseUrl('https://testflight.apple.com/join/abcd1234')).toBe(true);
    expect(isTrustedReleaseUrl('http://github.com/ashirwad682/Heyvo-Mobile-App/releases')).toBe(
      false,
    );
    expect(isTrustedReleaseUrl('https://evil.example.com/payload.apk')).toBe(false);
  });
});
