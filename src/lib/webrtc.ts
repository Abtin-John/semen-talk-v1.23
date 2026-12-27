import { getSupabaseAnonKey, getSupabaseEdgeFunctionUrl, isSupabaseConfigured } from './supabase';

export type CallType = 'audio' | 'video';

export type CallState =
  | 'idle'
  | 'initiating'
  | 'ringing'
  | 'accepted'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'rejected'
  | 'missed'
  | 'ended'
  | 'failed';

export type CallDirection = 'outgoing' | 'incoming';

export type CallErrorCode =
  | 'unsupported_browser'
  | 'permission_denied'
  | 'no_microphone'
  | 'no_camera'
  | 'device_in_use'
  | 'user_offline'
  | 'user_busy'
  | 'network_failed'
  | 'ice_failed'
  | 'realtime_disconnected'
  | 'call_timeout'
  | 'call_rejected'
  | 'call_cancelled'
  | 'blocked_user'
  | 'already_in_call'
  | 'unauthorized_channel'
  | 'unknown';

export interface CallPeerInfo {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface CallInvitePayload {
  event: 'call:invite';
  callId: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  callType: CallType;
  callerName: string;
  callerUsername: string;
  callerAvatarUrl: string | null;
  timestamp: number;
}

export interface CallRingingPayload {
  event: 'call:ringing';
  callId: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  timestamp: number;
}

export interface CallAcceptPayload {
  event: 'call:accept';
  callId: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  timestamp: number;
}

export interface CallRejectPayload {
  event: 'call:reject';
  callId: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  reason: 'declined' | 'busy';
  timestamp: number;
}

export interface CallCancelPayload {
  event: 'call:cancel';
  callId: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  timestamp: number;
}

export interface CallOfferPayload {
  event: 'call:offer';
  callId: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  sdp: string;
  iceRestart?: boolean;
  timestamp: number;
}

export interface CallAnswerPayload {
  event: 'call:answer';
  callId: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  sdp: string;
  timestamp: number;
}

export interface CallIcePayload {
  event: 'call:ice';
  callId: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  candidate: RTCIceCandidateInit;
  timestamp: number;
}

export interface CallHangupPayload {
  event: 'call:hangup';
  callId: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  reason: 'ended' | 'failed' | 'timeout' | 'unload';
  timestamp: number;
}

export interface CallMediaStatePayload {
  event: 'call:media-state';
  callId: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  audioMuted: boolean;
  videoEnabled: boolean;
  timestamp: number;
}

export type CallSignalPayload =
  | CallInvitePayload
  | CallRingingPayload
  | CallAcceptPayload
  | CallRejectPayload
  | CallCancelPayload
  | CallOfferPayload
  | CallAnswerPayload
  | CallIcePayload
  | CallHangupPayload
  | CallMediaStatePayload;

export interface ResolvedIceConfig {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
}

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export const CALL_RING_TIMEOUT_MS = 40_000;
export const CALL_OFFLINE_DETECT_MS = 14_000;
export const CALL_RECONNECT_TIMEOUT_MS = 16_000;
export const CALL_TERMINAL_DISPLAY_MS = 2_400;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SDP_LENGTH = 65_536;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function buildCallInboxTopic(userId: string): string {
  return `call-inbox:${userId}`;
}

export function buildCallSessionTopic(conversationId: string, callId: string): string {
  return `call-session:${conversationId}:${callId}`;
}

export function generateCallId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC 4122 v4 fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const VALID_TRANSITIONS: Record<CallState, readonly CallState[]> = {
  idle: ['initiating', 'ringing'],
  initiating: ['ringing', 'connecting', 'rejected', 'missed', 'ended', 'failed', 'idle'],
  ringing: ['accepted', 'connecting', 'rejected', 'missed', 'ended', 'failed', 'idle'],
  accepted: ['connecting', 'connected', 'ended', 'failed', 'idle'],
  connecting: ['connected', 'reconnecting', 'ended', 'failed', 'idle'],
  connected: ['reconnecting', 'ended', 'failed', 'idle'],
  reconnecting: ['connected', 'ended', 'failed', 'idle'],
  rejected: ['idle'],
  missed: ['idle'],
  ended: ['idle'],
  failed: ['idle'],
};

export function isValidCallStateTransition(from: CallState, to: CallState): boolean {
  if (from === to) return true;
  return VALID_TRANSITIONS[from].includes(to);
}

export function isActiveCallState(state: CallState): boolean {
  return (
    state === 'initiating' ||
    state === 'ringing' ||
    state === 'accepted' ||
    state === 'connecting' ||
    state === 'connected' ||
    state === 'reconnecting'
  );
}

export function isTerminalCallState(state: CallState): boolean {
  return state === 'rejected' || state === 'missed' || state === 'ended' || state === 'failed';
}

/**
 * Deterministic glare resolution when two users initiate calls to each other at the exact same moment.
 * The lexicographically smaller userId stays as caller; the larger userId yields and accepts the remote invite.
 */
export function resolveCallGlare(
  localUserId: string,
  remoteUserId: string,
): 'keep_local' | 'accept_remote' {
  return localUserId.localeCompare(remoteUserId) < 0 ? 'keep_local' : 'accept_remote';
}

/**
 * Deduplicates outgoing/incoming ICE candidates by candidate string + media stream index.
 */
export function deduplicateIceCandidateKey(candidate: RTCIceCandidateInit | null | undefined): string | null {
  if (!candidate || typeof candidate.candidate !== 'string') return null;
  const trimmed = candidate.candidate.trim();
  if (!trimmed) return null;
  const mid = candidate.sdpMid ?? '';
  const idx = candidate.sdpMLineIndex ?? -1;
  return `${mid}|${idx}|${trimmed}`;
}

/**
 * Strictly validates an ephemeral signaling payload received over Supabase Realtime Broadcast.
 * Rejects malformed objects, invalid UUIDs, oversized SDPs, or mismatched recipient IDs.
 */
export function validateSignalPayload(
  eventName: string,
  raw: unknown,
  expectedLocalUserId: string,
): CallSignalPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;

