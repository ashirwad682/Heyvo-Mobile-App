/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCallLogStore } from '../store/useCallLogStore';
import { useCallStore } from '../store/useCallStore';
import { api } from '../services/api';
import {
  getApiOrigin,
  loadRuntimeServerUrlOverride,
  setRuntimeServerUrlOverride,
} from '../services/config';
import { Platform, Settings } from 'react-native';
import { syncPendingIosVoipToken } from '../services/pushNotifications';

describe('Interaction Reliability, Debouncing & Re-entrancy Guards (v1.2.0)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    useCallLogStore.setState({
      logs: [],
      counts: { all: 0, incoming: 0, outgoing: 0, missed: 0, audio: 0, video: 0 },
      missedCount: 0,
      filter: 'all',
      search: '',
      total: 0,
      hasMore: false,
      loading: false,
    });
    useCallStore.setState({
      activeCall: null,
      incomingCall: null,
      callError: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('debounces rapid search input in useCallLogStore to a single API lookup', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
      callLogs: [],
      counts: { all: 0, incoming: 0, outgoing: 0, missed: 0, audio: 0, video: 0 },
      missedCount: 0,
      total: 0,
      hasMore: false,
    });

    useCallLogStore.getState().setSearch('a');
    useCallLogStore.getState().setSearch('as');
    useCallLogStore.getState().setSearch('ash');
    useCallLogStore.getState().setSearch('ashi');

    expect(getSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(270);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(getSpy.mock.calls[0]?.[0]).toContain('search=ashi');
  });

  it('triggers immediate fetch when call log search is cleared to empty string', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
      callLogs: [],
      counts: { all: 0, incoming: 0, outgoing: 0, missed: 0, audio: 0, video: 0 },
      missedCount: 0,
      total: 0,
      hasMore: false,
    });

    useCallLogStore.getState().setSearch('');
    await Promise.resolve();
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(getSpy.mock.calls[0]?.[0]).not.toContain('search=');
  });

  it('ignores stale out-of-order call log responses and deduplicates loadMore entries', async () => {
    let resolveFirst!: (val: any) => void;
    let resolveSecond!: (val: any) => void;

    const firstPromise = new Promise((r) => {
      resolveFirst = r;
    });
    const secondPromise = new Promise((r) => {
      resolveSecond = r;
    });

    const sampleEntry = (id: string) => ({
      id,
      callId: `call-${id}`,
      conversationId: 'conv-1',
      contactId: 'peer-1',
      direction: 'outgoing' as const,
      callType: 'audio' as const,
      callStatus: 'completed' as const,
      startedAt: new Date().toISOString(),
      answeredAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      durationSeconds: 15,
      contact: { id: 'peer-1', username: 'alice', displayName: 'Alice', phoneVerified: true },
    });

    const getSpy = vi
      .spyOn(api, 'get')
      .mockReturnValueOnce(firstPromise as any)
      .mockReturnValueOnce(secondPromise as any);

    const p1 = useCallLogStore.getState().loadCallLogs(true);
    const p2 = useCallLogStore.getState().loadCallLogs(true);

    resolveSecond({
      callLogs: [sampleEntry('log-new')],
      counts: { all: 2, incoming: 0, outgoing: 2, missed: 0, audio: 2, video: 0 },
      missedCount: 0,
      total: 2,
      hasMore: true,
    });
    await p2;

    resolveFirst({
      callLogs: [sampleEntry('log-stale')],
      counts: { all: 1, incoming: 0, outgoing: 1, missed: 0, audio: 1, video: 0 },
      missedCount: 0,
      total: 1,
      hasMore: false,
    });
    await p1;

    expect(useCallLogStore.getState().logs.map((l) => l.id)).toEqual(['log-new']);

    getSpy.mockResolvedValueOnce({
      callLogs: [sampleEntry('log-new'), sampleEntry('log-page-2')],
      counts: { all: 2, incoming: 0, outgoing: 2, missed: 0, audio: 2, video: 0 },
      missedCount: 0,
      total: 2,
      hasMore: false,
    });

    await useCallLogStore.getState().loadMore();
    expect(useCallLogStore.getState().logs.map((l) => l.id)).toEqual(['log-new', 'log-page-2']);
  });

  it('prevents duplicate call initiation API requests when initiateCall is double-tapped', async () => {
    let resolveInitiate!: (val: any) => void;
    const initiatePromise = new Promise((r) => {
      resolveInitiate = r;
    });
    const postSpy = vi.spyOn(api, 'post').mockReturnValueOnce(initiatePromise as any);

    const peer = { id: 'peer-2', username: 'bob', phoneVerified: true };
    const first = useCallStore.getState().initiateCall({
      conversationId: 'conv-2',
      peer,
      callType: 'audio',
    });
    const second = useCallStore.getState().initiateCall({
      conversationId: 'conv-2',
      peer,
      callType: 'audio',
    });

    await vi.runAllTimersAsync();
    expect(postSpy).toHaveBeenCalledTimes(1);

    resolveInitiate({ call: { id: 'call-99', startedAt: new Date().toISOString() } });
    const [r1, r2] = await Promise.all([first, second]);
    expect(r2).toBeNull();
    expect(r1 === 'call-99' || r1 === null).toBe(true);
  });

  it('prevents duplicate call rejection/accept re-entrancy races', async () => {
    vi.spyOn(api, 'get').mockImplementation(
      () => new Promise(() => undefined) as any,
    );

    useCallStore.setState({
      incomingCall: {
        callId: 'call-in-1',
        conversationId: 'conv-in-1',
        callerId: 'caller-1',
        callType: 'video',
        startedAt: new Date().toISOString(),
        peer: { id: 'caller-1', username: 'carol', phoneVerified: true },
      },
    });

    const a1 = useCallStore.getState().acceptIncomingCall('call-in-1');
    const a2 = useCallStore.getState().acceptIncomingCall('call-in-1');
    expect(api.get).toHaveBeenCalledTimes(1);

    // Prevent hanging promises across cleanup
    void a1;
    void a2;
  });

  it('enforces hidden build-managed backend routing without client-side URL overrides', async () => {
    const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__;
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    try {
      await setRuntimeServerUrlOverride('https://custom.invalid.example');
      const loaded = await loadRuntimeServerUrlOverride();
      expect(loaded).toBeNull();
      expect(getApiOrigin()).toBe('https://heyvo.onrender.com');
    } finally {
      (globalThis as { __DEV__?: boolean }).__DEV__ = prevDev;
    }
  });

  it('syncs native iOS PushKit VoIP token from UserDefaults without duplicate uploads', async () => {
    const prevOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    (Settings as any).get = vi.fn().mockReturnValue('a1b2c3d4e5f60718293a4b5c6d7e8f90');
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ ok: true });
    try {
      await syncPendingIosVoipToken();
      await syncPendingIosVoipToken();
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledWith('/push/register', {
        platform: 'ios',
        tokenType: 'apns_voip',
        token: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
        isSandbox: true,
      });
    } finally {
      Object.defineProperty(Platform, 'OS', { value: prevOS, configurable: true });
    }
  });
});
