import React, { useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useCall } from '../../contexts/CallContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatCallDuration, type CallErrorCode, type CallState } from '../../lib/webrtc';

export const CallOverlay: React.FC = () => {
  const {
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
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    dismissCallOverlay,
  } = useCall();
  const { t } = useLanguage();

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const hasRemoteVideoTrack = useMemo(() => {
    if (!remoteStream) return false;
    return remoteStream
      .getVideoTracks()
      .some((track) => track.readyState === 'live' && track.enabled);
  }, [remoteStream]);

  const hasLocalVideoTrack = useMemo(() => {
    if (!localStream) return false;
    return localStream.getVideoTracks().some((track) => track.readyState === 'live');
  }, [localStream]);

  // Attach remote audio stream reliably for both voice and video calls
  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    if (remoteStream) {
      if (audioEl.srcObject !== remoteStream) {
        audioEl.srcObject = remoteStream;
      }
      void audioEl.play().catch(() => {});
    } else {
      audioEl.srcObject = null;
    }
  }, [remoteStream]);

  // Attach remote video stream
  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (!videoEl) return;
    if (remoteStream && (callSession?.callType === 'video' || hasRemoteVideoTrack)) {
      if (videoEl.srcObject !== remoteStream) {
        videoEl.srcObject = remoteStream;
      }
      void videoEl.play().catch(() => {});
    } else {
      videoEl.srcObject = null;
    }
  }, [remoteStream, callSession?.callType, remoteVideoEnabled, hasRemoteVideoTrack]);

  // Attach local camera preview stream (always muted locally to prevent echo)
  useEffect(() => {
    const videoEl = localVideoRef.current;
    if (!videoEl) return;
    if (localStream && (callSession?.callType === 'video' || hasLocalVideoTrack) && isCameraEnabled) {
      if (videoEl.srcObject !== localStream) {
        videoEl.srcObject = localStream;
      }
      void videoEl.play().catch(() => {});
    } else {
      videoEl.srcObject = null;
    }
  }, [localStream, callSession?.callType, isCameraEnabled, hasLocalVideoTrack]);

  if (callState === 'idle' || !callSession) {
    return null;
  }

  const isVideoCall = callSession.callType === 'video';
  const isIncomingRinging = callSession.direction === 'incoming' && callState === 'ringing';
  const isTerminalState =
    callState === 'rejected' ||
    callState === 'missed' ||
    callState === 'ended' ||
    callState === 'failed';
  const isPulsingState =
    callState === 'initiating' ||
    callState === 'ringing' ||
    callState === 'accepted' ||
    callState === 'connecting' ||
    callState === 'reconnecting';

  const peerName = callSession.peer.displayName || callSession.peer.username || 'SEMEN User';
  const peerUsername = callSession.peer.username ? `@${callSession.peer.username}` : '';
  const peerInitial = peerName.slice(0, 1).toUpperCase();

  const formattedDuration = formatCallDuration(durationSec);
  const showElapsedDuration =
    callState === 'connected' ||
    ((callState === 'reconnecting' || isTerminalState) && durationSec > 0);

  const statusText = (() => {
    const map: Record<CallState, string> = {
      idle: '',
      initiating: t.chats.callInitiating,
      ringing: t.chats.callRinging,
      accepted: t.chats.callAccepted,
      connecting: t.chats.callConnectingMedia,
      connected: t.chats.callConnected,
      reconnecting: t.chats.callReconnecting,
      rejected: t.chats.callRejected,
      missed: t.chats.callMissed,
      ended: t.chats.callEnded,
      failed: t.chats.callFailed,
    };
    return map[callState];
  })();

  const errorMessage = (() => {
    if (!errorCode) return null;
    const map: Record<CallErrorCode, string | null> = {
      unsupported_browser: t.chats.callUnsupportedBrowser,
      permission_denied: t.chats.callPermissionDenied,
      no_microphone: t.chats.callNoMicrophone,
      no_camera: t.chats.callNoCamera,
      device_in_use: t.chats.callDeviceInUse,
      user_offline: t.chats.callUserOffline,
      user_busy: t.chats.callUserBusy,
      network_failed: t.chats.callNetworkFailed,
      ice_failed: t.chats.callIceFailed,
      realtime_disconnected: t.chats.callRealtimeDisconnected,
      call_timeout: t.chats.callTimeout,
      call_rejected: t.chats.callRejected,
      call_cancelled: t.chats.callCancelled,
      blocked_user: t.chats.callBlockedError,
      already_in_call: t.chats.callAlreadyActive,
      unauthorized_channel: t.chats.callUnauthorizedChannel,
      unknown: t.chats.callFailed,
    };
    return map[errorCode];
  })();

  const showRemoteVideoFeed =
    (isVideoCall || hasRemoteVideoTrack) &&
    !isIncomingRinging &&
    !isTerminalState &&
    remoteVideoEnabled &&
    hasRemoteVideoTrack;

  const showLocalCameraPip =
    (isVideoCall || hasLocalVideoTrack) &&
    !isIncomingRinging &&
    !isTerminalState;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isVideoCall ? t.chats.videoCall : t.chats.audioCall}
      data-no-swipe-back
      className="fixed inset-0 z-[110] bg-slate-950/96 backdrop-blur-2xl text-white flex flex-col justify-between overflow-hidden select-none"
    >
      {/* Hidden audio sink ensures remote audio plays consistently across voice & video calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Full-bleed Remote Video Layer (Video Calls) */}
      {showRemoteVideoFeed && (
        <div className="absolute inset-0 z-0 bg-slate-950">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-black/75 pointer-events-none" />
        </div>
      )}

      {/* Subtle ambient gradient backdrop when remote video is not active */}
      {!showRemoteVideoFeed && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_50%_28%,rgba(56,189,248,0.18),transparent_60%),linear-gradient(180deg,rgba(15,23,42,0.98)_0%,rgba(2,6,23,0.99)_100%)] pointer-events-none"
        />
      )}

      {/* Top Header Bar */}
      <header className="relative z-20 flex items-center justify-between gap-3 px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-white/85">
            {isVideoCall ? (
              <Video className="w-4 h-4 text-sky-400 shrink-0" />
            ) : (
              <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span className="truncate">
              {isIncomingRinging
                ? isVideoCall
                  ? t.chats.callIncomingVideo
                  : t.chats.callIncomingVoice
                : isVideoCall
                ? t.chats.videoCall
                : t.chats.audioCall}
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] text-white/60">
            <Lock className="w-3 h-3 text-emerald-400/90 shrink-0" />
            <span className="truncate">{t.chats.callEncryptedP2P}</span>
          </div>
        </div>

        {/* Compact peer info + real-time timer overlay when remote video is full-screen */}
        {showRemoteVideoFeed && (
          <div className="hidden sm:flex flex-col items-center text-center min-w-0 gap-1">
            <span className="font-display text-sm font-bold truncate max-w-[220px]">{peerName}</span>
            {showElapsedDuration ? (
              <div className="inline-flex items-center gap-2">
                {callState === 'reconnecting' && (
                  <span className="text-xs text-amber-300 font-medium">{statusText}</span>
                )}
                <div
                  role="timer"
                  aria-live="off"
                  aria-label={formattedDuration}
                  dir="ltr"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full backdrop-blur-md border text-xs font-mono-num tabular-nums font-semibold ${
                    callState === 'connected'
                      ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                      : 'bg-black/45 border-white/15 text-amber-200'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      callState === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <time dateTime={`PT${durationSec}S`}>{formattedDuration}</time>
                </div>
              </div>
            ) : (
              <span className="text-xs font-mono-num text-sky-300">{statusText}</span>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={dismissCallOverlay}
          aria-label={t.common.close}
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white/90 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Center Stage: Avatar & Call Status (or Minimal Overlay when Remote Video Active) */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 text-center">
        {!showRemoteVideoFeed && (
          <div className="flex flex-col items-center space-y-5 max-w-sm w-full">
            <div className="relative">
              {isPulsingState && (
                <>
                  <span className="absolute -inset-4 rounded-full bg-[var(--accent)]/20 animate-ping" />
                  <span className="absolute -inset-2 rounded-full border border-[var(--accent)]/40 animate-pulse" />
                </>
              )}
              <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[var(--accent)]/25 border-2 border-white/25 flex items-center justify-center text-4xl font-bold overflow-hidden shadow-2xl">
                {callSession.peer.avatarUrl ? (
                  <img
                    src={callSession.peer.avatarUrl}
                    alt={peerName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{peerInitial}</span>
                )}
              </div>
            </div>

            <div className="space-y-1.5 min-w-0 w-full">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight truncate">
                {peerName}
              </h2>
              {peerUsername && (
                <p dir="ltr" className="text-xs font-mono-num text-white/60 truncate">
                  {peerUsername}
                </p>
              )}
              {showElapsedDuration ? (
                <div className="pt-1.5 flex flex-col items-center justify-center gap-1.5">
                  {callState !== 'connected' && (
                    <p
                      className={`text-sm font-medium ${
                        callState === 'reconnecting' ? 'text-amber-300' : 'text-rose-300'
                      }`}
                    >
                      {statusText}
                    </p>
                  )}
                  <div
                    role="timer"
                    aria-live="off"
                    aria-label={formattedDuration}
                    dir="ltr"
                    className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full border font-mono-num tabular-nums text-sm font-semibold shadow-sm ${
                      callState === 'connected'
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : callState === 'reconnecting'
                        ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                        : 'bg-white/10 border-white/15 text-white/85'
                    }`}
                  >
                    {callState === 'connected' && (
                      <span
                        className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"
                        aria-hidden="true"
                      />
                    )}
                    <time dateTime={`PT${durationSec}S`}>{formattedDuration}</time>
                  </div>
                </div>
              ) : (
                <p
                  className={`text-sm font-mono-num pt-1 ${
                    callState === 'reconnecting'
                      ? 'text-amber-300 font-medium'
                      : isTerminalState
                      ? 'text-rose-300 font-medium'
                      : 'text-sky-300'
                  }`}
                >
                  {statusText}
                </p>
              )}
            </div>

            {/* Local & remote peer audio/video status indicators */}
            {!isIncomingRinging && !isTerminalState && (isMuted || (callState === 'connected' && (remoteAudioMuted || (isVideoCall && !remoteVideoEnabled)))) && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {isMuted && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/35 text-xs text-amber-200">
                    <MicOff className="w-3.5 h-3.5 text-amber-300" />
                    <span>{t.chats.callYouLabel}: {t.chats.callRemoteMuted}</span>
                  </span>
                )}
                {callState === 'connected' && remoteAudioMuted && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs text-white/80">
                    <MicOff className="w-3.5 h-3.5 text-amber-300" />
                    <span>{peerName}: {t.chats.callRemoteMuted}</span>
                  </span>
                )}
                {callState === 'connected' && isVideoCall && !remoteVideoEnabled && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs text-white/80">
                    <VideoOff className="w-3.5 h-3.5 text-white/70" />
                    <span>{t.chats.callCameraOff}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Compact mobile peer label + live duration timer while full-screen remote video is playing */}
        {showRemoteVideoFeed && (
          <div className="sm:hidden absolute top-2 start-4 end-4 flex flex-col items-start gap-1 pointer-events-none">
            <span className="font-display text-base font-bold drop-shadow">{peerName}</span>
            {showElapsedDuration ? (
              <div className="inline-flex items-center gap-2">
                <div
                  role="timer"
                  aria-live="off"
                  aria-label={formattedDuration}
                  dir="ltr"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/50 backdrop-blur-md border text-xs font-mono-num tabular-nums font-semibold ${
                    callState === 'connected'
                      ? 'border-emerald-400/40 text-emerald-200'
                      : 'border-amber-400/40 text-amber-200'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      callState === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <time dateTime={`PT${durationSec}S`}>{formattedDuration}</time>
                </div>
                {callState === 'reconnecting' && (
                  <span className="text-xs font-medium text-amber-200 drop-shadow">{statusText}</span>
                )}
              </div>
            ) : (
              <span className="text-xs font-mono-num text-sky-200 drop-shadow">{statusText}</span>
            )}
            {remoteAudioMuted && (
              <span className="mt-0.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-black/50 backdrop-blur-md text-[11px] text-amber-200">
                <MicOff className="w-3 h-3" />
                <span>{t.chats.callRemoteMuted}</span>
              </span>
            )}
          </div>
        )}

        {/* Contextual Error & TURN Advisory Banner */}
        {errorMessage && (
          <div className="mt-5 max-w-md w-full rounded-2xl bg-rose-500/15 border border-rose-400/35 backdrop-blur-xl px-4 py-3 text-start space-y-1.5">
            <div className="flex items-start gap-2 text-xs sm:text-sm text-rose-100 font-medium">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
            {errorCode === 'ice_failed' && !turnConfigured && (
              <p className="text-[11px] text-rose-200/80 leading-relaxed ps-6">
                {t.chats.callTurnNotice}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Floating PiP Local Camera Preview (shown whenever camera/video is active) */}
      {showLocalCameraPip && (
        <div className="fixed bottom-32 end-4 sm:bottom-36 sm:end-6 z-20 w-28 h-40 sm:w-36 sm:h-52 rounded-2xl overflow-hidden bg-slate-900/90 border border-white/20 shadow-2xl flex items-center justify-center">
          {isCameraEnabled && hasLocalVideoTrack ? (
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1.5 text-white/60 px-2 text-center">
              <VideoOff className="w-5 h-5" />
              <span className="text-[10px] font-medium">{t.chats.callCameraOff}</span>
            </div>
          )}
          <span className="absolute bottom-1.5 start-1.5 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[10px] font-medium text-white/85">
            {t.chats.callYouLabel}
          </span>
          {isMuted && (
            <span
              aria-label={t.chats.callRemoteMuted}
              className="absolute top-1.5 end-1.5 w-6 h-6 rounded-full bg-amber-500/90 text-white flex items-center justify-center shadow"
            >
              <MicOff className="w-3.5 h-3.5" />
            </span>
          )}
        </div>
      )}

      {/* Bottom Controls Bar */}
      <footer className="relative z-20 px-4 pt-4 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        {isIncomingRinging ? (
          <div className="flex items-center justify-center gap-10 sm:gap-14">
            <button
              type="button"
              onClick={() => void rejectCall()}
              className="flex flex-col items-center gap-2 cursor-pointer group"
            >
              <span className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 active:scale-95 text-white flex items-center justify-center shadow-xl shadow-rose-500/35 transition-all">
                <PhoneOff className="w-7 h-7" />
              </span>
              <span className="text-xs font-medium text-white/85">{t.chats.callRejectBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => void acceptCall()}
              className="flex flex-col items-center gap-2 cursor-pointer group"
            >
              <span className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white flex items-center justify-center shadow-xl shadow-emerald-500/35 transition-all">
                {isVideoCall ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
              </span>
              <span className="text-xs font-medium text-white/85">{t.chats.callAcceptBtn}</span>
            </button>
          </div>
        ) : isTerminalState ? (
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={dismissCallOverlay}
              className="px-7 h-12 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {t.common.close}
            </button>
          </div>
        ) : (
          <div className="mx-auto max-w-md rounded-3xl bg-white/10 backdrop-blur-2xl border border-white/15 px-3 sm:px-4 py-3.5 flex items-center justify-around gap-1.5 sm:gap-2 shadow-2xl">
            {/* Dedicated Microphone Mute / Unmute Toggle */}
            <button
              type="button"
              disabled={!localStream}
              onClick={toggleMute}
              aria-pressed={isMuted}
              aria-label={isMuted ? t.chats.callUnmute : t.chats.callMuted}
              title={isMuted ? t.chats.callUnmute : t.chats.callMuted}
              className="flex flex-col items-center gap-1.5 cursor-pointer min-w-[60px] disabled:opacity-50"
            >
              <span
                className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                  isMuted
                    ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/30'
                    : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </span>
              <span className="text-[11px] text-white/85 font-medium">
                {isMuted ? t.chats.callUnmute : t.chats.callMuted}
              </span>
            </button>

            {/* Dedicated Camera Visibility On / Off Toggle (Voice & Video Sessions) */}
            <button
              type="button"
              disabled={!localStream || isCameraToggling}
              onClick={() => void toggleCamera()}
              aria-pressed={isCameraEnabled}
              aria-label={isCameraEnabled ? t.chats.callCameraOff : t.chats.callCameraOn}
              title={isCameraEnabled ? t.chats.callCameraOff : t.chats.callCameraOn}
              className="flex flex-col items-center gap-1.5 cursor-pointer min-w-[60px] disabled:opacity-50"
            >
              <span
                className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                  isCameraEnabled
                    ? 'bg-white text-slate-950 shadow-lg'
                    : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {isCameraToggling ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isCameraEnabled ? (
                  <Video className="w-5 h-5" />
                ) : (
                  <VideoOff className="w-5 h-5" />
                )}
              </span>
              <span className="text-[11px] text-white/85 font-medium">
                {isCameraEnabled ? t.chats.callCameraOn : t.chats.callCameraOff}
              </span>
            </button>

            {/* Switch Camera (when camera is active and multiple cameras are available) */}
            {isCameraEnabled && hasLocalVideoTrack && canSwitchCamera && (
              <button
                type="button"
                onClick={() => void switchCamera()}
                aria-label={t.chats.callSwitchCamera}
                title={t.chats.callSwitchCamera}
                className="flex flex-col items-center gap-1.5 cursor-pointer min-w-[60px]"
              >
                <span className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-all active:scale-95">
                  <RefreshCw className="w-5 h-5" />
                </span>
                <span className="text-[11px] text-white/85 font-medium">{t.chats.callSwitchCamera}</span>
              </button>
            )}

            {/* End Call */}
            <button
              type="button"
              onClick={() => void endCall()}
              aria-label={t.chats.callEndBtn}
              title={t.chats.callEndBtn}
              className="flex flex-col items-center gap-1.5 cursor-pointer min-w-[60px]"
            >
              <span className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-lg shadow-rose-500/40 transition-all active:scale-95">
                <PhoneOff className="w-5 h-5" />
              </span>
              <span className="text-[11px] text-white/85 font-medium">{t.chats.callEndBtn}</span>
            </button>
          </div>
        )}
      </footer>
    </div>
  );
};