  if (!isUuid(data.callId) || !isUuid(data.conversationId)) return null;
  const ts = typeof data.timestamp === 'number' && Number.isFinite(data.timestamp) ? data.timestamp : Date.now();

  switch (eventName) {
    case 'call:invite': {
      if (!isUuid(data.callerId) || !isUuid(data.receiverId)) return null;
      if (data.receiverId !== expectedLocalUserId || data.callerId === expectedLocalUserId) return null;
      if (data.callType !== 'audio' && data.callType !== 'video') return null;
      return {
        event: 'call:invite',
        callId: data.callId,
        conversationId: data.conversationId,
        callerId: data.callerId,
        receiverId: data.receiverId,
        callType: data.callType,
        callerName: typeof data.callerName === 'string' ? data.callerName.slice(0, 80) : '',
        callerUsername: typeof data.callerUsername === 'string' ? data.callerUsername.slice(0, 40) : '',
        callerAvatarUrl:
          typeof data.callerAvatarUrl === 'string' &&
          /^(https?:\/\/|\/)/i.test(data.callerAvatarUrl.trim())
            ? data.callerAvatarUrl.trim().slice(0, 1024)
            : null,
        timestamp: ts,
      };
    }

    case 'call:ringing':
    case 'call:accept':
    case 'call:cancel': {
      if (!isUuid(data.callerId) || !isUuid(data.receiverId)) return null;
      if (data.callerId === data.receiverId) return null;
      if (data.callerId !== expectedLocalUserId && data.receiverId !== expectedLocalUserId) return null;
      return {
        event: eventName,
        callId: data.callId,
        conversationId: data.conversationId,
        callerId: data.callerId,
        receiverId: data.receiverId,
        timestamp: ts,
      };
    }

    case 'call:reject': {
      if (!isUuid(data.callerId) || !isUuid(data.receiverId)) return null;
      if (data.callerId !== expectedLocalUserId && data.receiverId !== expectedLocalUserId) return null;
      const reason = data.reason === 'busy' ? 'busy' : 'declined';
      return {
        event: 'call:reject',
        callId: data.callId,
        conversationId: data.conversationId,
        callerId: data.callerId,
        receiverId: data.receiverId,
        reason,
        timestamp: ts,
      };
    }

    case 'call:offer':
    case 'call:answer': {
      if (!isUuid(data.senderId) || !isUuid(data.receiverId)) return null;
      if (data.receiverId !== expectedLocalUserId || data.senderId === expectedLocalUserId) return null;
      if (typeof data.sdp !== 'string' || data.sdp.length < 10 || data.sdp.length > MAX_SDP_LENGTH) return null;
      if (eventName === 'call:offer') {
        return {
          event: 'call:offer',
          callId: data.callId,
          conversationId: data.conversationId,
          senderId: data.senderId,
          receiverId: data.receiverId,
          sdp: data.sdp,
          iceRestart: Boolean(data.iceRestart),
          timestamp: ts,
        };
      }
      return {
        event: 'call:answer',
        callId: data.callId,
        conversationId: data.conversationId,
        senderId: data.senderId,
        receiverId: data.receiverId,
        sdp: data.sdp,
        timestamp: ts,
      };
    }

    case 'call:ice': {
      if (!isUuid(data.senderId) || !isUuid(data.receiverId)) return null;
      if (data.receiverId !== expectedLocalUserId || data.senderId === expectedLocalUserId) return null;
      if (!data.candidate || typeof data.candidate !== 'object') return null;
      const cand = data.candidate as Record<string, unknown>;
      if (typeof cand.candidate !== 'string' || cand.candidate.length > 2048) return null;
      const normalized: RTCIceCandidateInit = {
        candidate: cand.candidate,
        sdpMid: typeof cand.sdpMid === 'string' ? cand.sdpMid : null,
        sdpMLineIndex: typeof cand.sdpMLineIndex === 'number' ? cand.sdpMLineIndex : null,
      };
      return {
        event: 'call:ice',
        callId: data.callId,
        conversationId: data.conversationId,
        senderId: data.senderId,
        receiverId: data.receiverId,
        candidate: normalized,
        timestamp: ts,
      };
    }

    case 'call:hangup': {
      if (!isUuid(data.senderId) || !isUuid(data.receiverId)) return null;
      if (data.receiverId !== expectedLocalUserId || data.senderId === expectedLocalUserId) return null;
      const reason =
        data.reason === 'failed' || data.reason === 'timeout' || data.reason === 'unload'
          ? data.reason
          : 'ended';
      return {
        event: 'call:hangup',
        callId: data.callId,
        conversationId: data.conversationId,
        senderId: data.senderId,
        receiverId: data.receiverId,
        reason,
        timestamp: ts,
      };
    }

    case 'call:media-state': {
      if (!isUuid(data.senderId) || !isUuid(data.receiverId)) return null;
      if (data.receiverId !== expectedLocalUserId || data.senderId === expectedLocalUserId) return null;
      return {
        event: 'call:media-state',
        callId: data.callId,
        conversationId: data.conversationId,
        senderId: data.senderId,
        receiverId: data.receiverId,
        audioMuted: Boolean(data.audioMuted),
        videoEnabled: Boolean(data.videoEnabled),
        timestamp: ts,
      };
    }

    default:
      return null;
  }
}

