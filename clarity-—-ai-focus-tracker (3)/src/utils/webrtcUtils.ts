import type { IceCandidateDoc, StreamStats } from '../types';

/**
 * Buffers remote ICE candidates until setRemoteDescription resolves,
 * and deduplicates candidates by Firestore document ID so snapshot replays
 * never double-add or drop candidates during signaling races.
 */
export class IceCandidateBuffer {
  private seenIds = new Set<string>();
  private queue: IceCandidateDoc[] = [];
  private remoteReady = false;

  public markRemoteReady(): IceCandidateDoc[] {
    this.remoteReady = true;
    if (this.queue.length === 0) return [];
    const pending = this.queue;
    this.queue = [];
    return pending;
  }

  public isRemoteReady(): boolean {
    return this.remoteReady;
  }

  public push(docId: string, candidate: IceCandidateDoc): IceCandidateDoc | null {
    if (!candidate.candidate || this.seenIds.has(docId)) {
      return null;
    }
    this.seenIds.add(docId);
    if (!this.remoteReady) {
      this.queue.push(candidate);
      return null;
    }
    return candidate;
  }

  public get pendingCount(): number {
    return this.queue.length;
  }

  public reset(): void {
    this.seenIds.clear();
    this.queue = [];
    this.remoteReady = false;
  }
}

export function generateViewerId(nowMs: number = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `view-${nowMs}-${rand}`;
}

export function computeKbps(
  prevBytes: number,
  currBytes: number,
  elapsedMs: number,
): number {
  if (elapsedMs <= 0 || currBytes < prevBytes) return 0;
  return Math.round(((currBytes - prevBytes) * 8) / elapsedMs);
}

export function formatStreamStats(stats: StreamStats | null): string {
  if (!stats) return '';
  const parts: string[] = [];
  if (stats.width > 0 && stats.height > 0) {
    parts.push(`${stats.width}×${stats.height}`);
  }
  if (stats.fps > 0) {
    parts.push(`${Math.round(stats.fps)} fps`);
  }
  if (stats.kbps > 0) {
    parts.push(
      stats.kbps >= 1000
        ? `${(stats.kbps / 1000).toFixed(1)} Mbps`
        : `${stats.kbps} kbps`,
    );
  }
  return parts.join(' · ');
}

export function isValidIceCandidateDoc(data: Record<string, unknown>): data is IceCandidateDoc & Record<string, unknown> {
  return typeof data.candidate === 'string' && data.candidate.length > 0;
}

export function isPeerStateConnected(
  connectionState: RTCPeerConnectionState,
  iceConnectionState: RTCIceConnectionState,
): boolean {
  return (
    connectionState === 'connected' ||
    iceConnectionState === 'connected' ||
    iceConnectionState === 'completed'
  );
}

export function isPeerStateFailed(
  connectionState: RTCPeerConnectionState,
  iceConnectionState: RTCIceConnectionState,
): boolean {
  return connectionState === 'failed' || iceConnectionState === 'failed';
}
