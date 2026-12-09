/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as Notifications from 'expo-notifications';
import type { Socket } from 'socket.io-client';
import type { CallLogEntry, OnboardingStatus, ThemePreference } from '@aevra/shared';
import { api, setOnTokensRefreshedHandler } from './api';
import {
  getSocket,
  setOnForegroundResumeHandler,
  setOnSocketCreatedHandler,
  setSessionRevokedHandler,
  setSocketReconnectHandler,
  updateSocketAuthToken,
} from './socket';

let activeNavigateHandler: ((href: string) => void) | null = null;
import { endNativeCallUi, setupNativeCallKeep } from './nativeCallBridge';
import {
  syncPendingIosVoipToken,
  type NotificationTapPayload,
} from './pushNotifications';
import { prefetchIceServers } from './webrtcCallService';
import { useAuthStore } from '../store/useAuthStore';
import { checkAndReplenishPreKeys } from '../crypto/e2eeManager';
import { useCallLogStore } from '../store/useCallLogStore';
import { useCallStore } from '../store/useCallStore';
import { useChatStore } from '../store/useChatStore';
import { useOnboardingStore } from '../store/useOnboardingStore';
import { useThemeStore } from '../store/useThemeStore';

const handleConnectPrefetchIce = () => {
  void prefetchIceServers();
};

const REALTIME_SOCKET_EVENTS = [
  'conversation:created',
  'conversation:activity',
  'message:received',
  'message:delivered',
  'message:read',
  'message:seen',
  'message:read-receipt',
  'message:edited',
  'message:deleted',
  'message:expiration_started',
  'message:expired',
  'conversation:disappearing_updated',
  'conversation:sync_deletions',
  'chat:deleted',
  'chat:bulk_deleted',
  'typing:start',
  'typing:stop',
  'user:online',
  'user:offline',
  'user:appearance-updated',
  'user:onboarding-updated',
  'user:profile-updated',
  'session:revoked',
  'call:incoming',
  'call:ringing',
  'call:accepted',
  'call:accepted_elsewhere',
  'call:connected',
  'call:peer_reconnecting',
  'call:peer_reconnected',
  'call:state_sync',
  'call:rejected',
  'call:ended',
  'call:busy',
  'call:peer_muted',
  'call:mute_synced',
  'call:peer_screen_share',
  'call:video_upgrade_requested',
  'call:video_upgrade_responded',
  'webrtc:offer',
  'webrtc:answer',
  'webrtc:ice-candidate',
  'call_log:created',
  'call_log:deleted',
  'call_log:bulk_deleted',
] as const;

let initialized = false;
const boundSockets = new WeakSet<Socket>();
let netInfoUnsub: (() => void) | null = null;
let notifTapSub: Notifications.EventSubscription | null = null;
let notifRecvSub: Notifications.EventSubscription | null = null;
let foregroundCallWatchdog: ReturnType<typeof setInterval> | null = null;
let lastSyncTriggerAt = 0;
let lastOnlineState: boolean | null = null;

function performRealtimeSync(force = false): void {
  const now = Date.now();
  if (!force && now - lastSyncTriggerAt < 2500) return;
  lastSyncTriggerAt = now;

  if (!useAuthStore.getState().isAuthenticated) return;
  void useAuthStore.getState().ensureSocketConnected();
  void syncPendingIosVoipToken();
  void useChatStore.getState().loadConversations();
  void useChatStore.getState().flushOfflineQueue();

  const activeConv = useChatStore.getState().activeConversationId;
  if (activeConv) {
    const sock = getSocket();
    if (sock?.connected) {
      sock.emit('conversation:join', { conversationId: activeConv });
    }
    void useChatStore.getState().openConversationMessages(activeConv);
  }

  void useCallLogStore.getState().loadCallLogs(true);
  void checkAndReplenishPreKeys();
}

