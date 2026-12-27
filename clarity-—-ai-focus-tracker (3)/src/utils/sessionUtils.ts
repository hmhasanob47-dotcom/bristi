import type { CameraSessionDoc } from '../types';

export function sanitizeParticipantName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, 60);
  return trimmed.length > 0 ? trimmed : 'Guest participant';
}

export function sanitizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9\-]/g, '').slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'MAIN';
}

export function generateSessionId(nowMs: number = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `cam-${nowMs}-${rand}`;
}

export function summarizeUserAgent(ua: string): string {
  const lower = ua.toLowerCase();
  const os = lower.includes('android')
    ? 'Android'
    : lower.includes('iphone') || lower.includes('ipad')
      ? 'iOS'
      : lower.includes('windows')
        ? 'Windows'
        : lower.includes('mac os')
          ? 'macOS'
          : lower.includes('linux')
            ? 'Linux'
            : 'Device';
  const browser = lower.includes('edg/')
    ? 'Edge'
    : lower.includes('chrome/')
      ? 'Chrome'
      : lower.includes('firefox/')
        ? 'Firefox'
        : lower.includes('safari/')
          ? 'Safari'
          : 'Browser';
  return `${os} · ${browser}`;
}

export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatRelativeTime(createdAtMs: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

export function filterSessionsByRoom(
  sessions: readonly CameraSessionDoc[],
  roomFilter: string,
  includeEnded: boolean,
): CameraSessionDoc[] {
  const rf = roomFilter.trim().toUpperCase();
  return sessions
    .filter((s) => {
      if (!includeEnded && s.status === 'ended') return false;
      if (rf && rf !== 'ALL' && s.roomCode.toUpperCase() !== rf) return false;
      return true;
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export function isInitialAdminRoute(
  search: string,
  pathname: string = '',
  hash: string = '',
): boolean {
  const normalizedPath = pathname.replace(/\/+$/, '').toLowerCase();
  if (
    normalizedPath === '/admin' ||
    normalizedPath === '/admin.html' ||
    normalizedPath === '/admin/index.html'
  ) {
    return true;
  }
  const normalizedHash = hash.replace(/\/+$/, '').toLowerCase();
  if (normalizedHash === '#admin' || normalizedHash === '#/admin') {
    return true;
  }
  const params = new URLSearchParams(search);
  return params.get('admin') === '1' || params.get('view') === 'admin';
}

export function isSessionStale(
  session: Pick<CameraSessionDoc, 'status' | 'createdAtMs' | 'lastHeartbeatMs'>,
  nowMs: number = Date.now(),
  staleAfterMs: number = 90_000,
): boolean {
  if (session.status === 'ended') return false;
  const lastSeen =
    typeof session.lastHeartbeatMs === 'number' && session.lastHeartbeatMs > 0
      ? session.lastHeartbeatMs
      : session.createdAtMs;
  return nowMs - lastSeen > staleAfterMs;
}

