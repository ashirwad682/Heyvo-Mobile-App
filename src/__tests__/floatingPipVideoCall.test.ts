/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clampMobilePipPoint,
  cornerToMobilePoint,
  getMobilePipDimensions,
  hasLiveRtcVideoTrack,
  nextMobilePipSize,
  snapMobilePipCorner,
} from '../services/floatingPipUtils';
import { useCallStore } from '../store/useCallStore';

const MOBILE_ROOT = path.resolve(__dirname, '../..');

describe('Floating PiP Video Call Geometry, Live Video Detection & Android System PiP', () => {
  beforeEach(() => {
    useCallStore.setState({ activeCall: null, incomingCall: null, callError: null, inSystemPip: false });
  });

  it('computes safe responsive portrait and landscape PiP dimensions within viewport caps', () => {
    const portraitStd = getMobilePipDimensions('standard', 390, 844);
    expect(portraitStd.width).toBe(178);
    expect(portraitStd.height).toBe(240);

    const landscapeStd = getMobilePipDimensions('standard', 844, 390);
    expect(landscapeStd.width).toBeGreaterThan(landscapeStd.height);
    expect(landscapeStd.height).toBeLessThanOrEqual(Math.floor(390 * 0.56));

    const tinyPhone = getMobilePipDimensions('large', 300, 520);
    expect(tinyPhone.width).toBeLessThanOrEqual(Math.floor(300 * 0.62));
    expect(tinyPhone.height).toBeLessThanOrEqual(Math.floor(520 * 0.46));

    expect(nextMobilePipSize('compact')).toBe('standard');
    expect(nextMobilePipSize('standard')).toBe('large');
    expect(nextMobilePipSize('large')).toBe('compact');
  });

  it('clamps coordinates inside safe-area bounds and snaps cleanly to nearest corner', () => {
    const insets = { top: 48, right: 0, bottom: 34, left: 0 };
    const clampedTopLeft = clampMobilePipPoint(-50, 0, 178, 240, 390, 844, insets);
    expect(clampedTopLeft).toEqual({ x: 10, y: 56 });

    const snapTopRight = snapMobilePipCorner(250, 70, 178, 240, 390, 844, insets);
    expect(snapTopRight.corner).toBe('top-right');
    expect(snapTopRight.x).toBe(390 - 178 - 10);
    expect(snapTopRight.y).toBe(56);

    const snapBottomLeft = snapMobilePipCorner(12, 620, 178, 240, 390, 844, insets);
    expect(snapBottomLeft.corner).toBe('bottom-left');
    expect(snapBottomLeft.x).toBe(10);
    expect(snapBottomLeft.y).toBe(844 - 240 - (34 + 14));

    const br = cornerToMobilePoint('bottom-right', 178, 240, 390, 844, insets);
    expect(br).toEqual({ x: 390 - 178 - 10, y: 844 - 240 - 48 });
  });

  it('detects live RTC video tracks accurately for camera-on, camera-off, and ended streams', () => {
    expect(hasLiveRtcVideoTrack(null)).toBe(false);
    expect(hasLiveRtcVideoTrack({ getVideoTracks: () => [] })).toBe(false);
    expect(
      hasLiveRtcVideoTrack({
        toURL: () => 'stream://1',
        getVideoTracks: () => [{ readyState: 'live', enabled: false, muted: false }],
      }),
    ).toBe(false);
    expect(
      hasLiveRtcVideoTrack({
        toURL: () => 'stream://2',
        getVideoTracks: () => [{ readyState: 'ended', enabled: true, muted: false }],
      }),
    ).toBe(false);
    expect(
      hasLiveRtcVideoTrack({
        toURL: () => 'stream://3',
        getVideoTracks: () => [{ readyState: 'live', enabled: true, muted: true }],
      }),
    ).toBe(false);
    expect(
      hasLiveRtcVideoTrack({
        toURL: () => 'stream://4',
        getVideoTracks: () => [{ readyState: 'live', enabled: true, muted: false }],
      }),
    ).toBe(true);
  });

  it('tracks system PiP mode cleanly and resets on call termination', async () => {
    useCallStore.setState({
      inSystemPip: true,
      activeCall: {
        callId: 'call-pip-1',
        conversationId: 'conv-1',
        peer: { id: 'p1', username: 'peer_user', phoneVerified: true },
        callType: 'video',
        direction: 'outgoing',
        status: 'connected',
        startedAt: new Date().toISOString(),
        connectedAt: new Date().toISOString(),
        muted: false,
        peerMuted: false,
        cameraEnabled: true,
        speakerOn: true,
        screenSharing: false,
        peerScreenSharing: false,
        screenStream: null,
        remoteVideoRevision: 0,
        lowBandwidthMode: false,
        peerReconnecting: false,
        peerReconnectGraceMs: 15000,
        recoveringConnection: false,
        localFingerprint: null,
        remoteFingerprint: null,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        quality: {
          bitrateKbps: 1200,
          packetLossPct: 0.2,
          jitterMs: 8,
          rttMs: 28,
          quality: 'excellent',
        },
      },
    });

    expect(useCallStore.getState().inSystemPip).toBe(true);
    useCallStore.getState().handleCallEndedOrRejected({ callId: 'call-pip-1' });
    expect(useCallStore.getState().activeCall).toBeNull();
    expect(useCallStore.getState().inSystemPip).toBe(false);

    useCallStore.getState().setInSystemPip(true);
    await useCallStore.getState().endActiveCall('hangup');
    expect(useCallStore.getState().inSystemPip).toBe(false);
  });

  it('wires native Android system PiP manifest, activity lifecycle hooks, and Kotlin module', () => {
    const manifest = fs.readFileSync(
      path.join(MOBILE_ROOT, 'android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    const mainActivity = fs.readFileSync(
      path.join(MOBILE_ROOT, 'android/app/src/main/java/com/heyvo/app/MainActivity.kt'),
      'utf8',
    );
    const mainApp = fs.readFileSync(
      path.join(MOBILE_ROOT, 'android/app/src/main/java/com/heyvo/app/MainApplication.kt'),
      'utf8',
    );
    const pipModule = fs.readFileSync(
      path.join(MOBILE_ROOT, 'android/app/src/main/java/com/heyvo/app/HeyvoPictureInPictureModule.kt'),
      'utf8',
    );

    expect(manifest).toContain('android:supportsPictureInPicture="true"');
    expect(mainActivity).toContain('onUserLeaveHint');
    expect(mainActivity).toContain('onPictureInPictureModeChanged');
    expect(mainApp).toContain('HeyvoPictureInPicturePackage()');
    expect(pipModule).toContain('PictureInPictureParams.Builder()');
    expect(pipModule).toContain('HeyvoPictureInPictureChanged');
  });

  it('synchronizes participant video swap state between full-screen and floating PiP without dropping calls', async () => {
    useCallStore.setState({
      videoViewSwapped: false,
      activeCall: {
        callId: 'call-swap-sync-1',
        conversationId: 'conv-1',
        peer: { id: 'p1', username: 'shree', phoneVerified: true },
        callType: 'video',
        direction: 'outgoing',
        status: 'connected',
        startedAt: new Date().toISOString(),
        connectedAt: new Date().toISOString(),
        muted: false,
        peerMuted: false,
        cameraEnabled: true,
        speakerOn: true,
        screenSharing: false,
        peerScreenSharing: false,
        screenStream: null,
        remoteVideoRevision: 0,
        lowBandwidthMode: false,
        peerReconnecting: false,
        peerReconnectGraceMs: 15000,
        recoveringConnection: false,
        localFingerprint: null,
        remoteFingerprint: null,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        quality: {
          bitrateKbps: 1200,
          packetLossPct: 0,
          jitterMs: 6,
          rttMs: 25,
          quality: 'excellent',
        },
      },
    });

    expect(useCallStore.getState().videoViewSwapped).toBe(false);
    useCallStore.getState().toggleVideoViewSwap();
    expect(useCallStore.getState().videoViewSwapped).toBe(true);
    expect(useCallStore.getState().activeCall?.status).toBe('connected');

    // Repeated toggle restores default without modifying call status
    useCallStore.getState().toggleVideoViewSwap();
    expect(useCallStore.getState().videoViewSwapped).toBe(false);

    // Preserves swap when toggled again, and resets cleanly when call ends
    useCallStore.getState().setVideoViewSwapped(true);
    expect(useCallStore.getState().videoViewSwapped).toBe(true);
    useCallStore.getState().handleCallEndedOrRejected({ callId: 'call-swap-sync-1' });
    expect(useCallStore.getState().videoViewSwapped).toBe(false);

    const bannerSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'src/components/ActiveCallBanner.tsx'),
      'utf8',
    );
    const fullCallSrc = fs.readFileSync(
      path.join(MOBILE_ROOT, 'app/call/[type]/[callId].tsx'),
      'utf8',
    );
    expect(bannerSrc).toContain('toggleVideoViewSwap');
    expect(bannerSrc).toContain('mobile-pip-swap-tile-btn');
    expect(bannerSrc).toContain('mobile-pip-main-surface');
    expect(bannerSrc).toContain('sysMainIsLocal');
    expect(fullCallSrc).toContain('useCallStore((s) => s.videoViewSwapped)');
  });
});
