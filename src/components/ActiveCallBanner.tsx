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
  Expand,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  Video,
  VideoOff,
} from 'lucide-react-native';
import { useCallStore } from '../store/useCallStore';
import { useThemeStore } from '../store/useThemeStore';
import {
  cornerToMobilePoint,
  getMobilePipDimensions,
  hasLiveRtcVideoTrack,
  nextMobilePipSize,
  snapMobilePipCorner,
  type MobilePipCorner,
  type MobilePipSize,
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

export const ActiveCallBanner: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const palette = useThemeStore((s) => s.palette);

  const activeCall = useCallStore((s) => s.activeCall);
  const inSystemPip = useCallStore((s) => s.inSystemPip);
  const toggleMute = useCallStore((s) => s.toggleMute);
  const toggleCamera = useCallStore((s) => s.toggleCamera);
  const switchCamera = useCallStore((s) => s.switchCamera);
  const endActiveCall = useCallStore((s) => s.endActiveCall);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [ending, setEnding] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [pipSize, setPipSize] = useState<MobilePipSize>('standard');
  const [corner, setCorner] = useState<MobilePipCorner>('bottom-right');
  const [isFrontCamera, setIsFrontCamera] = useState(true);

  const RtcView = useMemo(() => getRtcViewComponent(), []);

  const pipDims = useMemo(
    () => getMobilePipDimensions(pipSize, windowWidth, windowHeight),
    [pipSize, windowWidth, windowHeight],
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
  const lastTapRef = useRef(0);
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
    return () => pan.removeListener(id);
  }, [pan]);

  // Reset UI toggles when a new call session begins
  useEffect(() => {
    setMinimized(false);
    setEnding(false);
    setIsFrontCamera(true);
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
    if (!activeCall?.connectedAt) {
      setElapsedSec(0);
      return;
    }
    const base = new Date(activeCall.connectedAt).getTime();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - base) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCall?.connectedAt]);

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
          const nextX = dragOriginRef.current.x + gs.dx;
          const nextY = dragOriginRef.current.y + gs.dy;
          pan.setValue({ x: nextX, y: nextY });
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

  if (!activeCall) return null;

  const isOnFullCallRoute = pathname.startsWith('/call/');
  // When in full call screen outside system OS PiP, the call screen itself renders full UI
  if (isOnFullCallRoute && !inSystemPip) return null;

  const isVideoMode =
    activeCall.callType === 'video' ||
    Boolean(activeCall.screenSharing) ||
    Boolean(activeCall.peerScreenSharing);

  // When in full call screen inside system OS PiP, let full call screen render system PiP
  if (isOnFullCallRoute && inSystemPip) return null;

  const isReconnecting =
    activeCall.status === 'reconnecting' ||
    activeCall.peerReconnecting ||
    activeCall.recoveringConnection;

  const statusText = isReconnecting
    ? 'Reconnecting…'
    : activeCall.connectedAt
      ? formatDurationClock(elapsedSec)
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
    !isReconnecting && hasLiveRtcVideoTrack(activeCall.remoteStream);

  const localPreviewStream =
    activeCall.screenSharing && activeCall.screenStream
      ? activeCall.screenStream
      : activeCall.localStream;
  const hasLocalVideo =
    (Boolean(activeCall.screenSharing) || Boolean(activeCall.cameraEnabled)) &&
    hasLiveRtcVideoTrack(localPreviewStream);

  const openFullCall = () => {
    router.push(`/call/${activeCall.callType}/${activeCall.callId}`);
  };

  const handleVideoSurfaceTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      openFullCall();
    }
    lastTapRef.current = now;
  };

  const handleFlipCamera = () => {
    setIsFrontCamera((prev) => !prev);
    switchCamera();
  };

  const handleEnd = () => {
    if (ending) return;
    setEnding(true);
    void endActiveCall('hangup').finally(() => setEnding(false));
  };

  const isViewingPeerChat = pathname === `/chat/${activeCall.conversationId}`;

  // When Android system OS Picture-in-Picture shrinks the activity while user was browsing chat,
  // fill the small OS PiP window cleanly with remote + compact local video so UI chrome never clips.
  if (inSystemPip) {
    return (
      <View
        style={[StyleSheet.absoluteFill, styles.systemPipOverlay]}
        pointerEvents="none"
        testID="system-pip-video-surface"
      >
        {hasRemoteVideo && RtcView ? (
          <RtcView
            key={`sys-pip-remote-${activeCall.callId}-${remoteRev}-${activeCall.peerScreenSharing ? 'contain' : 'cover'}`}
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

        {hasLocalVideo && RtcView ? (
          <View style={styles.systemPipLocalBox}>
            <RtcView
              key={`sys-pip-local-${activeCall.callId}-${activeCall.screenSharing ? 'scr' : 'cam'}-${isFrontCamera ? 'f' : 'b'}`}
              streamURL={localPreviewStream.toURL()}
              objectFit={activeCall.screenSharing ? 'contain' : 'cover'}
              mirror={!Boolean(activeCall.screenSharing) && isFrontCamera}
              zOrder={1}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : null}
      </View>
    );
  }

  // Compact HUD Pill Mode: Used for audio calls OR minimized floating video PiP
  if (!isVideoMode || minimized) {
    return (
      <View
        style={[styles.wrapper, { paddingTop: insets.top + 8 }]}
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
      </View>
    );
  }

  // Floating Dual-Video PiP Window (draggable, edge/corner snapping, resizable, Sapphire Glass)
  const localTileStyle =
    pipSize === 'compact'
      ? { width: 42, height: 58 }
      : pipSize === 'large'
        ? { width: 62, height: 86 }
        : { width: 52, height: 72 };

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        styles.pipWindow,
        {
          width: pipDims.width,
          height: pipDims.height,
          transform: [{ translateX: pan.x }, { translateY: pan.y }],
          borderColor: isReconnecting
            ? 'rgba(245, 158, 11, 0.55)'
            : 'rgba(255, 255, 255, 0.24)',
        },
      ]}
      testID="mobile-floating-video-pip"
    >
      <Pressable
        onPress={handleVideoSurfaceTap}
        style={styles.pipTouchSurface}
        accessibilityRole="button"
        accessibilityLabel={`Floating video call with ${peerName}, ${statusText}. Drag to move or double tap to expand.`}
      >
        {/* Remote Video or Sapphire Glass Fallback */}
        {hasRemoteVideo && RtcView ? (
          <RtcView
            key={`pip-remote-${activeCall.callId}-${remoteRev}-${activeCall.peerScreenSharing ? 'contain' : 'cover'}`}
            streamURL={activeCall.remoteStream.toURL()}
            objectFit={activeCall.peerScreenSharing ? 'contain' : 'cover'}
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
              size={pipSize === 'compact' ? 38 : 48}
            />
            <Text style={styles.pipFallbackStatus} numberOfLines={1}>
              {activeCall.connectedAt ? 'Camera off' : statusText}
            </Text>
          </LinearGradient>
        )}

        {/* Top Translucent Status + Window Controls */}
        <LinearGradient
          colors={['rgba(3, 8, 22, 0.84)', 'rgba(3, 8, 22, 0.0)']}
          style={styles.pipTopBar}
        >
          <View style={styles.pipIdentityPill}>
            <View style={[styles.pipLiveDot, { backgroundColor: qualityDotColor }]} />
            <Text style={styles.pipPeerText} numberOfLines={1}>
              {peerName}
            </Text>
            <Text style={styles.pipTimerText} numberOfLines={1}>
              {statusText}
            </Text>
            {activeCall.peerScreenSharing ? (
              <MonitorUp size={10} color="#38BDF8" />
            ) : null}
            {activeCall.peerMuted ? (
              <MicOff size={10} color="#F87171" />
            ) : null}
          </View>

          <View style={styles.pipTopActions}>
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                setPipSize((prev) => nextMobilePipSize(prev));
              }}
              hitSlop={6}
              style={styles.pipMiniBtn}
              accessibilityRole="button"
              accessibilityLabel={`Resize floating window (${pipSize})`}
              testID="mobile-pip-resize-btn"
            >
              <Expand size={11} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                setMinimized(true);
              }}
              hitSlop={6}
              style={styles.pipMiniBtn}
              accessibilityRole="button"
              accessibilityLabel="Minimize floating video window"
              testID="mobile-pip-minimize-btn"
            >
              <Minimize2 size={11} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                openFullCall();
              }}
              hitSlop={6}
              style={[styles.pipMiniBtn, styles.pipExpandBtn]}
              accessibilityRole="button"
              accessibilityLabel="Expand video call to full screen"
              testID="mobile-pip-expand-btn"
            >
              <Maximize2 size={11} color="#FFFFFF" />
            </Pressable>
          </View>
        </LinearGradient>

        {/* Local Self-View Camera / Screen-Share PiP Tile */}
        <View style={[styles.pipLocalTile, localTileStyle]} testID="mobile-pip-local-tile">
          {hasLocalVideo && RtcView ? (
            <RtcView
              key={`pip-local-${activeCall.callId}-${activeCall.screenSharing ? 'scr' : 'cam'}-${isFrontCamera ? 'f' : 'b'}`}
              streamURL={localPreviewStream.toURL()}
              objectFit={activeCall.screenSharing ? 'contain' : 'cover'}
              mirror={!Boolean(activeCall.screenSharing) && isFrontCamera}
              zOrder={1}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={styles.pipLocalOff}>
              <VideoOff size={12} color="rgba(255,255,255,0.68)" />
            </View>
          )}
        </View>

        {/* Bottom Glass Controls Dock */}
        <LinearGradient
          colors={['rgba(3, 8, 22, 0.0)', 'rgba(3, 8, 22, 0.88)']}
          style={styles.pipBottomDock}
        >
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              toggleMute();
            }}
            hitSlop={5}
            style={[
              styles.pipControlBtn,
              activeCall.muted && styles.pipControlBtnAlert,
            ]}
            accessibilityRole="button"
            accessibilityLabel={activeCall.muted ? 'Unmute microphone' : 'Mute microphone'}
            testID="mobile-pip-mute-btn"
          >
            {activeCall.muted ? (
              <MicOff size={13} color="#FFFFFF" />
            ) : (
              <Mic size={13} color="#FFFFFF" />
            )}
          </Pressable>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              toggleCamera();
            }}
            hitSlop={5}
            style={[
              styles.pipControlBtn,
              !activeCall.cameraEnabled && styles.pipControlBtnAlert,
            ]}
            accessibilityRole="button"
            accessibilityLabel={activeCall.cameraEnabled ? 'Turn off camera' : 'Turn on camera'}
            testID="mobile-pip-camera-btn"
          >
            {activeCall.cameraEnabled ? (
              <Video size={13} color="#FFFFFF" />
            ) : (
              <VideoOff size={13} color="#FFFFFF" />
            )}
          </Pressable>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              handleFlipCamera();
            }}
            hitSlop={5}
            style={styles.pipControlBtn}
            accessibilityRole="button"
            accessibilityLabel="Switch front or rear camera"
            testID="mobile-pip-flip-btn"
          >
            <RefreshCw size={13} color="#FFFFFF" />
          </Pressable>

          {!isViewingPeerChat ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                router.push(`/chat/${activeCall.conversationId}`);
              }}
              hitSlop={5}
              style={styles.pipControlBtn}
              accessibilityRole="button"
              accessibilityLabel="Open chat conversation"
              testID="mobile-pip-chat-btn"
            >
              <MessageSquare size={13} color="#FFFFFF" />
            </Pressable>
          ) : null}

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              handleEnd();
            }}
            hitSlop={5}
            disabled={ending}
            style={[styles.pipControlBtn, styles.pipEndControlBtn]}
            accessibilityRole="button"
            accessibilityLabel="End call"
            testID="mobile-pip-end-btn"
          >
            <PhoneOff size={13} color="#FFFFFF" />
          </Pressable>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: 0,
    left: 12,
    right: 12,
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
    paddingBottom: 24,
  },
  pipFallbackStatus: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 11,
    fontWeight: '600',
  },
  pipTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 6,
    paddingBottom: 10,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  pipIdentityPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(10, 18, 38, 0.56)',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  pipLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pipPeerText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  pipTimerText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 9.5,
    fontWeight: '600',
  },
  pipTopActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  pipMiniBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(10, 18, 38, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipExpandBtn: {
    backgroundColor: 'rgba(59, 130, 246, 0.78)',
    borderColor: 'rgba(255,255,255,0.28)',
  },
  pipLocalTile: {
    position: 'absolute',
    right: 7,
    bottom: 42,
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
  pipBottomDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  pipControlBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipControlBtnAlert: {
    backgroundColor: 'rgba(239, 68, 68, 0.85)',
    borderColor: 'rgba(252, 165, 165, 0.55)',
  },
  pipEndControlBtn: {
    width: 30,
    backgroundColor: '#C93B3B',
    borderColor: 'rgba(255,255,255,0.22)',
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
});
