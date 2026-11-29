/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import NetInfo from '@react-native-community/netinfo';
import * as Notifications from 'expo-notifications';
import type { CallLogEntry, ThemePreference } from '@aevra/shared';
import { getSocket, setSocketReconnectHandler } from './socket';
import { setupNativeCallKeep } from './nativeCallBridge';
import type { NotificationTapPayload } from './pushNotifications';
import { prefetchIceServers } from './webrtcCallService';
import { useAuthStore } from '../store/useAuthStore';
import { checkAndReplenishPreKeys } from '../crypto/e2eeManager';

const handleConnectPrefetchIce = () => {
  void prefetchIceServers();
};
import { useCallLogStore } from '../store/useCallLogStore';
import { useCallStore } from '../store/useCallStore';
import { useChatStore } from '../store/useChatStore';
import { useThemeStore } from '../store/useThemeStore';

let initialized = false;
let boundSocketId: string | null = null;
let netInfoUnsub: (() => void) | null = null;
let notifTapSub: Notifications.EventSubscription | null = null;
let notifRecvSub: Notifications.EventSubscription | null = null;

export function bindRealtimeEvents(onNavigate: (href: string) => void): () => void {
  const sock = getSocket();
  if (sock && boundSocketId !== sock.id) {
    boundSocketId = sock.id ?? 'bound';

    sock.off('conversation:created');
    sock.off('message:received');
    sock.off('message:delivered');
    sock.off('message:read');
    sock.off('message:seen');
    sock.off('message:read-receipt');
    sock.off('message:edited');
    sock.off('message:deleted');
    sock.off('message:expiration_started');
    sock.off('message:expired');
    sock.off('conversation:disappearing_updated');
    sock.off('conversation:sync_deletions');
    sock.off('chat:deleted');
    sock.off('chat:bulk_deleted');
    sock.off('typing:start');
    sock.off('typing:stop');
    sock.off('user:online');
    sock.off('connect', handleConnectPrefetchIce);
    sock.off('user:offline');
    sock.off('user:appearance-updated');
    sock.off('user:profile-updated');
    sock.off('session:revoked');
    sock.off('call:incoming');
    sock.off('call:accepted');
    sock.off('call:accepted_elsewhere');
    sock.off('call:connected');
    sock.off('call:peer_reconnecting');
    sock.off('call:peer_reconnected');
    sock.off('call:state_sync');
    sock.off('call:rejected');
    sock.off('call:ended');
    sock.off('call:busy');
    sock.off('call:peer_muted');
    sock.off('call:mute_synced');
    sock.off('webrtc:offer');
    sock.off('webrtc:answer');
    sock.off('webrtc:ice-candidate');
    sock.off('call_log:created');
    sock.off('call_log:deleted');
    sock.off('call_log:bulk_deleted');

    sock.on('conversation:created', (data) => {
      useChatStore.getState().handleConversationCreated(data.conversation ?? data);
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

  setSocketReconnectHandler(() => {
    void useChatStore.getState().loadConversations();
    void useChatStore.getState().flushOfflineQueue();
    const activeConv = useChatStore.getState().activeConversationId;
    if (activeConv) {
      void useChatStore.getState().openConversationMessages(activeConv);
    }
    void useCallLogStore.getState().loadCallLogs(true);
    // Replenish pre-keys on reconnect to ensure E2EE sessions can be established
    void checkAndReplenishPreKeys();
  });

  if (!initialized) {
    initialized = true;

    void setupNativeCallKeep({
      onAnswerCall: (callId) => {
        void useCallStore.getState().acceptIncomingCall(callId).then(() => {
          const active = useCallStore.getState().activeCall;
          if (active) {
            onNavigate(`/call/${active.callType}/${active.callId}`);
          }
        });
      },
      onEndCall: (callId) => {
        const state = useCallStore.getState();
        if (state.incomingCall?.callId === callId) {
          void state.rejectIncomingCall(callId);
        } else if (state.activeCall?.callId === callId) {
          void state.endActiveCall();
        }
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
    });

    netInfoUnsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (online) {
        void useChatStore.getState().flushOfflineQueue();
      }
    });

    notifRecvSub = Notifications.addNotificationReceivedListener((event) => {
      const data = event.request.content.data as NotificationTapPayload | undefined;
      if (data?.type === 'incoming_call' && data.callId) {
        void useCallStore.getState().handlePushIncomingCall(data.callId);
      } else if (data?.type === 'call_ended' && data.callId) {
        useCallStore.getState().handleCallEndedOrRejected({ callId: data.callId });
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
    boundSocketId = null;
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
    initialized = false;
  };
}
