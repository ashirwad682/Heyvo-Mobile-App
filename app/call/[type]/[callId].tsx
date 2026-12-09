/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  findNodeHandle,
  Modal,
  NativeModules,
  PanResponder,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Bluetooth,
  Check,
  Ellipsis,
  Gauge,
  Headphones,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react-native';
import { AvatarBadge, ChatDoodleBackground } from '../../../src/components/GlassPrimitives';
import { useCallStore } from '../../../src/store/useCallStore';
import { useThemeStore } from '../../../src/store/useThemeStore';
import { useThermalStore } from '../../../src/store/useThermalStore';
import { useResponsiveLayout } from '../../../src/theme/responsive';
import { getPrimaryDisplayName } from '../../../src/utils/profile';
import { formatDurationClock } from '../../../src/utils/time';
import { RADII, SPACING } from '../../../src/theme/tokens';
import {
  clampPipPosition,
  computeMobilePipBounds,
  computeSyncedElapsedSeconds,
  formatCallDisplayStatus,
  snapPipPosition,
} from '../../../src/services/callMediaUtils';

function getRtcViewComponent(): React.ComponentType<{
  streamURL: string;
  objectFit?: 'contain' | 'cover';
  mirror?: boolean;
  zOrder?: number;
  style?: object;
}> | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-webrtc').RTCView ?? null;
  } catch {
    return null;
  }
}

function getScreenCapturePickerComponent(): React.ComponentType<any> | null {
  if (Platform.OS !== 'ios') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-webrtc').ScreenCapturePickerView ?? null;
  } catch {
    return null;
  }
}

