/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { getMeta, setMeta } from '../crypto/keystore';
import { getApiBaseUrl } from './config';
import {
  isNewerVersion,
  isVersionBelowMinimum,
  parseReleaseDirectives,
  parseSemver,
} from './semver';

export const GITHUB_REPO_OWNER = 'ashirwad682';
export const GITHUB_REPO_NAME = 'Heyvo-Mobile-App';
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;
export const ANDROID_PACKAGE_ID = 'com.heyvo.app';
export const IOS_BUNDLE_ID = 'com.heyvo.app';

// Battery-efficient update check intervals
export const AUTO_CHECK_THROTTLE_MS = 30 * 60 * 1000; // 30 minutes minimum between auto checks
export const PERIODIC_ACTIVE_CHECK_MS = 6 * 60 * 60 * 1000; // 6 hours while app stays active

const META_LAST_CHECK_AT = 'heyvo_update_last_checked_at_v1';
const META_CACHED_RELEASE = 'heyvo_update_cached_release_v1';
const META_DISMISSED_VERSION = 'heyvo_update_dismissed_version_v1';

export interface InstalledVersionInfo {
  version: string;
  buildNumber: string;
}

export interface ReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  sizeBytes: number;
  contentType: string;
}

export interface AvailableAppUpdate {
  latestVersion: string;
  installedVersion: string;
  installedBuild: string;
  releaseName: string;
  releaseDate: string;
  releaseUrl: string;
  isMandatory: boolean;
  minSupportedVersion: string | null;
  features: string[];
  fixes: string[];
  summary: string;
  apkAsset: ReleaseAssetInfo | null;
  apkSha256: string | null;
  ipaAsset: ReleaseAssetInfo | null;
  appStoreUrl: string | null;
  testFlightUrl: string | null;
  source: 'backend' | 'github' | 'appstore';
  checkedAt: number;
}

interface GitHubAssetDto {
  name?: string;
  browser_download_url?: string;
  size?: number;
  content_type?: string;
}

interface GitHubReleaseDto {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: GitHubAssetDto[];
}

interface BackendUpdateDto {
  latestVersion: string;
  minSupportedVersion?: string | null;
  isMandatory?: boolean;
  releaseName?: string;
  releaseDate?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  apkUrl?: string | null;
  apkSizeBytes?: number;
  apkSha256?: string | null;
  ipaUrl?: string | null;
  appStoreUrl?: string | null;
  testFlightUrl?: string | null;
}

/**
 * Validates that external release & binary URLs come strictly from trusted HTTPS origins.
 */
export function isTrustedReleaseUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'api.github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host === 'apps.apple.com' ||
      host === 'testflight.apple.com' ||
      host === 'play.google.com'
    );
  } catch {
    return false;
  }
}

/**
 * Reads the installed version dynamically from native app metadata (never hardcoded).
 */
export function getInstalledAppVersion(): InstalledVersionInfo {
  const nativeVersion = Application.nativeApplicationVersion?.trim();
  const configVersion = Constants.expoConfig?.version?.trim();
  const version =
    (nativeVersion && parseSemver(nativeVersion) ? nativeVersion : null) ??
    (configVersion && parseSemver(configVersion) ? configVersion : null) ??
    '2.0.0';
  const buildNumber =
    Application.nativeBuildVersion?.trim() ||
    (Platform.OS === 'ios'
      ? Constants.expoConfig?.ios?.buildNumber
      : Constants.expoConfig?.android?.versionCode
        ? String(Constants.expoConfig.android.versionCode)
        : '8') ||
    '8';
  return { version, buildNumber };
}

