import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  RotateCw,
  Trash2,
  VideoOff,
} from 'lucide-react';
import { db } from '../firebase';
import {
  RTC_CONFIG,
  type CameraSessionDoc,
  type StreamStats,
  type ViewerSignalDoc,
} from '../types';
import { formatRelativeTime, isSessionStale } from '../utils/sessionUtils';
import {
  IceCandidateBuffer,
  computeKbps,
  formatStreamStats,
  generateViewerId,
  isPeerStateConnected,
  isPeerStateFailed,
  isValidIceCandidateDoc,
} from '../utils/webrtcUtils';
import { ExpandedStreamModal } from './ExpandedStreamModal';

interface RemoteStreamTileProps {
  session: CameraSessionDoc;
  viewerUser: { uid: string; email: string | null };
  autoWatch: boolean;
  watchAllSignal: number;
  onEndSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
}

export function RemoteStreamTile({
  session,
  viewerUser,
  autoWatch,
  watchAllSignal,
  onEndSession,
  onDeleteSession,
}: RemoteStreamTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const viewerIdRef = useRef<string | null>(null);
  const unsubViewerRef = useRef<(() => void) | null>(null);
  const unsubCandidatesRef = useRef<(() => void) | null>(null);
  const disconnectTimerRef = useRef<number | null>(null);
  const statsTimerRef = useRef<number | null>(null);
  const prevBytesRef = useRef<{ bytes: number; ts: number } | null>(null);
  const autoTriedRef = useRef(false);
  const lastWatchAllRef = useRef(watchAllSignal);

  const [watching, setWatching] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [connState, setConnState] = useState<'idle' | 'connecting' | 'connected' | 'failed'>(
    'idle',
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [stats, setStats] = useState<StreamStats | null>(null);
  const [remoteStreamState, setRemoteStreamState] = useState<MediaStream | null>(null);

  const clearTimers = useCallback(() => {
    if (disconnectTimerRef.current !== null) {
      window.clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    prevBytesRef.current = null;
  }, []);

  const stopWatching = useCallback(
    (notifyClose: boolean = true) => {
      clearTimers();
      if (unsubViewerRef.current) {
        unsubViewerRef.current();
        unsubViewerRef.current = null;
      }
      if (unsubCandidatesRef.current) {
        unsubCandidatesRef.current();
        unsubCandidatesRef.current = null;
      }
      if (pcRef.current) {
        try {
          pcRef.current.close();
        } catch {
          // ignore
        }
        pcRef.current = null;
      }
      if (remoteStreamRef.current) {
        remoteStreamRef.current.getTracks().forEach((t) => {
          remoteStreamRef.current?.removeTrack(t);
        });
        remoteStreamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }

      const oldViewerId = viewerIdRef.current;
      viewerIdRef.current = null;
      if (notifyClose && oldViewerId) {
        void updateDoc(doc(db, 'cameraSessions', session.id, 'viewers', oldViewerId), {
          status: 'closed',
          closedAtMs: Date.now(),
        }).catch(() => {});
      }

      setRemoteStreamState(null);
      setStats(null);
      setExpanded(false);
      setWatching(false);
      setConnState('idle');
    },
    [clearTimers, session.id],
  );

  const startStatsPolling = useCallback(
    (pc: RTCPeerConnection) => {
      if (statsTimerRef.current !== null) {
        window.clearInterval(statsTimerRef.current);
      }
      statsTimerRef.current = window.setInterval(() => {
        if (pcRef.current !== pc || pc.connectionState !== 'connected') return;
        void pc
          .getStats()
          .then((report) => {
            let width = videoRef.current?.videoWidth ?? 0;
            let height = videoRef.current?.videoHeight ?? 0;
            let fps = 0;
            let bytes = 0;
            let ts = Date.now();

            report.forEach((stat) => {
              if (stat.type === 'inbound-rtp' && stat.kind === 'video') {
                if (typeof stat.frameWidth === 'number' && stat.frameWidth > 0) {
                  width = stat.frameWidth;
                }
                if (typeof stat.frameHeight === 'number' && stat.frameHeight > 0) {
                  height = stat.frameHeight;
                }
                if (typeof stat.framesPerSecond === 'number') {
                  fps = stat.framesPerSecond;
                }
                if (typeof stat.bytesReceived === 'number') {
                  bytes = stat.bytesReceived;
                }
                if (typeof stat.timestamp === 'number') {
                  ts = stat.timestamp;
                }
              }
            });

            let kbps = 0;
            if (prevBytesRef.current && bytes >= prevBytesRef.current.bytes) {
              kbps = computeKbps(
                prevBytesRef.current.bytes,
                bytes,
                ts - prevBytesRef.current.ts,
              );
            }
            if (bytes > 0) {
              prevBytesRef.current = { bytes, ts };
            }
            setStats({ width, height, fps, kbps });
          })
          .catch(() => {});
      }, 2000);
    },
    [],
  );

  const startWatching = useCallback(async () => {
    if (session.status === 'ended') return;
    stopWatching(true);
    setErrorMsg(null);
    setWatching(true);
    setConnState('connecting');

    const viewerId = generateViewerId();
    viewerIdRef.current = viewerId;
    const iceBuffer = new IceCandidateBuffer();

    const viewerDocRef = doc(db, 'cameraSessions', session.id, 'viewers', viewerId);
    const offerCandidatesRef = collection(viewerDocRef, 'offerCandidates');
    const answerCandidatesRef = collection(viewerDocRef, 'answerCandidates');

    try {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;
      setRemoteStreamState(remoteStream);
      if (videoRef.current) {
        videoRef.current.srcObject = remoteStream;
      }

      const attachIncomingTrack = (track: MediaStreamTrack) => {
        const exists = remoteStream.getTracks().some((t) => t.id === track.id);
        if (!exists) {
          remoteStream.addTrack(track);
        }
        if (videoRef.current) {
          if (videoRef.current.srcObject !== remoteStream) {
            videoRef.current.srcObject = remoteStream;
          }
          void videoRef.current.play().catch(() => {});
        }
      };

      pc.ontrack = (event) => {
        if (event.streams && event.streams.length > 0) {
          event.streams[0].getTracks().forEach(attachIncomingTrack);
        } else if (event.track) {
          attachIncomingTrack(event.track);
        }
      };

      const handleConnState = () => {
        if (pcRef.current !== pc) return;
        const connected = isPeerStateConnected(pc.connectionState, pc.iceConnectionState);
        const failed = isPeerStateFailed(pc.connectionState, pc.iceConnectionState);

        if (connected) {
          if (disconnectTimerRef.current !== null) {
            window.clearTimeout(disconnectTimerRef.current);
            disconnectTimerRef.current = null;
          }
          setConnState('connected');
          startStatsPolling(pc);
        } else if (failed) {
          clearTimers();
          setConnState('failed');
          setErrorMsg('WebRTC peer connection failed. Click Retry to reconnect.');
        } else if (
          pc.connectionState === 'disconnected' ||
          pc.iceConnectionState === 'disconnected'
        ) {
          if (disconnectTimerRef.current === null) {
            disconnectTimerRef.current = window.setTimeout(() => {
              if (
                pcRef.current === pc &&
                !isPeerStateConnected(pc.connectionState, pc.iceConnectionState)
              ) {
                setConnState('failed');
                setErrorMsg('Stream disconnected. Click Retry to reconnect.');
              }
            }, 4000);
          }
        }
      };

      pc.onconnectionstatechange = handleConnState;
      pc.oniceconnectionstatechange = handleConnState;

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addDoc(answerCandidatesRef, event.candidate.toJSON()).catch(() => {});
        }
      };

      // Subscribe to participant's ICE candidates first so nothing is missed
      unsubCandidatesRef.current = onSnapshot(offerCandidatesRef, (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const raw = change.doc.data() as Record<string, unknown>;
          if (!isValidIceCandidateDoc(raw)) return;
          const ready = iceBuffer.push(change.doc.id, raw);
          if (ready && pc.currentRemoteDescription) {
            void pc.addIceCandidate(new RTCIceCandidate(ready)).catch(() => {});
          }
        });
      });

      // Listen for participant's SDP offer on this viewer request doc
      unsubViewerRef.current = onSnapshot(
        viewerDocRef,
        (snapshot) => {
          if (!snapshot.exists() || pcRef.current !== pc) return;
          const data = snapshot.data() as Partial<ViewerSignalDoc>;
          if (data.status === 'closed') {
            stopWatching(false);
            return;
          }
          if (data.offer && !pc.currentRemoteDescription) {
            const offerPayload = data.offer;
            void (async () => {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(offerPayload));
                const queued = iceBuffer.markRemoteReady();
                queued.forEach((cand) => {
                  void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                });
                const answerDesc = await pc.createAnswer();
                if (pcRef.current !== pc) return;
                await pc.setLocalDescription(answerDesc);
                await updateDoc(viewerDocRef, {
                  answer: {
                    type: answerDesc.type,
                    sdp: answerDesc.sdp ?? '',
                  },
                  status: 'answered',
                  answeredAtMs: Date.now(),
                });
              } catch (err) {
                if (pcRef.current !== pc) return;
                setConnState('failed');
                setErrorMsg(
                  err instanceof Error ? err.message : 'Failed to negotiate WebRTC answer.',
                );
              }
            })();
          }
        },
        (err) => {
          setConnState('failed');
          setErrorMsg(`Signaling listener error: ${err.message}`);
        },
      );

      // Publish viewer request — participant will respond with a fresh WebRTC offer
      await setDoc(viewerDocRef, {
        id: viewerId,
        adminUid: viewerUser.uid,
        adminEmail: viewerUser.email ?? 'admin',
        status: 'requested',
        createdAtMs: Date.now(),
      });
    } catch (err) {
      clearTimers();
      setConnState('failed');
      setErrorMsg(
        err instanceof Error
          ? `${err.message}. Check that updated Firestore rules (including /viewers) are published in camera-50236.`
          : 'Could not connect to participant stream.',
      );
    }
  }, [clearTimers, session.id, session.status, startStatsPolling, stopWatching, viewerUser.email, viewerUser.uid]);

  // Auto-watch newly active sessions when enabled
  useEffect(() => {
    if (
      autoWatch &&
      session.status !== 'ended' &&
      !isSessionStale(session) &&
      !watching &&
      !autoTriedRef.current
    ) {
      autoTriedRef.current = true;
      void startWatching();
    }
  }, [autoWatch, session, startWatching, watching]);

  // Respond to toolbar "Watch all live" trigger
  useEffect(() => {
    if (watchAllSignal === lastWatchAllRef.current) return;
    lastWatchAllRef.current = watchAllSignal;
    if (session.status !== 'ended' && connState !== 'connected' && connState !== 'connecting') {
      void startWatching();
    }
  }, [connState, session.status, startWatching, watchAllSignal]);

  // Stop immediately when session ends
  useEffect(() => {
    if (session.status === 'ended' && watching) {
      stopWatching(false);
    }
  }, [session.status, stopWatching, watching]);

  useEffect(() => {
    return () => {
      stopWatching(true);
    };
  }, [stopWatching]);

  const stale = isSessionStale(session);
  const statsLabel = formatStreamStats(stats);

  return (
    <>
      <article className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {session.status !== 'ended' && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    connState === 'connected'
                      ? 'bg-emerald-500 animate-pulse'
                      : stale
                        ? 'bg-slate-400'
                        : 'bg-amber-500'
                  }`}
                  aria-hidden="true"
                />
              )}
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {session.participantName}
              </h3>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
              Room {session.roomCode} · {session.userAgentShort} ·{' '}
              {formatRelativeTime(session.createdAtMs)}
              {stale ? ' · No heartbeat' : ''}
            </p>
          </div>

          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 capitalize shrink-0">
            {connState === 'connected' ? 'Live' : session.status === 'ended' ? 'Ended' : stale ? 'Stale' : session.status}
          </span>
        </div>

        <div className="relative aspect-video bg-slate-950 w-full overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${watching ? 'opacity-100' : 'opacity-0'}`}
          />

          {connState === 'connected' && (
            <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/70 via-black/30 to-transparent flex items-end justify-between gap-2">
              <span className="text-[11px] font-mono text-white/90 tabular-nums truncate">
                {statsLabel || 'WebRTC live stream'}
              </span>
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label={`Expand video for ${session.participantName}`}
                className="p-1.5 rounded-lg bg-black/50 hover:bg-black/75 text-white transition-colors shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {(!watching || connState !== 'connected') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-slate-900/90 text-white">
              {connState === 'connecting' ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin text-[#14B8A6] mb-2" />
                  <p className="text-xs text-slate-200 font-medium">
                    Connecting WebRTC stream...
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
                    Waiting for participant camera answer.
                  </p>
                </>
              ) : connState === 'failed' ? (
                <>
                  <VideoOff className="w-6 h-6 text-amber-400 mb-2" />
                  <p className="text-xs text-slate-200 max-w-xs leading-relaxed">
                    {errorMsg || 'Connection interrupted.'}
                  </p>
                </>
              ) : session.status === 'ended' ? (
                <>
                  <VideoOff className="w-6 h-6 text-slate-400 mb-2" />
                  <p className="text-xs text-slate-400">Participant ended sharing</p>
                </>
              ) : (
                <>
                  <Eye className="w-6 h-6 text-[#14B8A6] mb-2" />
                  <p className="text-xs text-slate-300">Ready to view live</p>
                </>
              )}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {session.status !== 'ended' && !watching && (
              <button
                type="button"
                onClick={() => void startWatching()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium transition-colors"
              >
                <Eye className="w-3.5 h-3.5" />
                Watch live
              </button>
            )}
            {watching && connState === 'failed' && session.status !== 'ended' && (
              <button
                type="button"
                onClick={() => void startWatching()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-medium transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Retry
              </button>
            )}
            {watching && (
              <button
                type="button"
                onClick={() => stopWatching(true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Disconnect
              </button>
            )}
            {session.status !== 'ended' && (
              <button
                type="button"
                onClick={() => {
                  stopWatching(true);
                  onEndSession(session.id);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                End
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              stopWatching(true);
              onDeleteSession(session.id);
            }}
            aria-label={`Remove session ${session.participantName}`}
            className="p-2 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </article>

      {expanded && (
        <ExpandedStreamModal
          session={session}
          stream={remoteStreamState}
          stats={stats}
          isLive={connState === 'connected'}
          onClose={() => setExpanded(false)}
        />
      )}
    </>
  );
}
