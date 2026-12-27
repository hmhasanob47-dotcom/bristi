import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { CameraSessionDoc, StreamStats } from '../types';
import { formatStreamStats } from '../utils/webrtcUtils';

interface ExpandedStreamModalProps {
  session: CameraSessionDoc;
  stream: MediaStream | null;
  stats: StreamStats | null;
  isLive: boolean;
  onClose: () => void;
}

export function ExpandedStreamModal({
  session,
  stream,
  stats,
  isLive,
  onClose,
}: ExpandedStreamModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) {
      void el.play().catch(() => {});
    }
    return () => {
      el.srcObject = null;
    };
  }, [stream]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const statsLabel = formatStreamStats(stats);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Expanded live feed for ${session.participantName}`}
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl rounded-2xl bg-[#0B1120] border border-slate-800 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isLive ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                {session.participantName}
              </h2>
            </div>
            <p className="text-xs text-slate-400 truncate mt-0.5 tabular-nums">
              Room {session.roomCode} · {session.userAgentShort}
              {statsLabel ? ` · ${statsLabel}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close expanded video"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative aspect-video bg-black w-full">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-contain"
          />
        </div>
      </div>
    </div>
  );
}
