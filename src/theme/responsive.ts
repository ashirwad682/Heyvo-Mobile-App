/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, useWindowDimensions } from 'react-native';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  fontScale: number;
  isCompactPhone: boolean;
  isShortScreen: boolean;
  isTablet: boolean;
  isFoldable: boolean;
  isLandscape: boolean;
  showSplitPane: boolean;
  listPaneWidth: number;
  maxMessageBubbleWidth: number;
  maxFormWidth: number;
  horizontalPadding: number;
}

export function computeResponsiveMetrics(
  width: number,
  height: number,
  fontScale = 1,
): ResponsiveMetrics {
  const minDim = Math.min(width, height);
  const isTablet = minDim >= 600;
  const isFoldable = !isTablet && minDim >= 520 && width >= 600;
  const isLandscape = width > height;
  const isShortScreen = height < 640;
  const isCompactPhone = width < 360 || fontScale >= 1.3;
  // Only show split pane on actual tablets (smallest dim >= 600) in wide orientation
  const showSplitPane = isTablet && width >= 768;
  const listPaneWidth = showSplitPane ? Math.min(380, Math.round(width * 0.36)) : width;
  const chatWidth = showSplitPane ? width - listPaneWidth : width;
  const maxMessageBubbleWidth = Math.min(480, Math.round(chatWidth * (isCompactPhone ? 0.84 : 0.78)));
  const maxFormWidth = isTablet ? 460 : Math.min(440, width - 32);
  const horizontalPadding = isCompactPhone ? 12 : isTablet ? 24 : 16;

  return {
    width,
    height,
    fontScale,
    isCompactPhone,
    isShortScreen,
    isTablet,
    isFoldable,
    isLandscape,
    showSplitPane,
    listPaneWidth,
    maxMessageBubbleWidth,
    maxFormWidth,
    horizontalPadding,
  };
}

export function useResponsiveLayout(): ResponsiveMetrics {
  const { width, height, fontScale } = useWindowDimensions();
  return computeResponsiveMetrics(width, height, fontScale);
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((val) => {
        if (mounted) setReduced(Boolean(val));
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (val) => {
      setReduced(Boolean(val));
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return reduced;
}