export function isWebRTCSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (!window.isSecureContext) return false;
  return (
    typeof window.RTCPeerConnection === 'function' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export function classifyMediaError(err: unknown, callType: CallType): CallErrorCode {
  if (!err || typeof err !== 'object') return 'unknown';
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'permission_denied';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return callType === 'video' ? 'no_camera' : 'no_microphone';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'device_in_use';
  }
  return 'unknown';
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore track stop errors during cleanup
    }
  }
}

export async function requestCallMediaStream(
  callType: CallType,
  facingMode: 'user' | 'environment' = 'user',
): Promise<MediaStream> {
  if (!isWebRTCSupported()) {
    const err = new Error('WebRTC is not supported in this browser or context.');
    err.name = 'UnsupportedBrowserError';
    throw err;
  }

  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  if (callType === 'audio') {
    return navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 30, max: 30 },
      },
    });
  } catch (err) {
    // Retry with relaxed video constraints if OverconstrainedError occurred on low-end devices
    if (err instanceof DOMException && err.name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: true,
      });
    }
    throw err;
  }
}

export async function hasMultipleVideoInputs(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return false;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').length > 1;
  } catch {
    return false;
  }
}

export function sanitizeIceServerResponse(raw: unknown): ResolvedIceConfig {
  if (!raw || typeof raw !== 'object') {
    return { iceServers: [...DEFAULT_STUN_SERVERS], turnConfigured: false };
  }
  const obj = raw as Record<string, unknown>;
  const rawList = Array.isArray(obj.iceServers) ? obj.iceServers : [];
  const validServers: RTCIceServer[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const urls = entry.urls;
    const isValidUrlString = (u: unknown): u is string =>
      typeof u === 'string' && /^(stuns?|turns?):/i.test(u.trim());

    if (isValidUrlString(urls)) {
      const server: RTCIceServer = { urls: urls.trim() };
      if (typeof entry.username === 'string' && entry.username) server.username = entry.username;
      if (typeof entry.credential === 'string' && entry.credential) server.credential = entry.credential;
      validServers.push(server);
    } else if (Array.isArray(urls)) {
      const cleaned = urls.filter(isValidUrlString).map((u) => u.trim());
      if (cleaned.length > 0) {
        const server: RTCIceServer = { urls: cleaned };
        if (typeof entry.username === 'string' && entry.username) server.username = entry.username;
        if (typeof entry.credential === 'string' && entry.credential) server.credential = entry.credential;
        validServers.push(server);
      }
    }
  }

  if (validServers.length === 0) {
    return { iceServers: [...DEFAULT_STUN_SERVERS], turnConfigured: false };
  }

  const hasTurnUrl = validServers.some((srv) => {
    const list = Array.isArray(srv.urls) ? srv.urls : [srv.urls];
    return list.some((u) => /^turns?:/i.test(u));
  });

  return {
    iceServers: validServers,
    turnConfigured: Boolean(obj.turnConfigured) && hasTurnUrl,
  };
}