function buildUpdateFromGitHub(dto: GitHubReleaseDto, installed: InstalledVersionInfo): AvailableAppUpdate | null {
  if (dto.draft || dto.prerelease) return null;
  const rawTag = (dto.tag_name ?? '').trim();
  const parsed = parseSemver(rawTag);
  if (!parsed) return null;

  const latestVersion = `${parsed.major}.${parsed.minor}.${parsed.patch}${parsed.prerelease ? `-${parsed.prerelease}` : ''}`;
  const directives = parseReleaseDirectives(dto.body);
  const mandatoryByMin = isVersionBelowMinimum(installed.version, directives.minSupportedVersion);

  const assets = Array.isArray(dto.assets) ? dto.assets : [];
  const apkRaw = assets.find(
    (a) =>
      typeof a.name === 'string' &&
      a.name.toLowerCase().endsWith('.apk') &&
      isTrustedReleaseUrl(a.browser_download_url),
  );
  const ipaRaw = assets.find(
    (a) =>
      typeof a.name === 'string' &&
      a.name.toLowerCase().endsWith('.ipa') &&
      isTrustedReleaseUrl(a.browser_download_url),
  );

  const releaseUrl = isTrustedReleaseUrl(dto.html_url)
    ? (dto.html_url as string)
    : `${GITHUB_RELEASES_PAGE_URL}/tag/v${latestVersion}`;

  return {
    latestVersion,
    installedVersion: installed.version,
    installedBuild: installed.buildNumber,
    releaseName: dto.name?.trim() || `HEYVO v${latestVersion}`,
    releaseDate: dto.published_at || new Date().toISOString(),
    releaseUrl,
    isMandatory: directives.isMandatory || mandatoryByMin,
    minSupportedVersion: directives.minSupportedVersion,
    features: directives.features,
    fixes: directives.fixes,
    summary: directives.summary,
    apkAsset: apkRaw?.browser_download_url
      ? {
          name: apkRaw.name ?? `HEYVO-Android-v${latestVersion}.apk`,
          downloadUrl: apkRaw.browser_download_url,
          sizeBytes: apkRaw.size ?? 0,
          contentType: apkRaw.content_type ?? 'application/vnd.android.package-archive',
        }
      : null,
    apkSha256: directives.apkSha256,
    ipaAsset: ipaRaw?.browser_download_url
      ? {
          name: ipaRaw.name ?? `HEYVO-iOS-v${latestVersion}.ipa`,
          downloadUrl: ipaRaw.browser_download_url,
          sizeBytes: ipaRaw.size ?? 0,
          contentType: ipaRaw.content_type ?? 'application/octet-stream',
        }
      : null,
    appStoreUrl: directives.appStoreUrl,
    testFlightUrl: directives.testFlightUrl,
    source: 'github',
    checkedAt: Date.now(),
  };
}

