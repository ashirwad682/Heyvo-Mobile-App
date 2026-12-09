/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

export type CallQualityTier = 'excellent' | 'good' | 'poor';

export type AudioRouteType = 'bluetooth' | 'headset' | 'speaker' | 'earpiece';

export interface AudioOutputRoute {
  id: string;
  name: string;
  type: AudioRouteType;
  selected: boolean;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceServerResponse {
  iceServers: IceServerConfig[];
  ttlSeconds?: number;
}

export interface CallQualityMetrics {
  bitrateKbps: number | null;
  packetLossPct: number | null;
  jitterMs: number | null;
  rttMs: number | null;
  quality: CallQualityTier;
  fps?: number | null;
  inboundVideoFramesDelta?: number | null;
  transportProtocol?: 'udp' | 'tcp' | null;
  candidateType?: 'host' | 'srflx' | 'prflx' | 'relay' | string | null;
  hasTurnRelay?: boolean;
  iceState?: string | null;
}

export interface PreviousRtpSample {
  timestampMs: number;
  bytesReceived: number;
  packetsLost: number;
  packetsReceived: number;
  framesDecoded?: number;
}

export const DEFAULT_STUN_ICE_SERVERS: IceServerConfig[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun2.l.google.com:19302',
      'stun:stun.cloudflare.com:3478',
    ],
  },
];

let iceCache: { servers: IceServerConfig[]; expiresAt: number } | null = null;
let iceInFlight: Promise<IceServerConfig[]> | null = null;

export function clearIceServerCache(): void {
  iceCache = null;
  iceInFlight = null;
}

export async function fetchCachedIceServers(
  fetcher: () => Promise<IceServerResponse>,
  forceRefresh = false,
): Promise<IceServerConfig[]> {
  const now = Date.now();
  if (!forceRefresh && iceCache && iceCache.expiresAt > now) {
    return iceCache.servers;
  }

  if (iceInFlight && !forceRefresh) {
    return iceInFlight;
  }

  iceInFlight = (async () => {
    try {
      const res = await fetcher();
      const servers =
        Array.isArray(res?.iceServers) && res.iceServers.length > 0
          ? res.iceServers
          : DEFAULT_STUN_ICE_SERVERS;
      const ttlMs = Math.min((res?.ttlSeconds ?? 300) * 1000, 10 * 60_000);
      const safeWindowMs = Math.max(15_000, ttlMs - 30_000);
      iceCache = {
        servers,
        expiresAt: Date.now() + safeWindowMs,
      };
      return servers;
    } catch {
      return iceCache?.servers ?? DEFAULT_STUN_ICE_SERVERS;
    } finally {
      iceInFlight = null;
    }
  })();

  return iceInFlight;
}

export async function prefetchCachedIceServers(
  fetcher: () => Promise<IceServerResponse>,
): Promise<IceServerConfig[]> {
  return fetchCachedIceServers(fetcher, false);
}

export function isPolitePeer(
  selfUserId?: string | null,
  peerUserId?: string | null,
): boolean {
  if (!selfUserId || !peerUserId) return false;
  return selfUserId < peerUserId;
}

export function getVideoAdaptiveProfile(quality: CallQualityTier): {
  maxBitrate: number;
  maxFramerate: number;
  scaleResolutionDownBy: number;
} {
  switch (quality) {
    case 'excellent':
      return { maxBitrate: 1_800_000, maxFramerate: 30, scaleResolutionDownBy: 1 };
    case 'good':
      return { maxBitrate: 900_000, maxFramerate: 24, scaleResolutionDownBy: 1.25 };
    case 'poor':
    default:
      return { maxBitrate: 350_000, maxFramerate: 15, scaleResolutionDownBy: 2 };
  }
}

