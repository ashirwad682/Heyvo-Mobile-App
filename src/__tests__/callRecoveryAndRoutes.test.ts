import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearIceServerCache,
  computeCallQualityFromStatsReport,
  DEFAULT_STUN_ICE_SERVERS,
  fetchCachedIceServers,
  getVideoAdaptiveProfile,
  isPolitePeer,
  normalizeAudioRoutes,
} from '../services/callMediaUtils';

describe('Calling Recovery, Delta RTP Quality, Adaptive Video, and Audio Routing', () => {
  beforeEach(() => {
    clearIceServerCache();
  });

  it('caches /calls/ice-servers with TTL and deduplicates concurrent fetches', async () => {
    const fetcher = vi.fn().mockResolvedValue({
      iceServers: [{ urls: 'turn:turn.heyvo.app:3478', username: 'u', credential: 'c' }],
      ttlSeconds: 300,
    });

    const [a, b] = await Promise.all([
      fetchCachedIceServers(fetcher),
      fetchCachedIceServers(fetcher),
    ]);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a[0]?.urls).toBe('turn:turn.heyvo.app:3478');
    expect(b[0]?.urls).toBe('turn:turn.heyvo.app:3478');

    const c = await fetchCachedIceServers(fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(c).toEqual(a);

    const d = await fetchCachedIceServers(fetcher, true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(d).toEqual(a);
  });

  it('falls back safely to STUN servers when ICE prefetch fails', async () => {
    const servers = await fetchCachedIceServers(async () => {
      throw new Error('Network offline');
    });
    expect(servers).toEqual(DEFAULT_STUN_ICE_SERVERS);
  });

  it('computes delta packet loss, RTT, jitter, bitrate, and maps adaptive video bitrate tiers', () => {
    const sample1 = computeCallQualityFromStatsReport(
      [
        {
          type: 'inbound-rtp',
          kind: 'video',
          timestamp: 1000,
          bytesReceived: 100_000,
          packetsLost: 0,
          packetsReceived: 100,
          jitter: 0.012,
        },
        {
          type: 'candidate-pair',
          state: 'succeeded',
          nominated: true,
          currentRoundTripTime: 0.08,
        },
      ],
      null,
    );

    expect(sample1.metrics.quality).toBe('excellent');
    expect(sample1.metrics.rttMs).toBe(80);
    expect(sample1.metrics.jitterMs).toBe(12);
    expect(getVideoAdaptiveProfile('excellent')).toEqual({
      maxBitrate: 1_800_000,
      maxFramerate: 30,
      scaleResolutionDownBy: 1,
    });

    // Simulate a severe packet loss spike on next interval
    const sample2 = computeCallQualityFromStatsReport(
      [
        {
          type: 'inbound-rtp',
          kind: 'video',
          timestamp: 3000,
          bytesReceived: 180_000,
          packetsLost: 20,
          packetsReceived: 200,
          jitter: 0.075,
        },
        {
          type: 'candidate-pair',
          state: 'succeeded',
          nominated: true,
          currentRoundTripTime: 0.52,
        },
      ],
      sample1.nextSample,
    );

    expect(sample2.metrics.bitrateKbps).toBe(320);
    expect(sample2.metrics.packetLossPct).toBeCloseTo(16.7, 1);
    expect(sample2.metrics.quality).toBe('poor');
    expect(getVideoAdaptiveProfile('poor')).toEqual({
      maxBitrate: 350_000,
      maxFramerate: 15,
      scaleResolutionDownBy: 2,
    });
  });

  it('resolves deterministic offer collision roles and normalizes Bluetooth/Wired/Speaker routes', () => {
    expect(isPolitePeer('user-a', 'user-b')).toBe(true);
    expect(isPolitePeer('user-b', 'user-a')).toBe(false);

    const routes = normalizeAudioRoutes(
      [
        { name: 'AirPods Pro', type: 'bluetooth', selected: true },
        { name: 'Speaker', type: 'speaker', selected: false },
        { name: 'Receiver', type: 'phone', selected: false },
      ],
      false,
    );

    expect(routes.map((r) => r.type)).toEqual(['bluetooth', 'speaker', 'earpiece']);
    expect(routes.find((r) => r.type === 'bluetooth')?.selected).toBe(true);

    const fallbackRoutes = normalizeAudioRoutes([], true);
    expect(fallbackRoutes).toHaveLength(2);
    expect(fallbackRoutes.find((r) => r.type === 'speaker')?.selected).toBe(true);
  });
});
