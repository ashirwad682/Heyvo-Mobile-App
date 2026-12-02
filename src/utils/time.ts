/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

export const MESSAGE_EDIT_WINDOW_MS = 5 * 60 * 1000;

export function formatTimeShort(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatConversationTimestamp(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '';

  const now = new Date();
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isSameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const diffDays = Math.floor((now.getTime() - d.getTime()) / (24 * 3600 * 1000));
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) {
    return d.toLocaleDateString([], { weekday: 'short' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatFullDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDayDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return 'Today';
  }
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }
  return d.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' });
}

export function formatDurationClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface TalkDurationCallLike {
  callType?: 'audio' | 'video';
  callStatus?: string;
  durationSeconds?: number | null;
  answeredAt?: string | null;
  endedAt?: string | null;
}

export interface ConversationTalkSummary {
  totalSeconds: number;
  audioSeconds: number;
  videoSeconds: number;
  answeredCalls: number;
  totalCalls: number;
  formattedTotal: string;
  formattedBreakdown: string;
}

/**
 * Resolve effective talk seconds for a call entry, falling back to answeredAt..endedAt for completed calls.
 */
export function resolveCallDurationSeconds(call: TalkDurationCallLike): number {
  if (typeof call.durationSeconds === 'number' && Number.isFinite(call.durationSeconds) && call.durationSeconds > 0) {
    return Math.floor(call.durationSeconds);
  }
  if (call.callStatus === 'completed' && call.answeredAt && call.endedAt) {
    const startMs = new Date(call.answeredAt).getTime();
    const endMs = new Date(call.endedAt).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      return Math.floor((endMs - startMs) / 1000);
    }
  }
  return 0;
}

/**
 * Format call talk duration into concise human-readable text (e.g. `42s`, `3m 19s`, `1h 24m`).
 */
export function formatHumanTalkDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0s';
  const clamped = Math.floor(totalSeconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

/**
 * Aggregate total time two participants have talked across audio and video calls in a conversation.
 */
export function summarizeConversationTalkTime(
  callLogs: ReadonlyArray<TalkDurationCallLike>,
): ConversationTalkSummary {
  let totalSeconds = 0;
  let audioSeconds = 0;
  let videoSeconds = 0;
  let answeredCalls = 0;

  for (const call of callLogs) {
    const secs = resolveCallDurationSeconds(call);
    const wasAnswered = call.callStatus === 'completed' || secs > 0;
    if (wasAnswered) {
      answeredCalls += 1;
      totalSeconds += secs;
      if (call.callType === 'video') {
        videoSeconds += secs;
      } else {
        audioSeconds += secs;
      }
    }
  }

  const parts: string[] = [];
  if (audioSeconds > 0 && videoSeconds > 0) {
    parts.push(`Voice ${formatHumanTalkDuration(audioSeconds)}`);
    parts.push(`Video ${formatHumanTalkDuration(videoSeconds)}`);
  }

  return {
    totalSeconds,
    audioSeconds,
    videoSeconds,
    answeredCalls,
    totalCalls: callLogs.length,
    formattedTotal: formatHumanTalkDuration(totalSeconds),
    formattedBreakdown: parts.join(' · '),
  };
}

export function formatRemainingCountdown(expiresAtIso: string | null | undefined, nowMs = Date.now()): string {
  if (!expiresAtIso) return '';
  const target = new Date(expiresAtIso).getTime();
  const remMs = target - nowMs;
  if (remMs <= 0) return 'Expired';
  const secs = Math.ceil(remMs / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.ceil(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function getRemainingEditMs(sentAtIso: string | null | undefined, nowMs = Date.now()): number {
  if (!sentAtIso) return 0;
  const sentMs = new Date(sentAtIso).getTime();
  if (Number.isNaN(sentMs)) return 0;
  return Math.max(0, sentMs + MESSAGE_EDIT_WINDOW_MS - nowMs);
}

export function canEditMessage(params: {
  senderId: string;
  myUserId: string | null | undefined;
  sentAt: string;
  deletedAt: string | null;
  expiredAt: string | null;
  isDeletedForEveryone?: boolean;
  nowMs?: number;
}): boolean {
  if (!params.myUserId || params.senderId !== params.myUserId) return false;
  if (params.deletedAt || params.expiredAt || params.isDeletedForEveryone) return false;
  return getRemainingEditMs(params.sentAt, params.nowMs) > 0;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
