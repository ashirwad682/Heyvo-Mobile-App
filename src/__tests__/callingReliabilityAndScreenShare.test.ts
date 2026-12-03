/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCallStore } from '../store/useCallStore';
import { api } from '../services/api';

const { mockSocket } = vi.hoisted(() => ({
  mockSocket: {
    connected: true,
    id: 'sock-calling-verify',
    emit: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    removeAllListeners: vi.fn(),
    disconnect: vi.fn(),
    connect: vi.fn(),
  },
}));

vi.mock('../services/socket', () => ({
  getSocket: () => mockSocket,
  reconnectSocket: vi.fn(),
}));

const mobileRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(mobileRoot, '../..');

describe('Calling Reliability, Ringing State Machine & Screen Sharing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCallStore.setState({ activeCall: null, incomingCall: null, callError: null });
  });

  it('starts outgoing calls strictly in initiating (Calling...) and only transitions to ringing upon receiver ack', () => {
    useCallStore.setState({
      activeCall: {
        callId: 'call-1',
        conversationId: 'conv-1',
        peer: { id: 'peer-1', username: 'alice', phoneVerified: true },
        callType: 'video',
        direction: 'outgoing',
        status: 'initiating',
        startedAt: new Date().toISOString(),
        connectedAt: null,
        muted: false,
        peerMuted: false,
        cameraEnabled: true,
        speakerOn: true,
        screenSharing: false,
        peerScreenSharing: false,
        screenStream: null,
        remoteVideoRevision: 0,
        peerReconnecting: false,
        peerReconnectGraceMs: 15_000,
        recoveringConnection: false,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        localFingerprint: null,
        remoteFingerprint: null,
        quality: { bitrateKbps: null, packetLossPct: null, jitterMs: null, rttMs: null, quality: 'good' },
      },
    });

    expect(useCallStore.getState().activeCall?.status).toBe('initiating');

    // Receiver device ack triggers call:ringing
    useCallStore.getState().handleCallRingingEvent({ callId: 'call-1' });
    expect(useCallStore.getState().activeCall?.status).toBe('ringing');

    // Late ringing event must never downgrade connecting/connected back to ringing
    useCallStore.setState((s) =>
      s.activeCall ? { activeCall: { ...s.activeCall, status: 'connected' } } : s,
    );
    useCallStore.getState().handleCallRingingEvent({ callId: 'call-1' });
    expect(useCallStore.getState().activeCall?.status).toBe('connected');
  });

  it('acknowledges incoming calls with call:ringing (or REST fallback) and tracks peer screen share state', () => {
    const spyPost = vi.spyOn(api, 'post').mockResolvedValue({ ok: true });
    mockSocket.connected = false;

    useCallStore.getState().handleIncomingCallEvent({
      id: 'call-push-1',
      conversationId: 'conv-2',
      callerId: 'caller-2',
      callType: 'video',
      startedAt: new Date().toISOString(),
      peer: { id: 'caller-2', username: 'bob', phoneVerified: true },
    });

    expect(spyPost).toHaveBeenCalledWith('/calls/ringing', { callId: 'call-push-1' });
    expect(useCallStore.getState().incomingCall?.callId).toBe('call-push-1');
    mockSocket.connected = true;

    useCallStore.setState({
      incomingCall: null,
      activeCall: {
        callId: 'call-push-1',
        conversationId: 'conv-2',
        peer: { id: 'caller-2', username: 'bob', phoneVerified: true },
        callType: 'audio',
        direction: 'incoming',
        status: 'connected',
        startedAt: new Date().toISOString(),
        connectedAt: new Date().toISOString(),
        muted: false,
        peerMuted: false,
        cameraEnabled: false,
        speakerOn: false,
        screenSharing: false,
        peerScreenSharing: false,
        screenStream: null,
        remoteVideoRevision: 0,
        peerReconnecting: false,
        peerReconnectGraceMs: 15_000,
        recoveringConnection: false,
        audioRoutes: [],
        activeAudioRoute: null,
        localStream: null,
        remoteStream: null,
        localFingerprint: null,
        remoteFingerprint: null,
        quality: { bitrateKbps: null, packetLossPct: null, jitterMs: null, rttMs: null, quality: 'good' },
      },
    });

    useCallStore.getState().handlePeerScreenShareEvent({ callId: 'call-push-1', sharing: true });
    expect(useCallStore.getState().activeCall?.peerScreenSharing).toBe(true);
    expect(useCallStore.getState().activeCall?.remoteVideoRevision).toBe(1);

    useCallStore.getState().handlePeerScreenShareEvent({ callId: 'call-push-1', sharing: false });
    expect(useCallStore.getState().activeCall?.peerScreenSharing).toBe(false);
    spyPost.mockRestore();
  });

  it('enforces server-authoritative Calling vs Ringing, busy handling, and screen-share relay', () => {
    const controllerSrc = fs.readFileSync(
      path.join(repoRoot, 'server/src/controllers/calls.controller.ts'),
      'utf8',
    );
    const sessionSrc = fs.readFileSync(
      path.join(repoRoot, 'server/src/services/callSession.service.ts'),
      'utf8',
    );
    const socketSrc = fs.readFileSync(
      path.join(repoRoot, 'server/src/sockets/socketServer.ts'),
      'utf8',
    );

    expect(controllerSrc).not.toContain("callStatus: peerOnline ? 'ringing' : 'initiating'");
    expect(controllerSrc).toContain("callStatus: 'initiating'");
    expect(controllerSrc).toContain('ackRingingCall');
    expect(sessionSrc).toContain('session.recipientId !== userId');
    expect(sessionSrc).toContain('markCallBusy');
    expect(socketSrc).toContain("socket.on('call:busy'");
    expect(socketSrc).toContain("socket.on('call:screen_share'");
  });

  it('configures native Android MediaProjection, iOS ReplayKit Broadcast Extension, Perfect Negotiation, and Web getDisplayMedia', () => {
    const manifest = fs.readFileSync(
      path.join(mobileRoot, 'android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    const mainApp = fs.readFileSync(
      path.join(mobileRoot, 'android/app/src/main/java/com/heyvo/app/MainApplication.kt'),
      'utf8',
    );
    const iosPlist = fs.readFileSync(path.join(mobileRoot, 'ios/HEYVO/Info.plist'), 'utf8');
    const iosHandler = fs.readFileSync(
      path.join(mobileRoot, 'ios/HEYVOBroadcastExtension/SampleHandler.swift'),
      'utf8',
    );
    const rtcSrc = fs.readFileSync(
      path.join(mobileRoot, 'src/services/webrtcCallService.ts'),
      'utf8',
    );
    const realtimeSrc = fs.readFileSync(
      path.join(mobileRoot, 'src/services/realtimeSync.ts'),
      'utf8',
    );
    const webStore = fs.readFileSync(
      path.join(repoRoot, 'client/src/context/useCallStore.ts'),
      'utf8',
    );

    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION');
    expect(mainApp).toContain('enableMediaProjectionService = true');
    expect(iosPlist).toContain('RTCAppGroupIdentifier');
    expect(iosPlist).toContain('RTCScreenSharingExtension');
    expect(iosHandler).toContain('RPBroadcastSampleHandler');
    expect(iosHandler).toContain('rtc_SSFD');
    expect(rtcSrc).toContain('offerCollision');
    expect(rtcSrc).toContain('this.ignoreOffer = !this.polite && offerCollision');
    expect(rtcSrc).toContain('startScreenShare');
    expect(rtcSrc).toContain('stopScreenShare');
    expect(realtimeSrc).toContain("'call:ringing'");
    expect(realtimeSrc).toContain("'call:peer_screen_share'");
    expect(realtimeSrc).toContain("'call:video_upgrade_requested'");
    expect(realtimeSrc).toContain("'call:video_upgrade_responded'");
    expect(rtcSrc).toContain('upgradeAudioToVideo');
    expect(webStore).toContain('getDisplayMedia');
    expect(webStore).toContain('requestVideoUpgrade');
    expect(webStore).toContain('acceptVideoUpgrade');
    expect(webStore).toContain('declineVideoUpgrade');
  });

  it('wires backend video upgrade signaling and session callType promotion across socket + REST', () => {
    const serverSrc = fs.readFileSync(
      path.join(repoRoot, 'server/src/sockets/socketServer.ts'),
      'utf8',
    );
    const controllerSrc = fs.readFileSync(
      path.join(repoRoot, 'server/src/controllers/calls.controller.ts'),
      'utf8',
    );
    const routesSrc = fs.readFileSync(
      path.join(repoRoot, 'server/src/routes/calls.routes.ts'),
      'utf8',
    );
    const sessionSrc = fs.readFileSync(
      path.join(repoRoot, 'server/src/services/callSession.service.ts'),
      'utf8',
    );
    const coordinatorSrc = fs.readFileSync(
      path.join(repoRoot, 'client/src/components/calls/CallRouteCoordinator.tsx'),
      'utf8',
    );

    expect(sessionSrc).toContain('export async function upgradeCallToVideo');
    expect(serverSrc).toContain("socket.on('call:video_upgrade_request'");
    expect(serverSrc).toContain("socket.on('call:video_upgrade_response'");
    expect(serverSrc).toContain("'call:video_upgrade_requested'");
    expect(serverSrc).toContain("'call:video_upgrade_responded'");
    expect(controllerSrc).toContain('postVideoUpgradeRequest');
    expect(controllerSrc).toContain('postVideoUpgradeRespond');
    expect(routesSrc).toContain("'/video-upgrade/request'");
    expect(routesSrc).toContain("'/video-upgrade/respond'");
    expect(coordinatorSrc).toContain('upgradedAudioToVideoOnCallScreen');
  });
});
