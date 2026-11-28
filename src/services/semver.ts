/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

export interface ParsedReleaseNotes {
  minSupportedVersion: string | null;
  isMandatory: boolean;
  apkSha256: string | null;
  testFlightUrl: string | null;
  appStoreUrl: string | null;
  features: string[];
  fixes: string[];
  summary: string;
}

/**
 * Parses a semantic version string such as "1.2.3", "v1.2.3", or "1.2.3-beta.1".
 */
export function parseSemver(raw: string | null | undefined): SemverParts | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease: match[4] ?? null,
  };
}

/**
 * Compares two semantic versions.
 * Returns 1 if a > b, -1 if a < b, 0 if equal (or unparseable).
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  // Stable release > prerelease of same MAJOR.MINOR.PATCH
  if (pa.prerelease === null && pb.prerelease !== null) return 1;
  if (pa.prerelease !== null && pb.prerelease === null) return -1;
  if (pa.prerelease && pb.prerelease && pa.prerelease !== pb.prerelease) {
    return pa.prerelease > pb.prerelease ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(latestVersion: string, currentVersion: string): boolean {
  return compareSemver(latestVersion, currentVersion) === 1;
}

export function isVersionBelowMinimum(
  currentVersion: string,
  minSupportedVersion: string | null | undefined,
): boolean {
  if (!minSupportedVersion) return false;
  return compareSemver(currentVersion, minSupportedVersion) === -1;
}

/**
 * Extracts structured metadata, compatibility directives, and human-readable
 * highlights from GitHub Release markdown notes.
 */
export function parseReleaseDirectives(body: string | null | undefined): ParsedReleaseNotes {
  const raw = (body ?? '').trim();
  const minMatch =
    /(?:HEYVO_MIN_VERSION|MIN_SUPPORTED_VERSION|min-version)\s*[:=]\s*v?(\d+\.\d+\.\d+)/i.exec(raw);
  const shaMatch = /(?:APK_SHA256|SHA256)\s*[:=]\s*([a-f0-9]{64})/i.exec(raw);
  const testFlightMatch = /(https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]+)/i.exec(raw);
  const appStoreMatch = /(https:\/\/apps\.apple\.com\/[^\s)]+)/i.exec(raw);

  const isMandatory =
    /\[MANDATORY\]|\[REQUIRED\]|HEYVO_MANDATORY\s*[:=]\s*true|critical security (?:fix|update|patch)/i.test(
      raw,
    );

  const features: string[] = [];
  const fixes: string[] = [];
  const summaryLines: string[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip HTML comments & machine metadata directives
    if (trimmed.startsWith('<!--') && trimmed.endsWith('-->')) continue;
    if (/^(?:HEYVO_MIN_VERSION|MIN_SUPPORTED_VERSION|APK_SHA256|HEYVO_MANDATORY)/i.test(trimmed)) {
      continue;
    }

    const cleanBullet = trimmed.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim();
    if (!cleanBullet || cleanBullet.startsWith('#')) continue;

    if (/^(?:fix|fixed|bugfix|security|patch|resolved)/i.test(cleanBullet)) {
      fixes.push(cleanBullet);
    } else if (/^(?:feat|feature|add|added|new|improve|improved|support)/i.test(cleanBullet)) {
      features.push(cleanBullet);
    } else if (trimmed.startsWith('-') || trimmed.startsWith('*') || trimmed.startsWith('•')) {
      features.push(cleanBullet);
    } else if (summaryLines.length < 3) {
      summaryLines.push(cleanBullet);
    }
  }

  return {
    minSupportedVersion: minMatch?.[1] ?? null,
    isMandatory,
    apkSha256: shaMatch?.[1]?.toLowerCase() ?? null,
    testFlightUrl: testFlightMatch?.[1] ?? null,
    appStoreUrl: appStoreMatch?.[1] ?? null,
    features: features.slice(0, 6),
    fixes: fixes.slice(0, 6),
    summary:
      summaryLines.join(' ') ||
      'Includes performance, security, and reliability improvements for HEYVO.',
  };
}
