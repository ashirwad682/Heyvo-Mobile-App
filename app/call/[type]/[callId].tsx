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
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Bluetooth,
  Check,
  Gauge,
  Headphones,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react-native';
import { AvatarBadge } from '../../../src/components/GlassPrimitives';
import { useCallStore } from '../../../src/store/useCallStore';
import { useThemeStore } from '../../../src/store/useThemeStore';
import { useResponsiveLayout } from '../../../src/theme/responsive';
import { getAtHandle, getPrimaryDisplayName } from '../../../src/utils/profile';
import { formatDurationClock } from '../../../src/utils/time';
import { RADII, SPACING } from '../../../src/theme/tokens';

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
  const inSystemPip = useCallStore((s) => s.inSystemPip);
  const callError = useCallStore((s) => s.callError);
  const toggleMute = useCallStore((s) => s.toggleMute);
  const toggleCamera = useCallStore((s) => s.toggleCamera);
  const toggleSpeaker = useCallStore((s) => s.toggleSpeaker);
  const toggleLowBandwidthMode = useCallStore((s) => s.toggleLowBandwidthMode);
  const toggleScreenShare = useCallStore((s) => s.toggleScreenShare);
  const selectAudioRoute = useCallStore((s) => s.selectAudioRoute);
  const refreshAudioRoutes = useCallStore((s) => s.refreshAudioRoutes);
  const switchCamera = useCallStore((s) => s.switchCamera);
  const restartIce = useCallStore((s) => s.restartIce);
  const endActiveCall = useCallStore((s) => s.endActiveCall);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [showAudioPicker, setShowAudioPicker] = useState(false);
  const [showQualityHud, setShowQualityHud] = useState(false);
  const [containVideoFit, setContainVideoFit] = useState(false);
  const [pipLeftSide, setPipLeftSide] = useState(false);
  const [endingCall, setEndingCall] = useState(false);
  const [reconnectingIce, setReconnectingIce] = useState(false);
  const haloAnim = useRef(new Animated.Value(0)).current;
  const screenPickerRef = useRef<any>(null);
  const RtcView = getRtcViewComponent();
  const ScreenCapturePicker = getScreenCapturePickerComponent();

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
  }, [showAudioPicker, router]);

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

  // Dismiss gracefully if active call ends cleanly from remote side
  useEffect(() => {
    if (!activeCall) {
      const t = setTimeout(() => {
        if (!useCallStore.getState().activeCall && router.canGoBack()) {
          router.back();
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
          (t: any) => t.readyState === 'live' && t.enabled !== false && t.muted !== true,
        );
  const hasRemoteVideo = Boolean(
    (_rev >= 0) &&
      (isVideo || activeCall?.peerScreenSharing) &&
      RtcView &&
      activeCall?.remoteStream &&
      typeof activeCall.remoteStream.toURL === 'function' &&
      hasRemoteVideoTrack,
  );

  const localPreviewStream =
    activeCall?.screenSharing && activeCall?.screenStream
      ? activeCall.screenStream
      : activeCall?.localStream;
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
      ? 'Bluetooth'
      : activeRoute.type === 'headset'
        ? 'Headset'
        : activeRoute.type === 'speaker'
          ? 'Speaker'
          : 'Earpiece'
    : activeCall?.speakerOn
      ? 'Speaker'
      : 'Earpiece';
  const hasExternalRoutes = (activeCall?.audioRoutes?.length ?? 0) > 2;

  const statusText = !activeCall
    ? 'Call Ended'
    : activeCall.peerReconnecting
      ? 'Peer reconnecting (15s grace)…'
      : activeCall.status === 'reconnecting' || activeCall.recoveringConnection
        ? 'Reconnecting media…'
        : activeCall.status === 'connected' && activeCall.connectedAt
          ? formatDurationClock(elapsedSec)
          : activeCall.status === 'connecting'
            ? 'Connecting DTLS-SRTP…'
            : activeCall.status === 'ringing'
            ? 'Ringing…'
            : 'Calling…';

  return (
    <LinearGradient colors={palette.callBgGradient} style={styles.root}>
      {ScreenCapturePicker ? (
        <ScreenCapturePicker
          ref={screenPickerRef}
          pointerEvents="none"
          style={styles.hiddenScreenPicker}
        />
      ) : null}

      {hasRemoteVideo && RtcView ? (
        <RtcView
          key={`${activeCall!.callId}-${activeCall?.remoteVideoRevision ?? 0}-${effectiveObjectFit}`}
          streamURL={activeCall!.remoteStream.toURL()}
          objectFit={effectiveObjectFit}
          zOrder={0}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      <SafeAreaView style={styles.overlay}>
        {!inSystemPip ? (
          <View style={styles.topBar}>
            <View style={styles.encBadge}>
              <ShieldCheck size={14} color="#60A5FA" />
              <Text style={styles.encText}>
                DTLS-SRTP{' '}
                {activeCall?.remoteFingerprint
                  ? `· ${activeCall.remoteFingerprint.slice(0, 10)}…`
                  : 'Encrypted'}
              </Text>
            </View>

            <View style={styles.topRightActions}>
              <Pressable
                onPress={() => setShowQualityHud((v) => !v)}
                hitSlop={6}
                style={styles.qualityPill}
                accessibilityLabel="Toggle call network quality details"
              >
                <Wifi
                  size={12}
                  color={
                    activeCall?.quality.quality === 'poor'
                      ? '#F87171'
                      : activeCall?.quality.quality === 'excellent'
                        ? '#34D399'
                        : '#60A5FA'
                  }
                />
                <Text style={styles.qualityText}>
                  {activeCall?.quality.rttMs !== null && activeCall?.quality.rttMs !== undefined
                    ? `${activeCall.quality.rttMs} ms · ${activeCall.quality.quality}`
                    : activeCall?.quality.quality ?? 'HD'}
                </Text>
              </Pressable>

              <Pressable
                onPress={minimizeCall}
                hitSlop={8}
                style={styles.minimizeBtn}
                accessibilityLabel="Minimize call to continue chatting"
              >
                <Minimize2 size={15} color="#E2E8F0" />
              </Pressable>
            </View>
          </View>
        ) : null}

        {!inSystemPip && showQualityHud && activeCall ? (
          <View style={styles.qualityHudCard}>
            <Text style={styles.qualityHudTitle}>
              Live Network & Media Telemetry
            </Text>
            <View style={styles.qualityGrid}>
              <Text style={styles.qualityMetric}>
                RTT: {activeCall.quality.rttMs ?? '—'} ms
              </Text>
              <Text style={styles.qualityMetric}>
                Loss: {activeCall.quality.packetLossPct ?? '—'}%
              </Text>
              <Text style={styles.qualityMetric}>
                Jitter: {activeCall.quality.jitterMs ?? '—'} ms
              </Text>
              <Text style={styles.qualityMetric}>
                Bitrate: {activeCall.quality.bitrateKbps ?? '—'} kbps
              </Text>
              {isVideo ? (
                <Text style={styles.qualityMetric}>
                  FPS: {activeCall.quality.fps ?? '—'}
                </Text>
              ) : null}
              <Text style={styles.qualityMetric}>
                ICE:{' '}
                {(activeCall.quality.transportProtocol ?? 'UDP').toUpperCase()}
                {activeCall.quality.candidateType ? ` (${activeCall.quality.candidateType})` : ''}
              </Text>
            </View>
          </View>
        ) : null}

        {!hasRemoteVideo ? (
          <View style={styles.avatarStage}>
            <View style={{ alignItems: 'center', justifyContent: 'center' }}>
              {activeCall?.status === 'connected' && !activeCall.peerMuted ? (
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    width: (layout.isLandscape || layout.isShortScreen ? 84 : 114) + 30,
                    height: (layout.isLandscape || layout.isShortScreen ? 84 : 114) + 30,
                    borderRadius: 999,
                    borderWidth: 2,
                    borderColor: 'rgba(56, 189, 248, 0.45)',
                    opacity: haloAnim.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.7] }),
                    transform: [
                      {
                        scale: haloAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.12] }),
                      },
                    ],
                  }}
                />
              ) : null}
              <AvatarBadge
                username={activeCall?.peer.username ?? 'Call'}
                displayName={activeCall?.peer.displayName}
                avatarUrl={activeCall?.peer.avatarUrl}
                size={layout.isLandscape || layout.isShortScreen ? 84 : 114}
              />
            </View>
            <Text style={styles.peerTitle}>{getPrimaryDisplayName(activeCall?.peer, 'Connecting')}</Text>
            {activeCall?.peer.displayName ? (
              <Text style={styles.handleSub}>{getAtHandle(activeCall.peer)}</Text>
            ) : null}
            <Text style={styles.statusLabel}>{statusText}</Text>
            {activeCall?.peerMuted ? (
              <Text style={styles.handleSub}>Peer microphone muted</Text>
            ) : null}
            {callError ? <Text style={styles.errorBanner}>{callError}</Text> : null}
          </View>
        ) : !inSystemPip ? (
          <View style={styles.videoTopName}>
            <Text style={styles.peerTitleSmall}>{getPrimaryDisplayName(activeCall?.peer)}</Text>
            <Text style={styles.statusLabel}>{statusText}</Text>
            {activeCall?.peerMuted ? (
              <Text style={styles.handleSub}>Peer microphone muted</Text>
            ) : null}
          </View>
        ) : null}

        {(activeCall?.screenSharing || activeCall?.peerScreenSharing) ? (
          <View style={styles.screenShareBannerRow}>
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
                <Text style={styles.screenShareStopText}>Sharing your screen · Stop</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {hasLocalVideo && RtcView ? (
          <Pressable
            onPress={() => setPipLeftSide((prev) => !prev)}
            style={[
              styles.localPip,
              layout.isLandscape ? styles.localPipLandscape : undefined,
              inSystemPip ? { width: 48, height: 66, bottom: 8, right: 8, borderRadius: 8 } : undefined,
              !inSystemPip && pipLeftSide ? { left: 18, right: undefined } : undefined,
              !inSystemPip && !pipLeftSide ? { right: 18, left: undefined } : undefined,
            ]}
            accessibilityLabel="Move self-view preview corner"
          >
            <RtcView
              key={`local-${activeCall?.screenSharing ? 'screen' : 'cam'}`}
              streamURL={localPreviewStream.toURL()}
              objectFit={activeCall?.screenSharing ? 'contain' : 'cover'}
              mirror={!Boolean(activeCall?.screenSharing)}
              zOrder={1}
              style={{ flex: 1 }}
            />
          </Pressable>
        ) : null}

        {!inSystemPip ? (
          <View style={styles.controlsArea}>
          <View style={styles.quickPillsRow}>
            <Pressable
              onPress={openInCallChat}
              style={styles.quickPill}
              accessibilityLabel="Open in-call messaging"
            >
              <MessageSquare size={14} color="#E2E8F0" />
              <Text style={styles.quickPillText}>In-Call Chat</Text>
            </Pressable>

            <Pressable
              onPress={() => void toggleScreenShare(triggerIosBroadcastPicker)}
              style={[
                styles.quickPill,
                activeCall?.screenSharing && styles.quickPillActive,
              ]}
              accessibilityLabel={activeCall?.screenSharing ? 'Stop screen sharing' : 'Share screen'}
            >
              {activeCall?.screenSharing ? (
                <MonitorOff size={14} color="#FFFFFF" />
              ) : (
                <MonitorUp size={14} color="#E2E8F0" />
              )}
              <Text style={styles.quickPillText}>
                {activeCall?.screenSharing ? 'Stop Share' : 'Share Screen'}
              </Text>
            </Pressable>

            {hasRemoteVideo ? (
              <Pressable
                onPress={() => setContainVideoFit((prev) => !prev)}
                style={[styles.quickPill, effectiveObjectFit === 'contain' && styles.quickPillActive]}
                accessibilityLabel="Toggle video fit or fill scaling"
              >
                <Maximize2 size={14} color="#E2E8F0" />
                <Text style={styles.quickPillText}>
                  {effectiveObjectFit === 'contain' ? 'Fit' : 'Fill'}
                </Text>
              </Pressable>
            ) : null}

            {isVideo ? (
              <Pressable
                onPress={() => void toggleLowBandwidthMode()}
                style={[
                  styles.quickPill,
                  activeCall?.lowBandwidthMode && styles.quickPillActive,
                ]}
                accessibilityLabel="Toggle low bandwidth data saver mode"
              >
                <Gauge size={14} color={activeCall?.lowBandwidthMode ? '#FFFFFF' : '#E2E8F0'} />
                <Text style={styles.quickPillText}>
                  {activeCall?.lowBandwidthMode ? 'Low Data · On' : 'HD Video'}
                </Text>
              </Pressable>
            ) : null}
          </View>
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

          <View style={styles.dock}>
            <ControlButton
              icon={
                activeCall?.muted ? (
                  <MicOff size={22} color="#FFFFFF" />
                ) : (
                  <Mic size={22} color="#FFFFFF" />
                )
              }
              label={activeCall?.muted ? 'Unmute' : 'Mute'}
              active={Boolean(activeCall?.muted)}
              onPress={toggleMute}
            />

            <ControlButton
              icon={
                activeRoute?.type === 'bluetooth' ? (
                  <Bluetooth size={22} color="#FFFFFF" />
                ) : activeRoute?.type === 'headset' ? (
                  <Headphones size={22} color="#FFFFFF" />
                ) : activeCall?.speakerOn ? (
                  <Volume2 size={22} color="#FFFFFF" />
                ) : (
                  <VolumeX size={22} color="#FFFFFF" />
                )
              }
              label={audioLabel}
              active={Boolean(activeCall?.speakerOn || activeRoute?.type === 'bluetooth' || activeRoute?.type === 'headset')}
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

            {isVideo ? (
              <>
                <ControlButton
                  icon={
                    activeCall?.cameraEnabled ? (
                      <Video size={22} color="#FFFFFF" />
                    ) : (
                      <VideoOff size={22} color="#FFFFFF" />
                    )
                  }
                  label={activeCall?.cameraEnabled ? 'Camera' : 'Cam Off'}
                  active={activeCall?.cameraEnabled === false}
                  onPress={toggleCamera}
                />
                <ControlButton
                  icon={<RefreshCw size={22} color="#FFFFFF" />}
                  label="Flip"
                  onPress={switchCamera}
                />
              </>
            ) : null}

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
              style={[styles.endBtn, { backgroundColor: '#EF4444', opacity: endingCall ? 0.65 : 1 }]}
              accessibilityLabel={`End call ${callId}`}
            >
              <PhoneOff size={24} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
        ) : null}
      </SafeAreaView>

      <Modal
        visible={showAudioPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAudioPicker(false)}
      >
        <Pressable style={styles.routeBackdrop} onPress={() => setShowAudioPicker(false)}>
          <View style={styles.routeSheet}>
            <Text style={styles.routeTitle}>Audio Output Route</Text>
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
                  <IconComp size={18} color={route.selected ? '#60A5FA' : '#CBD5E1'} />
                  <Text style={styles.routeRowText}>{route.name}</Text>
                  {route.selected ? <Check size={16} color="#60A5FA" /> : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </LinearGradient>
  );
}

const ControlButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}> = ({ icon, label, active, onPress, onLongPress }) => (
  <Pressable onPress={onPress} onLongPress={onLongPress} style={styles.ctrlCol} hitSlop={6}>
    <View
      style={[
        styles.ctrlCircle,
        { backgroundColor: active ? 'rgba(59, 130, 246, 0.72)' : 'rgba(255, 255, 255, 0.16)' },
      ]}
    >
      {icon}
    </View>
    <Text style={styles.ctrlLabel}>{label}</Text>
  </Pressable>
);

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: { flex: 1, justifyContent: 'space-between', padding: SPACING.lg },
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
  routeTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
    paddingHorizontal: 6,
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
    width: 112,
    height: 158,
    borderRadius: RADII.lg,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.45)',
    backgroundColor: '#0F172A',
  },
  localPipLandscape: {
    width: 158,
    height: 112,
    bottom: 164,
  },
  controlsArea: { alignItems: 'center', gap: 12 },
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
  ctrlCol: { alignItems: 'center', gap: 5 },
  ctrlCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlLabel: { color: '#CBD5E1', fontSize: 11, fontWeight: '600' },
  endBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