function attachSocketListeners(sock: Socket): void {
  if (boundSockets.has(sock)) return;
  boundSockets.add(sock);

  for (const evt of REALTIME_SOCKET_EVENTS) {
    sock.off(evt);
  }
  sock.off('connect', handleConnectPrefetchIce);

  sock.on('conversation:created', (data) => {
    useChatStore.getState().handleConversationCreated(data.conversation ?? data);
  });
  sock.on('conversation:activity', (data: { conversationId?: string; messageId?: string; senderId?: string }) => {
    if (data?.conversationId) {
      void useChatStore.getState().handleConversationActivity(data.conversationId, data.messageId);
    }
  });
  sock.on('message:received', (msg) => {
    void useChatStore.getState().handleMessageReceived(msg);
  });
  sock.on('message:delivered', (data) => {
    useChatStore.getState().handleMessageDelivered(data);
  });
  sock.on('message:read', (data) => {
    useChatStore.getState().handleMessageRead(data);
  });
  sock.on('message:seen', (data) => {
    useChatStore.getState().handleMessageRead(data);
  });
  sock.on('message:read-receipt', (data) => {
    useChatStore.getState().handleMessageRead(data);
  });
  sock.on('message:edited', (data) => {
    void useChatStore.getState().handleMessageEdited(data);
  });
  sock.on('message:deleted', (data) => {
    void useChatStore.getState().handleMessageDeleted(data);
  });
  sock.on('message:expiration_started', (data) => {
    useChatStore.getState().handleMessageExpirationStarted(data);
  });
  sock.on('message:expired', (data) => {
    void useChatStore.getState().handleMessageExpired(data);
  });
  sock.on('conversation:disappearing_updated', (data) => {
    useChatStore.getState().handleDisappearingUpdated(data);
  });
  sock.on('conversation:sync_deletions', (data) => {
    void useChatStore.getState().handleSyncDeletions(data);
  });
  sock.on('chat:deleted', (data) => {
    void useChatStore.getState().handleChatDeleted(data);
  });
  sock.on('chat:bulk_deleted', (data) => {
    void useChatStore.getState().handleChatBulkDeleted(data);
  });
  sock.on('typing:start', ({ conversationId }) => {
    useChatStore.getState().handleTyping(conversationId, true);
  });
  sock.on('typing:stop', ({ conversationId }) => {
    useChatStore.getState().handleTyping(conversationId, false);
  });
  sock.on('connect', handleConnectPrefetchIce);
  if (sock.connected) {
    void prefetchIceServers();
  }
  sock.on('user:online', ({ userId, lastSeenAt }) => {
    useChatStore.getState().handleUserPresence(userId, true, lastSeenAt);
  });
  sock.on('user:offline', ({ userId, lastSeenAt }) => {
    useChatStore.getState().handleUserPresence(userId, false, lastSeenAt);
  });
  sock.on('user:appearance-updated', ({ themePreference }: { themePreference: ThemePreference }) => {
    useThemeStore.getState().applyServerPreference(themePreference);
  });
  sock.on(
    'user:onboarding-updated',
    ({ status, step }: { status: OnboardingStatus; step: number }) => {
      useOnboardingStore.getState().applyRemoteSync(status, step);
    },
  );
  sock.on(
    'user:profile-updated',
    ({
      userId,
      displayName,
      avatarUrl,
    }: {
      userId: string;
      displayName?: string | null;
      avatarUrl?: string | null;
    }) => {
      if (userId === useAuthStore.getState().user?.id) {
        useAuthStore.getState().applyRemoteProfileUpdate({ displayName, avatarUrl });
      }
      useChatStore.getState().handleProfileUpdate({ userId, displayName, avatarUrl });
      useCallLogStore.getState().handleProfileUpdate({ userId, displayName, avatarUrl });
      const callState = useCallStore.getState();
      if (callState.activeCall?.peer.id === userId) {
        useCallStore.setState({
          activeCall: {
            ...callState.activeCall,
            peer: {
              ...callState.activeCall.peer,
              displayName: displayName ?? null,
              avatarUrl: avatarUrl ?? null,
            },
          },
        });
      }
    },
  );
  sock.on('session:revoked', ({ reason }) => {
    void useAuthStore.getState().forceClearSession(reason);
    useChatStore.getState().resetStore();
  });

  // WebRTC & Call signaling
  sock.on('call:incoming', (data) => {
    useCallStore.getState().handleIncomingCallEvent(data);
  });
  sock.on('call:ringing', (data) => {
    useCallStore.getState().handleCallRingingEvent(data);
  });
  sock.on('call:accepted', (data) => {
    void useCallStore.getState().handleCallAcceptedEvent(data);
  });
  sock.on('call:accepted_elsewhere', (data) => {
    useCallStore.getState().handleCallAcceptedElsewhere(data);
  });
  sock.on('call:connected', (data) => {
    useCallStore.getState().handleCallConnectedEvent(data);
  });
  sock.on('call:peer_reconnecting', (data) => {
    useCallStore.getState().handlePeerReconnectingEvent(data);
  });
  sock.on('call:peer_reconnected', (data) => {
    useCallStore.getState().handlePeerReconnectedEvent(data);
  });
  sock.on('call:state_sync', (data) => {
    useCallStore.getState().handleCallStateSyncEvent(data);
  });
  sock.on('call:rejected', (data) => {
    useCallStore.getState().handleCallEndedOrRejected({ ...data, status: 'rejected' });
  });
  sock.on('call:ended', (data) => {
    useCallStore.getState().handleCallEndedOrRejected({ ...data, status: 'ended' });
  });
  sock.on('call:busy', (data) => {
    useCallStore.getState().handleCallBusy(data);
  });
  sock.on('call:peer_muted', (data) => {
    useCallStore.getState().handlePeerMutedEvent(data);
  });
  sock.on('call:mute_synced', (data) => {
    useCallStore.getState().handleMuteSyncedEvent(data);
  });
  sock.on('call:peer_screen_share', (data) => {
    useCallStore.getState().handlePeerScreenShareEvent(data);
  });
  sock.on('call:video_upgrade_requested', (data) => {
    useCallStore.getState().handleVideoUpgradeRequested(data);
  });
  sock.on('call:video_upgrade_responded', (data) => {
    void useCallStore.getState().handleVideoUpgradeResponded(data);
  });
  sock.on('webrtc:offer', (data) => {
    void useCallStore.getState().handleRemoteOffer(data);
  });
  sock.on('webrtc:answer', (data) => {
    void useCallStore.getState().handleRemoteAnswer(data);
  });
  sock.on('webrtc:ice-candidate', (data) => {
    void useCallStore.getState().handleRemoteIceCandidate(data);
  });

  // Call Logs live sync
  sock.on('call_log:created', ({ callLog }: { callLog: CallLogEntry }) => {
    if (callLog) useCallLogStore.getState().applySocketCreated(callLog);
  });
  sock.on('call_log:deleted', ({ deletedId, counts }) => {
    useCallLogStore.getState().applySocketDeleted(deletedId, counts);
  });
  sock.on('call_log:bulk_deleted', ({ deletedIds, counts }) => {
    useCallLogStore.getState().applySocketBulkDeleted(deletedIds, counts);
  });
}

