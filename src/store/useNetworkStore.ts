/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { create } from 'zustand';
import { AppState, type AppStateStatus } from 'react-native';

export interface NetworkState {
  isConnected: boolean;
  isInternetReachable: boolean | null;
  connectionType: string;
  isOffline: boolean;
  setNetworkState: (state: Partial<Omit<NetworkState, 'setNetworkState' | 'checkConnectivity' | 'initNetworkMonitor'>>) => void;
  checkConnectivity: () => Promise<boolean>;
  initNetworkMonitor: () => () => void;
}

let mockDriverActive = false;

export function setNetworkStateForTests(state: { isConnected: boolean; isInternetReachable?: boolean | null }): void {
  mockDriverActive = true;
  useNetworkStore.getState().setNetworkState({
    isConnected: state.isConnected,
    isInternetReachable: state.isInternetReachable ?? state.isConnected,
  });
}

export function resetNetworkDriverForTests(): void {
  mockDriverActive = false;
  useNetworkStore.getState().setNetworkState({
    isConnected: true,
    isInternetReachable: true,
    connectionType: 'unknown',
  });
}

export const useNetworkStore = create<NetworkState>((set, get) => ({
  isConnected: true,
  isInternetReachable: true,
  connectionType: 'unknown',
  isOffline: false,

  setNetworkState: (newState) => {
    set((s) => {
      const isConnected = newState.isConnected ?? s.isConnected;
      const isInternetReachable = newState.isInternetReachable !== undefined ? newState.isInternetReachable : s.isInternetReachable;
      const connectionType = newState.connectionType ?? s.connectionType;
      const isOffline = !isConnected || isInternetReachable === false;
      return {
        isConnected,
        isInternetReachable,
        connectionType,
        isOffline,
      };
    });
  },

  checkConnectivity: async () => {
    if (mockDriverActive) {
      return get().isConnected;
    }
    try {
      // Dynamic import to prevent crash in test/node environments
      const NetInfoMod = await import('@react-native-community/netinfo');
      const NetInfo = NetInfoMod.default ?? NetInfoMod;
      if (typeof NetInfo?.fetch === 'function') {
        const state = await NetInfo.fetch();
        const online = Boolean(state.isConnected && state.isInternetReachable !== false);
        get().setNetworkState({
          isConnected: Boolean(state.isConnected),
          isInternetReachable: state.isInternetReachable,
          connectionType: state.type || 'unknown',
        });
        return online;
      }
      return get().isConnected;
    } catch {
      return get().isConnected;
    }
  },

  initNetworkMonitor: () => {
    let unsubNet: (() => void) | undefined;
    let appStateSub: { remove: () => void } | undefined;

    // Check initial connectivity
    void get().checkConnectivity();

    // Set up native NetInfo listener
    try {
      import('@react-native-community/netinfo').then((NetInfoMod) => {
        const NetInfo = NetInfoMod.default ?? NetInfoMod;
        if (typeof NetInfo?.addEventListener === 'function') {
          unsubNet = NetInfo.addEventListener((state) => {
            if (mockDriverActive) return;
            const wasOffline = get().isOffline;
            const isOnline = Boolean(state.isConnected && state.isInternetReachable !== false);
            get().setNetworkState({
              isConnected: Boolean(state.isConnected),
              isInternetReachable: state.isInternetReachable,
              connectionType: state.type || 'unknown',
            });

            // If connectivity returned, trigger automatic offline message queue flush
            if (wasOffline && isOnline) {
              import('./useChatStore').then(({ useChatStore }) => {
                void useChatStore.getState().flushOfflineQueue();
              });
            }
          });
        }
      }).catch(() => undefined);
    } catch {
      // NetInfo module fallback
    }

    // Set up AppState foreground listener
    try {
      appStateSub = AppState.addEventListener('change', (status: AppStateStatus) => {
        if (status === 'active') {
          void get().checkConnectivity().then((online) => {
            if (online) {
              import('./useChatStore').then(({ useChatStore }) => {
                void useChatStore.getState().flushOfflineQueue();
              });
            }
          });
        }
      });
    } catch {
      // AppState fallback
    }

    return () => {
      if (unsubNet) unsubNet();
      if (appStateSub) appStateSub.remove();
    };
  },
}));
