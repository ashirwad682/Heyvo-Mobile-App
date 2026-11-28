/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import * as FileSystemLegacy from 'expo-file-system/legacy';
import { Linking, NativeModules, Platform } from 'react-native';
import {
  ANDROID_PACKAGE_ID,
  isTrustedReleaseUrl,
  type AvailableAppUpdate,
} from './appUpdateService';

interface HeyvoAppUpdateNative {
  getInstallerPackageName(): Promise<string>;
  canRequestPackageInstalls(): Promise<boolean>;
  openInstallPermissionSettings(): Promise<boolean>;
  verifyAndInstallApk(filePath: string): Promise<boolean>;
}

const nativeUpdate = NativeModules.HeyvoAppUpdate as HeyvoAppUpdateNative | undefined;

export type InstallStep =
  | 'idle'
  | 'permission_required'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'opened_store'
  | 'error';

export interface InstallProgress {
  step: InstallStep;
  progress: number; // 0 to 1
  message: string;
}

let activeDownload: FileSystemLegacy.DownloadResumable | null = null;

export async function getDistributionChannel(): Promise<'google_play' | 'github_direct' | 'app_store'> {
  if (Platform.OS === 'ios') return 'app_store';
  try {
    const installer = await nativeUpdate?.getInstallerPackageName();
    if (installer === 'com.android.vending') return 'google_play';
  } catch {
    // Fallback to direct GitHub release distribution
  }
  return 'github_direct';
}

export async function cancelOngoingUpdateDownload(): Promise<void> {
  if (activeDownload) {
    try {
      await activeDownload.cancelAsync();
    } catch {
      // Ignore cancel cleanup errors
    } finally {
      activeDownload = null;
    }
  }
}

export async function openInstallPermissionPrompt(): Promise<void> {
  if (Platform.OS === 'android' && nativeUpdate) {
    await nativeUpdate.openInstallPermissionSettings();
  }
}

/**
 * Executes the platform-authorized update installation flow:
 * - Android (Google Play): Opens Google Play Store update listing / Play In-App flow.
 * - Android (Direct GitHub APK): Checks INSTALL_PACKAGES permission, downloads over HTTPS
 *   with progress, verifies package ID & signing certificate SHA-256, and opens the
 *   authorized Android Package Installer (preserving all SQLite/SecureStore user data).
 * - iOS: Opens App Store, TestFlight, or official GitHub release page via Linking.
 */
export async function startAppUpdateInstall(
  update: AvailableAppUpdate,
  onProgress: (state: InstallProgress) => void,
): Promise<void> {
  if (Platform.OS === 'ios') {
    const targetUrl =
      (isTrustedReleaseUrl(update.appStoreUrl) ? update.appStoreUrl : null) ??
      (isTrustedReleaseUrl(update.testFlightUrl) ? update.testFlightUrl : null) ??
      update.releaseUrl;

    if (!isTrustedReleaseUrl(targetUrl)) {
      throw new Error('Untrusted iOS update distribution URL.');
    }
    await Linking.openURL(targetUrl);
    onProgress({
      step: 'opened_store',
      progress: 1,
      message: update.appStoreUrl
        ? 'Opened App Store update page.'
        : update.testFlightUrl
          ? 'Opened TestFlight update link.'
          : 'Opened official HEYVO release page.',
    });
    return;
  }

  // Android flow
  const channel = await getDistributionChannel();
  if (channel === 'google_play') {
    const marketUrl = `market://details?id=${ANDROID_PACKAGE_ID}`;
    const webUrl = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE_ID}`;
    const supported = await Linking.canOpenURL(marketUrl);
    await Linking.openURL(supported ? marketUrl : webUrl);
    onProgress({
      step: 'opened_store',
      progress: 1,
      message: 'Opened Google Play to complete update.',
    });
    return;
  }

  if (!update.apkAsset || !isTrustedReleaseUrl(update.apkAsset.downloadUrl)) {
    await Linking.openURL(update.releaseUrl);
    onProgress({
      step: 'opened_store',
      progress: 1,
      message: 'Opened official HEYVO release page.',
    });
    return;
  }

  if (nativeUpdate) {
    const allowed = await nativeUpdate.canRequestPackageInstalls();
    if (!allowed) {
      onProgress({
        step: 'permission_required',
        progress: 0,
        message: 'Allow HEYVO to install app updates in Android Settings, then tap Update Now again.',
      });
      await nativeUpdate.openInstallPermissionSettings();
      return;
    }
  }

  const cacheDir = FileSystemLegacy.cacheDirectory;
  if (!cacheDir) {
    await Linking.openURL(update.releaseUrl);
    return;
  }

  const safeVersion = update.latestVersion.replace(/[^0-9A-Za-z.-]/g, '_');
  const destUri = `${cacheDir}HEYVO-v${safeVersion}.apk`;

  await cancelOngoingUpdateDownload();
  onProgress({
    step: 'downloading',
    progress: 0,
    message: `Downloading HEYVO v${update.latestVersion}…`,
  });

  const resumable = FileSystemLegacy.createDownloadResumable(
    update.apkAsset.downloadUrl,
    destUri,
    {},
    (dp) => {
      const total = dp.totalBytesExpectedToWrite > 0 ? dp.totalBytesExpectedToWrite : update.apkAsset?.sizeBytes ?? 0;
      const ratio = total > 0 ? Math.min(1, Math.max(0, dp.totalBytesWritten / total)) : 0;
      const pct = Math.round(ratio * 100);
      onProgress({
        step: 'downloading',
        progress: ratio,
        message: total > 0 ? `Downloading update… ${pct}%` : 'Downloading update…',
      });
    },
  );
  activeDownload = resumable;

  let downloadResult: FileSystemLegacy.FileSystemDownloadResult | undefined;
  try {
    downloadResult = await resumable.downloadAsync();
  } finally {
    activeDownload = null;
  }

  if (!downloadResult || downloadResult.status < 200 || downloadResult.status >= 300) {
    throw new Error(`Update download failed (HTTP ${downloadResult?.status ?? 'network error'}).`);
  }

  onProgress({
    step: 'verifying',
    progress: 1,
    message: 'Verifying APK signature & package identity…',
  });

  if (!nativeUpdate) {
    await Linking.openURL(update.releaseUrl);
    return;
  }

  await nativeUpdate.verifyAndInstallApk(downloadResult.uri);
  onProgress({
    step: 'installing',
    progress: 1,
    message: 'Android Package Installer opened. Your chats and account data will be preserved.',
  });
}
