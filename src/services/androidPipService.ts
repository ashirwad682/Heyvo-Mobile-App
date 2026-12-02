/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

interface HeyvoPictureInPictureNative {
  isSupported?: () => Promise<boolean>;
  setAutoEnterOnLeave?: (
    enabled: boolean,
    aspectWidth: number,
    aspectHeight: number,
  ) => Promise<boolean>;
  enterPictureInPicture?: (aspectWidth: number, aspectHeight: number) => Promise<boolean>;
}

const nativePip: HeyvoPictureInPictureNative | undefined =
  Platform.OS === 'android' ? NativeModules?.HeyvoPictureInPicture : undefined;

export const ANDROID_PIP_EVENT = 'HeyvoPictureInPictureChanged';

export async function isAndroidSystemPipSupported(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativePip?.isSupported) return false;
  try {
    return Boolean(await nativePip.isSupported());
  } catch {
    return false;
  }
}

export async function syncAndroidAutoEnterPip(
  enabled: boolean,
  aspectWidth = 9,
  aspectHeight = 16,
): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativePip?.setAutoEnterOnLeave) return false;
  try {
    return Boolean(await nativePip.setAutoEnterOnLeave(enabled, aspectWidth, aspectHeight));
  } catch {
    return false;
  }
}

export async function enterAndroidSystemPip(aspectWidth = 9, aspectHeight = 16): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativePip?.enterPictureInPicture) return false;
  try {
    return Boolean(await nativePip.enterPictureInPicture(aspectWidth, aspectHeight));
  } catch {
    return false;
  }
}

export function subscribeAndroidPipChanged(
  onChange: (isInPictureInPictureMode: boolean) => void,
): () => void {
  if (Platform.OS !== 'android' || !nativePip) {
    return () => {};
  }
  try {
    const sub = DeviceEventEmitter.addListener(
      ANDROID_PIP_EVENT,
      (payload?: { isInPictureInPictureMode?: boolean }) => {
        onChange(Boolean(payload?.isInPictureInPictureMode));
      },
    );
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
