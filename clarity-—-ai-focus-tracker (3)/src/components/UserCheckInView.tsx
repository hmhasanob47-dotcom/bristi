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
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { db } from '../firebase';
import { RTC_CONFIG, type ViewerSignalDoc } from '../types';
import {
  formatElapsed,
  generateSessionId,
  sanitizeParticipantName,
  sanitizeRoomCode,
  summarizeUserAgent,
} from '../utils/sessionUtils';
import {
  IceCandidateBuffer,
  isPeerStateConnected,
  isPeerStateFailed,
  isValidIceCandidateDoc,
} from '../utils/webrtcUtils';

type ShareState =
  | 'idle'
  | 'requesting'
  | 'waiting'
  | 'connected'
  | 'denied'
  | 'error'
  | 'stopped';

interface ActiveViewerPeer {
  viewerId: string;
  pc: RTCPeerConnection;
  iceBuffer: IceCandidateBuffer;
  unsubViewer: () => void;
  unsubCandidates: () => void;
  connected: boolean;
}

export function UserCheckInView() {
  const [participantName, setParticipantName] = useState('');
  const [roomCode, setRoomCode] = useState('MAIN');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [shareState, setShareState] = useState<ShareState>('idle');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [activeViewerCount, setActiveViewerCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [showPreview, setShowPreview] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const unsubSessionRef = useRef<(() => void) | null>(null);
  const unsubViewersRef = useRef<(() => void) | null>(null);
  const peersRef = useRef<Map<string, ActiveViewerPeer>>(new Map());
  const heartbeatRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const syncViewerSummary = useCallback(() => {
    let connectedCount = 0;
    peersRef.current.forEach((p) => {
      if (p.connected) connectedCount += 1;
    });
    setActiveViewerCount(connectedCount);
    setShareState((prev) => {
      if (prev !== 'waiting' && prev !== 'connected') return prev;
      return connectedCount > 0 ? 'connected' : 'waiting';
    });

    const activeId = sessionIdRef.current;
    if (activeId) {
      void updateDoc(doc(db, 'cameraSessions', activeId), {
        status: connectedCount > 0 ? 'connected' : 'waiting',
        viewerCount: connectedCount,
        lastHeartbeatMs: Date.now(),
      }).catch(() => {});
    }
  }, []);

  const closeSinglePeer = useCallback(
    (viewerId: string, notifySummary: boolean) => {
      const peer = peersRef.current.get(viewerId);
      if (!peer) return;
      peersRef.current.delete(viewerId);
      peer.unsubViewer();
      peer.unsubCandidates();
      peer.iceBuffer.reset();
      try {
        peer.pc.close();
      } catch {
        // ignore
      }
      if (notifySummary) {
        syncViewerSummary();
      }
    },
    [syncViewerSummary],
  );

  const cleanupAll = useCallback(
    async (markEnded: boolean) => {
      if (heartbeatRef.current !== null) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore
        }
        wakeLockRef.current = null;
      }
      if (unsubSessionRef.current) {
        unsubSessionRef.current();
        unsubSessionRef.current = null;
      }
      if (unsubViewersRef.current) {
        unsubViewersRef.current();
        unsubViewersRef.current = null;
      }

      const peerIds = Array.from(peersRef.current.keys());
      peerIds.forEach((id) => closeSinglePeer(id, false));
      setActiveViewerCount(0);

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }

      const activeId = sessionIdRef.current;
      sessionIdRef.current = null;
      if (markEnded && activeId) {
        try {
          await updateDoc(doc(db, 'cameraSessions', activeId), {
            status: 'ended',
            endedAtMs: Date.now(),
            viewerCount: 0,
          });
        } catch {
          // ignore offline or permission issues during teardown
        }
      }
      startedAtRef.current = null;
    },
    [closeSinglePeer],
  );

  const stopSharing = useCallback(async () => {
    await cleanupAll(true);
    setShareState('stopped');
    setElapsedSec(0);
  }, [cleanupAll]);

  const attachPeerForViewer = useCallback(
    async (activeSessionId: string, viewerId: string) => {
      if (peersRef.current.has(viewerId) || !streamRef.current) return;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const iceBuffer = new IceCandidateBuffer();
      const viewerDocRef = doc(db, 'cameraSessions', activeSessionId, 'viewers', viewerId);
      const offerCandidatesRef = collection(viewerDocRef, 'offerCandidates');
      const answerCandidatesRef = collection(viewerDocRef, 'answerCandidates');

      const peerEntry: ActiveViewerPeer = {
        viewerId,
        pc,
        iceBuffer,
        unsubViewer: () => {},
        unsubCandidates: () => {},
        connected: false,
      };
      peersRef.current.set(viewerId, peerEntry);

      streamRef.current.getTracks().forEach((track) => {
        if (streamRef.current) {
          pc.addTrack(track, streamRef.current);
        }
      });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addDoc(offerCandidatesRef, event.candidate.toJSON()).catch(() => {});
        }
      };

      const handleConnChange = () => {
        if (!peersRef.current.has(viewerId)) return;
        const isConn = isPeerStateConnected(pc.connectionState, pc.iceConnectionState);
        const isFail = isPeerStateFailed(pc.connectionState, pc.iceConnectionState);

        if (isConn && !peerEntry.connected) {
          peerEntry.connected = true;
          syncViewerSummary();
        } else if (
          (!isConn && peerEntry.connected && pc.connectionState === 'closed') ||
          isFail
        ) {
          closeSinglePeer(viewerId, true);
        } else if (!isConn && peerEntry.connected && pc.connectionState === 'disconnected') {
          peerEntry.connected = false;
          syncViewerSummary();
        }
      };

      pc.onconnectionstatechange = handleConnChange;
      pc.oniceconnectionstatechange = handleConnChange;

      peerEntry.unsubViewer = onSnapshot(viewerDocRef, (snapshot) => {
        if (!snapshot.exists()) {
          closeSinglePeer(viewerId, true);
          return;
        }
        const data = snapshot.data() as Partial<ViewerSignalDoc>;
        if (data.status === 'closed') {
          closeSinglePeer(viewerId, true);
          return;
        }
        if (data.answer && !pc.currentRemoteDescription) {
          void pc
            .setRemoteDescription(new RTCSessionDescription(data.answer))
            .then(() => {
              const queued = iceBuffer.markRemoteReady();
              queued.forEach((cand) => {
                void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              });
            })
            .catch(() => {
              closeSinglePeer(viewerId, true);
            });
        }
      });

      peerEntry.unsubCandidates = onSnapshot(answerCandidatesRef, (snapshot) => {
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

      try {
        const offerDescription = await pc.createOffer({ offerToReceiveVideo: false });
        if (!peersRef.current.has(viewerId)) return;
        await pc.setLocalDescription(offerDescription);
        await updateDoc(viewerDocRef, {
          offer: {
            type: offerDescription.type,
            sdp: offerDescription.sdp ?? '',
          },
          status: 'offered',
          offeredAtMs: Date.now(),
        });
      } catch {
        closeSinglePeer(viewerId, true);
      }
    },
    [closeSinglePeer, syncViewerSummary],
  );

  // Elapsed timer while sharing
  useEffect(() => {
    if (shareState !== 'waiting' && shareState !== 'connected') return;
    const id = window.setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [shareState]);

  // Keep screen awake during active consented check-in and refresh heartbeat on return
  useEffect(() => {
    if (shareState !== 'waiting' && shareState !== 'connected') return;
    let cancelled = false;

    const acquireWakeLock = async () => {
      if (
        cancelled ||
        document.visibilityState !== 'visible' ||
        !('wakeLock' in navigator) ||
        typeof navigator.wakeLock?.request !== 'function'
      ) {
        return;
      }
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
      } catch {
        // Wake Lock may be unsupported or declined by OS battery saver
      }
    };

    void acquireWakeLock();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
        const activeId = sessionIdRef.current;
        if (activeId) {
          void updateDoc(doc(db, 'cameraSessions', activeId), {
            lastHeartbeatMs: Date.now(),
          }).catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [shareState]);

  // Cleanup on unmount or tab close
  useEffect(() => {
    const onUnload = () => {
      void cleanupAll(true);
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      void cleanupAll(true);
    };
  }, [cleanupAll]);

  const startSharing = useCallback(
    async (overrideFacing?: 'user' | 'environment') => {
      await cleanupAll(true);
      setErrorMessage(null);
      setShareState('requesting');

      const mode = overrideFacing ?? facingMode;

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setShareState('error');
        setErrorMessage(
          'Camera API is unavailable. Open this page over HTTPS on a supported browser.',
        );
        return;
      }

      const acquireStream = async (): Promise<MediaStream> => {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: mode,
              width: { ideal: 960 },
              height: { ideal: 540 },
            },
            audio: false,
          });
        } catch (firstErr) {
          const firstName = firstErr instanceof DOMException ? firstErr.name : '';
          if (firstName === 'NotAllowedError' || firstName === 'PermissionDeniedError') {
            throw firstErr;
          }
          // Fallback 1: relax facingMode & resolution constraints for desktop/external webcams
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } catch (secondErr) {
            const secondName = secondErr instanceof DOMException ? secondErr.name : '';
            if (secondName === 'NotAllowedError' || secondName === 'PermissionDeniedError') {
              throw secondErr;
            }
            // Fallback 2: explicitly try the first enumerated video input device
            if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
              const devices = await navigator.mediaDevices.enumerateDevices();
              const cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
              if (cams.length > 0) {
                return await navigator.mediaDevices.getUserMedia({
                  video: { deviceId: { exact: cams[0].deviceId } },
                  audio: false,
                });
              }
            }
            throw secondErr;
          }
        }
      };

      let stream: MediaStream;
      try {
        stream = await acquireStream();
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setShareState('denied');
          setErrorMessage(
            'Camera permission was declined. Allow camera access in your browser site settings (or open this page in a new tab) and try again.',
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setShareState('error');
          setErrorMessage(
            'Your camera is currently in use by another app or browser tab (e.g., Zoom, Meet, or Camera app). Close it and try again.',
          );
        } else if (name === 'OverconstrainedError') {
          setShareState('error');
          setErrorMessage(
            'The selected camera does not support the requested video settings. Try opening on a mobile browser or a different webcam.',
          );
        } else {
          setShareState('error');
          setErrorMessage(
            'No camera was detected on this device. Connect a webcam or open this link on a phone with a camera.',
          );
        }
        return;
      }

      // Stop gracefully if user revokes permission or hardware disconnects
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          void stopSharing();
        };
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }

      const newId = generateSessionId();
      sessionIdRef.current = newId;
      setSessionId(newId);
      startedAtRef.current = Date.now();
      setElapsedSec(0);

      try {
        const sessionDocRef = doc(db, 'cameraSessions', newId);
        const now = Date.now();
        await setDoc(sessionDocRef, {
          id: newId,
          participantName: sanitizeParticipantName(participantName),
          roomCode: sanitizeRoomCode(roomCode),
          status: 'waiting',
          createdAtMs: now,
          lastHeartbeatMs: now,
          endedAtMs: null,
          viewerCount: 0,
          userAgentShort: summarizeUserAgent(navigator.userAgent),
        });

        setShareState('waiting');

        // Keep session marked alive for admin stale-session detection
        heartbeatRef.current = window.setInterval(() => {
          if (sessionIdRef.current !== newId) return;
          void updateDoc(sessionDocRef, {
            lastHeartbeatMs: Date.now(),
          }).catch(() => {});
        }, 25_000);

        // Listen for admin ending the session remotely
        unsubSessionRef.current = onSnapshot(sessionDocRef, (snapshot) => {
          const data = snapshot.data();
          if (!data) {
            if (sessionIdRef.current === newId) {
              void cleanupAll(false);
              setShareState('stopped');
            }
            return;
          }
          if (data.status === 'ended' && sessionIdRef.current === newId) {
            void cleanupAll(false);
            setShareState('stopped');
          }
        });

        // Listen for admin viewer requests (supports multiple admins, refresh & reconnect)
        const viewersColRef = collection(sessionDocRef, 'viewers');
        unsubViewersRef.current = onSnapshot(viewersColRef, (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            const vData = change.doc.data() as Partial<ViewerSignalDoc>;
            const viewerId = change.doc.id;
            if (change.type === 'removed' || vData.status === 'closed') {
              closeSinglePeer(viewerId, true);
              return;
            }
            if (vData.status === 'requested' && !peersRef.current.has(viewerId)) {
              void attachPeerForViewer(newId, viewerId);
            }
          });
        });
      } catch (err) {
        await cleanupAll(false);
        setShareState('error');
        setErrorMessage(
          err instanceof Error
            ? `Could not connect to Firebase signaling (camera-50236): ${err.message}. Check that Firestore Database and rules are enabled.`
            : 'Could not publish session signaling to Firebase.',
        );
      }
    },
    [attachPeerForViewer, cleanupAll, closeSinglePeer, facingMode, participantName, roomCode, stopSharing],
  );

  // Switch front/back camera seamlessly without dropping active admin streams
  const handleFlipCamera = useCallback(async () => {
    const next = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);

    if (shareState !== 'waiting' && shareState !== 'connected') {
      return;
    }

    setSwitchingCamera(true);
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: next,
          width: { ideal: 960 },
          height: { ideal: 540 },
        },
        audio: false,
      });

      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack) {
        nextStream.getTracks().forEach((t) => t.stop());
        return;
      }

      nextTrack.onended = () => {
        void stopSharing();
      };

      // Replace outgoing track on every active viewer RTCPeerConnection
      const replaceJobs: Promise<void>[] = [];
      peersRef.current.forEach((peer) => {
        const videoSender = peer.pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          replaceJobs.push(videoSender.replaceTrack(nextTrack).catch(() => {}));
        }
      });
      await Promise.all(replaceJobs);

      const oldStream = streamRef.current;
      streamRef.current = nextStream;
      if (videoRef.current) {
        videoRef.current.srcObject = nextStream;
        void videoRef.current.play().catch(() => {});
      }
      if (oldStream) {
        oldStream.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      }
    } catch {
      // Revert facing state if device does not have the requested camera
      setFacingMode(facingMode);
    } finally {
      setSwitchingCamera(false);
    }
  }, [facingMode, shareState, stopSharing]);

  const isLive = shareState === 'waiting' || shareState === 'connected';

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-white">
          Camera check-in
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Approve camera access below only if you want to share your live video feed with the session administrator. You can stop sharing at any time.
        </p>
      </div>

      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Status strip */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-medium min-w-0">
            {isLive && (
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  shareState === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
            )}
            <span className="text-slate-900 dark:text-slate-100 truncate">
              {shareState === 'connected'
                ? `Sharing live · ${activeViewerCount} admin viewer${activeViewerCount === 1 ? '' : 's'} connected`
                : shareState === 'waiting'
                  ? 'Camera live · Waiting for Admin to view'
                  : shareState === 'requesting'
                    ? 'Requesting camera permission...'
                    : shareState === 'stopped'
                      ? 'Camera stopped'
                      : 'Camera is off'}
            </span>
          </div>

          {isLive && (
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              {formatElapsed(elapsedSec)}
            </span>
          )}
        </div>

        {/* Video preview area */}
        <div className="relative aspect-video bg-slate-950 w-full overflow-hidden">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className={`w-full h-full object-cover transition-opacity duration-200 ${
              facingMode === 'user' ? 'scale-x-[-1]' : ''
            } ${isLive && showPreview ? 'opacity-100' : 'opacity-0'}`}
          />

          {isLive && !showPreview && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900 text-white">
              <div className="w-11 h-11 rounded-full bg-slate-800 flex items-center justify-center mb-3 text-[#14B8A6]">
                <EyeOff className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-white">
                Self-preview is hidden
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-xs leading-relaxed">
                Your camera is still actively sharing live with the admin. Click Stop Sharing below whenever you want to end.
              </p>
            </div>
          )}

          {!isLive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-50 dark:bg-[#0F172A]">
              {shareState === 'requesting' ? (
                <>
                  <Loader2 className="w-8 h-8 text-[#0F766E] dark:text-[#14B8A6] animate-spin mb-3" />
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    Waiting for your browser permission
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                    Click Allow in the browser prompt to preview and share your camera.
                  </p>
                </>
              ) : shareState === 'stopped' ? (
                <>
                  <CheckCircle2 className="w-9 h-9 text-[#0F766E] dark:text-[#14B8A6] mb-3" />
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    You stopped sharing your camera
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                    All camera tracks have been released immediately.
                  </p>
                </>
              ) : shareState === 'denied' || shareState === 'error' ? (
                <>
                  <AlertTriangle className="w-9 h-9 text-amber-600 dark:text-amber-400 mb-3" />
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    {shareState === 'denied' ? 'Camera permission denied' : 'Unable to start camera'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-sm leading-relaxed">
                    {errorMessage}
                  </p>
                </>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-full bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center mb-3 text-slate-500 dark:text-slate-400">
                    <Camera className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    Ready to share your camera
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm leading-relaxed">
                    Your live video preview will always stay visible here while active. No video is recorded or stored on Firebase.
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        {/* Form & controls */}
        <div className="p-5 sm:p-6 space-y-5">
          {!isLive && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Your name or device label
                </span>
                <input
                  type="text"
                  maxLength={60}
                  value={participantName}
                  onChange={(e) => setParticipantName(e.target.value)}
                  placeholder="e.g., Desk 1 or Rafi"
                  className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Room code
                </span>
                <input
                  type="text"
                  maxLength={16}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="MAIN"
                  className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-sm font-mono uppercase text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {!isLive ? (
              <button
                type="button"
                disabled={shareState === 'requesting'}
                onClick={() => void startSharing()}
                className="min-h-[48px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#0B1120] text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <Camera className="w-4 h-4" />
                Allow &amp; Share Camera
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void stopSharing()}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <CameraOff className="w-4 h-4" />
                  Stop Sharing
                </button>
                <button
                  type="button"
                  disabled={switchingCamera}
                  onClick={() => void handleFlipCamera()}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${switchingCamera ? 'animate-spin' : ''}`} />
                  Switch camera
                </button>
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  {showPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  {showPreview ? 'Hide preview' : 'Show preview'}
                </button>
              </>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0F766E] dark:text-[#14B8A6]" />
              Live peer-to-peer WebRTC stream · Only visible when you click Allow
            </span>
            {sessionId && isLive && (
              <span className="font-mono tabular-nums">ID {sessionId.slice(-8)}</span>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
