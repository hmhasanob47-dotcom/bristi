export type CameraStreamStatus = 'waiting' | 'connected' | 'ended';
export type ViewerSignalStatus = 'requested' | 'offered' | 'answered' | 'closed';

export interface SdpPayload {
  type: RTCSdpType;
  sdp: string;
}

export interface CameraSessionDoc {
  id: string;
  participantName: string;
  roomCode: string;
  status: CameraStreamStatus;
  createdAtMs: number;
  endedAtMs: number | null;
  lastHeartbeatMs?: number;
  viewerCount?: number;
  userAgentShort: string;
}

export interface ViewerSignalDoc {
  id: string;
  adminUid: string;
  adminEmail: string;
  status: ViewerSignalStatus;
  createdAtMs: number;
  offeredAtMs?: number;
  answeredAtMs?: number;
  closedAtMs?: number;
  offer?: SdpPayload;
  answer?: SdpPayload;
}

export interface IceCandidateDoc {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment?: string | null;
}

export interface StreamStats {
  width: number;
  height: number;
  fps: number;
  kbps: number;
}

export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun3.l.google.com:19302',
      ],
    },
  ],
  iceCandidatePoolSize: 6,
};
