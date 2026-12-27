import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import {
  CALL_OFFLINE_DETECT_MS,
  CALL_RECONNECT_TIMEOUT_MS,
  CALL_RING_TIMEOUT_MS,
  CALL_TERMINAL_DISPLAY_MS,
  buildCallInboxTopic,
  buildCallSessionTopic,
  classifyMediaError,
  computeCallDurationSeconds,
  deduplicateIceCandidateKey,
  fetchIceConfig,
  generateCallId,
  hasMultipleVideoInputs,
  isActiveCallState,
  isValidCallStateTransition,
  isWebRTCSupported,
  requestCallMediaStream,
  resolveCallGlare,
  startCallTone,
  stopMediaStream,
  validateSignalPayload,
  type CallDirection,
  type CallErrorCode,
  type CallInvitePayload,
  type CallPeerInfo,
  type CallState,
  type CallType,
} from '../lib/webrtc';
import { showDeviceNotification } from '../lib/notifications';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { useLanguage } from './LanguageContext';

export interface StartCallParams {
  conversationId: string;
  peer: CallPeerInfo;
  callType: CallType;
  isBlocked?: boolean;
}

interface ActiveCallSession {
  callId: string;
  conversationId: string;
  callType: CallType;
  direction: CallDirection;
  peer: CallPeerInfo;
}

interface CallContextValue {
  callState: CallState;
  callSession: ActiveCallSession | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraEnabled: boolean;
  isCameraToggling: boolean;
  facingMode: 'user' | 'environment';
  canSwitchCamera: boolean;
  remoteAudioMuted: boolean;
  remoteVideoEnabled: boolean;
  durationSec: number;
  errorCode: CallErrorCode | null;
  turnConfigured: boolean;
  startCall: (params: StartCallParams) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => Promise<void>;
  switchCamera: () => Promise<void>;
  dismissCallOverlay: () => void;
}

const CallContext = createContext<CallContextValue | null>(null);

async function verifyDirectCallAuthorized(
  conversationId: string,
  localUserId: string,
  peerUserId: string,
): Promise<boolean> {
  if (!supabase) return false;
  try {
    const [convRes, partRes, blockRes] = await Promise.all([
      supabase
        .from('conversations')
        .select('id, type')
        .eq('id', conversationId)
        .eq('type', 'direct')
        .maybeSingle(),
      supabase
        .from('conversation_participants')
        .select('user_id')
        .eq('conversation_id', conversationId),
      supabase
        .from('blocked_users')
        .select('blocker_id')
        .or(
          `and(blocker_id.eq.${localUserId},blocked_id.eq.${peerUserId}),and(blocker_id.eq.${peerUserId},blocked_id.eq.${localUserId})`,
        )
        .limit(1),
    ]);

    if (convRes.error || !convRes.data) return false;
    if (partRes.error || !partRes.data || partRes.data.length !== 2) return false;
    const ids = new Set(partRes.data.map((r) => String(r.user_id)));
    if (!ids.has(localUserId) || !ids.has(peerUserId)) return false;
    if (!blockRes.error && blockRes.data && blockRes.data.length > 0) return false;
    return true;
  } catch {
    return false;
  }
}

