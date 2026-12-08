/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Website Parity Feature Tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessageItem } from '../store/useChatStore';

vi.mock('../services/pushNotifications', () => ({
  setActiveConversationForPushSuppression: vi.fn(),
  dismissIncomingCallNotifications: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/localCache', () => ({
  deleteCachedConversationData: vi.fn().mockResolvedValue(undefined),
  deleteCachedMessagesByIds: vi.fn().mockResolvedValue(undefined),
  enqueueOfflineMessage: vi.fn().mockResolvedValue(undefined),
  loadCachedConversations: vi.fn().mockResolvedValue([]),
  loadCachedMessages: vi.fn().mockResolvedValue([]),
  loadOfflineQueue: vi.fn().mockResolvedValue([]),
  removeOfflineQueuedMessage: vi.fn().mockResolvedValue(undefined),
  saveCachedConversations: vi.fn().mockResolvedValue(undefined),
  upsertCachedMessages: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../crypto/keystore', () => ({
  getMeta: vi.fn().mockResolvedValue(null),
  setMeta: vi.fn().mockResolvedValue(undefined),
  deleteMeta: vi.fn().mockResolvedValue(undefined),
}));

import { getBiometricCapabilities } from '../services/appLockService';
import { api } from '../services/api';
import * as socketModule from '../services/socket';
import { useAuthStore } from '../store/useAuthStore';
import { useCallStore, type ActiveCallSession } from '../store/useCallStore';
import { useChatStore } from '../store/useChatStore';
import {
  MOBILE_PRODUCT_TOUR_STEPS,
  useOnboardingStore,
} from '../store/useOnboardingStore';
import { findFirstUnreadMessageId } from '../utils/chatUnread';

const MOBILE_ROOT = path.resolve(__dirname, '../..');

function makeActiveCall(overrides?: Partial<ActiveCallSession>): ActiveCallSession {
  return {
    callId: 'call-parity-1',
    conversationId: 'conv-parity-1',
    peer: { id: 'peer-1', username: 'peer1', phoneVerified: true },
    callType: 'video',
    direction: 'outgoing',
    status: 'connecting',
    startedAt: new Date().toISOString(),
    connectedAt: null,
    muted: true,
    peerMuted: false,
    cameraEnabled: true,
    speakerOn: true,
    peerReconnecting: false,
    peerReconnectGraceMs: 15_000,
    recoveringConnection: false,
    audioRoutes: [],
    activeAudioRoute: null,
    localStream: null,
    remoteStream: null,
    localFingerprint: null,
    remoteFingerprint: null,
    quality: {
      bitrateKbps: null,
      packetLossPct: null,
      jitterMs: null,
      rttMs: null,
      quality: 'good',
    },
    ...overrides,
  };
}

function makeChatMessage(
  id: string,
  senderId: string,
  deliveryStatus: 'sending' | 'sent' | 'delivered' | 'read' = 'delivered',
  text = 'Hello',
  extras?: Partial<ChatMessageItem['record']>,
): ChatMessageItem {
  return {
    record: {
      id,
      conversationId: 'conv-1',
      senderId,
      senderDeviceId: 'dev-1',
      sequenceNumber: 1,
      clientMessageId: `c-${id}`,
      encryptionVersion: 'aevra-x3dh-dr-v1',
      envelope: null,
      messageType: 'text',
      deliveryStatus,
      deliveredAt: null,
      readAt: deliveryStatus === 'read' ? new Date().toISOString() : null,
      deletedAt: null,
      firstViewedAt: null,
      expiresAt: null,
      expiredAt: null,
      expirationStatus: 'none',
      messageMetadata: {},
      createdAt: new Date().toISOString(),
      sentAt: new Date().toISOString(),
      ...extras,
    },
    decrypted: {
      text,
      clientTimestamp: new Date().toISOString(),
      nonce: `nonce-${id}`,
    },
    decryptError: undefined,
  };
}

