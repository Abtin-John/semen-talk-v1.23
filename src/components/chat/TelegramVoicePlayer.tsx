import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';

interface TelegramVoicePlayerProps {
  src: string;
  isOwn?: boolean;
  durationHint?: number | null;
  onPlayStart?: () => void;
}

const WAVEFORM_BARS = [
  12, 18, 28, 42, 35, 20, 15, 30, 48, 60, 45, 25, 18, 32, 50, 65, 55, 38, 22,
  15, 28, 45, 60, 40, 25, 18, 30, 20, 12, 25
];

export const TelegramVoicePlayer: React.FC<TelegramVoicePlayerProps> = ({
  src,
  isOwn = false,
  durationHint = null,
  onPlayStart,
}) => {
  const { t } = useLanguage();
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(() =>
    durationHint && Number.isFinite(durationHint) && durationHint > 0 ? durationHint : 0,
  );
  const [speed, setSpeed] = useState<number>(1);
  const [isUnplayed, setIsUnplayed] = useState(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
  }, [speed]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      onPlayStart?.();
      audio.play().catch(() => {});
      setIsPlaying(true);
      setIsUnplayed(false);
    }
  };

  const handleTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTime(audio.currentTime);
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setDuration(audio.duration);
    }
  };

  const handleLoadedMetadata = () => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      setDuration(audio.duration);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeed((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  };

  const formatTime = (secs: number) => {
    if (!Number.isFinite(secs) || secs <= 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const effectiveDuration = duration > 0 ? duration : durationHint && durationHint > 0 ? durationHint : 0;
  const progressPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <div className="flex items-center gap-3 min-w-[240px] sm:min-w-[270px] py-1 select-none">
      <audio
        ref={audioRef}
        src={src}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
        preload="metadata"
      />

      {/* Play / Pause Circular Button */}
      <button
        type="button"
        onClick={togglePlay}
        className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 shadow-md cursor-pointer transition-transform hover:scale-105 active:scale-95 ${
          isOwn
            ? 'bg-white text-[var(--accent)] hover:bg-white/90'
            : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
        }`}
        aria-label={isPlaying ? 'Pause voice' : 'Play voice'}
      >
        {isPlaying ? (
          <Pause className="w-5 h-5 fill-current" />
        ) : (
          <Play className="w-5 h-5 fill-current translate-x-0.5" />
        )}
      </button>

      {/* Waveform & Info */}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-1 h-7 cursor-pointer" onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const clickX = e.clientX - rect.left;
          const pct = Math.max(0, Math.min(1, clickX / rect.width));
          if (audioRef.current && duration > 0) {
            audioRef.current.currentTime = pct * duration;
            setCurrentTime(pct * duration);
          }
        }}>
          {WAVEFORM_BARS.map((height, i) => {
            const barPct = (i / WAVEFORM_BARS.length) * 100;
            const isFilled = barPct <= progressPct;
            return (
              <span
                key={i}
                style={{ height: `${Math.max(15, (height / 65) * 100)}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  isFilled
                    ? isOwn
                      ? 'bg-white'
                      : 'bg-[var(--accent)]'
                    : isOwn
                    ? 'bg-white/35'
                    : 'bg-[var(--text-muted)]/30'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono-num">
          <span className={isOwn ? 'text-white/80' : 'text-[var(--text-muted)]'}>
            {isPlaying || currentTime > 0 ? formatTime(currentTime) : formatTime(effectiveDuration || 1)}
          </span>

          <div className="flex items-center gap-2">
            {isUnplayed && !isOwn && (
              <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse" />
            )}
            <button
              type="button"
              onClick={cycleSpeed}
              className={`px-1.5 py-0.5 rounded-md font-bold text-[10px] tracking-wider transition-colors cursor-pointer ${
                isOwn
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : 'bg-[var(--bg-subtle)] text-[var(--accent)] hover:bg-[var(--accent-soft)]'
              }`}
            >
              {speed}x
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
