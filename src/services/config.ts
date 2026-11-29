/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import { secureStore } from '../crypto/secureStorage';

const SERVER_URL_OVERRIDE_KEY = 'heyvo_server_url_override_v1';
const LOCAL_DEV_CLEARTEXT_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);
let runtimeServerUrlOverride: string | null = null;

function isProductionBuild(): boolean {
  return typeof __DEV__ !== 'undefined' ? !__DEV__ : process.env.NODE_ENV === 'production';
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (LOCAL_DEV_CLEARTEXT_HOSTS.has(lower)) return true;
  if (lower.endsWith('.local')) return true;
  // RFC 1918 Private IPv4 ranges
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(lower)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(lower)) return true;
  return false;
}

function isPhysicalDevice(): boolean {
  try {
    return Boolean(Device?.isDevice);
  } catch {
    return false;
  }
}

function getDefaultBaseUrl(): string {
  if (isProductionBuild()) {
    const prodEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
    if (prodEnv && prodEnv.startsWith('https://')) return prodEnv.replace(/\/+$/, '');
    return 'https://heyvo.onrender.com';
  }

  // On physical devices, loopbacks (10.0.2.2 / 127.0.0.1) are unreachable
  if (isPhysicalDevice()) {
    const prodEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
    if (prodEnv && prodEnv.startsWith('https://')) return prodEnv.replace(/\/+$/, '');
    return 'https://heyvo.onrender.com';
  }

  if (Platform.OS === 'android') {
    const androidEnv = process.env.EXPO_PUBLIC_ANDROID_API_URL?.trim();
    if (androidEnv) return androidEnv.replace(/\/+$/, '');
    return 'http://10.0.2.2:4000';
  }
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  return 'http://127.0.0.1:4000';
}

export function validateServerUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(cleaned);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Server URL must start with https:// or http://.');
  }
  const isLocalOrLan = isPrivateOrLocalHost(parsed.hostname);
  if (isProductionBuild() && parsed.protocol !== 'https:' && !isLocalOrLan) {
    throw new Error('Production builds require an HTTPS server endpoint.');
  }
  return cleaned;
}

export async function loadRuntimeServerUrlOverride(): Promise<string | null> {
  const saved = await secureStore.getItem(SERVER_URL_OVERRIDE_KEY);
  if (saved) {
    try {
      runtimeServerUrlOverride = validateServerUrl(saved);
      return runtimeServerUrlOverride;
    } catch {
      await secureStore.deleteItem(SERVER_URL_OVERRIDE_KEY);
    }
  }
  return null;
}

export async function setRuntimeServerUrlOverride(url: string | null): Promise<void> {
  if (!url) {
    runtimeServerUrlOverride = null;
    await secureStore.deleteItem(SERVER_URL_OVERRIDE_KEY);
    return;
  }
  const normalized = validateServerUrl(url);
  runtimeServerUrlOverride = normalized;
  await secureStore.setItem(SERVER_URL_OVERRIDE_KEY, normalized);
}

export function getApiOrigin(): string {
  return runtimeServerUrlOverride || getDefaultBaseUrl();
}

export function getApiBaseUrl(): string {
  return `${getApiOrigin()}/api`;
}

export function getSocketBaseUrl(): string {
  if (runtimeServerUrlOverride) return runtimeServerUrlOverride;
  if (isProductionBuild()) {
    const prodSock = process.env.EXPO_PUBLIC_SOCKET_URL?.trim();
    if (prodSock && prodSock.startsWith('https://')) return prodSock.replace(/\/+$/, '');
    return 'https://heyvo.onrender.com';
  }
  if (Platform.OS === 'android') {
    const androidSock = process.env.EXPO_PUBLIC_ANDROID_SOCKET_URL?.trim();
    if (androidSock) return androidSock.replace(/\/+$/, '');
  }
  const fromEnv = process.env.EXPO_PUBLIC_SOCKET_URL?.trim();
  if (fromEnv) {
    return fromEnv.replace(/\/+$/, '');
  }
  return getApiOrigin();
}
