/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useThermalStore } from '../store/useThermalStore';
import { useCallStore } from '../store/useCallStore';
import { HeyvoWebRtcController } from '../services/webrtcCallService';

describe('HEYVO Thermal Management and Overheating Mitigations', () => {
  beforeEach(() => {
    useThermalStore.setState({
      thermalState: 'nominal',
      isPowerSaverEnabled: false,
    });
  });

  it('adapts visual and media throttling based on device thermal status', () => {
    const store = useThermalStore.getState();
    expect(store.shouldThrottleVisuals()).toBe(false);
    expect(store.shouldThrottleMedia()).toBe(false);

    // Thermal spike to serious
    store.setThermalState('serious');
    expect(useThermalStore.getState().shouldThrottleVisuals()).toBe(true);
    expect(useThermalStore.getState().shouldThrottleMedia()).toBe(true);

    // Return to nominal
    store.setThermalState('nominal');
    expect(useThermalStore.getState().shouldThrottleVisuals()).toBe(false);

    // User manually toggles power saver
    store.setPowerSaverEnabled(true);
    expect(useThermalStore.getState().shouldThrottleVisuals()).toBe(true);
    expect(useThermalStore.getState().shouldThrottleMedia()).toBe(true);
  });

  it('explicitly releases native camera and media streams on WebRTC controller teardown', () => {
    const controller = new HeyvoWebRtcController();
    const localTrackStop = vi.fn();
    const remoteTrackStop = vi.fn();
    const localRelease = vi.fn();
    const remoteRelease = vi.fn();
    const pcClose = vi.fn();
    const senderTrackStop = vi.fn();

    (controller as any).localStream = {
      getTracks: () => [{ stop: localTrackStop, kind: 'video', enabled: true }],
      release: localRelease,
    };
    (controller as any).remoteStream = {
      getTracks: () => [{ stop: remoteTrackStop, kind: 'audio', enabled: true }],
      release: remoteRelease,
    };
    (controller as any).pc = {
      getSenders: () => [{ track: { stop: senderTrackStop, enabled: true } }],
      close: pcClose,
    };

    controller.destroy();

    expect(localTrackStop).toHaveBeenCalled();
    expect(remoteTrackStop).toHaveBeenCalled();
    expect(localRelease).toHaveBeenCalled();
    expect(remoteRelease).toHaveBeenCalled();
    expect(senderTrackStop).toHaveBeenCalled();
    expect(pcClose).toHaveBeenCalled();
    expect(controller.isReady()).toBe(false);
  });
});