export function computeCallQualityFromStatsReport(
  report: Iterable<any> | Map<string, any> | Record<string, any>,
  prevSample: PreviousRtpSample | null,
): { metrics: CallQualityMetrics; nextSample: PreviousRtpSample } {
  let bytesReceived = 0;
  let packetsLost = 0;
  let packetsReceived = 0;
  let jitterSec: number | null = null;
  let rttSec: number | null = null;
  let sampleTimeMs = 0;

  const entries: any[] =
    typeof (report as Map<string, any>)?.forEach === 'function'
      ? (() => {
          const list: any[] = [];
          (report as Map<string, any>).forEach((v) => list.push(v));
          return list;
        })()
      : Array.isArray(report)
        ? report
        : Object.values(report ?? {});

  let videoFps: number | null = null;
  let inboundFramesDecoded = 0;
  let hasInboundVideoRtp = false;
  let activePair: any = null;
  const localCandidates = new Map<string, any>();
  const remoteCandidates = new Map<string, any>();

  for (const stat of entries) {
    if (!stat || typeof stat !== 'object') continue;
    if (stat.type === 'inbound-rtp' && (stat.kind === 'audio' || stat.kind === 'video')) {
      bytesReceived += Number(stat.bytesReceived ?? 0);
      packetsLost += Math.max(0, Number(stat.packetsLost ?? 0));
      packetsReceived += Math.max(0, Number(stat.packetsReceived ?? 0));
      if (typeof stat.timestamp === 'number' && stat.timestamp > sampleTimeMs) {
        sampleTimeMs = stat.timestamp;
      }
      if (typeof stat.jitter === 'number' && (jitterSec === null || stat.jitter > jitterSec)) {
        jitterSec = stat.jitter;
      }
      if (stat.kind === 'video') {
        hasInboundVideoRtp = true;
        if (typeof stat.framesDecoded === 'number' && stat.framesDecoded >= 0) {
          inboundFramesDecoded += stat.framesDecoded;
        }
        if (typeof stat.framesPerSecond === 'number' && stat.framesPerSecond >= 0) {
          videoFps = Math.round(stat.framesPerSecond);
        }
      }
    } else if (
      stat.type === 'outbound-rtp' &&
      stat.kind === 'video' &&
      videoFps === null &&
      typeof stat.framesPerSecond === 'number' &&
      stat.framesPerSecond >= 0
    ) {
      videoFps = Math.round(stat.framesPerSecond);
    } else if (stat.type === 'local-candidate' && stat.id) {
      localCandidates.set(String(stat.id), stat);
    } else if (stat.type === 'remote-candidate' && stat.id) {
      remoteCandidates.set(String(stat.id), stat);
    } else if (
      stat.type === 'candidate-pair' &&
      (stat.nominated === true || (stat.state === 'succeeded' && stat.nominated !== false))
    ) {
      activePair = stat;
      if (typeof stat.currentRoundTripTime === 'number') {
        rttSec = stat.currentRoundTripTime;
      }
    }
  }

  const localCand = activePair?.localCandidateId
    ? localCandidates.get(String(activePair.localCandidateId))
    : null;
  const remoteCand = activePair?.remoteCandidateId
    ? remoteCandidates.get(String(activePair.remoteCandidateId))
    : null;
  const rawProtocol =
    typeof localCand?.protocol === 'string'
      ? localCand.protocol.toLowerCase()
      : typeof remoteCand?.protocol === 'string'
        ? remoteCand.protocol.toLowerCase()
        : null;
  const transportProtocol: 'udp' | 'tcp' | null =
    rawProtocol === 'udp' || rawProtocol === 'tcp' ? rawProtocol : null;
  const candidateType: string | null =
    (typeof localCand?.candidateType === 'string' && localCand.candidateType) ||
    (typeof remoteCand?.candidateType === 'string' && remoteCand.candidateType) ||
    null;

  const nowMs = sampleTimeMs > 0 ? sampleTimeMs : Date.now();
  let bitrateKbps: number | null = null;
  let packetLossPct: number | null = null;

  if (prevSample && nowMs > prevSample.timestampMs) {
    const dtSec = (nowMs - prevSample.timestampMs) / 1000;
    const dBytes = Math.max(0, bytesReceived - prevSample.bytesReceived);
    bitrateKbps = dtSec > 0 ? Math.round((dBytes * 8) / dtSec / 1000) : null;

    const dLost = Math.max(0, packetsLost - prevSample.packetsLost);
    const dRecv = Math.max(0, packetsReceived - prevSample.packetsReceived);
    const totalDelta = dLost + dRecv;
    packetLossPct = totalDelta > 0 ? Number(((dLost / totalDelta) * 100).toFixed(1)) : 0;
  } else if (packetsReceived + packetsLost > 0) {
    packetLossPct = Number(((packetsLost / (packetsReceived + packetsLost)) * 100).toFixed(1));
  }

  const rttMs = rttSec !== null ? Math.round(rttSec * 1000) : null;
  const jitterMs = jitterSec !== null ? Math.round(jitterSec * 1000) : null;
  const lossRatio = (packetLossPct ?? 0) / 100;

  let quality: CallQualityTier = 'good';
  if (
    lossRatio > 0.05 ||
    (jitterMs !== null && jitterMs > 60) ||
    (rttMs !== null && rttMs > 450)
  ) {
    quality = 'poor';
  } else if (
    lossRatio <= 0.01 &&
    (jitterMs === null || jitterMs <= 20) &&
    (rttMs === null || rttMs <= 160)
  ) {
    quality = 'excellent';
  }

  const inboundVideoFramesDelta: number | null =
    hasInboundVideoRtp &&
    prevSample &&
    typeof prevSample.framesDecoded === 'number' &&
    nowMs > prevSample.timestampMs
      ? Math.max(0, inboundFramesDecoded - prevSample.framesDecoded)
      : null;

  return {
    metrics: {
      bitrateKbps,
      packetLossPct,
      jitterMs,
      rttMs,
      quality,
      fps: videoFps,
      inboundVideoFramesDelta,
      transportProtocol,
      candidateType,
    },
    nextSample: {
      timestampMs: nowMs,
      bytesReceived,
      packetsLost,
      packetsReceived,
      framesDecoded: hasInboundVideoRtp ? inboundFramesDecoded : prevSample?.framesDecoded,
    },
  };
}