/**
 * Fetches STUN + optional server-managed short-lived TURN credentials from the
 * authenticated `webrtc-ice-config` Edge Function. Falls back cleanly to public
 * STUN servers if the Edge Function is unavailable. Never logs credentials.
 */
export async function fetchIceConfig(accessToken: string | null): Promise<ResolvedIceConfig> {
  if (!isSupabaseConfigured || !accessToken) {
    return { iceServers: [...DEFAULT_STUN_SERVERS], turnConfigured: false };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(getSupabaseEdgeFunctionUrl('webrtc-ice-config'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: getSupabaseAnonKey(),
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { iceServers: [...DEFAULT_STUN_SERVERS], turnConfigured: false };
    }
    const json = (await res.json()) as unknown;
    return sanitizeIceServerResponse(json);
  } catch {
    return { iceServers: [...DEFAULT_STUN_SERVERS], turnConfigured: false };
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Synthesizes a subtle, zero-asset Web Audio tone for ringing/ringback.
 * Returns a stop function; silently no-ops if autoplay policy blocks Web Audio.
 */
export function startCallTone(kind: 'ringtone' | 'ringback'): () => void {
  if (typeof window === 'undefined') return () => {};
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  let ctx: AudioContext | null = null;
  let timerId: number | null = null;
  let stopped = false;

  const playBurst = () => {
    if (stopped || !ctx) return;
    try {
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.connect(ctx.destination);

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'sine';

      if (kind === 'ringtone') {
        osc1.frequency.setValueAtTime(523.25, now); // C5
        osc2.frequency.setValueAtTime(659.25, now); // E5
        gain.gain.exponentialRampToValueAtTime(0.06, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        osc1.connect(gain);
        osc2.connect(gain);
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.48);
        osc2.stop(now + 0.48);
      } else {
        osc1.frequency.setValueAtTime(440, now);
        osc2.frequency.setValueAtTime(480, now);
        gain.gain.exponentialRampToValueAtTime(0.035, now + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
        osc1.connect(gain);
        osc2.connect(gain);
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.95);
        osc2.stop(now + 0.95);
      }
    } catch {
      // Ignore audio playback errors
    }
  };

  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => playBurst()).catch(() => {});
    } else {
      playBurst();
    }
    timerId = window.setInterval(playBurst, kind === 'ringtone' ? 1_800 : 3_200);
  } catch {
    return () => {};
  }

  return () => {
    stopped = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (ctx) {
      void ctx.close().catch(() => {});
      ctx = null;
    }
  };
}

/**
 * Computes elapsed whole seconds from a connection timestamp using wall-clock time
 * so background tab timer throttling cannot cause duration drift.
 */
export function computeCallDurationSeconds(
  connectedAtMs: number | null,
  nowMs: number = Date.now(),
): number {
  if (connectedAtMs === null || !Number.isFinite(connectedAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  return Math.max(0, Math.floor((nowMs - connectedAtMs) / 1000));
}

/**
 * Formats a duration in seconds into MM:SS (or HH:MM:SS when >= 1 hour).
 */
export function formatCallDuration(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}
