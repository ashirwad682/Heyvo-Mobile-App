/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetKeystoreMemoryForTests, clearAllKeystoreData } from '../crypto/keystore';
import { setSecureDriverForTests } from '../crypto/secureStorage';
import { clearAllOfflineCache } from '../services/localCache';
import { useAuthStore } from '../store/useAuthStore';
import { useCallLogStore } from '../store/useCallLogStore';
import { useChatStore } from '../store/useChatStore';

const apiGetMock = vi.fn();

vi.mock('../crypto/e2eeManager', () => ({
  encryptMessageForConversation: vi.fn(),
  decryptIncomingMessage: vi.fn(),
  getStoredDeviceId: vi.fn().mockResolvedValue('dev-1'),
  cacheDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  deleteCachedDecryptedMessage: vi.fn().mockResolvedValue(undefined),
  purgeExpiredCachedMessages: vi.fn().mockResolvedValue(undefined),
  checkAndReplenishPreKeys: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/api', () => ({
  ApiError: class extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  api: {
    get: (...args: unknown[]) => apiGetMock(...args),
    post: vi.fn(),
  },
  setOnTokensRefreshedHandler: vi.fn(),
  getAccessToken: vi.fn(() => 'tok-1'),
  refreshAuthSession: vi.fn(async () => true),
}));

vi.mock('../services/socket', () => ({
  getSocket: () => ({ connected: false, emit: vi.fn() }),
  emitSocketWithAck: vi.fn(),
  connectSocket: vi.fn(),
  disconnectSocket: vi.fn(),
  updateSocketAuthToken: vi.fn(),
  setSocketReconnectHandler: vi.fn(),
  setOnSocketCreatedHandler: vi.fn(),
  setOnForegroundResumeHandler: vi.fn(),
}));

const mobileRoot = path.resolve(__dirname, '../..');

describe('Skeleton Loading Error Recovery & Cross-Screen Coverage', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setSecureDriverForTests(null);
    resetKeystoreMemoryForTests();
    await clearAllKeystoreData();
    await clearAllOfflineCache();
    useChatStore.getState().resetStore();
    useCallLogStore.setState({
      logs: [],
      loading: false,
      error: null,
      total: 0,
      hasMore: false,
    });
    useAuthStore.setState({
      user: {
        id: 'u-self-1',
        phoneNumber: '+919999999999',
        phoneVerified: true,
        username: 'shree',
        displayName: 'shree',
        avatarUrl: null,
        accountStatus: 'active',
        createdAt: new Date().toISOString(),
        privacySettings: {
          onlineStatusVisibility: 'everyone',
          lastSeenVisibility: 'everyone',
          readReceiptsEnabled: true,
        },
      },
      deviceId: 'dev-1',
      isAuthenticated: true,
      isHydrated: true,
      isOfflineSession: false,
    });
  });

  afterEach(() => {
    setSecureDriverForTests(null);
  });

  it('tracks conversationsError and clears it cleanly upon retry', async () => {
    apiGetMock.mockRejectedValueOnce(new Error('Network timeout'));
    await useChatStore.getState().loadConversations();
    expect(useChatStore.getState().loadingConversations).toBe(false);
    expect(useChatStore.getState().conversationsError).toBe('Network timeout');

    apiGetMock.mockResolvedValueOnce({ conversations: [] });
    await useChatStore.getState().loadConversations();
    expect(useChatStore.getState().conversationsError).toBeNull();
    expect(useChatStore.getState().loadingConversations).toBe(false);
  });

  it('tracks per-conversation message loading error and recovers on retry', async () => {
    apiGetMock.mockRejectedValueOnce(new Error('Messages temporarily unavailable'));
    await useChatStore.getState().openConversationMessages('conv-skel-1');
    expect(useChatStore.getState().loadingMessagesByConversation['conv-skel-1']).toBe(false);
    expect(useChatStore.getState().messagesErrorByConversation['conv-skel-1']).toBe(
      'Messages temporarily unavailable',
    );

    apiGetMock.mockResolvedValueOnce({ messages: [], systemEvents: [] });
    await useChatStore.getState().openConversationMessages('conv-skel-1');
    expect(useChatStore.getState().messagesErrorByConversation['conv-skel-1']).toBeNull();
  });

  it('tracks call-log loading error and recovers on retry', async () => {
    apiGetMock.mockRejectedValueOnce(new Error('Call log fetch failed'));
    await useCallLogStore.getState().loadCallLogs(true);
    expect(useCallLogStore.getState().loading).toBe(false);
    expect(useCallLogStore.getState().error).toBe('Call log fetch failed');

    apiGetMock.mockResolvedValueOnce({
      callLogs: [],
      counts: { all: 0, incoming: 0, outgoing: 0, missed: 0, audio: 0, video: 0 },
      missedCount: 0,
      total: 0,
      hasMore: false,
    });
    await useCallLogStore.getState().loadCallLogs(true);
    expect(useCallLogStore.getState().error).toBeNull();
    expect(useCallLogStore.getState().loading).toBe(false);
  });

  it('wires skeleton placeholders across all primary mobile routes and modals', () => {
    const skeletonScreens: Array<[string, string[]]> = [
      ['app/index.tsx', ['AppBootSkeleton']],
      ['app/(tabs)/chats.tsx', ['ConversationListSkeleton', 'SettingsListSkeleton', 'SkeletonErrorState']],
      ['app/(tabs)/calls.tsx', ['CallLogListSkeleton', 'SkeletonErrorState']],
      ['app/(tabs)/contacts.tsx', ['ContactLookupSkeleton']],
      ['app/calls/[callLogId].tsx', ['CallDetailSkeleton', 'SkeletonErrorState']],
      ['app/settings/[section].tsx', ['SettingsListSkeleton', 'MetricGridSkeleton', 'SkeletonErrorState']],
      ['src/components/ChatThreadView.tsx', ['ChatThreadSkeleton', 'ChatMessagesSkeleton', 'SkeletonErrorState']],
      ['src/components/SafetyVerificationModal.tsx', ['ModalContentSkeleton', 'SkeletonErrorState']],
      ['src/components/MessageInfoModal.tsx', ['ModalContentSkeleton', 'SkeletonErrorState']],
      ['src/components/EncryptedAttachmentView.tsx', ['SkeletonBone', 'useSkeletonPulse']],
    ];

    for (const [relPath, symbols] of skeletonScreens) {
      const content = fs.readFileSync(path.join(mobileRoot, relPath), 'utf8');
      for (const sym of symbols) {
        expect(content).toContain(sym);
      }
    }

    const primitives = fs.readFileSync(path.join(mobileRoot, 'src/components/SkeletonPrimitives.tsx'), 'utf8');
    expect(primitives).toContain('isReduceMotionEnabled');
    expect(primitives).toContain('shouldThrottleMedia');
    expect(primitives).toContain('accessibilityRole="progressbar"');
  });
});
