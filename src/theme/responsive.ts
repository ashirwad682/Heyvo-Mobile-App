/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { useWindowDimensions } from 'react-native';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isCompactPhone: boolean;
  isTablet: boolean;
  isLandscape: boolean;
  showSplitPane: boolean;
  listPaneWidth: number;
  maxMessageBubbleWidth: number;
  maxFormWidth: number;
  horizontalPadding: number;
}

export function computeResponsiveMetrics(width: number, height: number): ResponsiveMetrics {
  const isCompactPhone = width < 360;
  const isTablet = Math.min(width, height) >= 600 || width >= 768;
  const isLandscape = width > height;
  const showSplitPane = width >= 768;
  const listPaneWidth = showSplitPane ? Math.min(380, Math.round(width * 0.36)) : width;
  const chatWidth = showSplitPane ? width - listPaneWidth : width;
  const maxMessageBubbleWidth = Math.min(480, Math.round(chatWidth * (isCompactPhone ? 0.84 : 0.78)));
  const maxFormWidth = isTablet ? 460 : Math.min(440, width - 32);
  const horizontalPadding = isCompactPhone ? 12 : isTablet ? 24 : 16;

  return {
    width,
    height,
    isCompactPhone,
    isTablet,
    isLandscape,
    showSplitPane,
    listPaneWidth,
    maxMessageBubbleWidth,
    maxFormWidth,
    horizontalPadding,
  };
}

export function useResponsiveLayout(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();
  return computeResponsiveMetrics(width, height);
}
