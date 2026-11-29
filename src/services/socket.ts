/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { io, type Socket } from 'socket.io-client';
import { AppState, type AppStateStatus } from 'react-native';
import { getSocketBaseUrl } from './config';
import { useCallStore } from '../store/useCallStore';
import { useNetworkStore } from '../store/useNetworkStore';

let socket: Socket | null = null;
let currentToken: string | null = null;
let appStateSub: { remove(): void } | null = null;
let onReconnectCallback: (() => void) | null = null;

export function setSocketReconnectHandler(cb: (() => void) | null): void {
  onReconnectCallback = cb;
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
    transports: ['websocket', 'polling'],
    auth: { token: accessToken },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 25_000,
    randomizationFactor: 0.5,
    timeout: 20_000,
  });

  nextSocket.on('connect', () => {
    onReconnectCallback?.();
  });

  if (!appStateSub) {
    appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      const isCallActive = Boolean(useCallStore.getState().activeCall);
      const isOnline = useNetworkStore.getState().isConnected;

      if (state === 'active') {
        if (socket && currentToken && isOnline) {
          if (!socket.connected) {
            socket.connect();
          } else {
            socket.emit('user:presence', { active: true });
          }
        }
      } else if (state === 'background' || state === 'inactive') {
        // Overheating fix: Disconnect background socket when no active call is ongoing
        // This avoids keeping the cellular radio in high-power DCH mode & prevents CPU battery drain
        if (!isCallActive && socket?.connected) {
          try {
            socket.emit('user:presence', { active: false });
            socket.disconnect();
          } catch {
            // Best-effort pause
          }
        }
      }
    });
  }

  socket = nextSocket;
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
    if (socket.connected) {
      socket.disconnect();
    }
    socket.connect();
  } catch {
    // Best-effort transport bounce
  }
}

export function disconnectSocket(): void {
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