export default function ActiveCallScreen() {
  const { callId, type } = useLocalSearchParams<{ callId: string; type: 'audio' | 'video' }>();
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const activeCall = useCallStore((s) => s.activeCall);
  const serverClockOffsetMs = useCallStore((s) => s.serverClockOffsetMs);
  const inSystemPip = useCallStore((s) => s.inSystemPip);
  const pendingVideoUpgrade = useCallStore((s) => s.pendingVideoUpgrade);
  const callError = useCallStore((s) => s.callError);
  const clearError = useCallStore((s) => s.clearError);
  const isPowerThrottled = useThermalStore((s) => s.shouldThrottleMedia());
  const toggleMute = useCallStore((s) => s.toggleMute);
  const toggleCamera = useCallStore((s) => s.toggleCamera);
  const toggleSpeaker = useCallStore((s) => s.toggleSpeaker);
  const toggleLowBandwidthMode = useCallStore((s) => s.toggleLowBandwidthMode);
  const toggleScreenShare = useCallStore((s) => s.toggleScreenShare);
  const requestVideoUpgrade = useCallStore((s) => s.requestVideoUpgrade);
  const acceptVideoUpgrade = useCallStore((s) => s.acceptVideoUpgrade);
  const declineVideoUpgrade = useCallStore((s) => s.declineVideoUpgrade);
  const cancelVideoUpgradeRequest = useCallStore((s) => s.cancelVideoUpgradeRequest);
  const selectAudioRoute = useCallStore((s) => s.selectAudioRoute);
  const refreshAudioRoutes = useCallStore((s) => s.refreshAudioRoutes);
  const switchCamera = useCallStore((s) => s.switchCamera);
  const restartIce = useCallStore((s) => s.restartIce);
  const endActiveCall = useCallStore((s) => s.endActiveCall);
  const viewSwapped = useCallStore((s) => s.videoViewSwapped);
  const setViewSwapped = useCallStore((s) => s.setVideoViewSwapped);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [showAudioPicker, setShowAudioPicker] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [showQualityHud, setShowQualityHud] = useState(false);
  const [containVideoFit, setContainVideoFit] = useState(true);
  const [endingCall, setEndingCall] = useState(false);
  const [reconnectingIce, setReconnectingIce] = useState(false);
  const haloAnim = useRef(new Animated.Value(0)).current;
  const swapAnim = useRef(new Animated.Value(1)).current;
  const screenPickerRef = useRef<any>(null);
  const RtcView = getRtcViewComponent();
  const ScreenCapturePicker = getScreenCapturePickerComponent();

  const pipBounds = computeMobilePipBounds({
    screenWidth: layout.width,
    screenHeight: layout.height,
    insetTop: insets.top,
    insetBottom: insets.bottom,
    insetLeft: insets.left,
    insetRight: insets.right,
    isLandscape: layout.isLandscape,
  });
  const pipBoundsRef = useRef(pipBounds);
  pipBoundsRef.current = pipBounds;
  const pipNormRef = useRef({ nx: 1, ny: 1 });
  const pipCurrentRef = useRef({ x: pipBounds.maxX, y: pipBounds.maxY });
  const dragStartRef = useRef({ x: pipBounds.maxX, y: pipBounds.maxY });
  const pipPos = useRef(new Animated.ValueXY({ x: pipBounds.maxX, y: pipBounds.maxY })).current;

  useEffect(() => {
    const spanX = Math.max(0, pipBounds.maxX - pipBounds.minX);
    const spanY = Math.max(0, pipBounds.maxY - pipBounds.minY);
    const next = clampPipPosition(
      {
        x: pipBounds.minX + pipNormRef.current.nx * spanX,
        y: pipBounds.minY + pipNormRef.current.ny * spanY,
      },
      pipBounds,
    );
    pipCurrentRef.current = next;
    pipPos.setValue(next);
  }, [
    pipBounds.minX,
    pipBounds.maxX,
    pipBounds.minY,
    pipBounds.maxY,
    pipPos,
  ]);

  const handleSwapVideoViews = () => {
    setViewSwapped(!viewSwapped);
    swapAnim.setValue(0.92);
    Animated.spring(swapAnim, {
      toValue: 1,
      useNativeDriver: false,
      friction: 8,
      tension: 120,
    }).start();
  };
  const swapHandlerRef = useRef(handleSwapVideoViews);
  swapHandlerRef.current = handleSwapVideoViews;

  const pipPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragStartRef.current = { ...pipCurrentRef.current };
      },
      onPanResponderMove: (_evt, gs) => {
        const next = clampPipPosition(
          {
            x: dragStartRef.current.x + gs.dx,
            y: dragStartRef.current.y + gs.dy,
          },
          pipBoundsRef.current,
        );
        pipCurrentRef.current = next;
        pipPos.setValue(next);
      },
      onPanResponderRelease: (_evt, gs) => {
        if (Math.hypot(gs.dx, gs.dy) < 8) {
          swapHandlerRef.current();
          return;
        }
        const b = pipBoundsRef.current;
        const snapped = snapPipPosition(
          {
            x: dragStartRef.current.x + gs.dx,
            y: dragStartRef.current.y + gs.dy,
          },
          b,
        );
        pipCurrentRef.current = snapped;
        const spanX = Math.max(1, b.maxX - b.minX);
        const spanY = Math.max(1, b.maxY - b.minY);
        pipNormRef.current = {
          nx: (snapped.x - b.minX) / spanX,
          ny: (snapped.y - b.minY) / spanY,
        };
        Animated.spring(pipPos, {
          toValue: snapped,
          useNativeDriver: false,
          friction: 7,
          tension: 85,
        }).start();
      },
      onPanResponderTerminate: () => {
        const snapped = snapPipPosition(pipCurrentRef.current, pipBoundsRef.current);
        pipCurrentRef.current = snapped;
        Animated.spring(pipPos, {
          toValue: snapped,
          useNativeDriver: false,
          friction: 7,
          tension: 85,
        }).start();
      },
    }),
  ).current;

  const triggerIosBroadcastPicker = () => {
    if (Platform.OS !== 'ios' || !screenPickerRef.current) return;
    const nodeHandle = findNodeHandle(screenPickerRef.current);
    if (nodeHandle) {
      NativeModules?.ScreenCapturePickerViewManager?.show?.(nodeHandle);
    }
  };

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(haloAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(haloAnim, {
          toValue: 0,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [haloAnim]);

  const minimizeCall = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/chats');
    }
  };

  const openInCallChat = () => {
    if (activeCall?.conversationId) {
      router.replace(`/chat/${activeCall.conversationId}`);
    } else {
      router.replace('/(tabs)/chats');
    }
  };

  useEffect(() => {
    void refreshAudioRoutes();
  }, [refreshAudioRoutes]);

  // Android Back button minimizes active call to Chats with persistent ActiveCallBanner instead of dropping call
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showMoreSheet) {
        setShowMoreSheet(false);
        return true;
      }
      if (showAudioPicker) {
        setShowAudioPicker(false);
        return true;
      }
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)/chats');
      }
      return true;
    });
    return () => sub.remove();
  }, [showAudioPicker, showMoreSheet, router]);

  useEffect(() => {
    if (
      !activeCall?.connectedAt ||
      (activeCall.status !== 'connected' && activeCall.status !== 'reconnecting')
    ) {
      setElapsedSec(0);
      return;
    }
    const tick = () =>
      setElapsedSec(computeSyncedElapsedSeconds(activeCall.connectedAt, serverClockOffsetMs));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCall?.connectedAt, activeCall?.status, serverClockOffsetMs]);

  const lastCallRef = useRef<{ callId: string; conversationId: string } | null>(
    activeCall ? { callId: activeCall.callId, conversationId: activeCall.conversationId } : null,
  );
  useEffect(() => {
    if (activeCall?.callId && activeCall.conversationId) {
      lastCallRef.current = {
        callId: activeCall.callId,
        conversationId: activeCall.conversationId,
      };
    }
  }, [activeCall?.callId, activeCall?.conversationId]);

  // Dismiss gracefully and redirect automatically to that person's chat when the call ends
  useEffect(() => {
    if (!activeCall) {
      const ended = lastCallRef.current;
      const t = setTimeout(() => {
        if (!useCallStore.getState().activeCall) {
          if (ended?.conversationId) {
            lastCallRef.current = null;
            router.replace(`/chat/${ended.conversationId}`);
          } else if (router.canGoBack()) {
            router.back();
          } else {
            router.replace('/(tabs)/chats');
          }
        }
      }, 650);
      return () => clearTimeout(t);
    }
  }, [activeCall, router]);

  const isVideo = (activeCall?.callType ?? type) === 'video';
  const _rev = activeCall?.remoteVideoRevision ?? 0;
  const remoteVideoTracks =
    activeCall?.remoteStream && typeof activeCall.remoteStream.getVideoTracks === 'function'
      ? activeCall.remoteStream.getVideoTracks()
      : [];
  const hasRemoteVideoTrack =
    remoteVideoTracks.length === 0
      ? Boolean(isVideo && activeCall?.remoteStream)
      : remoteVideoTracks.some(
          (t: any) => t.readyState !== 'ended' && t.enabled !== false,
        );
  const hasRemoteVideo = Boolean(
    (_rev >= 0) &&
      (isVideo || activeCall?.peerScreenSharing) &&
      !activeCall?.peerVideoStalled &&
      RtcView &&
      activeCall?.remoteStream &&
      typeof activeCall.remoteStream.toURL === 'function' &&
      hasRemoteVideoTrack,
  );

  const localPreviewStream =
    activeCall?.screenSharing && activeCall?.screenStream
      ? activeCall.screenStream
      : activeCall?.localStream;
  const localVideoTrackIds =
    localPreviewStream && typeof localPreviewStream.getVideoTracks === 'function'
      ? localPreviewStream
          .getVideoTracks()
          .map((t: any) => String(t?.id ?? ''))
          .filter(Boolean)
          .join('|')
      : '';
  const remoteVideoTrackIds = remoteVideoTracks
    .map((t: any) => String(t?.id ?? ''))
    .filter(Boolean)
    .join('|');
  const androidLocalVideoKeySuffix =
    Platform.OS === 'android' ? `-${localVideoTrackIds || 'none'}` : '';
  const androidRemoteVideoKeySuffix =
    Platform.OS === 'android' ? `-r${_rev}-${remoteVideoTrackIds || 'none'}` : '';
  const hasLocalVideo = Boolean(
    RtcView &&
      localPreviewStream &&
      typeof localPreviewStream.toURL === 'function' &&
      (activeCall?.screenSharing ||
        (isVideo &&
          activeCall?.cameraEnabled &&
          (typeof localPreviewStream.getVideoTracks !== 'function' ||
            localPreviewStream.getVideoTracks().some(
              (t: any) => t.readyState === 'live' && t.enabled !== false,
            )))),
  );
  const effectiveObjectFit: 'contain' | 'cover' =
    activeCall?.peerScreenSharing || containVideoFit ? 'contain' : 'cover';

  const activeRoute = activeCall?.activeAudioRoute;
  const audioLabel = activeRoute
    ? activeRoute.type === 'bluetooth'
      ? activeRoute.name || 'Bluetooth'
      : activeRoute.type === 'headset'
        ? activeRoute.name || 'Headset'
        : activeRoute.type === 'speaker'
          ? 'Speaker'
          : 'Earpiece'
    : activeCall?.speakerOn
      ? 'Speaker'
      : 'Earpiece';
  const hasExternalRoutes =
    (activeCall?.audioRoutes?.length ?? 0) > 2 ||
    Boolean(activeCall?.audioRoutes?.some((r) => r.type === 'bluetooth' || r.type === 'headset'));

  const statusText = !activeCall
    ? 'Call Ended'
    : activeCall.status === 'initiating' && activeCall.reachabilityHint
      ? activeCall.reachabilityHint
      : formatCallDisplayStatus({
        direction: activeCall.direction,
        status: activeCall.status,
        connectedAt: activeCall.connectedAt,
        elapsedClock: formatDurationClock(elapsedSec),
        peerReconnecting: activeCall.peerReconnecting,
        recoveringConnection: activeCall.recoveringConnection,
      });

  const isCallConnected =
    activeCall?.status === 'connected' || activeCall?.status === 'reconnecting';
  const isVideoLayout =
    isVideo ||
    hasRemoteVideo ||
    Boolean(activeCall?.screenSharing || activeCall?.peerScreenSharing);
  const isLightAudioSurface = palette.mode === 'light' && !isVideoLayout;

  useEffect(() => {
    RNStatusBar.setBarStyle(isLightAudioSurface ? 'dark-content' : 'light-content', true);
  }, [isLightAudioSurface]);
  const isLightModal = palette.mode === 'light';
  const gradientColors = isVideoLayout
    ? (['#242527', '#202123', '#1B1C1E'] as const)
    : isLightAudioSurface
      ? palette.callBgGradient
      : (['#070E1F', '#0B152C', '#0E1D3B'] as const);
  const glassBadgeBlueStyle = isLightAudioSurface
    ? {
        backgroundColor: 'rgba(255, 255, 255, 0.90)',
        borderColor: 'rgba(43, 127, 255, 0.24)',
      }
    : undefined;
  const isMainLocal = isVideoLayout && viewSwapped;
  const showFloatingPip = isVideoLayout && !inSystemPip;

  return (
    <LinearGradient colors={gradientColors} style={styles.root}>
      <StatusBar style={isLightAudioSurface ? 'dark' : 'light'} />
      {!isVideoLayout ? (
        <ChatDoodleBackground
          color={isLightAudioSurface ? '#6A89BE' : '#93C5FD'}
          opacity={isLightAudioSurface ? 0.24 : 0.16}
          animated={!isPowerThrottled}
        />
      ) : null}
      {isLightAudioSurface ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255, 255, 255, 0.22)' }]}
        />
      ) : null}
      {ScreenCapturePicker ? (
        <ScreenCapturePicker
          ref={screenPickerRef}
          pointerEvents="none"
          style={styles.hiddenScreenPicker}
        />
      ) : null}

      {/* Full-Screen Video Capture Layer (edge-to-edge behind translucent WhatsApp-style scrims) */}
      {isVideoLayout ? (
        isMainLocal ? (
          hasLocalVideo && RtcView ? (
            <RtcView
              key={`local-main-${activeCall?.screenSharing ? 'screen' : 'cam'}-${effectiveObjectFit}${androidLocalVideoKeySuffix}`}
              streamURL={localPreviewStream.toURL()}
              objectFit={activeCall?.screenSharing ? 'contain' : effectiveObjectFit}
              mirror={!Boolean(activeCall?.screenSharing)}
              zOrder={0}
              style={StyleSheet.absoluteFill}
            />
          ) : null
        ) : hasRemoteVideo && RtcView ? (
          <RtcView
            key={`remote-main-${activeCall!.callId}-${effectiveObjectFit}${androidRemoteVideoKeySuffix}`}
            streamURL={activeCall!.remoteStream.toURL()}
            objectFit={effectiveObjectFit}
            zOrder={0}
            style={StyleSheet.absoluteFill}
          />
        ) : null
      ) : null}

      {isVideoLayout && !inSystemPip ? (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(0, 0, 0, 0.56)', 'rgba(0, 0, 0, 0.20)', 'transparent']}
            style={styles.videoTopScrim}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['transparent', 'rgba(0, 0, 0, 0.44)']}
            style={styles.videoBottomScrim}
          />
        </>
      ) : null}

      <SafeAreaView style={[styles.overlay, isVideoLayout && styles.videoOverlay]}>
        {!inSystemPip ? (
          isVideoLayout ? (
            <View style={styles.videoTopBar}>
              <Pressable
                onPress={minimizeCall}
                hitSlop={8}
                style={styles.videoTopCircleBtn}
                accessibilityLabel="Minimize call to continue chatting"
              >
                <Minimize2 size={18} color="#FFFFFF" />
              </Pressable>

              <View style={styles.videoCenterHeader}>
                <View style={styles.headerNameRow}>
                  <Text numberOfLines={1} style={styles.videoHeaderName}>
                    {getPrimaryDisplayName(activeCall?.peer, 'Connecting')}
                  </Text>
                  {activeCall?.peerMuted ? (
                    <View style={styles.peerMutedIconPill} testID="video-peer-muted-icon">
                      <MicOff size={12} color="#FCA5A5" />
                    </View>
                  ) : null}
                </View>
                <Text numberOfLines={1} style={styles.videoHeaderTimer}>
                  {statusText}
                </Text>
                <Pressable
                  onPress={() => {
                    void refreshAudioRoutes();
                    setShowAudioPicker(true);
                  }}
                  style={styles.videoSubStatusPill}
                  accessibilityLabel={`Active audio route ${audioLabel}`}
                >
                  {activeRoute?.type === 'bluetooth' ? (
                    <Bluetooth size={11} color="#93C5FD" />
                  ) : activeRoute?.type === 'headset' ? (
                    <Headphones size={11} color="#93C5FD" />
                  ) : activeCall?.speakerOn ? (
                    <Volume2 size={11} color="#CBD5E1" />
                  ) : (
                    <Phone size={11} color="#CBD5E1" />
                  )}
                  <Text numberOfLines={1} style={styles.videoSubStatusText}>
                    {audioLabel}
                    {activeCall?.peerMuted ? ' · Peer muted' : ''}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.videoTopRightStack}>
                <Pressable
                  onPress={() => setShowQualityHud((v) => !v)}
                  hitSlop={6}
                  style={[
                    styles.videoTopCircleBtn,
                    showQualityHud && styles.videoTopCircleBtnActive,
                  ]}
                  accessibilityLabel="Toggle call network quality details"
                >
                  <ShieldCheck size={18} color={showQualityHud ? '#111827' : '#FFFFFF'} />
                </Pressable>
                <Pressable
                  onPress={openInCallChat}
                  hitSlop={6}
                  style={styles.videoTopCircleBtn}
                  accessibilityLabel="Open in-call messaging"
                >
                  <MessageCircle size={18} color="#FFFFFF" />
                </Pressable>
                {viewSwapped && activeCall?.cameraEnabled !== false && !activeCall?.screenSharing ? (
                  <Pressable
                    onPress={switchCamera}
                    hitSlop={6}
                    style={styles.videoTopCircleBtn}
                    accessibilityLabel="Switch camera"
                  >
                    <SwitchCamera size={18} color="#FFFFFF" />
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : (
            <View style={styles.audioTopBar}>
              <Pressable
                onPress={minimizeCall}
                hitSlop={8}
                style={[
                  styles.audioTopCircleBtn,
                  isLightAudioSurface
                    ? styles.audioTopCircleBtnLight
                    : styles.audioTopCircleBtnDark,
                ]}
                accessibilityLabel="Minimize call to continue chatting"
                testID="audio-call-minimize-btn"
              >
                <Minimize2 size={18} color={isLightAudioSurface ? '#0F172A' : '#FFFFFF'} />
              </Pressable>

              <View style={styles.audioCenterHeader}>
                <View style={styles.headerNameRow}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.audioHeaderName,
                      { color: isLightAudioSurface ? '#0B1220' : '#F8FAFC' },
                    ]}
                  >
                    {getPrimaryDisplayName(activeCall?.peer, 'Connecting')}
                  </Text>
                  {activeCall?.peerMuted ? (
                    <View style={styles.peerMutedIconPill} testID="audio-peer-muted-icon">
                      <MicOff size={12} color="#EF4444" />
                    </View>
                  ) : null}
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.audioHeaderTimer,
                    { color: isLightAudioSurface ? '#475569' : '#CBD5E1' },
                  ]}
                >
                  {statusText}
                </Text>
                <Pressable
                  onPress={() => {
                    void refreshAudioRoutes();
                    setShowAudioPicker(true);
                  }}
                  style={[
                    styles.audioSubStatusPill,
                    isLightAudioSurface
                      ? styles.audioSubStatusPillLight
                      : styles.audioSubStatusPillDark,
                  ]}
                  accessibilityLabel={`Active audio route ${audioLabel}`}
                >
                  {activeRoute?.type === 'bluetooth' ? (
                    <Bluetooth size={11} color={isLightAudioSurface ? '#2563EB' : '#93C5FD'} />
                  ) : activeRoute?.type === 'headset' ? (
                    <Headphones size={11} color={isLightAudioSurface ? '#2563EB' : '#93C5FD'} />
                  ) : activeCall?.speakerOn ? (
                    <Volume2 size={11} color={isLightAudioSurface ? '#334155' : '#CBD5E1'} />
                  ) : (
                    <Phone size={11} color={isLightAudioSurface ? '#334155' : '#CBD5E1'} />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.audioSubStatusText,
                      { color: isLightAudioSurface ? '#334155' : '#E2E8F0' },
                    ]}
                  >
                    {audioLabel}
                    {activeCall?.peerMuted ? ' · Peer muted' : ''}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.audioTopRightStack}>
                <Pressable
                  onPress={() => setShowQualityHud((v) => !v)}
                  hitSlop={6}
                  style={[
                    styles.audioTopCircleBtn,
                    isLightAudioSurface
                      ? styles.audioTopCircleBtnLight
                      : styles.audioTopCircleBtnDark,
                    showQualityHud &&
                      (isLightAudioSurface
                        ? styles.audioTopCircleBtnActiveLight
                        : styles.audioTopCircleBtnActiveDark),
                  ]}
                  accessibilityLabel="Toggle encrypted call and network telemetry"
                >
                  <ShieldCheck
                    size={18}
                    color={
                      showQualityHud
                        ? isLightAudioSurface
                          ? '#FFFFFF'
                          : '#111827'
                        : isLightAudioSurface
                          ? '#2563EB'
                          : '#FFFFFF'
                    }
                  />
                </Pressable>
                <Pressable
                  onPress={openInCallChat}
                  hitSlop={6}
                  style={[
                    styles.audioTopCircleBtn,
                    isLightAudioSurface
                      ? styles.audioTopCircleBtnLight
                      : styles.audioTopCircleBtnDark,
                  ]}
                  accessibilityLabel="Open in-call messaging"
                >
                  <MessageCircle size={18} color={isLightAudioSurface ? '#0F172A' : '#FFFFFF'} />
                </Pressable>
              </View>
            </View>
          )
        ) : null}

        {!inSystemPip && showQualityHud && activeCall ? (
          <View style={[styles.qualityHudCard, glassBadgeBlueStyle]}>
            <Text style={[styles.qualityHudTitle, isLightAudioSurface && { color: '#1D4ED8' }]}>
              Live Network & Media Telemetry
            </Text>
            <View style={styles.qualityGrid}>
              <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                RTT: {activeCall.quality.rttMs ?? '—'} ms
              </Text>
              <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                Loss: {activeCall.quality.packetLossPct ?? '—'}%
              </Text>
              <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                Jitter: {activeCall.quality.jitterMs ?? '—'} ms
              </Text>
              <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                Bitrate: {activeCall.quality.bitrateKbps ?? '—'} kbps
              </Text>
              {isVideo ? (
                <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                  FPS: {activeCall.quality.fps ?? '—'}
                </Text>
              ) : null}
              <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                Output: {audioLabel}
              </Text>
              <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                ICE:{' '}
                {(activeCall.quality.iceState ?? 'checking').toUpperCase()}
                {' · '}
                {(activeCall.quality.transportProtocol ?? 'UDP').toUpperCase()}
                {activeCall.quality.candidateType ? ` (${activeCall.quality.candidateType})` : ''}
                {typeof activeCall.quality.hasTurnRelay === 'boolean'
                  ? ` · ${activeCall.quality.hasTurnRelay ? 'TURN' : 'STUN'}`
                  : ''}
              </Text>
              {activeCall.remoteFingerprint ? (
                <Text style={[styles.qualityMetric, isLightAudioSurface && { color: '#0F172A' }]}>
                  Key: {activeCall.remoteFingerprint.slice(0, 14)}…
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        {isVideoLayout ? (
          <View style={styles.videoStageSpacer} testID="mobile-video-main-stage">
            {isMainLocal && !hasLocalVideo ? (
              <View style={styles.videoAvatarCenter}>
                <View style={styles.localCameraOffStage}>
                  <VideoOff size={34} color="#E2E8F0" />
                  <Text style={styles.videoAvatarName}>Your camera is off</Text>
                  <Pressable
                    onPress={toggleCamera}
                    style={styles.enableCamPill}
                    accessibilityLabel="Turn camera on"
                  >
                    <Video size={15} color="#111827" />
                    <Text style={{ color: '#111827', fontWeight: '700', fontSize: 13 }}>
                      Turn Camera On
                    </Text>
                  </Pressable>
                </View>
                {callError ? <Text style={styles.errorBanner}>{callError}</Text> : null}
              </View>
            ) : !isMainLocal && !hasRemoteVideo ? (
              <View style={styles.videoAvatarCenter}>
                <View style={{ alignItems: 'center', justifyContent: 'center' }}>
                  {activeCall?.status === 'connected' && !activeCall.peerMuted ? (
                    <Animated.View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        width: (layout.isLandscape || layout.isShortScreen ? 72 : 88) + 22,
                        height: (layout.isLandscape || layout.isShortScreen ? 72 : 88) + 22,
                        borderRadius: 999,
                        borderWidth: 1.5,
                        borderColor: 'rgba(255, 255, 255, 0.22)',
                        opacity: haloAnim.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.5] }),
                        transform: [
                          {
                            scale: haloAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.09] }),
                          },
                        ],
                      }}
                    />
                  ) : null}
                  <AvatarBadge
                    username={activeCall?.peer.username ?? 'Call'}
                    displayName={activeCall?.peer.displayName}
                    avatarUrl={activeCall?.peer.avatarUrl}
                    size={layout.isLandscape || layout.isShortScreen ? 72 : 88}
                  />
                  {activeCall?.peerMuted ? (
                    <View style={styles.avatarMutedBadge}>
                      <MicOff size={13} color="#FFFFFF" />
                    </View>
                  ) : null}
                </View>
                <Text style={styles.videoAvatarName}>
                  {getPrimaryDisplayName(activeCall?.peer, 'Connecting')}
                </Text>
                {activeCall?.status === 'connected' ? (
                  <View style={styles.peerCameraOffPill} testID="video-peer-camera-off">
                    <VideoOff size={12} color="#CBD5E1" />
                    <Text style={styles.peerCameraOffText}>Camera is off</Text>
                  </View>
                ) : null}
                {callError ? <Text style={styles.errorBanner}>{callError}</Text> : null}
              </View>
            ) : null}

            {(activeCall?.screenSharing || activeCall?.peerScreenSharing) && !inSystemPip ? (
              <View style={styles.videoScreenShareOverlay}>
                {activeCall?.peerScreenSharing ? (
                  <View style={styles.screenShareBadge}>
                    <MonitorUp size={13} color="#60A5FA" />
                    <Text style={styles.screenShareBadgeText}>
                      {getPrimaryDisplayName(activeCall.peer)} is sharing screen
                    </Text>
                  </View>
                ) : null}
                {activeCall?.screenSharing ? (
                  <Pressable
                    onPress={() => void toggleScreenShare(triggerIosBroadcastPicker)}
                    style={styles.screenShareStopBadge}
                  >
                    <MonitorOff size={13} color="#FFFFFF" />
                    <Text style={styles.screenShareStopText}>Sharing screen · Stop</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.audioAvatarStage}>
              <View style={styles.audioAvatarGlowWrap}>
                {activeCall?.status === 'connected' && !activeCall.peerMuted ? (
                  <Animated.View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      width: (layout.isLandscape || layout.isShortScreen ? 104 : 144) + 28,
                      height: (layout.isLandscape || layout.isShortScreen ? 104 : 144) + 28,
                      borderRadius: 999,
                      borderWidth: 2,
                      borderColor: isLightAudioSurface
                        ? 'rgba(43, 127, 255, 0.34)'
                        : 'rgba(96, 165, 250, 0.42)',
                      opacity: haloAnim.interpolate({ inputRange: [0, 1], outputRange: [0.22, 0.65] }),
                      transform: [
                        {
                          scale: haloAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.1] }),
                        },
                      ],
                    }}
                  />
                ) : null}
                <View
                  style={[
                    styles.audioAvatarRing,
                    isLightAudioSurface
                      ? styles.audioAvatarRingLight
                      : styles.audioAvatarRingDark,
                  ]}
                >
                  <AvatarBadge
                    username={activeCall?.peer.username ?? 'Call'}
                    displayName={activeCall?.peer.displayName}
                    avatarUrl={activeCall?.peer.avatarUrl}
                    size={layout.isLandscape || layout.isShortScreen ? 104 : 144}
                  />
                  {activeCall?.peerMuted ? (
                    <View style={styles.avatarMutedBadge}>
                      <MicOff size={14} color="#FFFFFF" />
                    </View>
                  ) : null}
                </View>
              </View>

              {pendingVideoUpgrade && pendingVideoUpgrade.callId === activeCall?.callId ? (
                <View
                  style={[
                    styles.videoUpgradeCard,
                    isLightAudioSurface
                      ? styles.videoUpgradeCardLight
                      : styles.videoUpgradeCardDark,
                  ]}
                  testID="audio-video-upgrade-prompt"
                >
                  <View style={styles.videoUpgradeHeader}>
                    <Video size={16} color={isLightAudioSurface ? '#2563EB' : '#60A5FA'} />
                    <Text
                      style={[
                        styles.videoUpgradeText,
                        { color: isLightAudioSurface ? '#0F172A' : '#F8FAFC' },
                      ]}
                    >
                      {pendingVideoUpgrade.direction === 'incoming'
                        ? `${pendingVideoUpgrade.requestedByName} wants to switch to a video call`
                        : `Requesting video call with ${pendingVideoUpgrade.requestedByName}…`}
                    </Text>
                  </View>

                  {pendingVideoUpgrade.direction === 'incoming' ? (
                    <View style={styles.videoUpgradeBtnRow}>
                      <Pressable
                        onPress={() => void declineVideoUpgrade()}
                        style={[
                          styles.videoUpgradeBtnSecondary,
                          isLightAudioSurface
                            ? { backgroundColor: 'rgba(15, 23, 42, 0.08)' }
                            : { backgroundColor: 'rgba(255, 255, 255, 0.12)' },
                        ]}
                        accessibilityLabel="Decline video call switch"
                        testID="audio-video-upgrade-decline"
                      >
                        <Text
                          style={[
                            styles.videoUpgradeBtnText,
                            { color: isLightAudioSurface ? '#0F172A' : '#F8FAFC' },
                          ]}
                        >
                          Decline
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void acceptVideoUpgrade()}
                        style={styles.videoUpgradeBtnPrimary}
                        accessibilityLabel="Accept video call switch"
                        testID="audio-video-upgrade-accept"
                      >
                        <Video size={14} color="#FFFFFF" />
                        <Text style={[styles.videoUpgradeBtnText, { color: '#FFFFFF' }]}>
                          Accept
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      onPress={cancelVideoUpgradeRequest}
                      style={[
                        styles.videoUpgradeBtnSecondary,
                        { alignSelf: 'flex-end' },
                        isLightAudioSurface
                          ? { backgroundColor: 'rgba(15, 23, 42, 0.08)' }
                          : { backgroundColor: 'rgba(255, 255, 255, 0.12)' },
                      ]}
                      accessibilityLabel="Dismiss video call request"
                    >
                      <Text
                        style={[
                          styles.videoUpgradeBtnText,
                          { color: isLightAudioSurface ? '#0F172A' : '#F8FAFC' },
                        ]}
                      >
                        Dismiss
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : null}

              {callError ? (
                <Pressable
                  onPress={clearError}
                  style={[
                    styles.audioErrorPill,
                    isLightAudioSurface
                      ? { backgroundColor: 'rgba(254, 226, 226, 0.94)', borderColor: 'rgba(220, 38, 38, 0.25)' }
                      : { backgroundColor: 'rgba(127, 29, 29, 0.85)', borderColor: 'rgba(248, 113, 113, 0.35)' },
                  ]}
                  accessibilityLabel="Dismiss call notification"
                >
                  <Text
                    style={[
                      styles.audioErrorText,
                      { color: isLightAudioSurface ? '#B91C1C' : '#FEE2E2' },
                    ]}
                  >
                    {callError}
                  </Text>
                  <X size={13} color={isLightAudioSurface ? '#B91C1C' : '#FEE2E2'} />
                </Pressable>
              ) : null}
            </View>
        )}

        {!inSystemPip ? (
          isVideoLayout ? (
            <View style={[styles.controlsArea, styles.videoControlsArea]}>
              {activeCall?.status === 'reconnecting' || activeCall?.peerReconnecting || activeCall?.recoveringConnection ? (
                <Pressable
                  disabled={reconnectingIce}
                  onPress={async () => {
                    if (reconnectingIce) return;
                    setReconnectingIce(true);
                    try {
                      await restartIce();
                    } finally {
                      setReconnectingIce(false);
                    }
                  }}
                  style={[styles.retryPill, reconnectingIce && { opacity: 0.7 }]}
                >
                  <RefreshCw size={14} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 }}>
                    {reconnectingIce
                      ? 'Syncing Media…'
                      : activeCall?.peerReconnecting
                        ? 'Peer Reconnecting… Tap to Sync'
                        : 'Reconnect Media'}
                  </Text>
                </Pressable>
              ) : null}

              <View
                style={[
                  styles.videoDock,
                  { maxWidth: layout.isLandscape ? 420 : 396 },
                ]}
              >
                <Pressable
                  onPress={() => setShowMoreSheet(true)}
                  hitSlop={6}
                  style={[
                    styles.videoDockCircle,
                    showMoreSheet && styles.videoDockCircleActive,
                  ]}
                  accessibilityLabel="More call options"
                >
                  <Ellipsis size={22} color={showMoreSheet ? '#111827' : '#FFFFFF'} />
                </Pressable>

                <Pressable
                  onPress={() => {
                    if (hasExternalRoutes) {
                      void refreshAudioRoutes();
                      setShowAudioPicker(true);
                    } else {
                      toggleSpeaker();
                    }
                  }}
                  onLongPress={() => {
                    void refreshAudioRoutes();
                    setShowAudioPicker(true);
                  }}
                  hitSlop={6}
                  style={[
                    styles.videoDockCircle,
                    (activeCall?.speakerOn ||
                      activeRoute?.type === 'bluetooth' ||
                      activeRoute?.type === 'headset') &&
                      styles.videoDockCircleActive,
                  ]}
                  accessibilityLabel={`Audio output: ${audioLabel}`}
                >
                  {activeRoute?.type === 'bluetooth' ? (
                    <Bluetooth
                      size={22}
                      color={
                        activeCall?.speakerOn || activeRoute?.type === 'bluetooth'
                          ? '#111827'
                          : '#FFFFFF'
                      }
                    />
                  ) : activeRoute?.type === 'headset' ? (
                    <Headphones size={22} color="#111827" />
                  ) : activeCall?.speakerOn ? (
                    <Volume2 size={22} color="#111827" />
                  ) : (
                    <VolumeX size={22} color="#FFFFFF" />
                  )}
                </Pressable>

                <Pressable
                  onPress={toggleCamera}
                  hitSlop={6}
                  style={[
                    styles.videoDockCircle,
                    activeCall?.cameraEnabled !== false && styles.videoDockCircleActive,
                  ]}
                  accessibilityLabel={activeCall?.cameraEnabled === false ? 'Turn camera on' : 'Turn camera off'}
                >
                  {activeCall?.cameraEnabled !== false ? (
                    <Video size={22} color="#111827" />
                  ) : (
                    <VideoOff size={22} color="#FFFFFF" />
                  )}
                </Pressable>

                <Pressable
                  onPress={toggleMute}
                  hitSlop={6}
                  style={[
                    styles.videoDockCircle,
                    activeCall?.muted && styles.videoDockCircleActive,
                    Boolean(activeCall?.micUnavailableReason) && {
                      backgroundColor: 'rgba(239, 68, 68, 0.28)',
                      borderWidth: 1,
                      borderColor: '#FCA5A5',
                    },
                  ]}
                  accessibilityLabel={
                    activeCall?.micUnavailableReason
                      ? 'Microphone permission or hardware unavailable'
                      : activeCall?.muted
                        ? 'Unmute microphone'
                        : 'Mute microphone'
                  }
                >
                  {activeCall?.micUnavailableReason ? (
                    <MicOff size={22} color="#FCA5A5" />
                  ) : activeCall?.muted ? (
                    <MicOff size={22} color="#111827" />
                  ) : (
                    <Mic size={22} color="#FFFFFF" />
                  )}
                </Pressable>

                <Pressable
                  disabled={endingCall}
                  onPress={async () => {
                    if (endingCall) return;
                    setEndingCall(true);
                    try {
                      await endActiveCall('hangup');
                      if (router.canGoBack()) {
                        router.back();
                      } else {
                        router.replace('/(tabs)/chats');
                      }
                    } finally {
                      setEndingCall(false);
                    }
                  }}
                  style={[
                    styles.videoEndBtn,
                    { opacity: endingCall ? 0.65 : 1 },
                  ]}
                  accessibilityLabel={`End call ${callId}`}
                >
                  <PhoneOff size={23} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.controlsArea}>
              {activeCall?.status === 'reconnecting' || activeCall?.peerReconnecting || activeCall?.recoveringConnection ? (
                <Pressable
                  disabled={reconnectingIce}
                  onPress={async () => {
                    if (reconnectingIce) return;
                    setReconnectingIce(true);
                    try {
                      await restartIce();
                    } finally {
                      setReconnectingIce(false);
                    }
                  }}
                  style={[styles.retryPill, reconnectingIce && { opacity: 0.7 }]}
                >
                  <RefreshCw size={14} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 }}>
                    {reconnectingIce
                      ? 'Syncing Media…'
                      : activeCall?.peerReconnecting
                        ? 'Peer Reconnecting… Tap to Sync'
                        : 'Reconnect Media'}
                  </Text>
                </Pressable>
              ) : null}

              <View
                style={[
                  styles.audioGridCard,
                  isLightAudioSurface
                    ? styles.audioGridCardLight
                    : styles.audioGridCardDark,
                  (layout.isLandscape || layout.isShortScreen) && {
                    paddingVertical: 12,
                    gap: 10,
                  },
                  { maxWidth: layout.isLandscape ? 420 : 384 },
                ]}
                testID="audio-call-control-grid"
              >
                <View style={styles.audioGridRow}>
                  <AudioGridButton
                    icon={
                      activeRoute?.type === 'bluetooth' ? (
                        <Bluetooth
                          size={22}
                          color={
                            isLightAudioSurface
                              ? '#FFFFFF'
                              : '#111827'
                          }
                        />
                      ) : activeRoute?.type === 'headset' ? (
                        <Headphones
                          size={22}
                          color={isLightAudioSurface ? '#FFFFFF' : '#111827'}
                        />
                      ) : activeCall?.speakerOn ? (
                        <Volume2
                          size={22}
                          color={isLightAudioSurface ? '#FFFFFF' : '#111827'}
                        />
                      ) : (
                        <VolumeX
                          size={22}
                          color={isLightAudioSurface ? '#0F172A' : '#FFFFFF'}
                        />
                      )
                    }
                    label={
                      activeRoute?.type === 'bluetooth'
                        ? 'Bluetooth'
                        : activeRoute?.type === 'headset'
                          ? 'Headset'
                          : 'Speaker'
                    }
                    active={Boolean(
                      activeCall?.speakerOn ||
                        activeRoute?.type === 'bluetooth' ||
                        activeRoute?.type === 'headset',
                    )}
                    lightSurface={isLightAudioSurface}
                    accessibilityLabel={`Audio output: ${audioLabel}`}
                    onPress={() => {
                      if (hasExternalRoutes) {
                        void refreshAudioRoutes();
                        setShowAudioPicker(true);
                      } else {
                        toggleSpeaker();
                      }
                    }}
                    onLongPress={() => {
                      void refreshAudioRoutes();
                      setShowAudioPicker(true);
                    }}
                  />

                  <AudioGridButton
                    icon={
                      <Video
                        size={22}
                        color={
                          pendingVideoUpgrade?.direction === 'outgoing'
                            ? isLightAudioSurface
                              ? '#FFFFFF'
                              : '#111827'
                            : isLightAudioSurface
                              ? '#0F172A'
                              : '#FFFFFF'
                        }
                      />
                    }
                    label="Video"
                    active={pendingVideoUpgrade?.direction === 'outgoing'}
                    disabled={!isCallConnected || pendingVideoUpgrade?.direction === 'outgoing'}
                    lightSurface={isLightAudioSurface}
                    accessibilityLabel="Switch audio call to video call"
                    testID="audio-switch-video-btn"
                    onPress={() => void requestVideoUpgrade()}
                  />

                  <AudioGridButton
                    icon={
                      activeCall?.micUnavailableReason ? (
                        <MicOff size={22} color="#EF4444" />
                      ) : activeCall?.muted ? (
                        <MicOff
                          size={22}
                          color={isLightAudioSurface ? '#FFFFFF' : '#111827'}
                        />
                      ) : (
                        <Mic
                          size={22}
                          color={isLightAudioSurface ? '#0F172A' : '#FFFFFF'}
                        />
                      )
                    }
                    label={
                      activeCall?.micUnavailableReason
                        ? 'Mic Blocked'
                        : activeCall?.muted
                          ? 'Unmute'
                          : 'Mute'
                    }
                    active={Boolean(activeCall?.muted) && !activeCall?.micUnavailableReason}
                    lightSurface={isLightAudioSurface}
                    accessibilityLabel={
                      activeCall?.micUnavailableReason
                        ? 'Microphone unavailable'
                        : activeCall?.muted
                          ? 'Unmute microphone'
                          : 'Mute microphone'
                    }
                    onPress={toggleMute}
                  />
                </View>

                <View style={styles.audioGridRow}>
                  <AudioGridButton
                    icon={
                      <Ellipsis
                        size={22}
                        color={
                          showMoreSheet
                            ? isLightAudioSurface
                              ? '#FFFFFF'
                              : '#111827'
                            : isLightAudioSurface
                              ? '#0F172A'
                              : '#FFFFFF'
                        }
                      />
                    }
                    label="More"
                    active={showMoreSheet}
                    lightSurface={isLightAudioSurface}
                    accessibilityLabel="More call options"
                    onPress={() => setShowMoreSheet(true)}
                  />

                  <Pressable
                    disabled={endingCall}
                    onPress={async () => {
                      if (endingCall) return;
                      setEndingCall(true);
                      try {
                        await endActiveCall('hangup');
                        if (router.canGoBack()) {
                          router.back();
                        } else {
                          router.replace('/(tabs)/chats');
                        }
                      } finally {
                        setEndingCall(false);
                      }
                    }}
                    style={[styles.ctrlCol, { opacity: endingCall ? 0.65 : 1 }]}
                    accessibilityLabel={`End call ${callId}`}
                  >
                    <View style={styles.audioGridEndCircle}>
                      <PhoneOff size={23} color="#FFFFFF" />
                    </View>
                    <Text
                      style={[
                        styles.audioGridLabel,
                        { color: isLightAudioSurface ? '#334155' : '#E2E8F0' },
                      ]}
                    >
                      End
                    </Text>
                  </Pressable>

                  <AudioGridButton
                    icon={
                      activeCall?.screenSharing ? (
                        <MonitorOff
                          size={22}
                          color={isLightAudioSurface ? '#FFFFFF' : '#111827'}
                        />
                      ) : (
                        <MonitorUp
                          size={22}
                          color={isLightAudioSurface ? '#0F172A' : '#FFFFFF'}
                        />
                      )
                    }
                    label={activeCall?.screenSharing ? 'Stop' : 'Share'}
                    active={Boolean(activeCall?.screenSharing)}
                    disabled={!isCallConnected && !activeCall?.screenSharing}
                    lightSurface={isLightAudioSurface}
                    accessibilityLabel={
                      activeCall?.screenSharing ? 'Stop screen sharing' : 'Share screen'
                    }
                    testID="audio-share-screen-btn"
                    onPress={() => void toggleScreenShare(triggerIosBroadcastPicker)}
                  />
                </View>
              </View>
            </View>
          )
        ) : null}
      </SafeAreaView>

      {(showFloatingPip || (inSystemPip && hasLocalVideo)) && RtcView ? (
        <Animated.View
          style={[
            styles.localPip,
            isVideoLayout && styles.videoLocalPip,
            inSystemPip
              ? { width: 48, height: 66, bottom: 8, right: 8, borderRadius: 8 }
              : {
                  left: pipPos.x,
                  top: pipPos.y,
                  bottom: undefined,
                  right: undefined,
                  width: pipBounds.width,
                  height: pipBounds.height,
                  transform: [{ scale: swapAnim }],
                },
          ]}
        >
          <View
            style={{ flex: 1 }}
            {...(inSystemPip ? {} : pipPanResponder.panHandlers)}
            accessible={!inSystemPip}
            accessibilityRole="button"
            accessibilityLabel="Swap main and small video views"
          >
            {viewSwapped ? (
              hasRemoteVideo ? (
                <RtcView
                  key={`remote-pip-${activeCall!.callId}-${effectiveObjectFit}${androidRemoteVideoKeySuffix}`}
                  streamURL={activeCall!.remoteStream.toURL()}
                  objectFit={effectiveObjectFit}
                  zOrder={1}
                  style={{ flex: 1 }}
                />
              ) : (
                <View style={styles.pipRemoteFallback}>
                  <View style={{ position: 'relative' }}>
                    <AvatarBadge
                      username={activeCall?.peer.username ?? 'Call'}
                      displayName={activeCall?.peer.displayName}
                      avatarUrl={activeCall?.peer.avatarUrl}
                      size={40}
                    />
                    {activeCall?.peerMuted ? (
                      <View style={styles.pipFallbackMutedDot} testID="pip-fallback-peer-muted">
                        <MicOff size={10} color="#FFFFFF" />
                      </View>
                    ) : null}
                  </View>
                  <Text numberOfLines={1} style={styles.pipFallbackLabel}>
                    {activeCall?.status === 'connected' ? 'Camera off' : getPrimaryDisplayName(activeCall?.peer, 'Connecting')}
                  </Text>
                </View>
              )
            ) : hasLocalVideo ? (
              <RtcView
                key={`local-pip-${activeCall?.screenSharing ? 'screen' : 'cam'}${androidLocalVideoKeySuffix}`}
                streamURL={localPreviewStream.toURL()}
                objectFit={activeCall?.screenSharing ? 'contain' : 'cover'}
                mirror={!Boolean(activeCall?.screenSharing)}
                zOrder={1}
                style={{ flex: 1 }}
              />
            ) : (
              <View style={styles.pipRemoteFallback}>
                <VideoOff size={20} color="#CBD5E1" />
                <Text numberOfLines={1} style={styles.pipFallbackLabel}>
                  Camera off
                </Text>
              </View>
            )}
          </View>
          {isVideoLayout && !inSystemPip ? (
            <View style={styles.pipOverlayActions}>
              {!viewSwapped && activeCall?.cameraEnabled !== false && !activeCall?.screenSharing ? (
                <Pressable
                  onPress={switchCamera}
                  hitSlop={6}
                  style={styles.pipMiniCircleBtn}
                  accessibilityLabel="Switch camera"
                >
                  <SwitchCamera size={15} color="#FFFFFF" />
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => setContainVideoFit((prev) => !prev)}
                hitSlop={6}
                style={[
                  styles.pipMiniCircleBtn,
                  containVideoFit && { backgroundColor: 'rgba(255, 255, 255, 0.92)' },
                ]}
                accessibilityLabel="Toggle video fit or fill scaling"
              >
                <Maximize2 size={14} color={containVideoFit ? '#111827' : '#FFFFFF'} />
              </Pressable>
            </View>
          ) : null}
        </Animated.View>
      ) : null}

      <Modal
        visible={showAudioPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAudioPicker(false)}
      >
        <Pressable style={styles.routeBackdrop} onPress={() => setShowAudioPicker(false)}>
          <View
            style={[
              styles.routeSheet,
              isLightModal && {
                backgroundColor: '#FFFFFF',
                borderColor: 'rgba(15, 23, 42, 0.12)',
              },
            ]}
          >
            <View style={styles.routeHeaderRow}>
              <Text style={[styles.routeTitle, isLightModal && { color: '#0F172A' }]}>
                Audio Output · {audioLabel}
              </Text>
              <Pressable onPress={() => setShowAudioPicker(false)} hitSlop={8}>
                <X size={18} color={isLightModal ? '#475569' : '#94A3B8'} />
              </Pressable>
            </View>
            {(activeCall?.audioRoutes ?? []).map((route) => {
              const IconComp =
                route.type === 'bluetooth'
                  ? Bluetooth
                  : route.type === 'headset'
                    ? Headphones
                    : route.type === 'speaker'
                      ? Volume2
                      : Phone;
              return (
                <Pressable
                  key={route.id}
                  style={[styles.routeRow, route.selected && styles.routeRowActive]}
                  onPress={() => {
                    void selectAudioRoute(route);
                    setShowAudioPicker(false);
                  }}
                >
                  <IconComp
                    size={18}
                    color={
                      route.selected
                        ? isLightModal
                          ? '#2563EB'
                          : '#60A5FA'
                        : isLightModal
                          ? '#475569'
                          : '#CBD5E1'
                    }
                  />
                  <Text
                    style={[
                      styles.routeRowText,
                      isLightModal && { color: '#0F172A' },
                    ]}
                  >
                    {route.name}
                  </Text>
                  {route.selected ? (
                    <Check size={16} color={isLightModal ? '#2563EB' : '#60A5FA'} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={showMoreSheet}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMoreSheet(false)}
      >
        <Pressable style={styles.routeBackdrop} onPress={() => setShowMoreSheet(false)}>
          <View
            style={[
              styles.routeSheet,
              isLightModal && {
                backgroundColor: '#FFFFFF',
                borderColor: 'rgba(15, 23, 42, 0.12)',
              },
            ]}
          >
            <View style={styles.routeHeaderRow}>
              <Text style={[styles.routeTitle, isLightModal && { color: '#0F172A' }]}>
                Call Controls & Options
              </Text>
              <Pressable onPress={() => setShowMoreSheet(false)} hitSlop={8}>
                <X size={18} color={isLightModal ? '#475569' : '#94A3B8'} />
              </Pressable>
            </View>

            <Pressable
              style={[styles.routeRow, activeCall?.screenSharing && styles.routeRowActive]}
              onPress={() => {
                setShowMoreSheet(false);
                void toggleScreenShare(triggerIosBroadcastPicker);
              }}
            >
              {activeCall?.screenSharing ? (
                <MonitorOff size={18} color="#EF4444" />
              ) : (
                <MonitorUp size={18} color={isLightModal ? '#2563EB' : '#60A5FA'} />
              )}
              <Text style={[styles.routeRowText, isLightModal && { color: '#0F172A' }]}>
                {activeCall?.screenSharing ? 'Stop Screen Sharing' : 'Share Screen'}
              </Text>
            </Pressable>

            <Pressable
              style={[styles.routeRow, activeCall?.lowBandwidthMode && styles.routeRowActive]}
              onPress={() => {
                void toggleLowBandwidthMode();
                setShowMoreSheet(false);
              }}
            >
              <Gauge size={18} color={isLightModal ? '#2563EB' : '#60A5FA'} />
              <Text style={[styles.routeRowText, isLightModal && { color: '#0F172A' }]}>
                {activeCall?.lowBandwidthMode ? 'Data Saver Mode · On' : 'HD Video Mode'}
              </Text>
              {activeCall?.lowBandwidthMode ? (
                <Check size={16} color={isLightModal ? '#2563EB' : '#60A5FA'} />
              ) : null}
            </Pressable>

            <Pressable
              style={styles.routeRow}
              onPress={() => {
                setShowMoreSheet(false);
                void refreshAudioRoutes();
                setShowAudioPicker(true);
              }}
            >
              <Bluetooth size={18} color={isLightModal ? '#2563EB' : '#60A5FA'} />
              <Text style={[styles.routeRowText, isLightModal && { color: '#0F172A' }]}>
                Audio Output · {audioLabel}
              </Text>
            </Pressable>

            <Pressable
              style={[styles.routeRow, showQualityHud && styles.routeRowActive]}
              onPress={() => {
                setShowQualityHud((v) => !v);
                setShowMoreSheet(false);
              }}
            >
              <Wifi size={18} color={isLightModal ? '#2563EB' : '#60A5FA'} />
              <Text style={[styles.routeRowText, isLightModal && { color: '#0F172A' }]}>
                {showQualityHud ? 'Hide Network & E2E Details' : 'Network & E2E Details'}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </LinearGradient>
  );
}

const AudioGridButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  disabled?: boolean;
  lightSurface?: boolean;
  accessibilityLabel: string;
  testID?: string;
  onPress: () => void;
  onLongPress?: () => void;
}> = ({
  icon,
  label,
  active,
  disabled,
  lightSurface,
  accessibilityLabel,
  testID,
  onPress,
  onLongPress,
}) => (
  <Pressable
    onPress={onPress}
    onLongPress={onLongPress}
    disabled={disabled}
    style={[styles.ctrlCol, disabled && { opacity: 0.42 }]}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(active) }}
    testID={testID}
  >
    <View
      style={[
        styles.audioGridCircle,
        active
          ? lightSurface
            ? styles.audioGridCircleActiveLight
            : styles.audioGridCircleActiveDark
          : lightSurface
            ? styles.audioGridCircleIdleLight
            : styles.audioGridCircleIdleDark,
      ]}
    >
      {icon}
    </View>
    <Text
      numberOfLines={1}
      style={[
        styles.audioGridLabel,
        {
          color: disabled
            ? lightSurface
              ? '#94A3B8'
              : 'rgba(255, 255, 255, 0.45)'
            : lightSurface
              ? '#334155'
              : '#E2E8F0',
        },
      ]}
    >
      {label}
    </Text>
  </Pressable>
);

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: { flex: 1, justifyContent: 'space-between', padding: SPACING.lg },
  videoOverlay: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
  },
  videoTopScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 140,
    zIndex: 0,
  },
  videoBottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 130,
    zIndex: 0,
  },
  videoStageSpacer: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoScreenShareOverlay: {
    position: 'absolute',
    top: 8,
    left: 12,
    right: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    zIndex: 10,
  },
  videoTopBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingTop: 4,
    gap: 10,
  },
  videoTopCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(16, 18, 20, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoTopCircleBtnActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  videoCenterHeader: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 2,
    gap: 2,
  },
  videoHeaderName: {
    color: '#FFFFFF',
    fontSize: 17.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  videoHeaderTimer: {
    color: 'rgba(255, 255, 255, 0.90)',
    fontSize: 13.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  videoSubStatusPill: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(16, 18, 20, 0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    maxWidth: 190,
  },
  videoSubStatusText: {
    color: '#E2E8F0',
    fontSize: 11,
    fontWeight: '600',
  },
  videoTopRightStack: {
    alignItems: 'center',
    gap: 10,
  },
  videoAvatarCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingBottom: 32,
  },
  videoAvatarName: {
    color: '#E5E7EB',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 2,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  minimizeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.76)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityHudCard: {
    alignSelf: 'center',
    width: '100%',
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.35)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  qualityHudTitle: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '700',
  },
  qualityGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  qualityMetric: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  quickPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  hiddenScreenPicker: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    top: -10,
    left: -10,
  },
  screenShareBannerRow: {
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  screenShareBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  screenShareBadgeText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  screenShareStopBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(220, 38, 38, 0.90)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  screenShareStopText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  quickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  quickPillActive: {
    backgroundColor: 'rgba(37, 99, 235, 0.85)',
    borderColor: 'rgba(147, 197, 253, 0.6)',
  },
  quickPillText: {
    color: '#F1F5F9',
    fontSize: 12.5,
    fontWeight: '700',
  },
  encBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  encText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
  qualityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  qualityText: { color: '#34D399', fontSize: 12, fontWeight: '700' },
  avatarStage: { alignItems: 'center', gap: 12 },
  peerTitle: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', marginTop: 8 },
  handleSub: { color: '#94A3B8', fontSize: 14, fontWeight: '600' },
  routeBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'flex-end',
    padding: SPACING.lg,
  },
  routeSheet: {
    backgroundColor: '#0F172A',
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    padding: SPACING.md,
    gap: 8,
  },
  routeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    paddingHorizontal: 6,
  },
  routeTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
  },
  routeRowActive: {
    backgroundColor: 'rgba(59, 130, 246, 0.16)',
  },
  routeRowText: {
    flex: 1,
    color: '#F1F5F9',
    fontSize: 15,
    fontWeight: '600',
  },
  peerTitleSmall: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
  },
  videoTopName: { alignItems: 'center', marginTop: 8, gap: 4 },
  statusLabel: { color: '#CBD5E1', fontSize: 16, fontWeight: '600' },
  errorBanner: { color: '#FCA5A5', fontSize: 13.5, fontWeight: '600', textAlign: 'center' },
  localPip: {
    position: 'absolute',
    right: 18,
    bottom: 184,
    width: 124,
    height: 192,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1B1D20',
    zIndex: 30,
  },
  videoLocalPip: {
    width: 124,
    height: 192,
    borderRadius: 18,
    borderWidth: 0,
    backgroundColor: '#1B1D20',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
    zIndex: 30,
  },
  pipRemoteFallback: {
    flex: 1,
    backgroundColor: '#23262A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    gap: 8,
  },
  pipFallbackLabel: {
    color: '#E2E8F0',
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  pipFallbackMutedDot: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#23262A',
  },
  peerCameraOffPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  peerCameraOffText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  localCameraOffStage: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  enableCamPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  pipOverlayActions: {
    position: 'absolute',
    top: 8,
    right: 8,
    gap: 8,
    alignItems: 'center',
  },
  pipMiniCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(18, 20, 22, 0.70)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  localPipLandscape: {
    width: 158,
    height: 112,
    bottom: 24,
  },
  controlsArea: { alignItems: 'center', gap: 12 },
  videoControlsArea: {
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  videoDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    backgroundColor: 'rgba(42, 44, 47, 0.90)',
    borderRadius: 36,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingVertical: 10,
    paddingHorizontal: 14,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  videoDockCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(62, 65, 69, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoDockCircleActive: {
    backgroundColor: '#FFFFFF',
  },
  videoEndBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#EA2839',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    backgroundColor: 'rgba(15, 23, 42, 0.80)',
    borderRadius: RADII.xxl,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  ctrlCol: { alignItems: 'center', gap: 7, minWidth: 68 },
  ctrlCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlLabel: { color: '#CBD5E1', fontSize: 11, fontWeight: '600' },
  audioTopBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingTop: 4,
    gap: 10,
  },
  audioTopCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioTopCircleBtnLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.86)',
    borderColor: 'rgba(15, 23, 42, 0.09)',
    shadowColor: '#1E3A8A',
    shadowOpacity: 0.07,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  audioTopCircleBtnDark: {
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  audioTopCircleBtnActiveLight: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  audioTopCircleBtnActiveDark: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  audioCenterHeader: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 2,
    gap: 2,
  },
  audioHeaderName: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  audioHeaderTimer: {
    fontSize: 13.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  audioSubStatusPill: {
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 200,
  },
  audioSubStatusPillLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderColor: 'rgba(15, 23, 42, 0.08)',
  },
  audioSubStatusPillDark: {
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  audioSubStatusText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  audioTopRightStack: {
    alignItems: 'center',
    gap: 10,
  },
  audioAvatarStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 12,
  },
  audioAvatarGlowWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioAvatarRing: {
    borderRadius: 999,
    padding: 4,
    borderWidth: 2,
  },
  audioAvatarRingLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    borderColor: 'rgba(43, 127, 255, 0.22)',
    shadowColor: '#1E3A8A',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  audioAvatarRingDark: {
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    borderColor: 'rgba(147, 197, 253, 0.28)',
  },
  videoUpgradeCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  videoUpgradeCardLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderColor: 'rgba(37, 99, 235, 0.22)',
    shadowColor: '#1E3A8A',
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  videoUpgradeCardDark: {
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderColor: 'rgba(96, 165, 250, 0.35)',
  },
  videoUpgradeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  videoUpgradeText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
  },
  videoUpgradeBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  videoUpgradeBtnSecondary: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  videoUpgradeBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  videoUpgradeBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  audioErrorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '90%',
  },
  audioErrorText: {
    fontSize: 12,
    fontWeight: '700',
  },
  audioGridCard: {
    width: '100%',
    borderRadius: 28,
    borderWidth: 1,
    paddingVertical: 18,
    paddingHorizontal: 14,
    gap: 14,
  },
  audioGridCardLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.84)',
    borderColor: 'rgba(15, 23, 42, 0.08)',
    shadowColor: '#1E3A8A',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  audioGridCardDark: {
    backgroundColor: 'rgba(22, 26, 36, 0.84)',
    borderColor: 'rgba(255, 255, 255, 0.10)',
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  audioGridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  audioGridCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioGridCircleIdleLight: {
    backgroundColor: 'rgba(15, 23, 42, 0.07)',
  },
  audioGridCircleIdleDark: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  audioGridCircleActiveLight: {
    backgroundColor: '#0F172A',
  },
  audioGridCircleActiveDark: {
    backgroundColor: '#FFFFFF',
  },
  audioGridEndCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EA2839',
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioGridLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  endBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  peerMutedIconPill: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarMutedBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
