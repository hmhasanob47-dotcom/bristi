import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Loader2,
  LogOut,
  Shield,
} from 'lucide-react';
import {
  adminSignInWithEmail,
  adminSignInWithGoogle,
  adminSignOut,
  auth,
  db,
} from '../firebase';
import type { CameraSessionDoc } from '../types';
import {
  formatAdminAuthError,
  formatFirestoreError,
  type ActionableFirebaseError,
} from '../utils/firebaseErrors';
import { filterSessionsByRoom } from '../utils/sessionUtils';
import { RemoteStreamTile } from './RemoteStreamTile';
import { SetupGuidePanel } from './SetupGuidePanel';

export function AdminPanelView() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<ActionableFirebaseError | null>(null);

  const [sessions, setSessions] = useState<CameraSessionDoc[]>([]);
  const [firestoreError, setFirestoreError] = useState<ActionableFirebaseError | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [includeEnded, setIncludeEnded] = useState(false);
  const [autoWatch, setAutoWatch] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem('livecam_auto_watch');
    return saved === null ? true : saved === 'true';
  });
  const [watchAllSignal, setWatchAllSignal] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem('livecam_auto_watch', autoWatch ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [autoWatch]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (next) => {
      setUser(next);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setSessions([]);
      return;
    }

    setFirestoreError(null);
    const q = query(
      collection(db, 'cameraSessions'),
      orderBy('createdAtMs', 'desc'),
      limit(25),
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const docs: CameraSessionDoc[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            participantName: String(data.participantName ?? 'Guest participant'),
            roomCode: String(data.roomCode ?? 'MAIN'),
            status: (data.status ?? 'waiting') as CameraSessionDoc['status'],
            createdAtMs: Number(data.createdAtMs ?? Date.now()),
            endedAtMs: typeof data.endedAtMs === 'number' ? data.endedAtMs : null,
            lastHeartbeatMs:
              typeof data.lastHeartbeatMs === 'number' ? data.lastHeartbeatMs : undefined,
            viewerCount: typeof data.viewerCount === 'number' ? data.viewerCount : undefined,
            userAgentShort: String(data.userAgentShort ?? 'Browser'),
          };
        });
        setSessions(docs);
      },
      (err) => {
        setFirestoreError(formatFirestoreError(err));
      },
    );

    return unsub;
  }, [authReady, user]);

  const handleCopyAdminLink = async () => {
    try {
      const url = `${window.location.origin}/?admin=1`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyCurrentHost = async () => {
    try {
      await navigator.clipboard.writeText(window.location.hostname);
      setCopiedHost(true);
      window.setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleGoogleLogin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await adminSignInWithGoogle();
    } catch (err) {
      setAuthError(formatAdminAuthError(err, window.location.hostname));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setAuthError({
        title: 'Missing credentials',
        message: 'Enter both email and password.',
      });
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      await adminSignInWithEmail(email, password);
    } catch (err) {
      setAuthError(formatAdminAuthError(err, window.location.hostname));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEndSession = async (sessionId: string) => {
    try {
      await updateDoc(doc(db, 'cameraSessions', sessionId), {
        status: 'ended',
        endedAtMs: Date.now(),
        viewerCount: 0,
      });
    } catch (err) {
      setFirestoreError(formatFirestoreError(err));
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await deleteDoc(doc(db, 'cameraSessions', sessionId));
    } catch (err) {
      setFirestoreError(formatFirestoreError(err));
    }
  };

  if (!authReady) {
    return (
      <div className="py-20 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#0F766E] dark:text-[#14B8A6]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto space-y-6">
        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-[#0F766E] dark:text-[#14B8A6]">
              <Shield className="w-5 h-5" />
              <span className="text-xs font-semibold">Protected Admin Panel</span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyAdminLink()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Link copied' : 'Copy admin link'}
            </button>
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">
              Admin sign in
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Authenticate with your Firebase account (project camera-50236) to view live WebRTC camera feeds from active users.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-800 dark:text-red-200 space-y-2"
            >
              <p className="font-semibold">{authError.title}</p>
              <p className="leading-relaxed text-red-700 dark:text-red-300">
                {authError.message}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {authError.actionUrl && authError.actionLabel && (
                  <a
                    href={authError.actionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-700 hover:bg-red-800 text-white text-[11px] font-medium transition-colors"
                  >
                    {authError.actionLabel}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {authError.showCopyHost && (
                  <button
                    type="button"
                    onClick={() => void handleCopyCurrentHost()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-300 dark:border-red-800 text-[11px] font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
                  >
                    {copiedHost ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedHost ? 'Domain copied' : 'Copy domain'}
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={authBusy}
            onClick={() => void handleGoogleLogin()}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#0B1120] text-sm font-semibold transition-colors disabled:opacity-60"
          >
            {authBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Continue with Google
          </button>

          <div className="relative py-1 flex items-center gap-3 text-[11px] text-slate-400">
            <span className="flex-1 border-t border-slate-200 dark:border-slate-800" />
            or email sign-in
            <span className="flex-1 border-t border-slate-200 dark:border-slate-800" />
          </div>

          <form onSubmit={(e) => void handleEmailLogin(e)} className="space-y-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Admin email
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="admin@example.com"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Password
              </span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="Enter password"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </label>
            <button
              type="submit"
              disabled={authBusy}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
            >
              Sign in with email
            </button>
          </form>
        </section>

        <SetupGuidePanel forceOpen={Boolean(authError?.expandSetupGuide)} />
      </div>
    );
  }

  const rooms = Array.from(new Set(sessions.map((s) => s.roomCode))).sort();
  const visible = filterSessionsByRoom(sessions, roomFilter, includeEnded);
  const activeCount = sessions.filter((s) => s.status !== 'ended').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">
            Admin live panel
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
            {activeCount} active stream{activeCount === 1 ? '' : 's'} · Signed in as {user.email}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void handleCopyAdminLink()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? 'Link copied' : 'Copy link'}
          </button>
          <button
            type="button"
            onClick={() => void adminSignOut()}
            className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>

      {firestoreError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1.5">
            <p className="font-semibold">{firestoreError.title}</p>
            <p className="leading-relaxed text-amber-800 dark:text-amber-300">
              {firestoreError.message}
            </p>
            {firestoreError.actionUrl && firestoreError.actionLabel && (
              <a
                href={firestoreError.actionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-medium transition-colors"
              >
                {firestoreError.actionLabel}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Filter & WebRTC viewer controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by room"
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] pl-3 pr-8 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="ALL">All rooms</option>
            {rooms.map((r) => (
              <option key={r} value={r}>
                Room {r}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoWatch}
              onChange={(e) => setAutoWatch(e.target.checked)}
              className="rounded accent-[#0F766E]"
            />
            Auto-view live feeds
          </label>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={includeEnded}
              onChange={(e) => setIncludeEnded(e.target.checked)}
              className="rounded accent-[#0F766E]"
            />
            Show ended sessions
          </label>
        </div>

        <div className="flex items-center gap-3">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => setWatchAllSignal((n) => n + 1)}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              Watch all active
            </button>
          )}
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Project: camera-50236
          </span>
        </div>
      </div>

      {visible.length === 0 ? (
        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-6 py-16 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            No live camera sessions right now
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
            When a participant opens the Camera Check-In page, enters their details, and clicks Allow &amp; Share Camera, their live WebRTC stream card appears here automatically.
          </p>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visible.map((s) => (
            <RemoteStreamTile
              key={s.id}
              session={s}
              viewerUser={{ uid: user.uid, email: user.email }}
              autoWatch={autoWatch}
              watchAllSignal={watchAllSignal}
              onEndSession={(id) => void handleEndSession(id)}
              onDeleteSession={(id) => void handleDeleteSession(id)}
            />
          ))}
        </section>
      )}

      <SetupGuidePanel forceOpen={Boolean(firestoreError?.expandSetupGuide)} />
    </div>
  );
}
