/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

export type MobilePipSize = 'compact' | 'standard' | 'large';
export type MobilePipCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface MobilePipInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MobilePipDimensions {
  width: number;
  height: number;
}

export interface MobilePipPoint {
  x: number;
  y: number;
}

const PORTRAIT_PRESETS: Record<MobilePipSize, MobilePipDimensions> = {
  compact: { width: 146, height: 196 },
  standard: { width: 178, height: 240 },
  large: { width: 222, height: 298 },
};

const LANDSCAPE_PRESETS: Record<MobilePipSize, MobilePipDimensions> = {
  compact: { width: 196, height: 128 },
  standard: { width: 246, height: 158 },
  large: { width: 304, height: 196 },
};

export function nextMobilePipSize(current: MobilePipSize): MobilePipSize {
  if (current === 'compact') return 'standard';
  if (current === 'standard') return 'large';
  return 'compact';
}

export function getMobilePipDimensions(
  size: MobilePipSize,
  windowWidth: number,
  windowHeight: number,
): MobilePipDimensions {
  const isLandscape = windowWidth > windowHeight;
  const preset = (isLandscape ? LANDSCAPE_PRESETS : PORTRAIT_PRESETS)[size] || PORTRAIT_PRESETS.standard;
  const maxWidth = Math.max(132, Math.floor(windowWidth * (isLandscape ? 0.42 : 0.62)));
  const maxHeight = Math.max(118, Math.floor(windowHeight * (isLandscape ? 0.56 : 0.46)));
  const width = Math.min(preset.width, maxWidth);
  const scaledHeight = Math.round((width / preset.width) * preset.height);
  const height = Math.min(scaledHeight, maxHeight);
  return { width, height };
}

export function getMobileSafeBounds(
  pipWidth: number,
  pipHeight: number,
  windowWidth: number,
  windowHeight: number,
  insets: MobilePipInsets,
): { minX: number; maxX: number; minY: number; maxY: number } {
  const minX = Math.max(10, insets.left + 10);
  const maxX = Math.max(minX, windowWidth - pipWidth - Math.max(10, insets.right + 10));
  const minY = Math.max(10, insets.top + 8);
  const maxY = Math.max(minY, windowHeight - pipHeight - Math.max(14, insets.bottom + 14));
  return { minX, maxX, minY, maxY };
}

export function clampMobilePipPoint(
  x: number,
  y: number,
  pipWidth: number,
  pipHeight: number,
  windowWidth: number,
  windowHeight: number,
  insets: MobilePipInsets,
): MobilePipPoint {
  const { minX, maxX, minY, maxY } = getMobileSafeBounds(
    pipWidth,
    pipHeight,
    windowWidth,
    windowHeight,
    insets,
  );
  return {
    x: Math.min(Math.max(minX, Math.round(x)), Math.round(maxX)),
    y: Math.min(Math.max(minY, Math.round(y)), Math.round(maxY)),
  };
}

export function cornerToMobilePoint(
  corner: MobilePipCorner,
  pipWidth: number,
  pipHeight: number,
  windowWidth: number,
  windowHeight: number,
  insets: MobilePipInsets,
): MobilePipPoint {
  const { minX, maxX, minY, maxY } = getMobileSafeBounds(
    pipWidth,
    pipHeight,
    windowWidth,
    windowHeight,
    insets,
  );

  switch (corner) {
    case 'top-left':
      return { x: minX, y: minY };
    case 'top-right':
      return { x: maxX, y: minY };
    case 'bottom-left':
      return { x: minX, y: maxY };
    case 'bottom-right':
    default:
      return { x: maxX, y: maxY };
  }
}

export function snapMobilePipCorner(
  x: number,
  y: number,
  pipWidth: number,
  pipHeight: number,
  windowWidth: number,
  windowHeight: number,
  insets: MobilePipInsets,
): { corner: MobilePipCorner; x: number; y: number } {
  const centerX = x + pipWidth / 2;
  const centerY = y + pipHeight / 2;
  const isRight = centerX >= windowWidth / 2;
  const isBottom = centerY >= windowHeight / 2;

  const corner: MobilePipCorner =
    isBottom && isRight
      ? 'bottom-right'
      : isBottom
        ? 'bottom-left'
        : isRight
          ? 'top-right'
          : 'top-left';

  const coords = cornerToMobilePoint(
    corner,
    pipWidth,
    pipHeight,
    windowWidth,
    windowHeight,
    insets,
  );
  return { corner, ...coords };
}

export function hasLiveRtcVideoTrack(stream: any): boolean {
  if (!stream || typeof stream.toURL !== 'function') return false;
  if (typeof stream.getVideoTracks !== 'function') return true;
  const tracks = stream.getVideoTracks();
  if (!Array.isArray(tracks) || tracks.length === 0) return false;
  return tracks.some((t: any) => {
    const isLive = t?.readyState === undefined || t.readyState === 'live';
    const isEnabled = t?.enabled !== false;
    const notMuted = t?.muted !== true;
    return isLive && isEnabled && notMuted;
  });
}