describe('HEYVO Website Parity Features (Mute Sync, Drafts, Forwarding, Unread, Onboarding)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCallStore.setState({
      activeCall: null,
      incomingCall: null,
      callError: null,
    });
    useChatStore.getState().resetStore();
    useOnboardingStore.getState().reset();
    useAuthStore.setState({
      user: {
        id: 'user-me',
        username: 'me',
        displayName: 'Me',
        phoneVerified: true,
        onboardingStatus: 'not_started',
        onboardingStep: 0,
      } as any,
      isAuthenticated: true,
    });
  });

  it('re-emits call:mute_state when call connects, reconnects, or syncs while muted', () => {
    const emit = vi.fn();
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({
      connected: true,
      emit,
    } as any);

    const callId = 'call-mute-sync-1';
    useCallStore.setState({
      activeCall: makeActiveCall({ callId, muted: true }),
    });

    useCallStore.getState().handleCallConnectedEvent({
      callId,
      connectedAt: new Date().toISOString(),
    });
    expect(emit).toHaveBeenCalledWith('call:mute_state', { callId, muted: true });

    emit.mockClear();
    useCallStore.setState({
      activeCall: makeActiveCall({
        callId,
        status: 'connected',
        peerReconnecting: true,
        muted: true,
      }),
    });
    useCallStore.getState().handlePeerReconnectedEvent({ callId, userId: 'peer-1' });
    expect(emit).toHaveBeenCalledWith('call:mute_state', { callId, muted: true });

    emit.mockClear();
    useCallStore.getState().handleCallStateSyncEvent({
      callId,
      callStatus: 'connected',
    });
    expect(emit).toHaveBeenCalledWith('call:mute_state', { callId, muted: true });
    useCallStore.getState().handlePeerMutedEvent({ callId, muted: true });
    expect(useCallStore.getState().activeCall?.peerMuted).toBe(true);
  });

  it('blocks false mute toggling and shows error when microphone hardware/permission is unavailable', () => {
    const emit = vi.fn();
    vi.spyOn(socketModule, 'getSocket').mockReturnValue({
      connected: true,
      emit,
    } as any);

    useCallStore.setState({
      activeCall: makeActiveCall({
        muted: true,
        micUnavailableReason: 'Microphone permission was not granted.',
      }),
    });

    useCallStore.getState().toggleMute();

    expect(useCallStore.getState().activeCall?.muted).toBe(true);
    expect(useCallStore.getState().callError).toBe('Microphone permission was not granted.');
    expect(emit).not.toHaveBeenCalledWith('call:mute_state', expect.anything());
  });

  it('stores, clears, and resets per-conversation message drafts', () => {
    useChatStore.getState().setDraft('conv-1', 'Draft message 1');
    useChatStore.getState().setDraft('conv-2', 'Another draft');

    expect(useChatStore.getState().draftsByConversation['conv-1']).toBe('Draft message 1');
    expect(useChatStore.getState().draftsByConversation['conv-2']).toBe('Another draft');

    useChatStore.getState().clearDraft('conv-1');
    expect(useChatStore.getState().draftsByConversation['conv-1']).toBeUndefined();
    expect(useChatStore.getState().draftsByConversation['conv-2']).toBe('Another draft');

    useChatStore.getState().resetStore();
    expect(useChatStore.getState().draftsByConversation).toEqual({});
  });

  it('forwards valid decrypted text messages to selected recipient and blocks expired/deleted ones', async () => {
    const openSpy = vi
      .spyOn(useChatStore.getState(), 'openOrCreateConversation')
      .mockResolvedValue({ id: 'conv-target-9' } as any);
    const sendSpy = vi
      .spyOn(useChatStore.getState(), 'sendMessage')
      .mockResolvedValue(undefined);

    const validMsg = makeChatMessage('m-1', 'peer-1', 'read', 'Forward me safely');
    const targetConvId = await useChatStore.getState().forwardMessage({
      sourceMessage: validMsg,
      targetPeerUserId: 'peer-target-9',
    });

    expect(targetConvId).toBe('conv-target-9');
    expect(openSpy).toHaveBeenCalledWith('peer-target-9');
    expect(sendSpy).toHaveBeenCalledWith({
      conversationId: 'conv-target-9',
      peerUserId: 'peer-target-9',
      text: 'Forward me safely',
    });

    const deletedMsg = makeChatMessage('m-2', 'peer-1', 'read', 'Deleted text', {
      deletedAt: new Date().toISOString(),
    });
    await expect(
      useChatStore.getState().forwardMessage({
        sourceMessage: deletedMsg,
        targetPeerUserId: 'peer-target-9',
      }),
    ).rejects.toThrow(/cannot be forwarded/i);
  });

  it('computes unread message divider anchor accurately using hint and fallback status', () => {
    expect(findFirstUnreadMessageId([], 'user-me', 2)).toEqual({
      firstUnreadId: null,
      displayCount: 0,
    });

    const timeline = [
      makeChatMessage('m1', 'peer-1', 'read', 'Old read'),
      makeChatMessage('m2', 'user-me', 'read', 'My reply'),
      makeChatMessage('m3', 'peer-1', 'delivered', 'Unread 1'),
      makeChatMessage('m4', 'peer-1', 'delivered', 'Unread 2'),
    ];

    expect(findFirstUnreadMessageId(timeline, 'user-me', 2)).toEqual({
      firstUnreadId: 'm3',
      displayCount: 2,
    });

    expect(findFirstUnreadMessageId(timeline, 'user-me', 0)).toEqual({
      firstUnreadId: 'm3',
      displayCount: 2,
    });

    const allRead = timeline.map((m) => ({
      ...m,
      record: { ...m.record, deliveryStatus: 'read' as const },
    }));
    expect(findFirstUnreadMessageId(allRead, 'user-me', 0)).toEqual({
      firstUnreadId: null,
      displayCount: 0,
    });
  });

  it('handles onboarding tour progression, API sync, and cross-device completion', async () => {
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ ok: true } as any);

    await useOnboardingStore.getState().syncFromUser({
      id: 'user-me',
      username: 'me',
      onboardingStatus: 'not_started',
      onboardingStep: 0,
    } as any);

    expect(useOnboardingStore.getState().tourOpen).toBe(true);
    expect(useOnboardingStore.getState().currentStepIndex).toBe(0);

    useOnboardingStore.getState().nextStep();
    expect(useOnboardingStore.getState().currentStepIndex).toBe(1);
    expect(useOnboardingStore.getState().status).toBe('in_progress');
    await Promise.resolve();
    expect(patchSpy).toHaveBeenCalledWith('/users/me/onboarding', {
      status: 'in_progress',
      step: 1,
    });

    useOnboardingStore.getState().prevStep();
    expect(useOnboardingStore.getState().currentStepIndex).toBe(0);

    // Remote completion from web immediately closes mobile tour
    useOnboardingStore
      .getState()
      .applyRemoteSync('completed', MOBILE_PRODUCT_TOUR_STEPS.length - 1);
    expect(useOnboardingStore.getState().tourOpen).toBe(false);
    expect(useOnboardingStore.getState().status).toBe('completed');

    // Replaying tour from Help Center reopens cleanly
    useOnboardingStore.getState().startTour(0);
    expect(useOnboardingStore.getState().tourOpen).toBe(true);

    useOnboardingStore.getState().finishTour();
    expect(useOnboardingStore.getState().tourOpen).toBe(false);
    expect(useOnboardingStore.getState().status).toBe('completed');
    await Promise.resolve();
    expect(patchSpy).toHaveBeenCalledWith('/users/me/onboarding', {
      status: 'completed',
      step: MOBILE_PRODUCT_TOUR_STEPS.length - 1,
    });
  });

  it('detects device credentials without referencing deprecated SecurityLevel.BIOMETRIC', async () => {
    const appLockSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/services/appLockService.ts'),
      'utf8',
    );
    expect(appLockSrc).not.toContain('SecurityLevel.BIOMETRIC');

    const caps = await getBiometricCapabilities();
    expect(caps.supportsDeviceCredentials).toBe(true);
  });

  it('exposes peer mute indicators, unread divider, jump-to-latest, and onboarding UI test IDs', () => {
    const callScreenSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'app/call/[type]/[callId].tsx'),
      'utf8',
    );
    const bannerSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/ActiveCallBanner.tsx'),
      'utf8',
    );
    const threadSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/ChatThreadView.tsx'),
      'utf8',
    );
    const onboardingModalSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/OnboardingTourModal.tsx'),
      'utf8',
    );
    const previewModalSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/PhotoSendingPreviewModal.tsx'),
      'utf8',
    );
    const lightboxModalSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/PhotoLightboxModal.tsx'),
      'utf8',
    );
    const attachmentSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/EncryptedAttachmentView.tsx'),
      'utf8',
    );

    expect(callScreenSrc).toContain('video-peer-muted-icon');
    expect(callScreenSrc).toContain('audio-peer-muted-icon');
    expect(callScreenSrc).toContain('video-peer-camera-off');
    expect(callScreenSrc).toContain('pip-fallback-peer-muted');
    expect(bannerSrc).toContain('mobile-banner-peer-muted-icon');
    expect(bannerSrc).toContain('mobile-pip-peer-muted-icon');
    expect(threadSrc).toContain('chat-unread-divider');
    expect(threadSrc).toContain('chat-jump-latest-btn');
    expect(threadSrc).toContain('PhotoSendingPreviewModal');
    expect(onboardingModalSrc).toContain('onboarding-tour-modal');
    expect(previewModalSrc).toContain('photo-sending-preview-modal');
    expect(previewModalSrc).toContain('photo-preview-caption-input');
    expect(lightboxModalSrc).toContain('photo-lightbox-modal');
    expect(attachmentSrc).toContain('PhotoLightboxModal');
  });

  it('dismisses only matching incoming call notifications cleanly when call ends', async () => {
    const Notifications = await import('expo-notifications');
    const actualPush = await vi.importActual<typeof import('../services/pushNotifications')>(
      '../services/pushNotifications',
    );

    const dismissSpy = vi.spyOn(Notifications, 'dismissNotificationAsync').mockResolvedValue(undefined);
    vi.spyOn(Notifications, 'getPresentedNotificationsAsync').mockResolvedValue([
      {
        request: {
          identifier: 'notif-call-target',
          content: { data: { type: 'incoming_call', callId: 'CALL-ABC-1' } },
        },
      } as any,
      {
        request: {
          identifier: 'notif-call-other',
          content: { data: { type: 'incoming_call', callId: 'call-other-2' } },
        },
      } as any,
      {
        request: {
          identifier: 'notif-msg-1',
          content: { data: { type: 'message', conversationId: 'conv-1' } },
        },
      } as any,
    ]);

    await actualPush.dismissIncomingCallNotifications('call-abc-1');

    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(dismissSpy).toHaveBeenCalledWith('notif-call-target');
  });
});
