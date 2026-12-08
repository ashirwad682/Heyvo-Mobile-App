/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  PictureInPicture2,
  Video,
  VideoOff,
} from 'lucide-react-native';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';
import {
  clampMobilePipPoint,
  cornerToMobilePoint,
  getMobilePipDimensions,
  hasLiveRtcVideoTrack,
  snapMobilePipCorner,
  type MobilePipCorner,
} from '../services/floatingPipUtils';
import { getPrimaryDisplayName } from '../utils/profile';
import { formatDurationClock } from '../utils/time';
import { AvatarBadge } from './GlassPrimitives';

function getRtcViewComponent(): React.ComponentType<{
  streamURL: string;
  objectFit?: 'contain' | 'cover';
  mirror?: boolean;
  zOrder?: number;
  style?: object;
}> | null {
  try {
    return require('react-native-webrtc').RTCView ?? null;
  } catch {
    return null;
  }
}

export interface ActiveCallBannerProps {
  onCompactLayoutChange?: (reserved: boolean) => void;
}

export const ActiveCallBanner: React.FC<ActiveCallBannerProps> = ({ onCompactLayoutChange }) => {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const palette = useThemeStore((s) => s.palette);

  const activeCall = useCallStore((s) => s.activeCall);
  const serverClockOffsetMs = useCallStore((s) => s.serverClockOffsetMs);
  const inSystemPip = useCallStore((s) => s.inSystemPip);
  const pendingVideoUpgrade = useCallStore((s) => s.pendingVideoUpgrade);
  const videoViewSwapped = useCallStore((s) => s.videoViewSwapped);
  const toggleVideoViewSwap = useCallStore((s) => s.toggleVideoViewSwap);
  const toggleMute = useCallStore((s) => s.toggleMute);
  const endActiveCall = useCallStore((s) => s.endActiveCall);
  const acceptVideoUpgrade = useCallStore((s) => s.acceptVideoUpgrade);
  const declineVideoUpgrade = useCallStore((s) => s.declineVideoUpgrade);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [ending, setEnding] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [corner, setCorner] = useState<MobilePipCorner>('bottom-right');
  const swapAnim = useRef(new Animated.Value(1)).current;
  const tapSwapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSurfaceTapAtRef = useRef(0);

  const RtcView = useMemo(() => getRtcViewComponent(), []);

  const pipDims = useMemo(
    () => getMobilePipDimensions('standard', windowWidth, windowHeight),
    [windowWidth, windowHeight],
  );

  const safeInsets = useMemo(
    () => ({
      top: insets.top,
      right: insets.right,
      bottom: insets.bottom,
      left: insets.left,
    }),
    [insets.top, insets.right, insets.bottom, insets.left],
  );

  const pan = useRef(
    new Animated.ValueXY(
      cornerToMobilePoint('bottom-right', pipDims.width, pipDims.height, windowWidth, windowHeight, safeInsets),
    ),
  ).current;
  const currentPosRef = useRef(
    cornerToMobilePoint('bottom-right', pipDims.width, pipDims.height, windowWidth, windowHeight, safeInsets),
  );
  const dragOriginRef = useRef(currentPosRef.current);
  const pipContextRef = useRef({
    pipWidth: pipDims.width,
    pipHeight: pipDims.height,
    windowWidth,
    windowHeight,
    safeInsets,
  });

  pipContextRef.current = {
    pipWidth: pipDims.width,
    pipHeight: pipDims.height,
    windowWidth,
    windowHeight,
    safeInsets,
  };

  useEffect(() => {
    const id = pan.addListener((val) => {
      currentPosRef.current = { x: val.x, y: val.y };
    });
    return () => {
      pan.removeListener(id);
      if (tapSwapTimerRef.current) {
        clearTimeout(tapSwapTimerRef.current);
        tapSwapTimerRef.current = null;
      }
    };
  }, [pan]);

  // Reset UI toggles when a new call session begins
  useEffect(() => {
    setMinimized(false);
    setEnding(false);
  }, [activeCall?.callId]);

  // Keep anchored corner pinned smoothly on size/orientation changes
  useEffect(() => {
    const target = cornerToMobilePoint(
      corner,
      pipDims.width,
      pipDims.height,
      windowWidth,
      windowHeight,
      safeInsets,
    );
    currentPosRef.current = target;
    Animated.spring(pan, {
      toValue: target,
      useNativeDriver: false,
      friction: 7,
      tension: 80,
    }).start();
  }, [corner, pipDims.width, pipDims.height, windowWidth, windowHeight, safeInsets, pan]);

  useEffect(() => {
    if (
      !activeCall?.connectedAt ||
      (activeCall.status !== 'connected' && activeCall.status !== 'reconnecting')
    ) {
      setElapsedSec(0);
      return;
    }
    const base = Date.parse(activeCall.connectedAt);
    if (!Number.isFinite(base)) {
      setElapsedSec(0);
      return;
    }
    const tick = () =>
      setElapsedSec(Math.max(0, Math.floor((Date.now() + serverClockOffsetMs - base) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCall?.connectedAt, activeCall?.status, serverClockOffsetMs]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gs) =>
          Math.abs(gs.dx) > 6 || Math.abs(gs.dy) > 6,
        onPanResponderGrant: () => {
          pan.stopAnimation();
          dragOriginRef.current = { ...currentPosRef.current };
        },
        onPanResponderMove: (_evt, gs) => {
          const ctx = pipContextRef.current;
          const clamped = clampMobilePipPoint(
            dragOriginRef.current.x + gs.dx,
            dragOriginRef.current.y + gs.dy,
            ctx.pipWidth,
            ctx.pipHeight,
            ctx.windowWidth,
            ctx.windowHeight,
            ctx.safeInsets,
          );
          pan.setValue(clamped);
        },
        onPanResponderRelease: (_evt, gs) => {
          const ctx = pipContextRef.current;
          const projectedX = dragOriginRef.current.x + gs.dx + gs.vx * 40;
          const projectedY = dragOriginRef.current.y + gs.dy + gs.vy * 40;
          const snapped = snapMobilePipCorner(
            projectedX,
            projectedY,
            ctx.pipWidth,
            ctx.pipHeight,
            ctx.windowWidth,
            ctx.windowHeight,
            ctx.safeInsets,
          );
          setCorner(snapped.corner);
          Animated.spring(pan, {
            toValue: { x: snapped.x, y: snapped.y },
            useNativeDriver: false,
            friction: 7,
            tension: 75,
          }).start();
        },
        onPanResponderTerminate: () => {
          const ctx = pipContextRef.current;
          const snapped = snapMobilePipCorner(
            currentPosRef.current.x,
            currentPosRef.current.y,
            ctx.pipWidth,
            ctx.pipHeight,
            ctx.windowWidth,
            ctx.windowHeight,
            ctx.safeInsets,
          );
          setCorner(snapped.corner);
          Animated.spring(pan, {
            toValue: { x: snapped.x, y: snapped.y },
            useNativeDriver: false,
            friction: 7,
            tension: 75,
          }).start();
        },
      }),
    [pan],
  );

  const isOnFullCallRoute = pathname.startsWith('/call/');
  const isVideoMode = Boolean(
    activeCall &&
      (activeCall.callType === 'video' ||
        activeCall.screenSharing ||
        activeCall.peerScreenSharing),
  );
  const isCompactTopBannerVisible = Boolean(
    activeCall && !inSystemPip && !isOnFullCallRoute && (!isVideoMode || minimized),
  );

  useEffect(() => {
    onCompactLayoutChange?.(isCompactTopBannerVisible);
    return () => {
      onCompactLayoutChange?.(false);
    };
  }, [isCompactTopBannerVisible, onCompactLayoutChange]);

  if (!activeCall) return null;

  // When in full call screen outside system OS PiP, the call screen itself renders full UI
  if (isOnFullCallRoute && !inSystemPip) return null;

  // When in full call screen inside system OS PiP, let full call screen render system PiP
  if (isOnFullCallRoute && inSystemPip) return null;

  const isReconnecting =
    activeCall.status === 'reconnecting' ||
    activeCall.peerReconnecting ||
    activeCall.recoveringConnection;

  const statusText = isReconnecting
    ? 'Reconnecting…'
    : activeCall.status === 'connected' && activeCall.connectedAt
      ? formatDurationClock(elapsedSec)
      : activeCall.direction === 'incoming' &&
          (activeCall.status === 'initiating' || activeCall.status === 'ringing')
        ? 'Incoming call…'
        : activeCall.status === 'ringing'
          ? 'Ringing…'
          : activeCall.status === 'initiating'
            ? 'Calling…'
            : 'Connecting…';

  const qualityDotColor = isReconnecting
    ? '#F59E0B'
    : activeCall.quality.quality === 'poor'
      ? '#EF4444'
      : activeCall.connectedAt
        ? '#10B981'
        : '#38BDF8';

  const peerName = getPrimaryDisplayName(activeCall.peer);
  const remoteRev = activeCall.remoteVideoRevision ?? 0;
  const hasRemoteVideo =
    !isReconnecting &&
    !activeCall.peerVideoStalled &&
    hasLiveRtcVideoTrack(activeCall.remoteStream);

  const localPreviewStream =
    activeCall.screenSharing && activeCall.screenStream
      ? activeCall.screenStream
      : activeCall.localStream;
  const hasLocalVideo =
    (Boolean(activeCall.screenSharing) || Boolean(activeCall.cameraEnabled)) &&
    hasLiveRtcVideoTrack(localPreviewStream);

  const openFullCall = () => {
    if (tapSwapTimerRef.current) {
      clearTimeout(tapSwapTimerRef.current);
      tapSwapTimerRef.current = null;
    }
    router.push(`/call/${activeCall.callType}/${activeCall.callId}`);
  };

  const handleSwapParticipants = () => {
    toggleVideoViewSwap();
    swapAnim.setValue(0.92);
    Animated.spring(swapAnim, {
      toValue: 1,
      useNativeDriver: false,
      friction: 8,
      tension: 120,
    }).start();
  };

  const handleFloatingSurfacePress = () => {
    const now = Date.now();
    if (now - lastSurfaceTapAtRef.current < 260) {
      lastSurfaceTapAtRef.current = 0;
      openFullCall();
      return;
    }
    lastSurfaceTapAtRef.current = now;
    if (tapSwapTimerRef.current) {
      clearTimeout(tapSwapTimerRef.current);
    }
    tapSwapTimerRef.current = setTimeout(() => {
      tapSwapTimerRef.current = null;
      handleSwapParticipants();
    }, 240);
  };

  const handleEnd = () => {
    if (ending) return;
    setEnding(true);
    void endActiveCall('hangup').finally(() => setEnding(false));
  };

  const isViewingPeerChat = pathname === `/chat/${activeCall.conversationId}`;

  // When Android system OS Picture-in-Picture shrinks the activity while user was browsing chat,
  // fill the small OS PiP window cleanly with prominent + compact participant video matching swap state.
  if (inSystemPip) {
    const sysMainIsLocal = videoViewSwapped;
    return (
      <View
        style={[StyleSheet.absoluteFill, styles.systemPipOverlay]}
        pointerEvents="none"
        testID="system-pip-video-surface"
      >
        {sysMainIsLocal ? (
          hasLocalVideo && RtcView ? (
            <RtcView
              key={`sys-pip-local-main-${activeCall.callId}-${activeCall.screenSharing ? 'scr' : 'cam'}`}
              streamURL={localPreviewStream.toURL()}
              objectFit={activeCall.screenSharing ? 'contain' : 'cover'}
              mirror={!Boolean(activeCall.screenSharing)}
              zOrder={0}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <LinearGradient colors={['#09142B', '#112246']} style={styles.systemPipFallback}>
              <VideoOff size={20} color="rgba(255,255,255,0.75)" />
              <Text style={styles.systemPipName} numberOfLines={1}>
                Camera off
              </Text>
            </LinearGradient>
          )
        ) : hasRemoteVideo && RtcView ? (
          <RtcView
            key={`sys-pip-remote-main-${activeCall.callId}-${remoteRev}-${activeCall.peerScreenSharing ? 'contain' : 'cover'}`}
            streamURL={activeCall.remoteStream.toURL()}
            objectFit={activeCall.peerScreenSharing ? 'contain' : 'cover'}
            zOrder={0}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <LinearGradient colors={['#09142B', '#112246']} style={styles.systemPipFallback}>
            <AvatarBadge
              username={activeCall.peer.username}
              displayName={activeCall.peer.displayName}
              avatarUrl={activeCall.peer.avatarUrl}
              size={42}
            />
            <Text style={styles.systemPipName} numberOfLines={1}>
              {peerName}
            </Text>
            <Text style={styles.systemPipStatus}>{statusText}</Text>
          </LinearGradient>
        )}

        {sysMainIsLocal ? (
          <View style={styles.systemPipLocalBox}>
            {hasRemoteVideo && RtcView ? (
              <RtcView
                key={`sys-pip-remote-inset-${activeCall.callId}-${remoteRev}-${activeCall.peerScreenSharing ? 'contain' : 'cover'}`}
                streamURL={activeCall.remoteStream.toURL()}
                objectFit={activeCall.peerScreenSharing ? 'contain' : 'cover'}
                zOrder={1}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <View style={[styles.pipLocalOff, { padding: 4 }]}>
                <AvatarBadge
                  username={activeCall.peer.username}
                  displayName={activeCall.peer.displayName}
                  avatarUrl={activeCall.peer.avatarUrl}
                  size={24}
                />
              </View>
            )}
          </View>
        ) : hasLocalVideo && RtcView ? (
          <View style={styles.systemPipLocalBox}>
            <RtcView
              key={`sys-pip-local-inset-${activeCall.callId}-${activeCall.screenSharing ? 'scr' : 'cam'}`}
              streamURL={localPreviewStream.toURL()}
              objectFit={activeCall.screenSharing ? 'contain' : 'cover'}
              mirror={!Boolean(activeCall.screenSharing)}
              zOrder={1}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : null}
      </View>
    );
  }

  // Compact HUD Pill Mode: Renders in-flow above app routes so chat headers stay visible and tappable
  if (!isVideoMode || minimized) {
    return (
      <View
        style={[
          styles.wrapper,
          {
            paddingTop: insets.top + 6,
            paddingBottom: 6,
            backgroundColor: palette.bgPrimary,
          },
        ]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={openFullCall}
          style={[
            styles.banner,
            {
              backgroundColor:
                palette.mode === 'dark'
                  ? 'rgba(13, 27, 56, 0.94)'
                  : 'rgba(255, 255, 255, 0.95)',
              borderColor: isReconnecting
                ? 'rgba(245, 158, 11, 0.45)'
                : palette.glassAccentBorder,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Active ${activeCall.callType} call with ${peerName}, ${statusText}. Tap to return.`}
          testID="mobile-active-call-banner"
        >
          <LinearGradient
            colors={
              isReconnecting
                ? ['rgba(245, 158, 11, 0.16)', 'rgba(245, 158, 11, 0.04)']
                : ['rgba(16, 185, 129, 0.15)', 'rgba(59, 130, 246, 0.08)']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />

          <View style={styles.leftRow}>
            <View style={styles.avatarWrap}>
              <AvatarBadge
                username={activeCall.peer.username}
                displayName={activeCall.peer.displayName}
                avatarUrl={activeCall.peer.avatarUrl}
                size={36}
              />
              <View
                style={[
                  styles.liveDot,
                  {
                    backgroundColor: qualityDotColor,
                    borderColor: palette.mode === 'dark' ? '#0D1B38' : '#FFFFFF',
                  },
                ]}
              />
            </View>

            <View style={styles.metaCol}>
              <View style={styles.nameRow}>
                <Text style={[styles.peerName, { color: palette.textPrimary }]} numberOfLines={1}>
                  {peerName}
                </Text>
                {activeCall.peerMuted ? (
                  <View
                    style={styles.bannerMutedBadge}
                    testID="mobile-banner-peer-muted-icon"
                    accessibilityLabel={`${peerName} is muted`}
                  >
                    <MicOff size={10} color="#EF4444" />
                  </View>
                ) : null}
                <View style={[styles.typeBadge, { backgroundColor: palette.primarySoft }]}>
                  {isVideoMode ? (
                    <Video size={10} color={palette.primary} />
                  ) : (
                    <Phone size={10} color={palette.primary} />
                  )}
                  <Text style={[styles.typeText, { color: palette.primary }]}>
                    {activeCall.peerScreenSharing || activeCall.screenSharing
                      ? 'Screen'
                      : isVideoMode
                        ? 'Video'
                        : 'Audio'}
                  </Text>
                </View>
              </View>

              <Text
                style={[
                  styles.statusText,
                  {
                    color: isReconnecting
                      ? '#F59E0B'
                      : activeCall.connectedAt
                        ? palette.success
                        : palette.textMuted,
                  },
                ]}
                numberOfLines={1}
              >
                {statusText} • Tap to return
              </Text>
            </View>
          </View>

          <View style={styles.actionsRow}>
            {isVideoMode ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  setMinimized(false);
                }}
                hitSlop={6}
                style={[styles.actionBtn, { backgroundColor: palette.primarySoft }]}
                accessibilityRole="button"
                accessibilityLabel="Restore floating video window"
                testID="mobile-pip-restore-btn"
              >
                <PictureInPicture2 size={15} color={palette.primary} />
              </Pressable>
            ) : null}

            {!isViewingPeerChat ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  router.push(`/chat/${activeCall.conversationId}`);
                }}
                hitSlop={6}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor:
                      palette.mode === 'dark'
                        ? 'rgba(255,255,255,0.1)'
                        : 'rgba(15,23,42,0.06)',
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Open chat conversation"
              >
                <MessageSquare size={15} color={palette.textPrimary} />
              </Pressable>
            ) : null}

            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                toggleMute();
              }}
              hitSlop={6}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: activeCall.muted
                    ? palette.errorSoft
                    : palette.mode === 'dark'
                      ? 'rgba(255,255,255,0.1)'
                      : 'rgba(15,23,42,0.06)',
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={activeCall.muted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {activeCall.muted ? (
                <MicOff size={15} color={palette.error} />
              ) : (
                <Mic size={15} color={palette.textPrimary} />
              )}
            </Pressable>

            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                handleEnd();
              }}
              hitSlop={6}
              disabled={ending}
              style={[styles.endBtn, { backgroundColor: palette.error }]}
              accessibilityRole="button"
              accessibilityLabel="End active call"
            >
              <PhoneOff size={15} color="#FFFFFF" />
            </Pressable>
          </View>
        </Pressable>

        {pendingVideoUpgrade?.direction === 'incoming' &&
        pendingVideoUpgrade.callId === activeCall.callId ? (
          <View
            style={[
              styles.upgradeConsentRow,
              {
                backgroundColor:
                  palette.mode === 'dark'
                    ? 'rgba(15, 23, 42, 0.96)'
                    : 'rgba(255, 255, 255, 0.96)',
                borderColor: palette.glassAccentBorder,
              },
            ]}
          >
            <Video size={14} color={palette.primary} />
            <Text style={[styles.upgradeConsentText, { color: palette.textPrimary }]} numberOfLines={1}>
              {peerName} invites you to video
            </Text>
            <Pressable
              onPress={() => void declineVideoUpgrade()}
              style={[styles.upgradeDeclineChip, { backgroundColor: palette.errorSoft }]}
              accessibilityRole="button"
              accessibilityLabel="Decline video upgrade"
            >
              <Text style={[styles.upgradeChipText, { color: palette.error }]}>Decline</Text>
            </Pressable>
            <Pressable
              onPress={() => void acceptVideoUpgrade()}
              style={[styles.upgradeAcceptChip, { backgroundColor: palette.primary }]}
              accessibilityRole="button"
              accessibilityLabel="Accept video upgrade"
            >
              <Text style={[styles.upgradeChipText, { color: '#FFFFFF' }]}>Accept</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  // Floating Dual-Video PiP Window (tap either participant video to swap, drag corners, double-tap to expand)
  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        styles.pipWindow,
        {
          width: pipDims.width,
          height: pipDims.height,
          transform: [{ translateX: pan.x }, { translateY: pan.y }, { scale: swapAnim }],
          borderColor: isReconnecting
            ? 'rgba(245, 158, 11, 0.55)'
            : 'rgba(255, 255, 255, 0.24)',
        },
      ]}
      testID="mobile-floating-video-pip"
    >
      <Pressable
        onPress={handleFloatingSurfacePress}
        style={styles.pipTouchSurface}
        accessibilityRole="button"
        accessibilityLabel={`Floating video call with ${peerName}. Tap either video to swap, drag to move, or double tap to return to full screen.`}
        testID="mobile-pip-main-surface"
      >
        {/* Prominent Video Layer (Remote by default, Local when swapped) */}
        {videoViewSwapped ? (
          hasLocalVideo && RtcView ? (
            <RtcView
              key={`pip-local-main-${activeCall.callId}-${activeCall.screenSharing ? 'scr' : 'cam'}`}
              streamURL={localPreviewStream.toURL()}
              objectFit="contain"
              mirror={!Boolean(activeCall.screenSharing)}
              zOrder={0}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <LinearGradient
              colors={['#0A152C', '#112244', '#081022']}
              style={styles.pipFallback}
            >
              <VideoOff size={22} color="rgba(255,255,255,0.75)" />
              <Text style={styles.pipFallbackStatus} numberOfLines={1}>
                Camera off
              </Text>
            </LinearGradient>
          )
        ) : hasRemoteVideo && RtcView ? (
          <RtcView
            key={`pip-remote-main-${activeCall.callId}-${remoteRev}`}
            streamURL={activeCall.remoteStream.toURL()}
            objectFit="contain"
            zOrder={0}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <LinearGradient
            colors={['#0A152C', '#112244', '#081022']}
            style={styles.pipFallback}
          >
            <AvatarBadge
              username={activeCall.peer.username}
              displayName={activeCall.peer.displayName}
              avatarUrl={activeCall.peer.avatarUrl}
              size={48}
            />
            <Text style={styles.pipFallbackStatus} numberOfLines={1}>
              {peerName}
            </Text>
          </LinearGradient>
        )}

        {/* Smaller Interactive Inset Tile (Local by default, Remote when swapped) */}
        {activeCall.peerMuted ? (
          <View
            style={styles.pipPeerMutedPill}
            pointerEvents="none"
            testID="mobile-pip-peer-muted-icon"
          >
            <MicOff size={12} color="#FCA5A5" />
          </View>
        ) : null}
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            if (tapSwapTimerRef.current) {
              clearTimeout(tapSwapTimerRef.current);
              tapSwapTimerRef.current = null;
            }
            handleSwapParticipants();
          }}
          style={[styles.pipLocalTile, { width: 52, height: 72 }]}
          accessibilityRole="button"
          accessibilityLabel="Swap main and small video views in floating PiP"
          testID="mobile-pip-swap-tile-btn"
        >
          {videoViewSwapped ? (
            hasRemoteVideo && RtcView ? (
              <RtcView
                key={`pip-remote-inset-${activeCall.callId}-${remoteRev}`}
                streamURL={activeCall.remoteStream.toURL()}
                objectFit="contain"
                zOrder={1}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <View style={[styles.pipLocalOff, { paddingHorizontal: 4 }]}>
                <AvatarBadge
                  username={activeCall.peer.username}
                  displayName={activeCall.peer.displayName}
                  avatarUrl={activeCall.peer.avatarUrl}
                  size={28}
                />
                <Text
                  numberOfLines={1}
                  style={{ color: '#E2E8F0', fontSize: 9, fontWeight: '600', marginTop: 3 }}
                >
                  {peerName}
                </Text>
              </View>
            )
          ) : hasLocalVideo && RtcView ? (
            <RtcView
              key={`pip-local-inset-${activeCall.callId}-${activeCall.screenSharing ? 'scr' : 'cam'}`}
              streamURL={localPreviewStream.toURL()}
              objectFit="contain"
              mirror={!Boolean(activeCall.screenSharing)}
              zOrder={1}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={styles.pipLocalOff}>
              <VideoOff size={12} color="rgba(255,255,255,0.68)" />
            </View>
          )}
        </Pressable>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    paddingHorizontal: 12,
    zIndex: 900,
    alignItems: 'center',
  },
  banner: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  avatarWrap: {
    position: 'relative',
  },
  liveDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
  },
  metaCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  peerName: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  typeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginLeft: 8,
  },
  actionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endBtn: {
    width: 34,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipWindow: {
    position: 'absolute',
    left: 0,
    top: 0,
    zIndex: 950,
    borderRadius: 18,
    borderWidth: 1.5,
    backgroundColor: '#09142B',
    overflow: 'hidden',
    shadowColor: '#020617',
    shadowOpacity: 0.48,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 22,
  },
  pipTouchSurface: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  pipFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  pipFallbackStatus: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  pipLocalTile: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: '#0D1B38',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipLocalOff: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerMutedBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipPeerMutedPill: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  systemPipOverlay: {
    zIndex: 1200,
    backgroundColor: '#081022',
  },
  systemPipFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 8,
  },
  systemPipName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  systemPipStatus: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '600',
  },
  systemPipLocalBox: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 48,
    height: 66,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    overflow: 'hidden',
    backgroundColor: '#0D1B38',
  },
  upgradeConsentRow: {
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  upgradeConsentText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
  },
  upgradeDeclineChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  upgradeAcceptChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  upgradeChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
