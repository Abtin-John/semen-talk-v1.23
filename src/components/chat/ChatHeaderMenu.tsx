import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  ChevronRight,
  Clock,
  Eraser,
  Gauge,
  Image as ImageIcon,
  LogOut,
  MoreVertical,
  Phone,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  Video,
} from 'lucide-react';
import {
  SLOW_MODE_OPTIONS,
  formatSlowModeDuration,
  type DisappearingTimerValue,
  type SlowModeSeconds,
} from '../../lib/telegramChat';
import { useLanguage } from '../../contexts/LanguageContext';

interface ChatHeaderMenuProps {
  mode: 'direct' | 'group' | 'channel';
  isMuted: boolean;
  showAddContact?: boolean;
  hasCustomWallpaper?: boolean;
  disappearingTimer?: DisappearingTimerValue;
  slowModeSeconds?: SlowModeSeconds;
  onToggleMute: () => void;
  onAddContact?: () => void;
  onSearchMessages?: () => void;
  onAudioCall?: () => void;
  onVideoCall?: () => void;
  onChangeDisappearingTimer?: (val: DisappearingTimerValue) => void;
  onChangeSlowMode?: (sec: SlowModeSeconds) => void;
  onPickWallpaperFile: (file: File) => void;
  onResetWallpaper?: () => void;
  onClearHistory?: () => void;
  onDeleteOrLeave: () => void;
}

export const ChatHeaderMenu: React.FC<ChatHeaderMenuProps> = ({
  mode,
  isMuted,
  showAddContact = false,
  hasCustomWallpaper = false,
  disappearingTimer = 'off',
  slowModeSeconds = 0,
  onToggleMute,
  onAddContact,
  onSearchMessages,
  onAudioCall,
  onVideoCall,
  onChangeDisappearingTimer,
  onChangeSlowMode,
  onPickWallpaperFile,
  onResetWallpaper,
  onClearHistory,
  onDeleteOrLeave,
}) => {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [subMenu, setSubMenu] = useState<'main' | 'disappearing' | 'slowmode'>('main');
  const rootRef = useRef<HTMLDivElement>(null);
  const wallpaperInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setSubMenu('main');
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const deleteLabel =
    mode === 'direct'
      ? t.chats.deleteChat
      : mode === 'group'
      ? t.chats.deleteAndLeaveGroup
      : t.chats.deleteAndLeaveChannel;

  const timerLabel = (val: DisappearingTimerValue) => {
    if (val === '24h') return t.chats.disappearing24h;
    if (val === '7d') return t.chats.disappearing7d;
    if (val === '1m') return t.chats.disappearing1m;
    return t.chats.disappearingOff;
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <input
        ref={wallpaperInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPickWallpaperFile(file);
          setOpen(false);
        }}
        className="sr-only"
      />

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t.chats.moreOptions}
        title={t.chats.moreOptions}
        className="w-10 h-10 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
      >
        <MoreVertical className="w-[18px] h-[18px]" />
      </button>

      {open && (
        <div className="absolute end-0 top-11 w-60 glass-elevated rounded-2xl border border-[var(--border-hairline)] shadow-xl py-1.5 z-40 text-xs">
          {subMenu === 'disappearing' && onChangeDisappearingTimer ? (
            <div className="py-1">
              <button
                type="button"
                onClick={() => setSubMenu('main')}
                className="w-full px-3.5 py-2 flex items-center gap-2 font-bold text-[var(--accent)] border-b border-[var(--border-hairline)] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4 ltr:rotate-180" />
                <span>{t.chats.disappearingMessages}</span>
              </button>
              {(['off', '24h', '7d', '1m'] as const).map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    onChangeDisappearingTimer(val);
                    setOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] text-start cursor-pointer ${
                    disappearingTimer === val ? 'text-[var(--accent)] font-bold' : ''
                  }`}
                >
                  <span>{timerLabel(val)}</span>
                  {disappearingTimer === val && <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />}
                </button>
              ))}
            </div>
          ) : subMenu === 'slowmode' && onChangeSlowMode ? (
            <div className="py-1">
              <button
                type="button"
                onClick={() => setSubMenu('main')}
                className="w-full px-3.5 py-2 flex items-center gap-2 font-bold text-[var(--accent)] border-b border-[var(--border-hairline)] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4 ltr:rotate-180" />
                <span>{t.chats.slowModeLabel}</span>
              </button>
              {SLOW_MODE_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    onChangeSlowMode(sec);
                    setOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] text-start cursor-pointer ${
                    slowModeSeconds === sec ? 'text-[var(--accent)] font-bold' : ''
                  }`}
                >
                  <span>{formatSlowModeDuration(sec, lang)}</span>
                  {slowModeSeconds === sec && <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />}
                </button>
              ))}
            </div>
          ) : (
            <>
              {onSearchMessages && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchMessages();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <span>{t.chats.searchInChat}</span>
                </button>
              )}

              {mode === 'direct' && onAudioCall && (
                <button
                  type="button"
                  onClick={() => {
                    onAudioCall();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                >
                  <Phone className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                  <span>{t.chats.audioCall}</span>
                </button>
              )}

              {mode === 'direct' && onVideoCall && (
                <button
                  type="button"
                  onClick={() => {
                    onVideoCall();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                >
                  <Video className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                  <span>{t.chats.videoCall}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onToggleMute();
                  setOpen(false);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
              >
                {isMuted ? (
                  <Bell className="w-4 h-4 text-[var(--accent)] shrink-0" />
                ) : (
                  <BellOff className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                )}
                <span>{isMuted ? t.chats.unmuteChat : t.chats.muteChat}</span>
              </button>

              {mode === 'direct' && onChangeDisappearingTimer && (
                <button
                  type="button"
                  onClick={() => setSubMenu('disappearing')}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Clock className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                    <span>{t.chats.disappearingMessages}</span>
                  </span>
                  <span className="text-[11px] text-[var(--accent)] font-medium">
                    {timerLabel(disappearingTimer)}
                  </span>
                </button>
              )}

              {mode === 'group' && onChangeSlowMode && (
                <button
                  type="button"
                  onClick={() => setSubMenu('slowmode')}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Gauge className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                    <span>{t.chats.slowModeLabel}</span>
                  </span>
                  <span className="text-[11px] text-[var(--accent)] font-medium">
                    {formatSlowModeDuration(slowModeSeconds, lang)}
                  </span>
                </button>
              )}

              {mode === 'direct' && showAddContact && onAddContact && (
                <button
                  type="button"
                  onClick={() => {
                    onAddContact();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <span>{t.contacts.addContact}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => wallpaperInputRef.current?.click()}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                <span>{t.chats.changeWallpaper}</span>
              </button>

              {hasCustomWallpaper && onResetWallpaper && (
                <button
                  type="button"
                  onClick={() => {
                    onResetWallpaper();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start text-[var(--text-secondary)] cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>{t.chats.resetWallpaper}</span>
                </button>
              )}

              {onClearHistory && (
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                >
                  <Eraser className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                  <span>{t.chats.clearHistory}</span>
                </button>
              )}

              <div className="my-1 border-t border-[var(--border-hairline)]" />

              <button
                type="button"
                onClick={() => {
                  onDeleteOrLeave();
                  setOpen(false);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-rose-500/10 text-rose-500 font-medium text-start cursor-pointer"
              >
                {mode === 'direct' ? (
                  <Trash2 className="w-4 h-4 shrink-0" />
                ) : (
                  <LogOut className="w-4 h-4 shrink-0" />
                )}
                <span>{deleteLabel}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
