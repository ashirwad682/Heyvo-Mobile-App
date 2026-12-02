/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatHumanTalkDuration,
  resolveCallDurationSeconds,
  summarizeConversationTalkTime,
} from '../utils/time';

const mobileRoot = path.resolve(__dirname, '../..');

describe('Chat Talk Time Calculation & Formatting', () => {
  it('formats talk durations cleanly across seconds, minutes, hours, and edge inputs', () => {
    expect(formatHumanTalkDuration(0)).toBe('0s');
    expect(formatHumanTalkDuration(-12)).toBe('0s');
    expect(formatHumanTalkDuration(Number.NaN)).toBe('0s');
    expect(formatHumanTalkDuration(42)).toBe('42s');
    expect(formatHumanTalkDuration(120)).toBe('2m');
    expect(formatHumanTalkDuration(199)).toBe('3m 19s');
    expect(formatHumanTalkDuration(3600)).toBe('1h');
    expect(formatHumanTalkDuration(5040)).toBe('1h 24m');
  });

  it('recovers call duration from answeredAt/endedAt when completed durationSeconds is missing', () => {
    expect(
      resolveCallDurationSeconds({
        callStatus: 'completed',
        durationSeconds: 0,
        answeredAt: '2026-12-02T10:00:00.000Z',
        endedAt: '2026-12-02T10:02:15.000Z',
      }),
    ).toBe(135);

    expect(
      resolveCallDurationSeconds({
        callStatus: 'missed',
        durationSeconds: 0,
        answeredAt: null,
        endedAt: '2026-12-02T10:02:15.000Z',
      }),
    ).toBe(0);
  });

  it('aggregates total talk time, audio/video breakdown, and unanswered calls in a chat', () => {
    const mixedCalls = summarizeConversationTalkTime([
      { callType: 'audio', callStatus: 'missed', durationSeconds: 0 },
      { callType: 'audio', callStatus: 'cancelled', durationSeconds: 0 },
      { callType: 'audio', callStatus: 'completed', durationSeconds: 199 },
      { callType: 'video', callStatus: 'completed', durationSeconds: 85 },
    ]);

    expect(mixedCalls.totalCalls).toBe(4);
    expect(mixedCalls.answeredCalls).toBe(2);
    expect(mixedCalls.audioSeconds).toBe(199);
    expect(mixedCalls.videoSeconds).toBe(85);
    expect(mixedCalls.totalSeconds).toBe(284);
    expect(mixedCalls.formattedTotal).toBe('4m 44s');
    expect(mixedCalls.formattedBreakdown).toBe('Voice 3m 19s · Video 1m 25s');

    const onlyMissed = summarizeConversationTalkTime([
      { callType: 'audio', callStatus: 'missed', durationSeconds: 0 },
      { callType: 'audio', callStatus: 'cancelled', durationSeconds: 0 },
    ]);
    expect(onlyMissed.totalSeconds).toBe(0);
    expect(onlyMissed.answeredCalls).toBe(0);
    expect(onlyMissed.formattedTotal).toBe('0s');
    expect(onlyMissed.formattedBreakdown).toBe('');
  });

  it('renders both total talk-time summary and per-call talk duration inside ChatThreadView', () => {
    const src = fs.readFileSync(path.join(mobileRoot, 'src/components/ChatThreadView.tsx'), 'utf8');
    expect(src).toContain('summarizeConversationTalkTime');
    expect(src).toContain('Talked together · {talkSummary.formattedTotal}');
    expect(src).toContain('resolveCallDurationSeconds');
    expect(src).toContain('formatHumanTalkDuration(durationSec)');
    expect(src).toContain('0s talked');
  });
});
