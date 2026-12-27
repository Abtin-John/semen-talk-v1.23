import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  ChevronUp,
  Crosshair,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  LockOpen,
  MapPin,
  Mic,
  Music,
  Paperclip,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Send,
  Trash2,
  UserRound,
  Video,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { PollCreatorModal, ShareContactModal } from './PollAndContactModals';
import { TelegramMapView } from './TelegramMapView';
import type { ContactSharePayload, PollPayload } from './MessageMediaAndReactions';

export type AttachmentKind = 'photo' | 'video' | 'file' | 'music';

interface AttachmentTrayPopoverProps {
  disabled?: boolean;
  allowMedia?: boolean;
  allowFiles?: boolean;
  onPickFile: (file: File, kind: AttachmentKind) => void;
  onSendLocation: (
    lat: number,
    lng: number,
    label?: string,
    options?: { isLive?: boolean; liveUntil?: string | null },
  ) => Promise<void> | void;
  onSendPoll?: (poll: PollPayload) => Promise<void> | void;
  onSendContact?: (contact: ContactSharePayload) => Promise<void> | void;
}

export const AttachmentTrayPopover: React.FC<AttachmentTrayPopoverProps> = ({
  disabled = false,
  allowMedia = true,
  allowFiles = true,
  onPickFile,
  onSendLocation,
  onSendPoll,
  onSendContact,
}) => {
  const { lang, t } = useLanguage();
  const isFa = lang === 'fa';
  const [trayOpen, setTrayOpen] = useState(false);
  const [locationPanelOpen, setLocationPanelOpen] = useState(false);
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [latStr, setLatStr] = useState('35.6892');
  const [lngStr, setLngStr] = useState('51.3890');
  const [locLabel, setLocLabel] = useState('');
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [liveDurationMinutes, setLiveDurationMinutes] = useState<15 | 60 | 480>(60);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const musicInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!trayOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setTrayOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, [trayOpen]);

  const requestCurrentGps = () => {
    setLocError(null);
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      setLocLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLatStr(pos.coords.latitude.toFixed(6));
          setLngStr(pos.coords.longitude.toFixed(6));
          setLocLoading(false);
        },
        () => {
          setLocLoading(false);
          setLocError(t.chats.locationUnavailable);
        },
        { enableHighAccuracy: true, timeout: 7000 },
      );
    } else {
      setLocError(t.chats.locationUnavailable);
    }
  };

  const handleOpenLocation = () => {
    setTrayOpen(false);
    setLocationPanelOpen(true);
    requestCurrentGps();
  };

  const handleConfirmLocation = async () => {
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setLocError(t.chats.locationUnavailable);
      return;
    }
    const liveUntil = isLiveMode
      ? new Date(Date.now() + liveDurationMinutes * 60 * 1000).toISOString()
      : null;
    setLocationPanelOpen(false);
    await onSendLocation(lat, lng, locLabel.trim() || undefined, {
      isLive: isLiveMode,
      liveUntil,
    });
    setLocLabel('');
    setIsLiveMode(false);
  };

  const handleFileChange = (kind: AttachmentKind) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setTrayOpen(false);
    if (file) onPickFile(file, kind);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange('photo')} />
      <input ref={videoInputRef} type="file" accept="video/*" className="hidden" onChange={handleFileChange('video')} />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.csv,.json,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.md,image/*,video/*,audio/*"
        className="hidden"
        onChange={handleFileChange('file')}
      />
      <input
        ref={musicInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac"
        className="hidden"
        onChange={handleFileChange('music')}
      />

      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setLocationPanelOpen(false);
          setTrayOpen((v) => !v);
        }}
        aria-label={t.chats.attachFile}
        title={t.chats.attachFile}
        className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
          trayOpen
            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent)]'
        }`}
      >
        {disabled ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <Paperclip className="w-[18px] h-[18px]" />}
      </button>

      {trayOpen && (
        <div className="absolute bottom-full mb-3 start-0 z-30 w-[288px] sm:w-[324px] rounded-3xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/95 border border-[var(--border-hairline)] p-3.5 shadow-2xl grid grid-cols-3 sm:grid-cols-4 gap-2">
          {allowMedia && (
            <>
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--bg-subtle)] text-[11px] font-semibold cursor-pointer transition-colors"
              >
                <span className="w-11 h-11 rounded-full bg-sky-500 text-white flex items-center justify-center shadow-sm">
                  <ImageIcon className="w-5 h-5" />
                </span>
                <span>{t.chats.attachPhotos}</span>
              </button>
              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--bg-subtle)] text-[11px] font-semibold cursor-pointer transition-colors"
              >
                <span className="w-11 h-11 rounded-full bg-violet-500 text-white flex items-center justify-center shadow-sm">
                  <Video className="w-5 h-5" />
                </span>
                <span>{t.chats.attachVideos}</span>
              </button>
            </>
          )}

          {allowFiles && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--bg-subtle)] text-[11px] font-semibold cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-amber-500 text-white flex items-center justify-center shadow-sm">
                <FileText className="w-5 h-5" />
              </span>
              <span>{t.chats.attachFileOption}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenLocation}
            className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--bg-subtle)] text-[11px] font-semibold cursor-pointer transition-colors"
          >
            <span className="w-11 h-11 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-sm">
              <MapPin className="w-5 h-5" />
            </span>
            <span>{t.chats.attachLocation}</span>
          </button>

          {allowMedia && (
            <button
              type="button"
              onClick={() => musicInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--bg-subtle)] text-[11px] font-semibold cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-sm">
                <Music className="w-5 h-5" />
              </span>
              <span>{t.chats.attachMusic}</span>
            </button>
          )}

          {onSendContact && (
            <button
              type="button"
              onClick={() => {
                setTrayOpen(false);
                setContactModalOpen(true);
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--bg-subtle)] text-[11px] font-semibold cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-cyan-500 text-white flex items-center justify-center shadow-sm">
                <UserRound className="w-5 h-5" />
              </span>
              <span>{t.chats.attachContact}</span>
            </button>
          )}

          {onSendPoll && (
            <button
              type="button"
              onClick={() => {
                setTrayOpen(false);
                setPollModalOpen(true);
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--bg-subtle)] text-[11px] font-semibold cursor-pointer transition-colors"
            >
              <span className="w-11 h-11 rounded-full bg-orange-500 text-white flex items-center justify-center shadow-sm">
                <BarChart3 className="w-5 h-5" />
              </span>
              <span>{t.chats.attachPoll}</span>
            </button>
          )}
        </div>
      )}

      {locationPanelOpen && (() => {
        const parsedLat = Number(latStr);
        const parsedLng = Number(lngStr);
        const safeLat = Number.isFinite(parsedLat) && parsedLat >= -90 && parsedLat <= 90 ? parsedLat : 35.6892;
        const safeLng = Number.isFinite(parsedLng) && parsedLng >= -180 && parsedLng <= 180 ? parsedLng : 51.389;
        const googlePreviewHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${safeLat},${safeLng}`)}`;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setLocationPanelOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            >
              <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0 ${
                      isLiveMode ? 'bg-emerald-500' : 'bg-[var(--accent)]'
                    }`}
                  >
                    {isLiveMode ? <Radio className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate">
                      {isLiveMode
                        ? isFa
                          ? 'اشتراک‌گذاری موقعیت زنده'
                          : 'Share Live Location'
                        : t.chats.attachLocation}
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                      {isFa ? 'برای جابه‌جایی پین، روی نقشه بزنید یا بکشید' : 'Tap or drag pin on map to adjust'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLocationPanelOpen(false)}
                  className="p-1.5 rounded-full hover:bg-[var(--bg-subtle)] cursor-pointer"
                  aria-label={t.common.close}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3 overflow-y-auto">
                <div className="relative rounded-2xl overflow-hidden border border-[var(--border-hairline)]">
                  <TelegramMapView
                    lat={safeLat}
                    lng={safeLng}
                    zoom={15}
                    interactive={true}
                    isLive={isLiveMode}
                    onChangePosition={(nextLat, nextLng) => {
                      setLatStr(nextLat.toFixed(6));
                      setLngStr(nextLng.toFixed(6));
                      setLocError(null);
                    }}
                    className="w-full h-56 sm:h-64"
                  />

                  <button
                    type="button"
                    onClick={requestCurrentGps}
                    title={isFa ? 'موقعیت فعلی من' : 'My current location'}
                    aria-label={isFa ? 'موقعیت فعلی من' : 'My current location'}
                    className="absolute bottom-3 end-3 z-[401] w-10 h-10 rounded-full bg-[var(--bg-surface-elevated)]/95 backdrop-blur-md border border-[var(--border-hairline)] shadow-lg flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition-colors cursor-pointer"
                  >
                    {locLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crosshair className="w-4 h-4" />}
                  </button>

                  <a
                    href={googlePreviewHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="absolute top-2.5 end-2.5 z-[401] inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-white text-[10.5px] font-semibold hover:bg-[var(--accent)] transition-colors"
                  >
                    <span>Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {locError && (
                  <div className="text-[11px] text-amber-500 bg-amber-500/10 px-3 py-1.5 rounded-xl">
                    {locError}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--bg-subtle)]">
                  <button
                    type="button"
                    onClick={() => setIsLiveMode(false)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      !isLiveMode
                        ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{isFa ? 'موقعیت ثابت' : 'Pin Location'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsLiveMode(true)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      isLiveMode
                        ? 'bg-emerald-500 text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>{isFa ? 'موقعیت زنده' : 'Live Location'}</span>
                  </button>
                </div>

                {isLiveMode && (
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { mins: 15 as const, en: '15 min', fa: '۱۵ دقیقه' },
                        { mins: 60 as const, en: '1 hour', fa: '۱ ساعت' },
                        { mins: 480 as const, en: '8 hours', fa: '۸ ساعت' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.mins}
                        type="button"
                        onClick={() => setLiveDurationMinutes(opt.mins)}
                        className={`flex-1 py-1.5 px-2 rounded-xl text-[11.5px] font-semibold border transition-colors cursor-pointer ${
                          liveDurationMinutes === opt.mins
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        {isFa ? opt.fa : opt.en}
                      </button>
                    ))}
                  </div>
                )}

                <input
                  type="text"
                  value={locLabel}
                  onChange={(e) => setLocLabel(e.target.value)}
                  placeholder={t.chats.locationLabelOptional}
                  className="app-input w-full h-9 px-3 rounded-xl text-xs"
                />

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-[var(--text-muted)] block mb-0.5">{t.chats.latLabel}</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={latStr}
                      onChange={(e) => setLatStr(e.target.value)}
                      className="app-input w-full h-8 px-2.5 rounded-xl text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--text-muted)] block mb-0.5">{t.chats.lngLabel}</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={lngStr}
                      onChange={(e) => setLngStr(e.target.value)}
                      className="app-input w-full h-8 px-2.5 rounded-xl text-xs font-mono-num"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleConfirmLocation()}
                  className={`w-full min-h-[42px] rounded-full text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors ${
                    isLiveMode
                      ? 'bg-emerald-500 hover:bg-emerald-600'
                      : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)]'
                  }`}
                >
                  {isLiveMode
                    ? isFa
                      ? 'ارسال موقعیت زنده'
                      : 'Share Live Location'
                    : t.chats.sendLocationBtn}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {onSendPoll && (
        <PollCreatorModal
          open={pollModalOpen}
          onClose={() => setPollModalOpen(false)}
          onSubmitPoll={onSendPoll}
        />
      )}

      {onSendContact && (
        <ShareContactModal
          open={contactModalOpen}
          onClose={() => setContactModalOpen(false)}
          onSelectContact={onSendContact}
        />
      )}
    </div>
  );
};

const MAX_CIRCULAR_VIDEO_MS = 60_000;
const LOCK_DRAG_THRESHOLD_PX = 72;
const CANCEL_DRAG_THRESHOLD_PX = 88;
const HOLD_DELAY_MS = 220;

interface HoldVoiceVideoButtonProps {
  disabled?: boolean;
  onSendRecorded: (file: File, mode: 'voice' | 'circular_video', durationSec: number) => Promise<void> | void;
  onError?: (message: string) => void;
}

export const HoldVoiceVideoButton: React.FC<HoldVoiceVideoButtonProps> = ({
  disabled = false,
  onSendRecorded,
  onError,
}) => {
  const { t } = useLanguage();
  const [mode, setMode] = useState<'voice' | 'circular_video'>('voice');
  const [isRecording, setIsRecording] = useState(false);
  const [activeRecordMode, setActiveRecordMode] = useState<'voice' | 'circular_video'>('voice');
  const [isLocked, setIsLocked] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [flippingCamera, setFlippingCamera] = useState(false);
  const [flashEnabled, setFlashEnabled] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [showModeHint, setShowModeHint] = useState(false);
  const [lockProgress, setLockProgress] = useState(0);
  const [cancelProgress, setCancelProgress] = useState(0);

  const holdTimerRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const tickTimerRef = useRef<number | null>(null);
  const drawTimerRef = useRef<number | null>(null);
  const downTimeRef = useRef<number>(0);
  const downPointRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const segmentStartMsRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);
  const recordingModeRef = useRef<'voice' | 'circular_video'>('voice');
  const isLockedRef = useRef(false);
  const isPausedRef = useRef(false);
  const cameraFacingRef = useRef<'user' | 'environment'>('user');
  const flashEnabledRef = useRef(false);
  const discardOnStopRef = useRef(false);
  const stoppingRef = useRef(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const feedVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pointerDownActiveRef = useRef(false);

  const clearTimers = () => {
    if (tickTimerRef.current !== null) {
      window.clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (drawTimerRef.current !== null) {
      window.clearInterval(drawTimerRef.current);
      drawTimerRef.current = null;
    }
  };

  const applyHardwareTorch = async (stream: MediaStream | null, enabled: boolean): Promise<boolean> => {
    const videoTrack = stream?.getVideoTracks()[0];
    if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') return false;
    try {
      const caps =
        typeof videoTrack.getCapabilities === 'function'
          ? (videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean })
          : null;
      if (caps && 'torch' in caps && !caps.torch) {
        return false;
      }
      await videoTrack.applyConstraints({
        advanced: [{ torch: enabled } as MediaTrackConstraintSet],
      });
      return true;
    } catch {
      return false;
    }
  };

  const stopStream = () => {
    clearTimers();
    if (flashEnabledRef.current && rawStreamRef.current) {
      void applyHardwareTorch(rawStreamRef.current, false);
    }
    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      rawStreamRef.current = null;
    }
    if (recorderStreamRef.current) {
      recorderStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      recorderStreamRef.current = null;
    }
    if (feedVideoRef.current) {
      feedVideoRef.current.pause();
      feedVideoRef.current.srcObject = null;
      feedVideoRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
  };

  const resetUiState = () => {
    isLockedRef.current = false;
    isPausedRef.current = false;
    flashEnabledRef.current = false;
    discardOnStopRef.current = false;
    stoppingRef.current = false;
    pointerDownActiveRef.current = false;
    accumulatedMsRef.current = 0;
    segmentStartMsRef.current = 0;
    setIsRecording(false);
    setIsLocked(false);
    setIsPaused(false);
    setFlashEnabled(false);
    setElapsedMs(0);
    setLockProgress(0);
    setCancelProgress(0);
    setFlippingCamera(false);
  };

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
      stopStream();
    };
  }, []);

  const flashModeHint = () => {
    setShowModeHint(true);
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      setShowModeHint(false);
      hintTimerRef.current = null;
    }, 2400);
  };

  const getCurrentElapsedMs = () => {
    if (isPausedRef.current || segmentStartMsRef.current === 0) {
      return accumulatedMsRef.current;
    }
    return accumulatedMsRef.current + Math.max(0, Date.now() - segmentStartMsRef.current);
  };

  const acquireStream = async (
    targetMode: 'voice' | 'circular_video',
    facing: 'user' | 'environment' = 'user',
  ): Promise<MediaStream | null> => {
    const hasMediaApi = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
    if (!hasMediaApi) return null;
    try {
      const constraints: MediaStreamConstraints =
        targetMode === 'circular_video'
          ? { audio: true, video: { facingMode: facing, width: { ideal: 480 }, height: { ideal: 480 } } }
          : { audio: true };
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch {
      return null;
    }
  };

  const createCircularCompositorStream = (rawStream: MediaStream): MediaStream | null => {
    if (typeof document === 'undefined' || typeof HTMLCanvasElement === 'undefined') {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 480;
    const captureFn = (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream })
      .captureStream;
    if (typeof captureFn !== 'function') {
      return null;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const feedVideo = document.createElement('video');
    feedVideo.muted = true;
    feedVideo.playsInline = true;
    feedVideo.autoplay = true;
    feedVideo.srcObject = rawStream;
    feedVideoRef.current = feedVideo;
    void feedVideo.play().catch(() => {});

    const drawFrame = () => {
      if (isPausedRef.current) return;
      if (feedVideo.readyState >= 2 && feedVideo.videoWidth > 0 && feedVideo.videoHeight > 0) {
        const vw = feedVideo.videoWidth;
        const vh = feedVideo.videoHeight;
        const side = Math.min(vw, vh);
        const sx = (vw - side) / 2;
        const sy = (vh - side) / 2;
        ctx.save();
        if (cameraFacingRef.current === 'user') {
          ctx.translate(480, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(feedVideo, sx, sy, side, side, 0, 0, 480, 480);
        ctx.restore();
      }
    };

    drawFrame();
    drawTimerRef.current = window.setInterval(drawFrame, 40);

    try {
      const captured = captureFn.call(canvas, 24);
      const combined = new MediaStream();
      for (const vTrack of captured.getVideoTracks()) {
        combined.addTrack(vTrack);
      }
      for (const aTrack of rawStream.getAudioTracks()) {
        combined.addTrack(aTrack);
      }
      return combined;
    } catch {
      if (drawTimerRef.current !== null) {
        window.clearInterval(drawTimerRef.current);
        drawTimerRef.current = null;
      }
      feedVideo.pause();
      feedVideo.srcObject = null;
      feedVideoRef.current = null;
      return null;
    }
  };

  const stopAndSendRecording = () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    discardOnStopRef.current = false;
    pointerDownActiveRef.current = false;

    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    const recorder = mediaRecorderRef.current;
    if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) {
      try {
        recorder.stop();
      } catch {
        stopStream();
        resetUiState();
      }
      mediaRecorderRef.current = null;
      return;
    }

    stopStream();
    resetUiState();
  };

  const cancelRecording = () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    discardOnStopRef.current = true;
    pointerDownActiveRef.current = false;

    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    const recorder = mediaRecorderRef.current;
    if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) {
      try {
        recorder.stop();
      } catch {
        chunksRef.current = [];
        stopStream();
        resetUiState();
      }
      mediaRecorderRef.current = null;
      return;
    }

    chunksRef.current = [];
    stopStream();
    resetUiState();
  };

  const togglePauseRecording = () => {
    if (!isRecording || !isLockedRef.current) return;
    const recorder = mediaRecorderRef.current;

    if (!isPausedRef.current) {
      accumulatedMsRef.current = getCurrentElapsedMs();
      segmentStartMsRef.current = 0;
      isPausedRef.current = true;
      setIsPaused(true);
      setElapsedMs(accumulatedMsRef.current);
      if (recorder && recorder.state === 'recording' && typeof recorder.pause === 'function') {
        try {
          recorder.pause();
        } catch {
          // ignore unsupported pause
        }
      }
    } else {
      segmentStartMsRef.current = Date.now();
      isPausedRef.current = false;
      setIsPaused(false);
      if (recorder && recorder.state === 'paused' && typeof recorder.resume === 'function') {
        try {
          recorder.resume();
        } catch {
          // ignore unsupported resume
        }
      }
    }
  };

  const toggleFlash = () => {
    if (!isRecording || recordingModeRef.current !== 'circular_video') return;
    const nextFlash = !flashEnabledRef.current;
    flashEnabledRef.current = nextFlash;
    setFlashEnabled(nextFlash);
    void applyHardwareTorch(rawStreamRef.current, nextFlash);
  };

  const handleFlipCamera = async () => {
    if (!isRecording || recordingModeRef.current !== 'circular_video' || flippingCamera) return;
    const nextFacing: 'user' | 'environment' = cameraFacingRef.current === 'user' ? 'environment' : 'user';
    setFlippingCamera(true);

    try {
      const oldRaw = rawStreamRef.current;
      const preservedAudioTracks = oldRaw ? oldRaw.getAudioTracks() : [];

      if (oldRaw) {
        if (flashEnabledRef.current) {
          await applyHardwareTorch(oldRaw, false);
        }
        oldRaw.getVideoTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore
          }
        });
      }

      let nextVideoTrack: MediaStreamTrack | null = null;
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        try {
          const camStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: nextFacing, width: { ideal: 480 }, height: { ideal: 480 } },
          });
          nextVideoTrack = camStream.getVideoTracks()[0] ?? null;
        } catch {
          nextVideoTrack = null;
        }
      }

      if (nextVideoTrack) {
        const updatedRaw = new MediaStream([nextVideoTrack, ...preservedAudioTracks]);
        rawStreamRef.current = updatedRaw;
        cameraFacingRef.current = nextFacing;
        setCameraFacing(nextFacing);

        if (feedVideoRef.current) {
          feedVideoRef.current.srcObject = updatedRaw;
          void feedVideoRef.current.play().catch(() => {});
        }
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = updatedRaw;
        }
        if (flashEnabledRef.current) {
          void applyHardwareTorch(updatedRaw, true);
        }
      }
    } finally {
      setFlippingCamera(false);
    }
  };

  const beginRecording = async (targetMode: 'voice' | 'circular_video') => {
    if (disabled) return;
    setShowModeHint(false);

    const stream = await acquireStream(targetMode, 'user');
    if (!stream) {
      stopStream();
      onError?.(targetMode === 'circular_video' ? t.chats.cameraUnavailable : t.chats.micUnavailable);
      return;
    }

    if (!pointerDownActiveRef.current) {
      stream.getTracks().forEach((tr) => tr.stop());
      return;
    }

    rawStreamRef.current = stream;
    recordingModeRef.current = targetMode;
    cameraFacingRef.current = 'user';
    isLockedRef.current = false;
    isPausedRef.current = false;
    flashEnabledRef.current = false;
    discardOnStopRef.current = false;
    stoppingRef.current = false;
    chunksRef.current = [];
    accumulatedMsRef.current = 0;
    segmentStartMsRef.current = Date.now();

    setActiveRecordMode(targetMode);
    setCameraFacing('user');
    setIsLocked(false);
    setIsPaused(false);
    setFlashEnabled(false);
    setElapsedMs(0);
    setLockProgress(0);
    setCancelProgress(0);
    setIsRecording(true);

    const recorderStream =
      targetMode === 'circular_video'
        ? createCircularCompositorStream(stream) ?? stream
        : stream;

    if (recorderStream !== stream) {
      recorderStreamRef.current = recorderStream;
    }

    const startElapsedTicker = () => {
      tickTimerRef.current = window.setInterval(() => {
        const nextMs = getCurrentElapsedMs();
        setElapsedMs(nextMs);
        if (recordingModeRef.current === 'circular_video' && nextMs >= MAX_CIRCULAR_VIDEO_MS) {
          stopAndSendRecording();
        }
      }, 100);
    };

    const canRecordMedia = typeof MediaRecorder !== 'undefined' && recorderStream.getTracks().length > 0;
    if (canRecordMedia) {
      try {
        const mimeType =
          targetMode === 'circular_video'
            ? MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
              ? 'video/webm;codecs=vp8,opus'
              : MediaRecorder.isTypeSupported('video/webm')
              ? 'video/webm'
              : ''
            : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';

        const recorder = mimeType ? new MediaRecorder(recorderStream, { mimeType }) : new MediaRecorder(recorderStream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };

        recorder.onstop = () => {
          const wasDiscarded = discardOnStopRef.current;
          const usedMode = recordingModeRef.current;
          const durationSec = Math.max(1, Math.round(getCurrentElapsedMs() / 1000));
          const outMime = usedMode === 'circular_video' ? 'video/webm' : 'audio/webm';
          const blob = wasDiscarded ? null : new Blob(chunksRef.current, { type: outMime });
          chunksRef.current = [];
          stopStream();
          resetUiState();

          if (wasDiscarded) return;

          if (blob && blob.size > 0) {
            const fileName =
              usedMode === 'circular_video'
                ? `circular-video-${Date.now()}.webm`
                : `voice-note-${Date.now()}.webm`;
            const file = new File([blob], fileName, { type: outMime });
            void onSendRecorded(file, usedMode, durationSec);
          }
        };

        recorder.start(120);
        startElapsedTicker();
        return;
      } catch {
        mediaRecorderRef.current = null;
      }
    }

    stopStream();
    resetUiState();
    onError?.(targetMode === 'circular_video' ? t.chats.cameraUnavailable : t.chats.micUnavailable);
  };

  useEffect(() => {
    if (isRecording && activeRecordMode === 'circular_video' && previewVideoRef.current && rawStreamRef.current) {
      previewVideoRef.current.srcObject = rawStreamRef.current;
    }
  }, [isRecording, activeRecordMode]);

  const processPointerMove = (clientX: number, clientY: number) => {
    if (!pointerDownActiveRef.current || isLockedRef.current || stoppingRef.current) return;

    const dy = downPointRef.current.y - clientY;
    const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
    const rawDx = isRtl ? clientX - downPointRef.current.x : downPointRef.current.x - clientX;
    const dx = Math.max(0, rawDx);

    const nextLock = Math.min(1, Math.max(0, dy / LOCK_DRAG_THRESHOLD_PX));
    const nextCancel = dy < 38 ? Math.min(1, Math.max(0, dx / CANCEL_DRAG_THRESHOLD_PX)) : 0;

    setLockProgress(nextLock);
    setCancelProgress(nextCancel);

    if (dy >= LOCK_DRAG_THRESHOLD_PX) {
      isLockedRef.current = true;
      setIsLocked(true);
      setLockProgress(0);
      setCancelProgress(0);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(18);
        } catch {
          // ignore
        }
      }
      return;
    }

    if (dy < 38 && dx >= CANCEL_DRAG_THRESHOLD_PX) {
      cancelRecording();
    }
  };

  const finishInteraction = () => {
    pointerDownActiveRef.current = false;
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    if (isLockedRef.current || discardOnStopRef.current || stoppingRef.current) {
      return;
    }

    if (isRecording) {
      stopAndSendRecording();
      return;
    }

    const heldMs = Date.now() - downTimeRef.current;
    if (heldMs < HOLD_DELAY_MS) {
      setMode((prev) => (prev === 'voice' ? 'circular_video' : 'voice'));
      flashModeHint();
    }
  };

  const moveHandlerRef = useRef(processPointerMove);
  moveHandlerRef.current = processPointerMove;
  const finishHandlerRef = useRef(finishInteraction);
  finishHandlerRef.current = finishInteraction;

  useEffect(() => {
    if (!isRecording || isLocked) return;
    const onWinMove = (ev: PointerEvent) => {
      moveHandlerRef.current(ev.clientX, ev.clientY);
    };
    const onWinEnd = () => {
      finishHandlerRef.current();
    };
    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinEnd);
    window.addEventListener('pointercancel', onWinEnd);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinEnd);
      window.removeEventListener('pointercancel', onWinEnd);
    };
  }, [isRecording, isLocked]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || e.button !== 0 || isRecording) return;
    pointerDownActiveRef.current = true;
    downTimeRef.current = Date.now();
    downPointRef.current = { x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore on unsupported environments
    }
    const targetMode = mode;
    holdTimerRef.current = window.setTimeout(() => {
      if (pointerDownActiveRef.current) {
        void beginRecording(targetMode);
      }
    }, HOLD_DELAY_MS);
  };

  const formatTimer = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const mins = Math.floor(totalSec / 60);
    const rem = totalSec % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  };

  const ringRadius = 56;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const circularProgress = Math.min(1, Math.max(0, elapsedMs / MAX_CIRCULAR_VIDEO_MS));
  const ringDashOffset = ringCircumference * (1 - circularProgress);

  const circularOverlayPortal =
    isRecording && activeRecordMode === 'circular_video' && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-label={t.chats.recordingCircularVideo}
            className={`fixed inset-0 z-[80] backdrop-blur-2xl flex flex-col items-center justify-center p-4 select-none transition-all duration-200 ${
              flashEnabled && cameraFacing === 'user'
                ? 'bg-amber-50/90'
                : flashEnabled
                ? 'bg-black/55 ring-4 ring-inset ring-amber-300/35'
                : 'bg-black/65'
            } ${isLocked ? 'pointer-events-auto' : 'pointer-events-none'}`}
          >
            {/* Top recording status badge with interactive flash toggle */}
            <div
              className={`mb-5 inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border backdrop-blur-xl shadow-xl pointer-events-auto ${
                flashEnabled && cameraFacing === 'user'
                  ? 'bg-slate-900/80 border-slate-900/20 text-white'
                  : 'bg-white/12 border-white/20 text-white'
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isPaused ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'
                }`}
              />
              <span className="font-mono-num text-sm font-bold tracking-tight">
                {formatTimer(elapsedMs)}
              </span>
              <span className="text-white/50 text-xs font-mono-num">/ 1:00</span>
              <span className="text-xs text-white/85 font-medium ps-1 border-s border-white/20 hidden sm:inline">
                {isPaused
                  ? t.chats.recordingPaused
                  : isLocked
                  ? t.chats.recordingLocked
                  : t.chats.recordingCircularVideo}
              </span>
              <button
                type="button"
                onClick={toggleFlash}
                aria-pressed={flashEnabled}
                aria-label={flashEnabled ? t.chats.flashOn : t.chats.flashOff}
                title={t.chats.toggleFlash}
                className={`ms-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  flashEnabled
                    ? 'bg-amber-400 text-slate-950 shadow-md font-bold'
                    : 'bg-white/20 hover:bg-white/30 text-white'
                }`}
              >
                {flashEnabled ? <Zap className="w-3.5 h-3.5 fill-slate-950" /> : <ZapOff className="w-3.5 h-3.5" />}
                <span>{flashEnabled ? t.chats.flashOn : t.chats.flashOff}</span>
              </button>
            </div>

            {/* Large Centered Circular Camera + Progress Ring */}
            <div className="relative w-[min(76vw,320px)] h-[min(76vw,320px)] sm:w-[356px] sm:h-[356px] flex items-center justify-center">
              <svg
                viewBox="0 0 120 120"
                className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none drop-shadow-[0_0_16px_rgba(51,144,236,0.45)]"
              >
                <defs>
                  <linearGradient id="tgCircularRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#38bdf8" />
                    <stop offset="55%" stopColor="#3390ec" />
                    <stop offset="100%" stopColor="#f43f5e" />
                  </linearGradient>
                </defs>
                <circle
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  fill="none"
                  stroke={flashEnabled && cameraFacing === 'user' ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.16)'}
                  strokeWidth="2.8"
                />
                <circle
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#tgCircularRingGrad)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                  className="transition-[stroke-dashoffset] duration-100 ease-linear"
                />
              </svg>

              <div className="relative w-[91%] h-[91%] rounded-full overflow-hidden bg-black shadow-[0_24px_80px_rgba(0,0,0,0.7)] border border-white/15">
                <video
                  ref={previewVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover transition-transform duration-200 ${
                    cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                  }`}
                />
                {isPaused && (
                  <div className="absolute inset-0 bg-black/45 backdrop-blur-xs flex items-center justify-center">
                    <span className="w-16 h-16 rounded-full bg-white/15 border border-white/25 flex items-center justify-center text-white">
                      <Pause className="w-7 h-7" />
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Controls: Live Gesture Hints (holding) OR Locked Dock */}
            <div className="mt-7 min-h-[76px] flex flex-col items-center justify-center">
              {!isLocked ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap justify-center">
                    <div
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-medium text-white backdrop-blur-xl transition-all"
                      style={{
                        backgroundColor: `rgba(51, 144, 236, ${0.18 + lockProgress * 0.45})`,
                        borderColor: `rgba(255, 255, 255, ${0.2 + lockProgress * 0.5})`,
                        transform: `translateY(${-lockProgress * 6}px)`,
                      }}
                    >
                      {lockProgress > 0.72 ? (
                        <Lock className="w-4 h-4 text-sky-300" />
                      ) : (
                        <LockOpen className="w-4 h-4 text-white/85" />
                      )}
                      <span>{t.chats.slideUpToLock}</span>
                      <ChevronUp className="w-3.5 h-3.5 animate-bounce" />
                    </div>

                    <div
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-medium text-white backdrop-blur-xl transition-all"
                      style={{
                        backgroundColor: `rgba(244, 63, 94, ${0.14 + cancelProgress * 0.55})`,
                        borderColor: `rgba(251, 113, 133, ${0.22 + cancelProgress * 0.55})`,
                      }}
                    >
                      <Trash2 className="w-4 h-4 text-rose-300" />
                      <span>{t.chats.slideToCancel}</span>
                    </div>
                  </div>
                  <span className="text-[11px] text-white/65 font-medium">{t.chats.releaseToSend}</span>
                </div>
              ) : (
                <div
                  className={`flex items-center gap-2.5 sm:gap-3.5 px-3.5 sm:px-4 py-2.5 rounded-full backdrop-blur-2xl border shadow-2xl ${
                    flashEnabled && cameraFacing === 'user'
                      ? 'bg-slate-900/80 border-slate-900/20'
                      : 'bg-white/12 border-white/20'
                  }`}
                >
                  <button
                    type="button"
                    onClick={cancelRecording}
                    aria-label={t.chats.cancelRecording}
                    title={t.chats.cancelRecording}
                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/30 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={togglePauseRecording}
                    aria-label={isPaused ? t.chats.resumeRecording : t.chats.pauseRecording}
                    title={isPaused ? t.chats.resumeRecording : t.chats.pauseRecording}
                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                  >
                    {isPaused ? <Play className="w-5 h-5 ms-0.5" /> : <Pause className="w-5 h-5" />}
                  </button>

                  <button
                    type="button"
                    onClick={toggleFlash}
                    aria-pressed={flashEnabled}
                    aria-label={flashEnabled ? t.chats.flashOn : t.chats.flashOff}
                    title={t.chats.toggleFlash}
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                      flashEnabled
                        ? 'bg-amber-400 border-amber-300 text-slate-950 shadow-[0_0_20px_rgba(251,191,36,0.6)]'
                        : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
                    }`}
                  >
                    {flashEnabled ? <Zap className="w-5 h-5 fill-slate-950" /> : <ZapOff className="w-5 h-5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleFlipCamera()}
                    disabled={flippingCamera}
                    aria-label={t.chats.flipCamera}
                    title={t.chats.flipCamera}
                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 flex items-center justify-center transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-5 h-5 ${flippingCamera ? 'animate-spin' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={stopAndSendRecording}
                    aria-label={t.chats.sendRecording}
                    title={t.chats.sendRecording}
                    className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white shadow-lg shadow-[var(--accent)]/40 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                  >
                    <Send className="w-5 h-5 rtl:-scale-x-100" />
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="relative shrink-0">
      {circularOverlayPortal}

      {!isRecording && showModeHint && (
        <div className="absolute bottom-full mb-2.5 end-0 z-30 pointer-events-none rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/95 border border-[var(--border-hairline)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] shadow-lg whitespace-nowrap">
          {mode === 'voice' ? t.chats.holdVoiceHint : t.chats.holdVideoHint}
        </div>
      )}

      {/* Floating Lock Handle above button while holding (both voice & circular video) */}
      {isRecording && !isLocked && (
        <div
          className="absolute bottom-full mb-3 end-0 z-[90] pointer-events-none flex flex-col items-center gap-1"
          style={{
            transform: `translateY(${Math.round(-lockProgress * 18)}px)`,
          }}
        >
          <div
            className={`w-11 py-2.5 rounded-full backdrop-blur-2xl border shadow-xl flex flex-col items-center gap-1.5 transition-colors ${
              lockProgress > 0.7
                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                : 'bg-[var(--bg-surface-elevated)]/95 border-[var(--border-hairline)] text-[var(--text-primary)]'
            }`}
          >
            <ChevronUp className="w-3.5 h-3.5 animate-bounce opacity-80" />
            {lockProgress > 0.7 ? (
              <Lock className="w-4 h-4" />
            ) : (
              <LockOpen className="w-4 h-4 text-[var(--accent)]" />
            )}
          </div>
        </div>
      )}

      {/* Voice Hold: Slide-to-cancel bar floating beside mic button */}
      {isRecording && activeRecordMode === 'voice' && !isLocked && (
        <div
          className="absolute bottom-0 end-full me-2.5 z-40 pointer-events-none h-11 max-w-[calc(100vw-88px)] rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/95 border border-[var(--border-hairline)] shadow-xl px-3.5 flex items-center gap-2.5 whitespace-nowrap overflow-hidden"
          style={{
            opacity: Math.max(0.25, 1 - cancelProgress * 0.7),
          }}
        >
          <span className="inline-flex items-center gap-2 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
            <span className="font-mono-num text-xs font-bold text-rose-500">{formatTimer(elapsedMs)}</span>
          </span>
          <span
            className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] font-medium transition-transform"
            style={{
              transform: `translateX(${Math.round(
                (typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 1 : -1) *
                  cancelProgress *
                  14,
              )}px)`,
            }}
          >
            <Trash2 className={`w-3.5 h-3.5 ${cancelProgress > 0.55 ? 'text-rose-500 scale-110' : ''}`} />
            <span>{t.chats.slideToCancel}</span>
          </span>
        </div>
      )}

      {/* Voice Locked: Hands-free control dock */}
      {isRecording && activeRecordMode === 'voice' && isLocked && (
        <div className="absolute bottom-0 end-0 z-40 h-11 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/96 border border-[var(--border-hairline)] shadow-2xl ps-3 pe-1 flex items-center gap-1.5 sm:gap-2 whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 pe-1">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isPaused ? 'bg-amber-500' : 'bg-rose-500 animate-pulse'
              }`}
            />
            <span className="font-mono-num text-xs font-bold text-[var(--text-primary)]">
              {formatTimer(elapsedMs)}
            </span>
          </span>

          <button
            type="button"
            onClick={cancelRecording}
            aria-label={t.chats.cancelRecording}
            title={t.chats.cancelRecording}
            className="w-8 h-8 rounded-full hover:bg-rose-500/15 text-rose-500 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={togglePauseRecording}
            aria-label={isPaused ? t.chats.resumeRecording : t.chats.pauseRecording}
            title={isPaused ? t.chats.resumeRecording : t.chats.pauseRecording}
            className="w-8 h-8 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            {isPaused ? <Play className="w-4 h-4 ms-0.5" /> : <Pause className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={stopAndSendRecording}
            aria-label={t.chats.sendRecording}
            title={t.chats.sendRecording}
            className="w-9 h-9 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white flex items-center justify-center shadow-md shadow-[var(--accent)]/30 transition-transform active:scale-95 cursor-pointer"
          >
            <Send className="w-4 h-4 rtl:-scale-x-100" />
          </button>
        </div>
      )}

      <button
        type="button"
        disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerUp={() => {
          if (!isRecording) finishInteraction();
        }}
        onPointerCancel={() => {
          if (!isRecording) finishInteraction();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!isRecording) {
              setMode((prev) => (prev === 'voice' ? 'circular_video' : 'voice'));
              flashModeHint();
            }
          }
        }}
        title={mode === 'voice' ? t.chats.holdVoiceHint : t.chats.holdVideoHint}
        aria-label={mode === 'voice' ? t.chats.holdVoiceHint : t.chats.holdVideoHint}
        className={`w-11 h-11 rounded-full flex items-center justify-center transition-all cursor-pointer select-none touch-none shadow-sm border ${
          isRecording && isLocked
            ? 'opacity-0 pointer-events-none'
            : isRecording
            ? 'bg-rose-500 border-rose-500 text-white scale-110 shadow-lg'
            : mode === 'circular_video'
            ? 'backdrop-blur-2xl bg-[var(--accent-soft)] border-[var(--accent)]/30 text-[var(--accent)]'
            : 'backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/90 border-[var(--border-hairline)] text-[var(--text-primary)] hover:text-[var(--accent)]'
        } disabled:opacity-40`}
        style={
          isRecording && !isLocked
            ? {
                transform: `translate(${Math.round(
                  (typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 1 : -1) *
                    cancelProgress *
                    28,
                )}px, ${Math.round(-lockProgress * 18)}px) scale(1.12)`,
              }
            : undefined
        }
      >
        {mode === 'voice' ? (
          <Mic className="w-5 h-5" />
        ) : (
          <span className="relative flex items-center justify-center">
            <Video className="w-5 h-5" />
            <span className="absolute -bottom-0.5 -end-0.5 w-2 h-2 rounded-full border border-[var(--accent)] bg-[var(--bg-surface-elevated)]" />
          </span>
        )}
      </button>
    </div>
  );
};
