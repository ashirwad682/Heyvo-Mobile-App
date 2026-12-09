/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { io, type Socket } from 'socket.io-client';
import { AppState, type AppStateStatus } from 'react-native';
import { getAccessToken, refreshAuthSession } from './api';
import { getSocketBaseUrl } from './config';
import { useCallStore } from '../store/useCallStore';
import { useNetworkStore } from '../store/useNetworkStore';

let socket: Socket | null = null;
let currentToken: string | null = null;
let appStateSub: { remove(): void } | null = null;
let backgroundDisconnectTimer: ReturnType<typeof setTimeout> | null = null;
let refreshingSocketAuth = false;
let onReconnectCallback: (() => void) | null = null;
let onSocketCreatedCallback: ((sock: Socket) => void) | null = null;
let onForegroundResumeCallback: (() => void) | null = null;
let onSessionRevokedCallback: ((reason: string) => void) | null = null;

export function setSocketReconnectHandler(cb: (() => void) | null): void {
  onReconnectCallback = cb;
}

export function setSessionRevokedHandler(cb: ((reason: string) => void) | null): void {
  onSessionRevokedCallback = cb;
}

export function setOnSocketCreatedHandler(cb: ((sock: Socket) => void) | null): void {
  onSocketCreatedCallback = cb;
  if (socket && cb) {
    cb(socket);
  }
}

export function setOnForegroundResumeHandler(cb: (() => void) | null): void {
  onForegroundResumeCallback = cb;
}

export function getSocket(): Socket | null {
  return socket;
}

export function connectSocket(accessToken: string): Socket {
  if (socket && currentToken === accessToken) {
    if (!socket.connected) socket.connect();
    return socket;
  }

  disconnectSocket();
  currentToken = accessToken;

  const url = getSocketBaseUrl();
  const nextSocket = io(url, {
    transports: ['polling', 'websocket'],
    upgrade: true,
    tryAllTransports: true,
    auth: { token: accessToken },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 5_000,
    randomizationFactor: 0.5,
    timeout: 20_000,
  });

  nextSocket.on('connect', () => {
    onReconnectCallback?.();
  });

  nextSocket.on('auth:revoked', (payload?: { reason?: string }) => {
    disconnectSocket();
    onSessionRevokedCallback?.(payload?.reason ?? 'session_revoked');
  });

  nextSocket.on('connect_error', async (err) => {
    const msg = err?.message ?? '';
    if (msg === 'SESSION_REVOKED') {
      disconnectSocket();
      onSessionRevokedCallback?.('session_revoked');
      return;
    }

    if (
      !refreshingSocketAuth &&
      (msg === 'UNAUTHENTICATED' || msg === 'SESSION_INVALID' || msg === 'AUTH_FAILED')
    ) {
      refreshingSocketAuth = true;
      try {
        const refreshed = await refreshAuthSession();
        if (refreshed) {
          const freshToken = getAccessToken();
          if (freshToken && socket === nextSocket) {
            currentToken = freshToken;
            nextSocket.auth = { token: freshToken };
            if (!nextSocket.connected) {
              nextSocket.connect();
            }
          }
        }
      } finally {
        refreshingSocketAuth = false;
      }
    }
  });

  if (!appStateSub) {
    appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      const callStoreState = useCallStore.getState();
      const isCallActive = Boolean(callStoreState.activeCall || callStoreState.incomingCall);
      const isOnline = useNetworkStore.getState().isConnected;

      if (state === 'active') {
        if (backgroundDisconnectTimer) {
          clearTimeout(backgroundDisconnectTimer);
          backgroundDisconnectTimer = null;
        }
        const latestToken = getAccessToken() || currentToken;
        if (socket && latestToken && isOnline) {
          if (currentToken !== latestToken) {
            currentToken = latestToken;
            socket.auth = { token: latestToken };
          }
          if (!socket.connected) {
            socket.connect();
          }
        }
        onForegroundResumeCallback?.();
      } else if (state === 'background') {
        // Delay disconnect briefly so quick app switches/dialogs do not drop real-time delivery,
        // while long background periods disconnect when idle to save battery and prevent heat.
        if (!isCallActive && !backgroundDisconnectTimer) {
          backgroundDisconnectTimer = setTimeout(() => {
            backgroundDisconnectTimer = null;
            const currentCallState = useCallStore.getState();
            const callNow = Boolean(currentCallState.activeCall || currentCallState.incomingCall);
            if (!callNow && AppState.currentState === 'background' && socket?.connected) {
              try {
                socket.disconnect();
              } catch {
                // Best-effort pause
              }
            }
          }, 5000);
        }
      }
    });
  }

  socket = nextSocket;
  onSocketCreatedCallback?.(nextSocket);
  return nextSocket;
}

export function updateSocketAuthToken(accessToken: string): void {
  currentToken = accessToken;
  if (socket) {
    socket.auth = { token: accessToken };
    if (!socket.connected) {
      socket.connect();
    }
  }
}

export function reconnectSocket(): void {
  if (!socket) return;
  try {
    const latestToken = getAccessToken() || currentToken;
    if (latestToken) {
      currentToken = latestToken;
      socket.auth = { token: latestToken };
    }
    if (socket.connected) {
      socket.disconnect();
    }
    socket.connect();
  } catch {
    // Best-effort transport bounce
  }
}

export function disconnectSocket(): void {
  if (backgroundDisconnectTimer) {
    clearTimeout(backgroundDisconnectTimer);
    backgroundDisconnectTimer = null;
  }
  if (appStateSub) {
    appStateSub.remove();
    appStateSub = null;
  }
  currentToken = null;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

export function emitSocketWithAck<T = Record<string, unknown>>(
  event: string,
  payload: unknown,
  timeoutMs = 12_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      reject(new Error('Real-time connection unavailable.'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Socket ack timeout for ${event}`));
    }, timeoutMs);

    socket.emit(event, payload, (response: T & { error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (response && typeof response === 'object' && 'error' in response && response.error) {
        reject(new Error(response.error));
        return;
      }
      resolve(response);
    });
  });
}