export function classifyAudioRouteType(rawType?: string, rawName?: string): AudioRouteType {
  const combined = `${rawType ?? ''} ${rawName ?? ''}`.trim().toLowerCase();
  if (
    combined.includes('bluetooth') ||
    combined.includes('bluetoothhfp') ||
    combined.includes('bluetootha2dp') ||
    combined.includes('bluetoothle') ||
    /\bbt\b/.test(combined) ||
    combined.includes('airpods') ||
    combined.includes('caraudio') ||
    combined.includes('handsfree') ||
    combined.includes('hearing')
  ) {
    return 'bluetooth';
  }
  if (
    combined.includes('headset') ||
    combined.includes('headphone') ||
    combined.includes('wired') ||
    combined.includes('usbaudio') ||
    combined.includes('usb') ||
    combined.includes('lineout')
  ) {
    return 'headset';
  }
  if (combined.includes('speaker')) return 'speaker';
  return 'earpiece';
}

export function toNativeAudioRouteType(routeType: AudioRouteType): 'Bluetooth' | 'Headset' | 'Speaker' | 'Phone' {
  switch (routeType) {
    case 'bluetooth':
      return 'Bluetooth';
    case 'headset':
      return 'Headset';
    case 'speaker':
      return 'Speaker';
    case 'earpiece':
    default:
      return 'Phone';
  }
}

