/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { secureStore } from '../crypto/secureStorage';
import { getApiBaseUrl, getApiOrigin } from './config';

const ACCESS_TOKEN_KEY = 'heyvo_access_token_v1';
const REFRESH_TOKEN_KEY = 'heyvo_refresh_token_v1';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let inMemoryAccessToken: string | null = null;
let inMemoryRefreshToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;
let onUnauthorizedCallback: ((reason: string) => void) | null = null;
let onTokensRefreshedCallback: ((accessToken: string) => void) | null = null;

export function setApiUnauthorizedHandler(cb: ((reason: string) => void) | null): void {
  onUnauthorizedCallback = cb;
}

export function setOnTokensRefreshedHandler(cb: ((accessToken: string) => void) | null): void {
  onTokensRefreshedCallback = cb;
}

export async function hydrateAuthTokens(): Promise<{
  accessToken: string | null;
  refreshToken: string | null;
}> {
  const [access, refresh] = await Promise.all([
    secureStore.getItem(ACCESS_TOKEN_KEY),
    secureStore.getItem(REFRESH_TOKEN_KEY),
  ]);
  inMemoryAccessToken = access;
  inMemoryRefreshToken = refresh;
  return { accessToken: access, refreshToken: refresh };
}

export async function persistAuthTokens(accessToken: string, refreshToken: string): Promise<void> {
  inMemoryAccessToken = accessToken;
  inMemoryRefreshToken = refreshToken;
  await Promise.all([
    secureStore.setItem(ACCESS_TOKEN_KEY, accessToken),
    secureStore.setItem(REFRESH_TOKEN_KEY, refreshToken),
  ]);
}

export async function clearPersistedAuthTokens(): Promise<void> {
  inMemoryAccessToken = null;
  inMemoryRefreshToken = null;
  await Promise.all([
    secureStore.deleteItem(ACCESS_TOKEN_KEY),
    secureStore.deleteItem(REFRESH_TOKEN_KEY),
  ]);
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

const REQUEST_TIMEOUT_MS = 45000;
const COLD_START_TIMEOUT_MS = 60000;

/**
 * Determine if the target server is a cloud-hosted free tier that may cold-start.
 * Render, Railway, and similar free-tier services sleep after inactivity.
 */
function isColdStartServer(url: string): boolean {
  try {
    const hostname = new URL(url).hostname;
    return hostname.endsWith('.onrender.com') || hostname.endsWith('.railway.app');
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, retries = 2): Promise<Response> {
  const coldStart = isColdStartServer(url);
  const timeoutMs = coldStart && retries === 2 ? COLD_START_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (retries > 0) {
      // Exponential backoff: 2s, 4s, (8s for cold-start servers only)
      const delay = coldStart ? Math.min(2000 * Math.pow(2, 2 - retries), 8000) : 1500;
      await new Promise((resolve) => setTimeout(resolve, delay));
      return fetchWithTimeout(url, init, retries - 1);
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(
        0,
        'REQUEST_TIMEOUT',
        coldStart
          ? `HEYVO cloud server is waking up (cold start). Please wait a moment and try again.`
          : `Request timed out while contacting HEYVO server (${getApiOrigin()}). Please try again.`,
      );
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      `Unable to reach HEYVO server. Check your internet connection or server URL.`,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function refreshTokensInternal(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const rt = inMemoryRefreshToken ?? (await secureStore.getItem(REFRESH_TOKEN_KEY));
      if (!rt) return false;

      const res = await fetchWithTimeout(`${getApiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ refreshToken: rt }),
      });

      if (!res.ok) {
        // Only clear tokens if the server explicitly rejected the credentials with 401/403 (revoked/invalid)
        // If the server responded with 5xx or transient error, NEVER wipe persistent credentials
        if (res.status === 401 || res.status === 403) {
          await clearPersistedAuthTokens();
        }
        return false;
      }

      const data = (await res.json()) as { accessToken?: string; refreshToken?: string };
      if (!data.accessToken || !data.refreshToken) {
        return false;
      }

      await persistAuthTokens(data.accessToken, data.refreshToken);
      onTokensRefreshedCallback?.(data.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function refreshAuthSession(): Promise<boolean> {
  return refreshTokensInternal();
}

async function request<T>(
  path: string,
  init: RequestInit & { auth?: boolean; skipRefresh?: boolean } = {},
): Promise<T> {
  const { auth = true, skipRefresh = false, headers: customHeaders, ...rest } = init;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(!(rest.body instanceof Uint8Array || rest.body instanceof ArrayBuffer)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(customHeaders as Record<string, string> | undefined),
  };

  if (auth && inMemoryAccessToken) {
    headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const response = await fetchWithTimeout(`${getApiBaseUrl()}${path}`, {
    ...rest,
    credentials: 'omit',
    headers,
  });

  if (response.status === 401 && auth && !skipRefresh) {
    const refreshed = await refreshTokensInternal();
    if (refreshed) {
      return request<T>(path, { ...init, skipRefresh: true });
    }
    onUnauthorizedCallback?.('session_expired');
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!response.ok) {
    let errCode = response.status >= 500 ? 'SERVER_ERROR' : 'HTTP_ERROR';
    let errMsg =
      response.status >= 500
        ? `Server error (${response.status}). Please try again shortly.`
        : `Request failed (${response.status})`;
    if (contentType.includes('application/json')) {
      const payload = (await response.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
        message?: string;
      };
      if (payload.code) errCode = payload.code;
      if (payload.error || payload.message) errMsg = payload.error || payload.message || errMsg;
    }
    throw new ApiError(response.status, errCode, errMsg);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.arrayBuffer()) as unknown as T;
}

export const api = {
  get: <T>(path: string, auth = true, headers?: Record<string, string>) =>
    request<T>(path, { method: 'GET', auth, headers }),
  post: <T>(path: string, body?: unknown, auth = true, headers?: Record<string, string>) =>
    request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      auth,
      headers,
    }),
  patch: <T>(path: string, body?: unknown, auth = true, headers?: Record<string, string>) =>
    request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      auth,
      headers,
    }),
  delete: <T>(path: string, body?: unknown, auth = true, headers?: Record<string, string>) =>
    request<T>(path, {
      method: 'DELETE',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      auth,
      headers,
    }),
  async uploadEncryptedBinary(
    conversationId: string,
    ciphertextSha256: string,
    bytes: Uint8Array,
  ): Promise<{ mediaId: string; sizeBytes: number; sha256: string }> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return request('/media/upload', {
      method: 'POST',
      auth: true,
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Conversation-Id': conversationId,
        'X-Ciphertext-Sha256': ciphertextSha256,
      },
      body: copy.buffer as unknown as BodyInit,
    });
  },
  async downloadEncryptedBinary(mediaId: string): Promise<Uint8Array> {
    const buf = await request<ArrayBuffer>(`/media/${mediaId}`, {
      method: 'GET',
      auth: true,
      headers: { Accept: 'application/octet-stream' },
    });
    return new Uint8Array(buf);
  },
};