export function handleNativeEndCallAction(callId: string): void {
  if (!useAuthStore.getState().isAuthenticated) {
    useCallStore.getState().queueNativeCallAction('decline', callId);
    return;
  }
  const state = useCallStore.getState();
  const target = callId.trim().toLowerCase();
  if (target === 'active') {
    if (state.activeCall) {
      void state.endActiveCall();
    }
    return;
  }
  if (state.incomingCall?.callId.trim().toLowerCase() === target) {
    void state.rejectIncomingCall(callId);
  } else if (state.activeCall?.callId.trim().toLowerCase() === target) {
    void state.endActiveCall();
  } else {
    endNativeCallUi(callId);
    getSocket()?.emit('call:reject', { callId, reason: 'rejected' });
    void api.post('/calls/reject', { callId, reason: 'rejected' }).catch(() => undefined);
  }
}

export function bindRealtimeEvents(onNavigate: (href: string) => void): () => void {
  activeNavigateHandler = onNavigate;
  setOnTokensRefreshedHandler((freshToken) => {
    updateSocketAuthToken(freshToken);
  });

  setSessionRevokedHandler((reason) => {
    void useAuthStore.getState().forceClearSession(reason);
  });

  setOnSocketCreatedHandler((sock) => {
    attachSocketListeners(sock);
  });

  const existingSock = getSocket();
  if (existingSock) {
    attachSocketListeners(existingSock);
    if (existingSock.connected) {
      void useCallStore.getState().recoverActiveCall();
    }
  } else {
    void useAuthStore.getState().ensureSocketConnected();
  }

  void useCallStore.getState().processPendingNativeCallAction((href) => {
    activeNavigateHandler?.(href);
  });

  setSocketReconnectHandler(() => {
    performRealtimeSync(true);
    void useCallStore.getState().recoverActiveCall();
    void useCallStore.getState().processPendingNativeCallAction((href) => {
      activeNavigateHandler?.(href);
    });
  });

  setOnForegroundResumeHandler(() => {
    performRealtimeSync(false);
    void useCallStore.getState().recoverActiveCall();
  });

  if (!initialized) {
    initialized = true;

    void setupNativeCallKeep({
      onAnswerCall: (callId) => {
        if (!useAuthStore.getState().isAuthenticated) {
          useCallStore.getState().queueNativeCallAction('answer', callId);
          return;
        }
        void useCallStore.getState().acceptIncomingCall(callId).then(() => {
          const active = useCallStore.getState().activeCall;
          if (active) {
            activeNavigateHandler?.(`/call/${active.callType}/${active.callId}`);
          }
        });
      },
      onEndCall: (callId) => {
        handleNativeEndCallAction(callId);
      },
      onToggleMute: (_callId, muted) => {
        const active = useCallStore.getState().activeCall;
        if (active && active.muted !== muted) {
          useCallStore.getState().toggleMute();
        }
      },
      onAudioRouteChange: (output, routeType) => {
        useCallStore.getState().handleAudioRouteChanged(output, routeType);
      },
      onShowIncomingCallUi: ({ callUUID }) => {
        if (!useAuthStore.getState().isAuthenticated) {
          useCallStore.getState().queueNativeCallAction('open', callUUID);
          return;
        }
        void useCallStore.getState().handlePushIncomingCall(callUUID);
      },
      onOpenActiveCall: () => {
        const active = useCallStore.getState().activeCall;
        if (active) {
          activeNavigateHandler?.(`/call/${active.callType}/${active.callId}`);
        } else {
          void useCallStore.getState().recoverActiveCall();
        }
      },
    }).then(() => {
      void useCallStore.getState().processPendingNativeCallAction((href) => {
        activeNavigateHandler?.(href);
      });
    });

    void useCallStore.getState().recoverActiveCall();

    if (foregroundCallWatchdog) {
      clearInterval(foregroundCallWatchdog);
      foregroundCallWatchdog = null;
    }
    let foregroundTick = 0;
    foregroundCallWatchdog = setInterval(() => {
      if (AppState?.currentState && AppState.currentState !== 'active') return;
      if (!useAuthStore.getState().isAuthenticated) return;
      foregroundTick += 1;
      const sock = getSocket();
      const callState = useCallStore.getState();
      if (!sock?.connected) {
        void useAuthStore.getState().ensureSocketConnected();
        if (!callState.activeCall && !callState.incomingCall) {
          void callState.recoverActiveCall();
        }
        return;
      }
      // Fallback check every ~5s while idle in foreground in case push/socket missed call:incoming
      if (!callState.activeCall && !callState.incomingCall && foregroundTick % 2 === 0) {
        void callState.recoverActiveCall();
      }
    }, 2_500);

    netInfoUnsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      const transitionedOnline = lastOnlineState === false && online;
      lastOnlineState = online;
      if (transitionedOnline) {
        performRealtimeSync(false);
      }
    });

    notifRecvSub = Notifications.addNotificationReceivedListener((event) => {
      const data = event.request.content.data as NotificationTapPayload | undefined;
      if (data?.type === 'incoming_call' && data.callId) {
        void useCallStore.getState().handlePushIncomingCall(data.callId);
      } else if (data?.type === 'call_ended' && data.callId) {
        useCallStore.getState().handleCallEndedOrRejected({ callId: data.callId });
      } else if (data?.type === 'message' && data.conversationId) {
        performRealtimeSync(false);
      }
    });

    notifTapSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as NotificationTapPayload | undefined;
      if (data?.type === 'message' && data.conversationId) {
        onNavigate(`/chat/${data.conversationId}`);
      } else if (data?.type === 'incoming_call' && data.callId) {
        void useCallStore.getState().handlePushIncomingCall(data.callId);
      } else if (data?.type === 'call_ended') {
        onNavigate('/(tabs)/calls');
      }
    });
  }

  return () => {
    setOnSocketCreatedHandler(null);
    setSocketReconnectHandler(null);
    setOnForegroundResumeHandler(null);
    setOnTokensRefreshedHandler(null);
    if (netInfoUnsub) {
      netInfoUnsub();
      netInfoUnsub = null;
    }
    if (notifTapSub) {
      notifTapSub.remove();
      notifTapSub = null;
    }
    if (notifRecvSub) {
      notifRecvSub.remove();
      notifRecvSub = null;
    }
    if (foregroundCallWatchdog) {
      clearInterval(foregroundCallWatchdog);
      foregroundCallWatchdog = null;
    }
    initialized = false;
  };
}