export function pickBestNonSpeakerRoute(routes: AudioOutputRoute[]): AudioOutputRoute | null {
  return (
    routes.find((r) => r.type === 'bluetooth') ??
    routes.find((r) => r.type === 'headset') ??
    routes.find((r) => r.type === 'earpiece') ??
    null
  );
}

export function normalizeAudioRoutes(
  rawRoutes: Array<{ id?: string; name?: string; type?: string; selected?: boolean }>,
  speakerFallback: boolean,
): AudioOutputRoute[] {
  const seen = new Set<string>();
  const normalized: AudioOutputRoute[] = [];

  for (const r of rawRoutes) {
    const type = classifyAudioRouteType(r.type, r.name);
    const name = r.name?.trim() || defaultLabelForRoute(type);
    const dedupKey = `${type}:${name.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    normalized.push({
      id: r.id?.trim() || dedupKey,
      name,
      type,
      selected: Boolean(r.selected),
    });
  }

  if (normalized.length === 0) {
    normalized.push(
      {
        id: 'earpiece:earpiece',
        name: 'Phone Earpiece',
        type: 'earpiece',
        selected: !speakerFallback,
      },
      {
        id: 'speaker:speaker',
        name: 'Speakerphone',
        type: 'speaker',
        selected: speakerFallback,
      },
    );
  } else if (!normalized.some((r) => r.selected)) {
    const preferred =
      normalized.find((r) => r.type === 'bluetooth') ??
      normalized.find((r) => r.type === 'headset') ??
      normalized.find((r) => (speakerFallback ? r.type === 'speaker' : r.type === 'earpiece')) ??
      normalized[0];
    if (preferred) preferred.selected = true;
  } else {
    // Ensure exclusive single active route selection
    let foundSelected = false;
    for (const route of normalized) {
      if (route.selected && !foundSelected) {
        foundSelected = true;
      } else if (route.selected) {
        route.selected = false;
      }
    }
  }

  return normalized;
}

function defaultLabelForRoute(type: AudioRouteType): string {
  switch (type) {
    case 'bluetooth':
      return 'Bluetooth';
    case 'headset':
      return 'Wired Headset';
    case 'speaker':
      return 'Speakerphone';
    case 'earpiece':
    default:
      return 'Phone Earpiece';
  }
}

export interface PipBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export function computeMobilePipBounds(params: {
  screenWidth: number;
  screenHeight: number;
  insetTop: number;
  insetBottom: number;
  insetLeft: number;
  insetRight: number;
  isLandscape: boolean;
}): PipBounds {
  const { screenWidth, screenHeight, insetTop, insetBottom, insetLeft, insetRight, isLandscape } = params;
  const width = isLandscape
    ? Math.min(172, Math.max(126, Math.round(screenWidth * 0.22)))
    : Math.min(130, Math.max(112, Math.round(screenWidth * 0.31)));
  const height = isLandscape ? Math.round(width * 0.68) : Math.round(width * 1.54);

  const sidePadLeft = Math.max(insetLeft, 12) + 4;
  const sidePadRight = Math.max(insetRight, 12) + 4;
  const topReserve = Math.max(insetTop, 12) + (isLandscape ? 72 : 96);
  const bottomReserve = isLandscape
    ? Math.max(insetBottom, 10) + 86
    : Math.max(insetBottom, 12) + 104;

  const minX = sidePadLeft;
  const maxX = Math.max(minX, screenWidth - width - sidePadRight);
  const minY = topReserve;
  const maxY = Math.max(minY, screenHeight - height - bottomReserve);

  return { minX, maxX, minY, maxY, width, height };
}

export function clampPipPosition(
  pos: { x: number; y: number },
  bounds: PipBounds,
): { x: number; y: number } {
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, pos.x)),
    y: Math.min(bounds.maxY, Math.max(bounds.minY, pos.y)),
  };
}

export function snapPipPosition(
  pos: { x: number; y: number },
  bounds: PipBounds,
): { x: number; y: number } {
  const clamped = clampPipPosition(pos, bounds);
  const midX = (bounds.minX + bounds.maxX) / 2;
  const snappedX = clamped.x <= midX ? bounds.minX : bounds.maxX;
  const edgeSnapThreshold = 36;
  let snappedY = clamped.y;
  if (clamped.y <= bounds.minY + edgeSnapThreshold) {
    snappedY = bounds.minY;
  } else if (clamped.y >= bounds.maxY - edgeSnapThreshold) {
    snappedY = bounds.maxY;
  }
  return { x: snappedX, y: snappedY };
}

export type NormalizedCallStatus =
  | 'idle'
  | 'initiating'
  | 'inviting'
  | 'ringing'
  | 'accepted'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'declined'
  | 'rejected'
  | 'missed'
  | 'busy'
  | 'cancelled'
  | 'ended'
  | 'failed'
  | 'unreachable';

export function normalizeCallStatus(raw?: string | null): NormalizedCallStatus {
  const lowered = String(raw ?? '').trim().toLowerCase();
  switch (lowered) {
    case 'idle':
    case 'initiating':
    case 'inviting':
    case 'ringing':
    case 'accepted':
    case 'connecting':
    case 'connected':
    case 'reconnecting':
    case 'declined':
    case 'rejected':
    case 'missed':
    case 'busy':
    case 'cancelled':
    case 'ended':
    case 'failed':
    case 'unreachable':
      return lowered;
    default:
      return 'initiating';
  }
}

export function computeServerClockOffsetMs(
  serverTimeIso?: string | null,
  nowMs = Date.now(),
): number | null {
  if (!serverTimeIso) return null;
  const serverMs = Date.parse(serverTimeIso);
  if (!Number.isFinite(serverMs)) return null;
  return serverMs - nowMs;
}

export function computeSyncedElapsedSeconds(
  connectedAtIso: string | null | undefined,
  serverClockOffsetMs = 0,
  nowMs = Date.now(),
): number {
  if (!connectedAtIso) return 0;
  const connectedMs = Date.parse(connectedAtIso);
  if (!Number.isFinite(connectedMs)) return 0;
  const syncedNowMs = nowMs + (Number.isFinite(serverClockOffsetMs) ? serverClockOffsetMs : 0);
  return Math.max(0, Math.floor((syncedNowMs - connectedMs) / 1000));
}

export function formatCallDisplayStatus(params: {
  direction?: 'outgoing' | 'incoming';
  status?: string | null;
  connectedAt?: string | null;
  elapsedClock?: string;
  peerReconnecting?: boolean;
  recoveringConnection?: boolean;
}): string {
  const {
    direction = 'outgoing',
    status,
    connectedAt,
    elapsedClock = '00:00',
    peerReconnecting,
    recoveringConnection,
  } = params;

  const normalized = normalizeCallStatus(status);
  if (peerReconnecting) return 'Peer reconnecting (15s grace)…';
  if (normalized === 'reconnecting' || recoveringConnection) return 'Reconnecting media…';
  if (normalized === 'connected' && connectedAt) return elapsedClock;
  if (normalized === 'accepted' || normalized === 'connecting' || normalized === 'connected') {
    return 'Connecting…';
  }
  if (normalized === 'ringing') {
    return direction === 'incoming' ? 'Incoming call…' : 'Ringing…';
  }
  if (normalized === 'initiating' || normalized === 'inviting') {
    return direction === 'incoming' ? 'Incoming call…' : 'Calling…';
  }
  if (normalized === 'idle') return '';
  if (normalized === 'unreachable') return 'Unavailable';
  if (normalized === 'declined' || normalized === 'rejected') return 'Declined';
  if (normalized === 'missed') return 'Missed';
  if (normalized === 'busy') return 'Busy';
  if (normalized === 'cancelled') return 'Cancelled';
  if (normalized === 'failed') return 'Call Failed';
  return 'Call Ended';
}
