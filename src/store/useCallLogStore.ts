/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type {
  BulkDeleteCallLogsResponse,
  CallLogCounts,
  CallLogEntry,
  CallLogFilter,
  CallLogsListResponse,
  DeleteCallLogResponse,
} from '@aevra/shared';
import { create } from 'zustand';
import { api } from '../services/api';
import { registerMobileSessionCleanup } from '../services/sessionCleanup';

const EMPTY_COUNTS: CallLogCounts = {
  all: 0,
  incoming: 0,
  outgoing: 0,
  missed: 0,
  audio: 0,
  video: 0,
};

interface CallLogState {
  logs: CallLogEntry[];
  counts: CallLogCounts;
  missedCount: number;
  filter: CallLogFilter;
  search: string;
  total: number;
  hasMore: boolean;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  setFilter: (filter: CallLogFilter) => void;
  setSearch: (search: string) => void;
  loadCallLogs: (reset?: boolean, options?: { manual?: boolean }) => Promise<void>;
  refreshCallLogs: () => Promise<void>;
  loadMore: () => Promise<void>;
  refreshCounts: () => Promise<void>;
  deleteSingleLog: (callLogId: string) => Promise<void>;
  bulkDeleteLogs: (filter: CallLogFilter, search?: string) => Promise<number>;
  applySocketCreated: (entry: CallLogEntry) => void;
  applySocketDeleted: (deletedId: string, counts?: CallLogCounts) => void;
  applySocketBulkDeleted: (deletedIds: string[], counts?: CallLogCounts) => void;
  handleProfileUpdate: (payload: {
    userId: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  }) => void;
}

const SEARCH_DEBOUNCE_MS = 260;
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let latestLoadSeq = 0;

export const useCallLogStore = create<CallLogState>((set, get) => ({
  logs: [],
  counts: EMPTY_COUNTS,
  missedCount: 0,
  filter: 'all',
  search: '',
  total: 0,
  hasMore: false,
  loading: false,
  refreshing: false,
  loadingMore: false,
  error: null,

  setFilter: (filter) => {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    set({ filter });
    void get().loadCallLogs(true);
  },

  setSearch: (search) => {
    set({ search });
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    if (!search.trim()) {
      void get().loadCallLogs(true);
      return;
    }
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      void get().loadCallLogs(true);
    }, SEARCH_DEBOUNCE_MS);
  },

  loadCallLogs: async (reset = true, options) => {
    const seq = ++latestLoadSeq;
    const { filter, search, logs } = get();
    const manualRefresh = Boolean(reset && options?.manual);
    const isLoadMore = !reset;
    set({
      loading: reset && !manualRefresh && logs.length === 0,
      refreshing: manualRefresh,
      loadingMore: isLoadMore,
      error: null,
    });
    try {
      const offset = reset ? 0 : logs.length;
      const params = new URLSearchParams({
        filter,
        limit: '40',
        offset: String(offset),
      });
      if (search.trim()) params.set('search', search.trim());
      const res = await api.get<CallLogsListResponse>(`/call-logs?${params.toString()}`);
      if (seq !== latestLoadSeq) return;

      set((state) => {
        if (reset) {
          return {
            logs: res.callLogs,
            counts: res.counts,
            missedCount: res.missedCount,
            total: res.total,
            hasMore: res.hasMore,
            loading: false,
            refreshing: false,
            loadingMore: false,
          };
        }
        const seen = new Set(state.logs.map((entry) => entry.id));
        const merged = [...state.logs];
        for (const item of res.callLogs) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return {
          logs: merged,
          counts: res.counts,
          missedCount: res.missedCount,
          total: res.total,
          hasMore: res.hasMore,
          loading: false,
          refreshing: false,
          loadingMore: false,
        };
      });
    } catch (err) {
      if (seq === latestLoadSeq) {
        set({
          loading: false,
          refreshing: false,
          loadingMore: false,
          error: err instanceof Error ? err.message : 'Unable to load call history. Please try again.',
        });
      }
    } finally {
      if (seq === latestLoadSeq) {
        set((s) =>
          s.loading || s.refreshing || s.loadingMore
            ? { loading: false, refreshing: false, loadingMore: false }
            : s,
        );
      }
    }
  },

  refreshCallLogs: async () => {
    await get().loadCallLogs(true, { manual: true });
  },

  loadMore: async () => {
    if (!get().hasMore || get().loading || get().loadingMore || get().refreshing) return;
    await get().loadCallLogs(false);
  },

  refreshCounts: async () => {
    try {
      const res = await api.get<{ counts: CallLogCounts; missedCount?: number }>('/call-logs/count');
      set({
        counts: res.counts,
        missedCount: res.missedCount ?? res.counts.missed,
      });
    } catch {
      // Non-fatal
    }
  },

  deleteSingleLog: async (callLogId) => {
    const res = await api.delete<DeleteCallLogResponse>(`/call-logs/${callLogId}`);
    set((state) => ({
      logs: state.logs.filter((l) => l.id !== callLogId),
      counts: res.counts ?? state.counts,
      missedCount: res.counts?.missed ?? state.missedCount,
      total: Math.max(0, state.total - res.deletedCount),
    }));
  },

  bulkDeleteLogs: async (filter, _search) => {
    const res = await api.post<BulkDeleteCallLogsResponse>('/call-logs/bulk-delete', {
      filter,
    });
    const deletedSet = new Set(res.deletedIds);
    set((state) => ({
      logs: state.logs.filter((l) => !deletedSet.has(l.id)),
      counts: res.counts ?? state.counts,
      missedCount: res.counts?.missed ?? state.missedCount,
      total: Math.max(0, state.total - res.deletedCount),
    }));
    return res.deletedCount;
  },

  applySocketCreated: (entry) => {
    set((state) => {
      if (state.logs.some((l) => l.id === entry.id)) return state;
      return {
        logs: [entry, ...state.logs],
        total: state.total + 1,
      };
    });
    void get().refreshCounts();
  },

  applySocketDeleted: (deletedId, counts) => {
    set((state) => ({
      logs: state.logs.filter((l) => l.id !== deletedId),
      ...(counts ? { counts, missedCount: counts.missed } : {}),
    }));
  },

  applySocketBulkDeleted: (deletedIds, counts) => {
    const setIds = new Set(deletedIds);
    set((state) => ({
      logs: state.logs.filter((l) => !setIds.has(l.id)),
      ...(counts ? { counts, missedCount: counts.missed } : {}),
    }));
  },

  handleProfileUpdate: ({ userId, displayName, avatarUrl }) => {
    set((state) => ({
      logs: state.logs.map((entry) =>
        entry.contact.id === userId || entry.contactId === userId
          ? {
              ...entry,
              contact: {
                ...entry.contact,
                displayName: displayName?.trim() || entry.contact.username,
                avatarUrl: avatarUrl ?? null,
              },
            }
          : entry,
      ),
    }));
  },
}));

registerMobileSessionCleanup(() => {
  useCallLogStore.setState({
    logs: [],
    counts: EMPTY_COUNTS,
    missedCount: 0,
    total: 0,
    hasMore: false,
    loading: false,
    refreshing: false,
    loadingMore: false,
    error: null,
  });
});