async function fetchFromBackend(installed: InstalledVersionInfo): Promise<AvailableAppUpdate | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${getApiBaseUrl()}/public/mobile-update`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const dto = (await res.json()) as BackendUpdateDto;
    if (!dto?.latestVersion || !parseSemver(dto.latestVersion)) return null;

    const directives = parseReleaseDirectives(dto.releaseNotes);
    const minVer = dto.minSupportedVersion ?? directives.minSupportedVersion;
    const mandatory =
      Boolean(dto.isMandatory) ||
      directives.isMandatory ||
      isVersionBelowMinimum(installed.version, minVer);

    return {
      latestVersion: dto.latestVersion.replace(/^v/i, ''),
      installedVersion: installed.version,
      installedBuild: installed.buildNumber,
      releaseName: dto.releaseName || `HEYVO v${dto.latestVersion}`,
      releaseDate: dto.releaseDate || new Date().toISOString(),
      releaseUrl: isTrustedReleaseUrl(dto.releaseUrl)
        ? (dto.releaseUrl as string)
        : GITHUB_RELEASES_PAGE_URL,
      isMandatory: mandatory,
      minSupportedVersion: minVer,
      features: directives.features,
      fixes: directives.fixes,
      summary: directives.summary,
      apkAsset: isTrustedReleaseUrl(dto.apkUrl)
        ? {
            name: `HEYVO-Android-v${dto.latestVersion.replace(/^v/i, '')}.apk`,
            downloadUrl: dto.apkUrl as string,
            sizeBytes: dto.apkSizeBytes ?? 0,
            contentType: 'application/vnd.android.package-archive',
          }
        : null,
      apkSha256: dto.apkSha256 ?? directives.apkSha256,
      ipaAsset: isTrustedReleaseUrl(dto.ipaUrl)
        ? {
            name: `HEYVO-iOS-v${dto.latestVersion.replace(/^v/i, '')}.ipa`,
            downloadUrl: dto.ipaUrl as string,
            sizeBytes: 0,
            contentType: 'application/octet-stream',
          }
        : null,
      appStoreUrl: isTrustedReleaseUrl(dto.appStoreUrl) ? (dto.appStoreUrl ?? null) : directives.appStoreUrl,
      testFlightUrl: isTrustedReleaseUrl(dto.testFlightUrl)
        ? (dto.testFlightUrl ?? null)
        : directives.testFlightUrl,
      source: 'backend',
      checkedAt: Date.now(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromGitHub(installed: InstalledVersionInfo): Promise<AvailableAppUpdate | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GITHUB_RELEASES_API_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const dto = (await res.json()) as GitHubReleaseDto;
    return buildUpdateFromGitHub(dto, installed);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchIosAppStoreTrackUrl(): Promise<{ version?: string; trackViewUrl?: string } | null> {
  if (Platform.OS !== 'ios') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(
      `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(IOS_BUNDLE_ID)}`,
      { signal: controller.signal },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      resultCount?: number;
      results?: Array<{ version?: string; trackViewUrl?: string }>;
    };
    const item = json.results?.[0];
    if (!item?.version || !isTrustedReleaseUrl(item.trackViewUrl)) return null;
    return item;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface UpdateCheckResult {
  updateAvailable: boolean;
  update: AvailableAppUpdate | null;
  installed: InstalledVersionInfo;
  fromCache: boolean;
  dismissed: boolean;
}

export async function getDismissedOptionalVersion(): Promise<string | null> {
  return getMeta(META_DISMISSED_VERSION);
}

export async function dismissOptionalUpdateVersion(version: string): Promise<void> {
  await setMeta(META_DISMISSED_VERSION, version);
}

export async function getLastUpdateCheckTimestamp(): Promise<number> {
  const raw = await getMeta(META_LAST_CHECK_AT);
  const num = raw ? Number(raw) : 0;
  return Number.isFinite(num) ? num : 0;
}

export async function checkForAppUpdate(options?: {
  force?: boolean;
}): Promise<UpdateCheckResult> {
  const installed = getInstalledAppVersion();
  const force = Boolean(options?.force);
  const now = Date.now();

  const [lastCheck, cachedRaw, dismissedVersion] = await Promise.all([
    getLastUpdateCheckTimestamp(),
    getMeta(META_CACHED_RELEASE),
    getDismissedOptionalVersion(),
  ]);

  let cached: AvailableAppUpdate | null = null;
  if (cachedRaw) {
    try {
      cached = JSON.parse(cachedRaw) as AvailableAppUpdate;
    } catch {
      cached = null;
    }
  }

  // Throttle automatic background/foreground checks cleanly even if no release was cached yet
  if (!force && lastCheck > 0 && now - lastCheck < AUTO_CHECK_THROTTLE_MS) {
    if (!cached) {
      return {
        updateAvailable: false,
        update: null,
        installed,
        fromCache: true,
        dismissed: false,
      };
    }
    const hasUpdate = isNewerVersion(cached.latestVersion, installed.version);
    const mandatory = cached.isMandatory || isVersionBelowMinimum(installed.version, cached.minSupportedVersion);
    return {
      updateAvailable: hasUpdate,
      update: hasUpdate ? { ...cached, installedVersion: installed.version, isMandatory: mandatory } : null,
      installed,
      fromCache: true,
      dismissed: !mandatory && dismissedVersion === cached.latestVersion,
    };
  }

  // Try backend update endpoint first, fall back to official GitHub Releases API
  let latest = await fetchFromBackend(installed);
  if (!latest) {
    latest = await fetchFromGitHub(installed);
  }

  // On iOS, enrich with official App Store trackViewUrl if published
  if (Platform.OS === 'ios' && latest && !latest.appStoreUrl) {
    const storeInfo = await fetchIosAppStoreTrackUrl();
    if (storeInfo?.trackViewUrl) {
      latest.appStoreUrl = storeInfo.trackViewUrl;
    }
  }

  await setMeta(META_LAST_CHECK_AT, String(now));
  if (latest) {
    await setMeta(META_CACHED_RELEASE, JSON.stringify(latest));
  } else if (cached) {
    latest = cached;
  }

  if (!latest) {
    return {
      updateAvailable: false,
      update: null,
      installed,
      fromCache: false,
      dismissed: false,
    };
  }

  const updateAvailable = isNewerVersion(latest.latestVersion, installed.version);
  const isMandatory =
    latest.isMandatory || isVersionBelowMinimum(installed.version, latest.minSupportedVersion);

  return {
    updateAvailable,
    update: updateAvailable ? { ...latest, isMandatory } : null,
    installed,
    fromCache: false,
    dismissed: !isMandatory && dismissedVersion === latest.latestVersion,
  };
}