async function subscribeChannelWithTimeout(
  channel: RealtimeChannel,
  timeoutMs = 8_000,
): Promise<'SUBSCRIBED' | 'ERROR'> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve('ERROR');
      }
    }, timeoutMs);

    channel.subscribe((status) => {
      if (settled) return;
      if (status === 'SUBSCRIBED') {
        settled = true;
        window.clearTimeout(timer);
        resolve('SUBSCRIBED');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        settled = true;
        window.clearTimeout(timer);
        resolve('ERROR');
      }
    });
  });
}

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session, profile } = useAuth();
  const { showToast } = useToast();
  const { t } = useLanguage();

  const [callState, setCallState] = useState<CallState>('idle');
  const [callSession, setCallSession] = useState<ActiveCallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [isCameraToggling, setIsCameraToggling] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [remoteAudioMuted, setRemoteAudioMuted] = useState(false);
  const [remoteVideoEnabled, setRemoteVideoEnabled] = useState(true);
  const [durationSec, setDurationSec] = useState(0);
  const [errorCode, setErrorCode] = useState<CallErrorCode | null>(null);
  const [turnConfigured, setTurnConfigured] = useState(false);

  // Refs for synchronous access inside WebRTC and Realtime callbacks
  const callStateRef = useRef<CallState>('idle');
  const callSessionRef = useRef<ActiveCallSession | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const sessionChannelRef = useRef<RealtimeChannel | null>(null);
  const inboxChannelRef = useRef<RealtimeChannel | null>(null);
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingRemoteOfferRef = useRef<{ sdp: string; iceRestart?: boolean } | null>(null);
  const sentIceKeysRef = useRef<Set<string>>(new Set());
  const receivedIceKeysRef = useRef<Set<string>>(new Set());
  const isMutedRef = useRef(false);
  const isCameraEnabledRef = useRef(true);
  const isCameraTogglingRef = useRef(false);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const iceRestartAttemptedRef = useRef(false);
  const stopToneRef = useRef<(() => void) | null>(null);

  const ringTimerRef = useRef<number | null>(null);
  const offlineTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const terminalTimerRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const connectedAtMsRef = useRef<number | null>(null);

  const currentUserId = session?.user?.id ?? null;

  const setSafeCallState = useCallback((next: CallState) => {
    const prev = callStateRef.current;
    if (!isValidCallStateTransition(prev, next)) return;
    callStateRef.current = next;
    setCallState(next);
  }, []);

  const clearAllTimers = useCallback(() => {
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (offlineTimerRef.current !== null) {
      window.clearTimeout(offlineTimerRef.current);
      offlineTimerRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (terminalTimerRef.current !== null) {
      window.clearTimeout(terminalTimerRef.current);
      terminalTimerRef.current = null;
    }
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
  }, []);

  const stopTone = useCallback(() => {
    if (stopToneRef.current) {
      stopToneRef.current();
      stopToneRef.current = null;
    }
  }, []);

  const teardownMediaAndTransport = useCallback(() => {
    stopTone();

    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (offlineTimerRef.current !== null) {
      window.clearTimeout(offlineTimerRef.current);
      offlineTimerRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }

    const pc = pcRef.current;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.oniceconnectionstatechange = null;
      pc.onconnectionstatechange = null;
      pc.onnegotiationneeded = null;
      try {
        pc.close();
      } catch {
        // Ignore close errors
      }
      pcRef.current = null;
    }

    stopMediaStream(localStreamRef.current);
    localStreamRef.current = null;
    setLocalStream(null);

    stopMediaStream(remoteStreamRef.current);
    remoteStreamRef.current = null;
    setRemoteStream(null);

    const ch = sessionChannelRef.current;
    sessionChannelRef.current = null;
    if (ch && supabase) {
      void supabase.removeChannel(ch);
    }

    pendingRemoteIceRef.current = [];
    pendingRemoteOfferRef.current = null;
    sentIceKeysRef.current.clear();
    receivedIceKeysRef.current.clear();
    iceRestartAttemptedRef.current = false;
  }, [stopTone]);

  const resetToIdle = useCallback(() => {
    clearAllTimers();
    teardownMediaAndTransport();
    callSessionRef.current = null;
    setCallSession(null);
    callStateRef.current = 'idle';
    setCallState('idle');
    setIsMuted(false);
    isMutedRef.current = false;
    setIsCameraEnabled(true);
    isCameraEnabledRef.current = true;
    setIsCameraToggling(false);
    isCameraTogglingRef.current = false;
    setFacingMode('user');
    facingModeRef.current = 'user';
    setCanSwitchCamera(false);
    setRemoteAudioMuted(false);
    setRemoteVideoEnabled(true);
    connectedAtMsRef.current = null;
    setDurationSec(0);
    setErrorCode(null);
  }, [clearAllTimers, teardownMediaAndTransport]);

  const finishCall = useCallback(
    (terminalState: 'rejected' | 'missed' | 'ended' | 'failed', err: CallErrorCode | null = null) => {
      if (connectedAtMsRef.current !== null) {
        setDurationSec(computeCallDurationSeconds(connectedAtMsRef.current));
      }
      teardownMediaAndTransport();
      setErrorCode(err);
      if (isValidCallStateTransition(callStateRef.current, terminalState)) {
        callStateRef.current = terminalState;
        setCallState(terminalState);
      } else {
        callStateRef.current = terminalState;
        setCallState(terminalState);
      }

      if (terminalTimerRef.current !== null) {
        window.clearTimeout(terminalTimerRef.current);
      }
      terminalTimerRef.current = window.setTimeout(() => {
        resetToIdle();
      }, CALL_TERMINAL_DISPLAY_MS);
    },
    [resetToIdle, teardownMediaAndTransport],
  );

  const sendSessionSignal = useCallback(
    async (event: string, payload: Record<string, unknown>) => {
      const ch = sessionChannelRef.current;
      if (!ch) return;
      try {
        await ch.send({
          type: 'broadcast',
          event,
          payload,
        });
      } catch {
        // Ignore broadcast errors during teardown
      }
    },
    [],
  );

  const sendInboxBroadcastOnce = useCallback(
    async (targetUserId: string, event: string, payload: Record<string, unknown>): Promise<boolean> => {
      if (!supabase || !session?.access_token) return false;
      await supabase.realtime.setAuth(session.access_token);
      const topic = buildCallInboxTopic(targetUserId);
      const ch = supabase.channel(topic, {
        config: {
          private: true,
          broadcast: { self: false, ack: true },
        },
      });

      const subResult = await subscribeChannelWithTimeout(ch, 7_000);
      if (subResult !== 'SUBSCRIBED') {
        void supabase.removeChannel(ch);
        return false;
      }

      try {
        const sendResult = await ch.send({
          type: 'broadcast',
          event,
          payload,
        });
        return sendResult === 'ok';
      } catch {
        return false;
      } finally {
        void supabase.removeChannel(ch);
      }
    },
    [session?.access_token],
  );

  const flushPendingRemoteIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription || pendingRemoteIceRef.current.length === 0) return;
    const queued = [...pendingRemoteIceRef.current];
    pendingRemoteIceRef.current = [];
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale candidates
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (active: ActiveCallSession, iceServers: RTCIceServer[], localMedia: MediaStream): RTCPeerConnection => {
      const pc = new RTCPeerConnection({
        iceServers,
        iceTransportPolicy: 'all', // Prefer direct P2P; use TURN relay only when direct paths fail
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });

      const remoteMedia = new MediaStream();
      remoteStreamRef.current = remoteMedia;
      setRemoteStream(remoteMedia);

      for (const track of localMedia.getTracks()) {
        pc.addTrack(track, localMedia);
      }

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          for (const track of event.streams[0].getTracks()) {
            if (!remoteMedia.getTracks().some((t) => t.id === track.id)) {
              remoteMedia.addTrack(track);
            }
          }
        } else if (event.track) {
          if (!remoteMedia.getTracks().some((t) => t.id === event.track.id)) {
            remoteMedia.addTrack(event.track);
          }
        }
        if (event.track.kind === 'video') {
          setRemoteVideoEnabled(event.track.enabled);
          if (callSessionRef.current?.callType === 'audio') {
            const upgraded: ActiveCallSession = { ...callSessionRef.current, callType: 'video' };
            callSessionRef.current = upgraded;
            setCallSession(upgraded);
          }
        }
        // Trigger React ref update so video/audio elements rebind if needed
        setRemoteStream(new MediaStream(remoteMedia.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !currentUserId) return;
        const init = event.candidate.toJSON();
        const key = deduplicateIceCandidateKey(init);
        if (!key || sentIceKeysRef.current.has(key)) return;
        sentIceKeysRef.current.add(key);

        void sendSessionSignal('call:ice', {
          callId: active.callId,
          conversationId: active.conversationId,
          senderId: currentUserId,
          receiverId: active.peer.userId,
          candidate: init,
          timestamp: Date.now(),
        });
      };

      const triggerIceRestart = async () => {
        if (
          !pcRef.current ||
          pcRef.current !== pc ||
          !currentUserId ||
          active.direction !== 'outgoing' ||
          iceRestartAttemptedRef.current
        ) {
          return;
        }
        iceRestartAttemptedRef.current = true;
        try {
          if (typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
          const offer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(offer);
          if (offer.sdp) {
            await sendSessionSignal('call:offer', {
              callId: active.callId,
              conversationId: active.conversationId,
              senderId: currentUserId,
              receiverId: active.peer.userId,
              sdp: offer.sdp,
              iceRestart: true,
              timestamp: Date.now(),
            });
          }
        } catch {
          // Will be caught by reconnect timeout if recovery does not complete
        }
      };

      const handleConnected = () => {
        stopTone();
        iceRestartAttemptedRef.current = false;
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        if (ringTimerRef.current !== null) {
          window.clearTimeout(ringTimerRef.current);
          ringTimerRef.current = null;
        }
        if (offlineTimerRef.current !== null) {
          window.clearTimeout(offlineTimerRef.current);
          offlineTimerRef.current = null;
        }
        setSafeCallState('connected');
        if (connectedAtMsRef.current === null) {
          connectedAtMsRef.current = Date.now();
        }
        setDurationSec(computeCallDurationSeconds(connectedAtMsRef.current));
        if (durationTimerRef.current === null) {
          durationTimerRef.current = window.setInterval(() => {
            if (connectedAtMsRef.current !== null) {
              setDurationSec(computeCallDurationSeconds(connectedAtMsRef.current));
            }
          }, 250);
        }
        if (currentUserId) {
          void sendSessionSignal('call:media-state', {
            callId: active.callId,
            conversationId: active.conversationId,
            senderId: currentUserId,
            receiverId: active.peer.userId,
            audioMuted: isMutedRef.current,
            videoEnabled: isCameraEnabledRef.current,
            timestamp: Date.now(),
          });
        }
      };

      const handleReconnecting = (immediateRestart: boolean) => {
        if (!isActiveCallState(callStateRef.current)) return;
        setSafeCallState('reconnecting');
        if (immediateRestart) {
          void triggerIceRestart();
        } else {
          window.setTimeout(() => {
            if (callStateRef.current === 'reconnecting' && pcRef.current === pc) {
              void triggerIceRestart();
            }
          }, 1_500);
        }
        if (reconnectTimerRef.current === null) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (callStateRef.current === 'reconnecting' || callStateRef.current === 'connecting') {
              if (currentUserId) {
                void sendSessionSignal('call:hangup', {
                  callId: active.callId,
                  conversationId: active.conversationId,
                  senderId: currentUserId,
                  receiverId: active.peer.userId,
                  reason: 'failed',
                  timestamp: Date.now(),
                });
              }
              finishCall('failed', 'ice_failed');
            }
          }, CALL_RECONNECT_TIMEOUT_MS);
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          handleConnected();
        } else if (state === 'disconnected') {
          handleReconnecting(false);
        } else if (state === 'failed') {
          if (!iceRestartAttemptedRef.current && active.direction === 'outgoing') {
            handleReconnecting(true);
          } else {
            finishCall('failed', 'ice_failed');
          }
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          handleConnected();
        } else if (state === 'disconnected') {
          handleReconnecting(false);
        } else if (state === 'failed') {
          if (!iceRestartAttemptedRef.current && active.direction === 'outgoing') {
            handleReconnecting(true);
          } else {
            finishCall('failed', 'network_failed');
          }
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [currentUserId, finishCall, sendSessionSignal, setSafeCallState, stopTone],
  );

  const handleIncomingOffer = useCallback(
    async (sdp: string, iceRestart?: boolean) => {
      const pc = pcRef.current;
      const active = callSessionRef.current;
      if (!pc || !active || !currentUserId) {
        pendingRemoteOfferRef.current = { sdp, iceRestart };
        return;
      }

      try {
        await pc.setRemoteDescription({ type: 'offer', sdp });
        await flushPendingRemoteIce(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (answer.sdp) {
          await sendSessionSignal('call:answer', {
            callId: active.callId,
            conversationId: active.conversationId,
            senderId: currentUserId,
            receiverId: active.peer.userId,
            sdp: answer.sdp,
            timestamp: Date.now(),
          });
        }
        if (iceRestart) {
          setSafeCallState('reconnecting');
        }
      } catch {
        finishCall('failed', 'network_failed');
      }
    },
    [currentUserId, finishCall, flushPendingRemoteIce, sendSessionSignal, setSafeCallState],
  );

  const openEphemeralSessionChannel = useCallback(
    async (active: ActiveCallSession): Promise<boolean> => {
      if (!supabase || !currentUserId || !session?.access_token) return false;
      await supabase.realtime.setAuth(session.access_token);

      if (sessionChannelRef.current) {
        void supabase.removeChannel(sessionChannelRef.current);
        sessionChannelRef.current = null;
      }

      const topic = buildCallSessionTopic(active.conversationId, active.callId);
      const ch = supabase.channel(topic, {
        config: {
          private: true,
          broadcast: { self: false, ack: true },
        },
      });

      const handleEvent = (eventName: string, rawPayload: unknown) => {
        const currentActive = callSessionRef.current;
        if (!currentActive || !currentUserId) return;
        const validated = validateSignalPayload(eventName, rawPayload, currentUserId);
        if (!validated) return;
        if (
          validated.callId !== currentActive.callId ||
          validated.conversationId !== currentActive.conversationId
        ) {
          return;
        }

        switch (validated.event) {
          case 'call:ringing': {
            if (currentActive.direction !== 'outgoing') return;
            if (validated.receiverId !== currentActive.peer.userId) return;
            if (offlineTimerRef.current !== null) {
              window.clearTimeout(offlineTimerRef.current);
              offlineTimerRef.current = null;
            }
            if (callStateRef.current === 'initiating') {
              setSafeCallState('ringing');
              stopTone();
              stopToneRef.current = startCallTone('ringback');
            }
            break;
          }

          case 'call:accept': {
            if (currentActive.direction !== 'outgoing') return;
            if (validated.receiverId !== currentActive.peer.userId) return;
            stopTone();
            if (offlineTimerRef.current !== null) {
              window.clearTimeout(offlineTimerRef.current);
              offlineTimerRef.current = null;
            }
            if (ringTimerRef.current !== null) {
              window.clearTimeout(ringTimerRef.current);
              ringTimerRef.current = null;
            }
            setSafeCallState('connecting');

            const pc = pcRef.current;
            if (pc) {
              void (async () => {
                try {
                  const offer = await pc.createOffer();
                  await pc.setLocalDescription(offer);
                  if (offer.sdp) {
                    await sendSessionSignal('call:offer', {
                      callId: currentActive.callId,
                      conversationId: currentActive.conversationId,
                      senderId: currentUserId,
                      receiverId: currentActive.peer.userId,
                      sdp: offer.sdp,
                      timestamp: Date.now(),
                    });
                  }
                } catch {
                  finishCall('failed', 'network_failed');
                }
              })();
            }
            break;
          }

          case 'call:reject': {
            if (currentActive.direction !== 'outgoing') return;
            if (validated.receiverId !== currentActive.peer.userId) return;
            finishCall('rejected', validated.reason === 'busy' ? 'user_busy' : 'call_rejected');
            break;
          }

          case 'call:cancel': {
            if (currentActive.direction !== 'incoming') return;
            if (validated.callerId !== currentActive.peer.userId) return;
            finishCall('ended', 'call_cancelled');
            break;
          }

          case 'call:offer': {
            if (validated.senderId !== currentActive.peer.userId) return;
            void handleIncomingOffer(validated.sdp, validated.iceRestart);
            break;
          }

          case 'call:answer': {
            if (validated.senderId !== currentActive.peer.userId) return;
            const pc = pcRef.current;
            if (!pc) return;
            void (async () => {
              try {
                await pc.setRemoteDescription({ type: 'answer', sdp: validated.sdp });
                await flushPendingRemoteIce(pc);
              } catch {
                finishCall('failed', 'network_failed');
              }
            })();
            break;
          }

          case 'call:ice': {
            if (validated.senderId !== currentActive.peer.userId) return;
            const key = deduplicateIceCandidateKey(validated.candidate);
            if (!key || receivedIceKeysRef.current.has(key)) return;
            receivedIceKeysRef.current.add(key);

            const pc = pcRef.current;
            if (pc && pc.remoteDescription) {
              void pc.addIceCandidate(new RTCIceCandidate(validated.candidate)).catch(() => {});
            } else {
              pendingRemoteIceRef.current.push(validated.candidate);
            }
            break;
          }

          case 'call:hangup': {
            if (validated.senderId !== currentActive.peer.userId) return;
            if (validated.reason === 'timeout') {
              finishCall('missed', 'call_timeout');
            } else if (validated.reason === 'failed') {
              finishCall('failed', 'network_failed');
            } else {
              finishCall('ended', null);
            }
            break;
          }

          case 'call:media-state': {
            if (validated.senderId !== currentActive.peer.userId) return;
            setRemoteAudioMuted(validated.audioMuted);
            setRemoteVideoEnabled(validated.videoEnabled);
            if (validated.videoEnabled && currentActive.callType === 'audio') {
              const upgraded: ActiveCallSession = { ...currentActive, callType: 'video' };
              callSessionRef.current = upgraded;
              setCallSession(upgraded);
            }
            break;
          }
        }
      };

      const events = [
        'call:ringing',
        'call:accept',
        'call:reject',
        'call:cancel',
        'call:offer',
        'call:answer',
        'call:ice',
        'call:hangup',
        'call:media-state',
      ] as const;

      for (const evt of events) {
        ch.on('broadcast', { event: evt }, ({ payload }) => handleEvent(evt, payload));
      }

      const subResult = await subscribeChannelWithTimeout(ch, 8_000);
      if (subResult !== 'SUBSCRIBED') {
        void supabase.removeChannel(ch);
        return false;
      }

      sessionChannelRef.current = ch;
      return true;
    },
    [
      currentUserId,
      finishCall,
      flushPendingRemoteIce,
      handleIncomingOffer,
      sendSessionSignal,
      session?.access_token,
      setSafeCallState,
      stopTone,
    ],
  );

  const handleIncomingInvite = useCallback(
    async (invite: CallInvitePayload) => {
      if (!currentUserId || !supabase) return;

      // Guard against duplicate or conflicting calls
      if (callStateRef.current !== 'idle' && callSessionRef.current) {
        const existing = callSessionRef.current;
        // Duplicate delivery of the exact same callId: ignore idempotently
        if (existing.callId === invite.callId) return;

        // Glare: both users initiated a call to each other simultaneously
        if (
          existing.direction === 'outgoing' &&
          existing.peer.userId === invite.callerId &&
          (callStateRef.current === 'initiating' || callStateRef.current === 'ringing')
        ) {
          const decision = resolveCallGlare(currentUserId, invite.callerId);
          if (decision === 'keep_local') {
            return;
          }
          // Yield our outgoing call and accept the remote invite cleanly
          teardownMediaAndTransport();
          callSessionRef.current = null;
          setCallSession(null);
          callStateRef.current = 'idle';
          setCallState('idle');
        } else {
          // Already busy in another call — notify caller on their inbox
          void sendInboxBroadcastOnce(invite.callerId, 'call:reject', {
            callId: invite.callId,
            conversationId: invite.conversationId,
            callerId: invite.callerId,
            receiverId: currentUserId,
            reason: 'busy',
            timestamp: Date.now(),
          });
          return;
        }
      }

      // Defense-in-depth: verify direct conversation membership & block status against Supabase
      const authorized = await verifyDirectCallAuthorized(
        invite.conversationId,
        currentUserId,
        invite.callerId,
      );
      if (!authorized) return;

      const incomingSession: ActiveCallSession = {
        callId: invite.callId,
        conversationId: invite.conversationId,
        callType: invite.callType,
        direction: 'incoming',
        peer: {
          userId: invite.callerId,
          username: invite.callerUsername || 'user',
          displayName: invite.callerName || invite.callerUsername || 'SEMEN User',
          avatarUrl: invite.callerAvatarUrl,
        },
      };

      callSessionRef.current = incomingSession;
      setCallSession(incomingSession);
      setErrorCode(null);
      connectedAtMsRef.current = null;
      setDurationSec(0);
      setRemoteAudioMuted(false);
      setRemoteVideoEnabled(invite.callType === 'video');
      setSafeCallState('ringing');

      const opened = await openEphemeralSessionChannel(incomingSession);
      if (!opened) {
        finishCall('failed', 'unauthorized_channel');
        return;
      }

      // Acknowledge ringing so caller knows receiver is online
      await sendSessionSignal('call:ringing', {
        callId: incomingSession.callId,
        conversationId: incomingSession.conversationId,
        callerId: incomingSession.peer.userId,
        receiverId: currentUserId,
        timestamp: Date.now(),
      });

      stopTone();
      stopToneRef.current = startCallTone('ringtone');

      // Show a native OS/device notification for incoming calls (essential when app is in background tab)
      void showDeviceNotification({
        title:
          incomingSession.callType === 'video'
            ? t.chats.callIncomingVideo
            : t.chats.callIncomingVoice,
        body: `${incomingSession.peer.displayName}${incomingSession.peer.username ? ` (@${incomingSession.peer.username})` : ''}`,
        tag: `semen-call-${incomingSession.callId}`,
        url: `/app/chats?c=${incomingSession.conversationId}`,
        requireInteraction: true,
        renotify: true,
        vibrate: [250, 120, 250, 120, 250],
      });

      ringTimerRef.current = window.setTimeout(() => {
        if (callStateRef.current === 'ringing' && callSessionRef.current?.callId === incomingSession.callId) {
          finishCall('missed', 'call_timeout');
        }
      }, CALL_RING_TIMEOUT_MS);
    },
    [
      currentUserId,
      finishCall,
      openEphemeralSessionChannel,
      sendInboxBroadcastOnce,
      sendSessionSignal,
      setSafeCallState,
      stopTone,
      t.chats.callIncomingVideo,
      t.chats.callIncomingVoice,
      teardownMediaAndTransport,
    ],
  );

  // Subscribe to the authenticated user's private incoming call inbox
  useEffect(() => {
    if (!supabase || !currentUserId || !session?.access_token) {
      if (inboxChannelRef.current && supabase) {
        void supabase.removeChannel(inboxChannelRef.current);
        inboxChannelRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const client = supabase;

    void (async () => {
      await client.realtime.setAuth(session.access_token);
      if (cancelled) return;

      const topic = buildCallInboxTopic(currentUserId);
      const ch = client.channel(topic, {
        config: {
          private: true,
          broadcast: { self: false, ack: true },
        },
      });

      ch.on('broadcast', { event: 'call:invite' }, ({ payload }) => {
        const validated = validateSignalPayload('call:invite', payload, currentUserId);
        if (validated && validated.event === 'call:invite') {
          void handleIncomingInvite(validated);
        }
      });

      ch.on('broadcast', { event: 'call:cancel' }, ({ payload }) => {
        const validated = validateSignalPayload('call:cancel', payload, currentUserId);
        if (
          validated &&
          validated.event === 'call:cancel' &&
          callSessionRef.current?.callId === validated.callId
        ) {
          finishCall('ended', 'call_cancelled');
        }
      });

      ch.on('broadcast', { event: 'call:reject' }, ({ payload }) => {
        const validated = validateSignalPayload('call:reject', payload, currentUserId);
        if (
          validated &&
          validated.event === 'call:reject' &&
          callSessionRef.current?.callId === validated.callId
        ) {
          finishCall('rejected', validated.reason === 'busy' ? 'user_busy' : 'call_rejected');
        }
      });

      ch.subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (isActiveCallState(callStateRef.current)) {
            finishCall('failed', 'realtime_disconnected');
          }
        }
      });

      inboxChannelRef.current = ch;
    })();

    return () => {
      cancelled = true;
      const ch = inboxChannelRef.current;
      inboxChannelRef.current = null;
      if (ch) {
        void client.removeChannel(ch);
      }
    };
  }, [currentUserId, finishCall, handleIncomingInvite, session?.access_token]);

  // Handle network offline / online events and tab closure during an active call
  useEffect(() => {
    const onOffline = () => {
      if (isActiveCallState(callStateRef.current)) {
        setSafeCallState('reconnecting');
        if (reconnectTimerRef.current === null) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!navigator.onLine && isActiveCallState(callStateRef.current)) {
              finishCall('failed', 'network_failed');
            }
          }, CALL_RECONNECT_TIMEOUT_MS);
        }
      }
    };

    const onBeforeUnload = () => {
      const active = callSessionRef.current;
      if (active && currentUserId && isActiveCallState(callStateRef.current)) {
        void sendSessionSignal('call:hangup', {
          callId: active.callId,
          conversationId: active.conversationId,
          senderId: currentUserId,
          receiverId: active.peer.userId,
          reason: 'unload',
          timestamp: Date.now(),
        });
        stopMediaStream(localStreamRef.current);
        stopMediaStream(remoteStreamRef.current);
      }
    };

    const onVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        connectedAtMsRef.current !== null &&
        isActiveCallState(callStateRef.current)
      ) {
        setDurationSec(computeCallDurationSeconds(connectedAtMsRef.current));
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('pagehide', onBeforeUnload);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pagehide', onBeforeUnload);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [currentUserId, finishCall, sendSessionSignal, setSafeCallState]);

  // Cleanup everything on logout / provider unmount
  useEffect(() => {
    if (!currentUserId && callStateRef.current !== 'idle') {
      resetToIdle();
    }
  }, [currentUserId, resetToIdle]);

  useEffect(() => {
    return () => {
      resetToIdle();
    };
  }, [resetToIdle]);

  const startCall = useCallback(
    async ({ conversationId, peer, callType, isBlocked }: StartCallParams) => {
      if (isBlocked) {
        showToast(t.chats.callBlockedError, 'error');
        return;
      }

      if (callStateRef.current !== 'idle') {
        showToast(t.chats.callAlreadyActive, 'error');
        return;
      }

      if (!supabase || !currentUserId || !session?.access_token) {
        showToast(t.chats.callNetworkFailed, 'error');
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        showToast(t.chats.callNetworkFailed, 'error');
        return;
      }

      if (!isWebRTCSupported()) {
        showToast(t.chats.callUnsupportedBrowser, 'error');
        return;
      }

      let media: MediaStream;
      try {
        media = await requestCallMediaStream(callType, 'user');
      } catch (err) {
        const code = classifyMediaError(err, callType);
        const msg =
          code === 'permission_denied'
            ? t.chats.callPermissionDenied
            : code === 'no_camera'
            ? t.chats.callNoCamera
            : code === 'no_microphone'
            ? t.chats.callNoMicrophone
            : code === 'device_in_use'
            ? t.chats.callDeviceInUse
            : t.chats.callPermissionDenied;
        showToast(msg, 'error');
        return;
      }

      const callId = generateCallId();
      const outgoingSession: ActiveCallSession = {
        callId,
        conversationId,
        callType,
        direction: 'outgoing',
        peer,
      };

      localStreamRef.current = media;
      setLocalStream(media);
      setIsMuted(false);
      isMutedRef.current = false;
      setIsCameraEnabled(callType === 'video');
      isCameraEnabledRef.current = callType === 'video';
      setFacingMode('user');
      facingModeRef.current = 'user';
      setRemoteAudioMuted(false);
      setRemoteVideoEnabled(callType === 'video');
      connectedAtMsRef.current = null;
      setDurationSec(0);
      setErrorCode(null);

      if (callType === 'video') {
        void hasMultipleVideoInputs().then(setCanSwitchCamera);
      } else {
        setCanSwitchCamera(false);
      }

      callSessionRef.current = outgoingSession;
      setCallSession(outgoingSession);
      setSafeCallState('initiating');

      const [iceConfig, channelReady] = await Promise.all([
        fetchIceConfig(session.access_token),
        openEphemeralSessionChannel(outgoingSession),
      ]);

      setTurnConfigured(iceConfig.turnConfigured);

      if (!channelReady) {
        finishCall('failed', 'unauthorized_channel');
        return;
      }

      // Check if user cancelled while setting up
      if (callSessionRef.current?.callId !== callId) {
        stopMediaStream(media);
        return;
      }

      createPeerConnection(outgoingSession, iceConfig.iceServers, media);

      const inviteSent = await sendInboxBroadcastOnce(peer.userId, 'call:invite', {
        callId,
        conversationId,
        callerId: currentUserId,
        receiverId: peer.userId,
        callType,
        callerName: profile?.display_name || profile?.username || 'SEMEN User',
        callerUsername: profile?.username || '',
        callerAvatarUrl: profile?.avatar_url ?? null,
        timestamp: Date.now(),
      });

      if (!inviteSent) {
        finishCall('failed', 'unauthorized_channel');
        return;
      }

      // Detect offline/unreachable peer if no call:ringing acknowledgement arrives
      offlineTimerRef.current = window.setTimeout(() => {
        if (callStateRef.current === 'initiating' && callSessionRef.current?.callId === callId) {
          void sendInboxBroadcastOnce(peer.userId, 'call:cancel', {
            callId,
            conversationId,
            callerId: currentUserId,
            receiverId: peer.userId,
            timestamp: Date.now(),
          });
          finishCall('failed', 'user_offline');
        }
      }, CALL_OFFLINE_DETECT_MS);

      // Ring timeout -> missed
      ringTimerRef.current = window.setTimeout(() => {
        if (
          (callStateRef.current === 'initiating' || callStateRef.current === 'ringing') &&
          callSessionRef.current?.callId === callId
        ) {
          void sendSessionSignal('call:hangup', {
            callId,
            conversationId,
            senderId: currentUserId,
            receiverId: peer.userId,
            reason: 'timeout',
            timestamp: Date.now(),
          });
          void sendInboxBroadcastOnce(peer.userId, 'call:cancel', {
            callId,
            conversationId,
            callerId: currentUserId,
            receiverId: peer.userId,
            timestamp: Date.now(),
          });
          finishCall('missed', 'call_timeout');
        }
      }, CALL_RING_TIMEOUT_MS);
    },
    [
      createPeerConnection,
      currentUserId,
      finishCall,
      openEphemeralSessionChannel,
      profile?.avatar_url,
      profile?.display_name,
      profile?.username,
      sendInboxBroadcastOnce,
      sendSessionSignal,
      session?.access_token,
      setSafeCallState,
      showToast,
      t.chats.callAlreadyActive,
      t.chats.callBlockedError,
      t.chats.callDeviceInUse,
      t.chats.callNetworkFailed,
      t.chats.callNoCamera,
      t.chats.callNoMicrophone,
      t.chats.callPermissionDenied,
      t.chats.callUnsupportedBrowser,
    ],
  );

  const acceptCall = useCallback(async () => {
    const active = callSessionRef.current;
    if (!active || active.direction !== 'incoming' || callStateRef.current !== 'ringing') return;

    stopTone();
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }

    if (!currentUserId || !session?.access_token) return;

    if (!isWebRTCSupported()) {
      await sendSessionSignal('call:reject', {
        callId: active.callId,
        conversationId: active.conversationId,
        callerId: active.peer.userId,
        receiverId: currentUserId,
        reason: 'declined',
        timestamp: Date.now(),
      });
      finishCall('failed', 'unsupported_browser');
      return;
    }

    let media: MediaStream;
    try {
      media = await requestCallMediaStream(active.callType, 'user');
    } catch (err) {
      const code = classifyMediaError(err, active.callType);
      await sendSessionSignal('call:reject', {
        callId: active.callId,
        conversationId: active.conversationId,
        callerId: active.peer.userId,
        receiverId: currentUserId,
        reason: 'declined',
        timestamp: Date.now(),
      });
      finishCall('failed', code);
      return;
    }

    localStreamRef.current = media;
    setLocalStream(media);
    setIsMuted(false);
    isMutedRef.current = false;
    setIsCameraEnabled(active.callType === 'video');
    isCameraEnabledRef.current = active.callType === 'video';
    setFacingMode('user');
    facingModeRef.current = 'user';

    if (active.callType === 'video') {
      void hasMultipleVideoInputs().then(setCanSwitchCamera);
    } else {
      setCanSwitchCamera(false);
    }

    setSafeCallState('accepted');

    const iceConfig = await fetchIceConfig(session.access_token);
    setTurnConfigured(iceConfig.turnConfigured);

    if (callSessionRef.current?.callId !== active.callId) {
      stopMediaStream(media);
      return;
    }

    createPeerConnection(active, iceConfig.iceServers, media);
    setSafeCallState('connecting');

    await sendSessionSignal('call:accept', {
      callId: active.callId,
      conversationId: active.conversationId,
      callerId: active.peer.userId,
      receiverId: currentUserId,
      timestamp: Date.now(),
    });

    // If an SDP offer arrived while media/ICE config was initializing, process it now
    if (pendingRemoteOfferRef.current) {
      const buffered = pendingRemoteOfferRef.current;
      pendingRemoteOfferRef.current = null;
      await handleIncomingOffer(buffered.sdp, buffered.iceRestart);
    }
  }, [
    createPeerConnection,
    currentUserId,
    finishCall,
    handleIncomingOffer,
    sendSessionSignal,
    session?.access_token,
    setSafeCallState,
    stopTone,
  ]);

  const rejectCall = useCallback(async () => {
    const active = callSessionRef.current;
    if (!active) {
      resetToIdle();
      return;
    }
    if (!currentUserId) {
      resetToIdle();
      return;
    }

    await sendSessionSignal('call:reject', {
      callId: active.callId,
      conversationId: active.conversationId,
      callerId: active.peer.userId,
      receiverId: currentUserId,
      reason: 'declined',
      timestamp: Date.now(),
    });

    finishCall('rejected', 'call_rejected');
  }, [currentUserId, finishCall, resetToIdle, sendSessionSignal]);

  const endCall = useCallback(async () => {
    const active = callSessionRef.current;
    if (!active) {
      resetToIdle();
      return;
    }
    if (!currentUserId) {
      resetToIdle();
      return;
    }

    const wasRingingOutgoing =
      active.direction === 'outgoing' &&
      (callStateRef.current === 'initiating' || callStateRef.current === 'ringing');

    if (wasRingingOutgoing) {
      await Promise.all([
        sendSessionSignal('call:cancel', {
          callId: active.callId,
          conversationId: active.conversationId,
          callerId: currentUserId,
          receiverId: active.peer.userId,
          timestamp: Date.now(),
        }),
        sendInboxBroadcastOnce(active.peer.userId, 'call:cancel', {
          callId: active.callId,
          conversationId: active.conversationId,
          callerId: currentUserId,
          receiverId: active.peer.userId,
          timestamp: Date.now(),
        }),
      ]);
    } else {
      await sendSessionSignal('call:hangup', {
        callId: active.callId,
        conversationId: active.conversationId,
        senderId: currentUserId,
        receiverId: active.peer.userId,
        reason: 'ended',
        timestamp: Date.now(),
      });
    }

    finishCall('ended', null);
  }, [currentUserId, finishCall, resetToIdle, sendInboxBroadcastOnce, sendSessionSignal]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    const active = callSessionRef.current;
    if (!stream) return;
    const nextMuted = !isMutedRef.current;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);

    if (active && currentUserId) {
      void sendSessionSignal('call:media-state', {
        callId: active.callId,
        conversationId: active.conversationId,
        senderId: currentUserId,
        receiverId: active.peer.userId,
        audioMuted: nextMuted,
        videoEnabled: isCameraEnabledRef.current,
        timestamp: Date.now(),
      });
    }
  }, [currentUserId, sendSessionSignal]);

  const toggleCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    const active = callSessionRef.current;
    if (!stream || !active || isCameraTogglingRef.current) return;

    const existingVideoTracks = stream.getVideoTracks().filter((tr) => tr.readyState === 'live');
    if (existingVideoTracks.length > 0) {
      const nextEnabled = !isCameraEnabledRef.current;
      for (const track of existingVideoTracks) {
        track.enabled = nextEnabled;
      }
      isCameraEnabledRef.current = nextEnabled;
      setIsCameraEnabled(nextEnabled);

      if (currentUserId) {
        void sendSessionSignal('call:media-state', {
          callId: active.callId,
          conversationId: active.conversationId,
          senderId: currentUserId,
          receiverId: active.peer.userId,
          audioMuted: isMutedRef.current,
          videoEnabled: nextEnabled,
          timestamp: Date.now(),
        });
      }
      return;
    }

    // Voice call upgrade: acquire camera track and renegotiate WebRTC session
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      showToast(t.chats.callUnsupportedBrowser, 'error');
      return;
    }

    isCameraTogglingRef.current = true;
    setIsCameraToggling(true);
    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingModeRef.current },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
        audio: false,
      });

      const newVideoTrack = videoStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        stopMediaStream(videoStream);
        showToast(t.chats.callNoCamera, 'error');
        return;
      }

      if (
        callSessionRef.current?.callId !== active.callId ||
        !isActiveCallState(callStateRef.current) ||
        localStreamRef.current !== stream
      ) {
        stopMediaStream(videoStream);
        return;
      }

      stream.addTrack(newVideoTrack);
      setLocalStream(new MediaStream(stream.getTracks()));

      const pc = pcRef.current;
      if (pc) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        } else {
          pc.addTrack(newVideoTrack, stream);
        }
      }

      const upgradedSession: ActiveCallSession =
        active.callType === 'video' ? active : { ...active, callType: 'video' };
      callSessionRef.current = upgradedSession;
      setCallSession(upgradedSession);

      isCameraEnabledRef.current = true;
      setIsCameraEnabled(true);
      void hasMultipleVideoInputs().then(setCanSwitchCamera);

      if (
        pc &&
        currentUserId &&
        pc.signalingState === 'stable' &&
        (callStateRef.current === 'connecting' ||
          callStateRef.current === 'connected' ||
          callStateRef.current === 'reconnecting')
      ) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (offer.sdp) {
          await sendSessionSignal('call:offer', {
            callId: upgradedSession.callId,
            conversationId: upgradedSession.conversationId,
            senderId: currentUserId,
            receiverId: upgradedSession.peer.userId,
            sdp: offer.sdp,
            timestamp: Date.now(),
          });
        }
      }

      if (currentUserId) {
        void sendSessionSignal('call:media-state', {
          callId: upgradedSession.callId,
          conversationId: upgradedSession.conversationId,
          senderId: currentUserId,
          receiverId: upgradedSession.peer.userId,
          audioMuted: isMutedRef.current,
          videoEnabled: true,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      const code = classifyMediaError(err, 'video');
      const msg =
        code === 'permission_denied'
          ? t.chats.callPermissionDenied
          : code === 'no_camera'
          ? t.chats.callNoCamera
          : code === 'device_in_use'
          ? t.chats.callDeviceInUse
          : t.chats.callNoCamera;
      showToast(msg, 'error');
    } finally {
      isCameraTogglingRef.current = false;
      setIsCameraToggling(false);
    }
  }, [
    currentUserId,
    sendSessionSignal,
    showToast,
    t.chats.callDeviceInUse,
    t.chats.callNoCamera,
    t.chats.callPermissionDenied,
    t.chats.callUnsupportedBrowser,
  ]);

  const switchCamera = useCallback(async () => {
    const active = callSessionRef.current;
    const pc = pcRef.current;
    const currentStream = localStreamRef.current;
    if (!active || active.callType !== 'video' || !currentStream || !pc) return;

    const nextFacing: 'user' | 'environment' = facingModeRef.current === 'user' ? 'environment' : 'user';
    try {
      const freshVideoStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
        },
        audio: false,
      });
      const newVideoTrack = freshVideoStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      newVideoTrack.enabled = isCameraEnabledRef.current;
      const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(newVideoTrack);
      }

      for (const oldTrack of currentStream.getVideoTracks()) {
        currentStream.removeTrack(oldTrack);
        oldTrack.stop();
      }
      currentStream.addTrack(newVideoTrack);

      facingModeRef.current = nextFacing;
      setFacingMode(nextFacing);
      setLocalStream(new MediaStream(currentStream.getTracks()));
    } catch {
      showToast(t.chats.callNoCamera, 'error');
    }
  }, [showToast, t.chats.callNoCamera]);

  const dismissCallOverlay = useCallback(() => {
    if (isActiveCallState(callStateRef.current)) {
      void endCall();
    } else {
      resetToIdle();
    }
  }, [endCall, resetToIdle]);

  const value = useMemo<CallContextValue>(
    () => ({
      callState,
      callSession,
      localStream,
      remoteStream,
      isMuted,
      isCameraEnabled,
      isCameraToggling,
      facingMode,
      canSwitchCamera,
      remoteAudioMuted,
      remoteVideoEnabled,
      durationSec,
      errorCode,
      turnConfigured,
      startCall,
      acceptCall,
      rejectCall,
      endCall,
      toggleMute,
      toggleCamera,
      switchCamera,
      dismissCallOverlay,
    }),
    [
      acceptCall,
      callSession,
      callState,
      canSwitchCamera,
      dismissCallOverlay,
      durationSec,
      endCall,
      errorCode,
      facingMode,
      isCameraEnabled,
      isCameraToggling,
      isMuted,
      localStream,
      rejectCall,
      remoteAudioMuted,
      remoteStream,
      remoteVideoEnabled,
      startCall,
      switchCamera,
      toggleCamera,
      toggleMute,
      turnConfigured,
    ],
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
};

export const useCall = (): CallContextValue => {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCall must be used inside CallProvider');
  }
  return ctx;
};
