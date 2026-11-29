/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { Platform } from 'react-native';
import { secureStore } from '../crypto/secureStorage';

const SERVER_URL_OVERRIDE_KEY = 'heyvo_server_url_override_v1';
const LOCAL_DEV_CLEARTEXT_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);
let runtimeServerUrlOverride: string | null = null;

function isProductionBuild(): boolean {
  return typeof __DEV__ !== 'undefined' ? !__DEV__ : process.env.NODE_ENV === 'production';
}

function getDefaultBaseUrl(): string {
  if (isProductionBuild()) {
    const prodEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
    if (prodEnv && prodEnv.startsWith('https://')) return prodEnv.replace(/\/+$/, '');
    return 'https://heyvo.onrender.com';
  }
  if (Platform.OS === 'android') {
    const androidEnv = process.env.EXPO_PUBLIC_ANDROID_API_URL?.trim();
    if (androidEnv) return androidEnv.replace(/\/+$/, '');
  }
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000';
  }
  return 'http://127.0.0.1:4000';
}

export function validateServerUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(cleaned);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Server URL must start with https:// or http://.');
  }
  const isLoopback = LOCAL_DEV_CLEARTEXT_HOSTS.has(parsed.hostname.toLowerCase());
  if (isProductionBuild() && parsed.protocol !== 'https:' && !isLoopback) {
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
