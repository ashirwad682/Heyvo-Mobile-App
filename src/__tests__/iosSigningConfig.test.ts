/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const mobileRoot = path.resolve(__dirname, '../..');

describe('iOS Signed Release Configuration & CI Pipeline', () => {
  it('provides a valid ExportOptions.plist configured for Apple Distribution signing', () => {
    const plistPath = path.join(mobileRoot, 'ios/ExportOptions.plist');
    expect(fs.existsSync(plistPath)).toBe(true);
    const xml = fs.readFileSync(plistPath, 'utf8');
    expect(xml).toContain('<key>signingStyle</key>');
    expect(xml).toContain('<string>manual</string>');
    expect(xml).toContain('<key>signingCertificate</key>');
    expect(xml).toContain('<string>Apple Distribution</string>');
    expect(xml).toContain('<key>method</key>');
  });

  it('provides ios-export-signed.sh with strict codesign verification and cleanup trap', () => {
    const scriptPath = path.join(mobileRoot, 'scripts/ios-export-signed.sh');
    expect(fs.existsSync(scriptPath)).toBe(true);
    const script = fs.readFileSync(scriptPath, 'utf8');
    expect(script).toContain('codesign --verify --deep --strict');
    expect(script).toContain('Signature=adhoc');
    expect(script).toContain('trap');
    expect(script).toContain('xcodebuild -exportArchive');
  });

  it('configures release-mobile.yml to build signed IPA with secrets and unsigned fallback otherwise', () => {
    const workflowPath = path.join(mobileRoot, '.github/workflows/release-mobile.yml');
    const workflow = fs.readFileSync(workflowPath, 'utf8');
    expect(workflow).toContain('APPLE_BUILD_CERTIFICATE_BASE64');
    expect(workflow).toContain('APPLE_PROVISIONING_PROFILE_BASE64');
    expect(workflow).toContain('./scripts/ios-export-signed.sh');
    expect(workflow).toContain('HEYVO-iOS-v${VER}.ipa');
    expect(workflow).toContain('HEYVO-iOS-v${VER}-unsigned.ipa');
  });
});
