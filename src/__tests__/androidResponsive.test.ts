/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { describe, expect, it } from 'vitest';
import { computeResponsiveMetrics } from '../theme/responsive';

describe('Android Responsive Layout Metrics', () => {
  it('detects compact smartphones accurately', () => {
    const m = computeResponsiveMetrics(320, 568, 1);
    expect(m.isCompactPhone).toBe(true);
    expect(m.isShortScreen).toBe(true);
    expect(m.isTablet).toBe(false);
    expect(m.showSplitPane).toBe(false);
    expect(m.horizontalPadding).toBe(12);
  });

  it('keeps standard portrait phones single-pane', () => {
    const m = computeResponsiveMetrics(393, 851, 1);
    expect(m.isCompactPhone).toBe(false);
    expect(m.isTablet).toBe(false);
    expect(m.isLandscape).toBe(false);
    expect(m.showSplitPane).toBe(false);
    expect(m.horizontalPadding).toBe(16);
  });

  it('never enables tablet split-pane on landscape phones', () => {
    const m = computeResponsiveMetrics(851, 393, 1);
    expect(m.isLandscape).toBe(true);
    expect(m.isShortScreen).toBe(true);
    expect(m.isTablet).toBe(false);
    expect(m.showSplitPane).toBe(false);
  });

  it('handles large smartphones cleanly', () => {
    const m = computeResponsiveMetrics(430, 932, 1);
    expect(m.isTablet).toBe(false);
    expect(m.showSplitPane).toBe(false);
    expect(m.maxMessageBubbleWidth).toBeLessThanOrEqual(480);
  });

  it('detects unfolded foldables and tablets', () => {
    const foldable = computeResponsiveMetrics(674, 841, 1);
    expect(foldable.isTablet).toBe(true);
    expect(foldable.showSplitPane).toBe(false);

    const tablet = computeResponsiveMetrics(800, 1280, 1);
    expect(tablet.isTablet).toBe(true);
    expect(tablet.showSplitPane).toBe(true);
    expect(tablet.listPaneWidth).toBe(Math.round(800 * 0.36));
  });

  it('adapts to high system font scaling without overflowing', () => {
    const scaled = computeResponsiveMetrics(393, 851, 1.35);
    expect(scaled.isCompactPhone).toBe(true);
    expect(scaled.horizontalPadding).toBe(12);
    expect(scaled.fontScale).toBe(1.35);
  });
});
