import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCheck,
  Compass,
  ExternalLink,
  Film,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Moon,
  Palette,
  Sliders,
  Sparkles,
  Sun,
  Monitor,
  Volume2,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { APP_ACCENT_PRESETS, DEFAULT_ACCENT_COLOR, useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import {
  loadExtendedSettingsPrefs,
  saveExtendedSettingsPrefs,
  type AutoNightMode,
  type ChatListLines,
  type DistanceUnitMode,
  type ExtendedChatSettingsPrefs,
  type SwipeActionType,
} from '../../lib/settingsPrefs';
import type { ThemeMode, UserSettings } from '../../types/database';

interface ChatSettingsSectionProps {
  draft: Partial<UserSettings>;
  setDraft: React.Dispatch<React.SetStateAction<Partial<UserSettings>>>;
  onSaveDbSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onSelectTheme: (mode: ThemeMode) => void;
}

const ToggleSwitchRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  icon?: React.ReactNode;
}> = ({ label, checked, onChange, icon }) => (
  <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
    <span className="flex items-center gap-3 min-w-0">
      {icon && <span className="text-[var(--text-secondary)] shrink-0">{icon}</span>}
      <span className="text-sm font-medium text-[var(--text-primary)] truncate">{label}</span>
    </span>
    <span className="relative inline-flex shrink-0 items-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span className="w-11 h-6 rounded-full bg-[var(--bg-subtle-hover)] border border-[var(--border-hairline)] peer-checked:bg-[var(--accent)] peer-checked:border-[var(--accent)] transition-colors" />
      <span className="absolute start-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
    </span>
  </label>
);

export const ChatSettingsSection: React.FC<ChatSettingsSectionProps> = ({
  draft,
  setDraft,
  onSaveDbSettings,
  onSelectTheme,
}) => {
  const { profile } = useAuth();
  const { t, lang } = useLanguage();
  const { theme, accentColor, setAccentColor } = useTheme();
  const { showToast } = useToast();
  const userId = profile?.id ?? null;

  const [extChat, setExtChat] = useState<ExtendedChatSettingsPrefs>(
    () => loadExtendedSettingsPrefs(userId).chat,
  );

  useEffect(() => {
    setExtChat(loadExtendedSettingsPrefs(userId).chat);
  }, [userId]);

  const updateExtChat = (patch: Partial<ExtendedChatSettingsPrefs>, silent = false) => {
    const updated = saveExtendedSettingsPrefs(userId, (prev) => ({
      ...prev,
      chat: { ...prev.chat, ...patch },
    }));
    setExtChat(updated.chat);
    if (!silent) {
      showToast(t.common.savedSuccess, 'success');
    }
  };

  const themePresets: Array<{
    id: string;
    label: string;
    mode: ThemeMode;
    accent: string;
    wallpaper: string;
    bgFrom: string;
    bgTo: string;
  }> = [
    {
      id: 'classic',
      label: t.settings.chatThemeClassic,
      mode: 'light',
      accent: '#7c3aed',
      wallpaper: 'default',
      bgFrom: '#eef2ff',
      bgTo: '#dbeafe',
    },
    {
      id: 'day',
      label: t.settings.chatThemeDay,
      mode: 'light',
      accent: '#0ea5e9',
      wallpaper: 'ambient',
      bgFrom: '#e0f2fe',
      bgTo: '#f0f9ff',
    },
    {
      id: 'tinted',
      label: t.settings.chatThemeTinted,
      mode: 'dark',
      accent: '#8b5cf6',
      wallpaper: 'ambient',
      bgFrom: '#1e1b4b',
      bgTo: '#312e81',
    },
    {
      id: 'night',
      label: t.settings.chatThemeNight,
      mode: 'dark',
      accent: '#3b82f6',
      wallpaper: 'grid',
      bgFrom: '#0f172a',
      bgTo: '#1e293b',
    },
    {
      id: 'midnight',
      label: t.settings.chatThemeMidnight,
      mode: 'dark',
      accent: '#ec4899',
      wallpaper: 'midnight',
      bgFrom: '#09090b',
      bgTo: '#18181b',
    },
  ];

  const themeDisplay =
    theme === 'light'
      ? t.controls.themeLight
      : theme === 'dark'
      ? t.controls.themeDark
      : t.controls.themeSystem;

  const previewBubbleColor = draft.bubble_color || accentColor || DEFAULT_ACCENT_COLOR;
  const previewTextSize =
    draft.font_size === 'sm' ? 'text-xs' : draft.font_size === 'lg' ? 'text-[15px]' : 'text-[13.5px]';
  const previewWallpaperClass =
    draft.chat_wallpaper === 'ambient'
      ? 'chat-wallpaper-ambient'
      : draft.chat_wallpaper === 'grid'
      ? 'chat-wallpaper-grid'
      : draft.chat_wallpaper === 'midnight'
      ? 'chat-wallpaper-midnight'
      : '';

  const cornerRadiusPx = extChat.message_corner_radius;

  const applyPreset = (p: (typeof themePresets)[number]) => {
    onSelectTheme(p.mode);
    setAccentColor(p.accent);
    setDraft((d) => ({
      ...d,
      theme_mode: p.mode,
      bubble_color: p.accent,
      chat_wallpaper: p.wallpaper,
    }));
    showToast(t.common.savedSuccess, 'success');
  };

  return (
    <div className="space-y-5">
      {/* 1. LIVE TELEGRAM CHAT PREVIEW + COLOR THEME PRESETS */}
      <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
          <span>{t.settings.livePreviewTitle}</span>
          <span className="font-mono-num text-[11px] text-[var(--text-muted)]">{themeDisplay}</span>
        </div>

        <div
          className={`p-4 space-y-2.5 bg-[var(--bg-canvas)] transition-colors ${previewWallpaperClass} ${
            extChat.dim_wallpaper_dark ? 'dark:brightness-95' : ''
          }`}
        >
          {/* Incoming Message */}
          <div className="flex justify-start">
            <div
              style={{ borderRadius: `${cornerRadiusPx}px` }}
              className="max-w-[82%] px-3.5 py-2 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] shadow-xs"
            >
              <p className={`${previewTextSize} leading-relaxed`}>{t.settings.livePreviewIncoming}</p>
              {(draft.show_timestamps ?? true) && (
                <div className="text-[10px] text-[var(--text-muted)] text-end mt-1 font-mono-num">
                  {lang === 'fa' ? '۱۲:۴۰' : '12:40'}
                </div>
              )}
            </div>
          </div>

          {/* Outgoing Message with Reply Preview */}
          <div className="flex justify-end">
            <div
              style={{ backgroundColor: previewBubbleColor, borderRadius: `${cornerRadiusPx}px` }}
              className="max-w-[82%] px-3.5 py-2 text-white shadow-sm space-y-1.5"
            >
              <div className="rounded-lg bg-white/15 border-s-2 border-white/80 px-2 py-1 text-[11px]">
                <div className="font-semibold">{t.settings.chatPreviewReplySender}</div>
                <div className="opacity-85 truncate">{t.settings.chatPreviewReplySnippet}</div>
              </div>
              <p className={`${previewTextSize} leading-relaxed`}>{t.settings.livePreviewOutgoing}</p>
              {(draft.show_timestamps ?? true) && (
                <div className="text-[10px] text-white/80 flex items-center justify-end gap-1 font-mono-num">
                  <span>{lang === 'fa' ? '۱۲:۴۱' : '12:41'}</span>
                  {(draft.show_read_receipts ?? true) && <CheckCheck className="w-3.5 h-3.5" />}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Telegram Horizontal Color Theme Carousel */}
        <div className="p-4 border-t border-[var(--border-hairline)] space-y-2.5">
          <div className="text-xs font-semibold text-[var(--accent)] uppercase tracking-wider">
            {t.settings.chatThemePresetsSection}
          </div>
          <div className="grid grid-cols-5 gap-2">
            {themePresets.map((preset) => {
              const selected =
                accentColor.toLowerCase() === preset.accent.toLowerCase() && theme === preset.mode;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`rounded-2xl p-2 border flex flex-col items-center gap-1.5 cursor-pointer transition-all ${
                    selected
                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30 bg-[var(--accent-soft)]'
                      : 'border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div
                    className="w-full h-11 rounded-xl p-1.5 flex flex-col justify-between border border-black/10"
                    style={{ background: `linear-gradient(135deg, ${preset.bgFrom}, ${preset.bgTo})` }}
                  >
                    <span className="w-6 h-2 rounded-full bg-white/80 self-start" />
                    <span
                      className="w-7 h-2.5 rounded-full self-end"
                      style={{ backgroundColor: preset.accent }}
                    />
                  </div>
                  <span className="text-[11px] font-medium truncate max-w-full">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. APPEARANCE MODE, ACCENT COLOR & NIGHT SCHEDULE */}
      <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            {t.settings.themeLabel}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {([
              { id: 'light', label: t.controls.themeLight, icon: <Sun className="w-4 h-4" /> },
              { id: 'dark', label: t.controls.themeDark, icon: <Moon className="w-4 h-4" /> },
              { id: 'system', label: t.controls.themeSystem, icon: <Monitor className="w-4 h-4" /> },
            ] as { id: ThemeMode; label: string; icon: React.ReactNode }[]).map((m) => {
              const active = theme === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectTheme(m.id)}
                  aria-pressed={active}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                    active
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs'
                      : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle-hover)]'
                  }`}
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold inline-flex items-center gap-2">
                <Palette className="w-4 h-4 text-[var(--accent)]" />
                <span>{t.settings.appAccentColorLabel}</span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">{t.settings.appAccentColorHint}</p>
            </div>
            {accentColor.toLowerCase() !== DEFAULT_ACCENT_COLOR.toLowerCase() && (
              <button
                type="button"
                onClick={() => {
                  setAccentColor(DEFAULT_ACCENT_COLOR);
                  setDraft((d) => ({ ...d, bubble_color: DEFAULT_ACCENT_COLOR }));
                }}
                className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                {t.settings.resetAccentColor}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {APP_ACCENT_PRESETS.map((preset) => {
              const selected = accentColor.toLowerCase() === preset.color.toLowerCase();
              return (
                <button
                  key={preset.color}
                  type="button"
                  aria-label={preset.name}
                  title={preset.name}
                  onClick={() => {
                    setAccentColor(preset.color);
                    setDraft((d) => ({ ...d, bubble_color: preset.color }));
                  }}
                  style={{ backgroundColor: preset.color }}
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-white transition-transform cursor-pointer ${
                    selected
                      ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--accent)] scale-110 shadow-md'
                      : 'hover:scale-105'
                  }`}
                >
                  {selected && <Check className="w-4 h-4 drop-shadow" />}
                </button>
              );
            })}

            <label
              className="relative w-9 h-9 rounded-full border-2 border-dashed border-[var(--border-strong)] flex items-center justify-center cursor-pointer overflow-hidden hover:scale-105 transition-transform"
              title={t.settings.appAccentColorLabel}
            >
              <input
                type="color"
                value={accentColor}
                onChange={(e) => {
                  const next = e.target.value;
                  setAccentColor(next);
                  setDraft((d) => ({ ...d, bubble_color: next }));
                }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <span
                className="w-5 h-5 rounded-full border border-white/40 shadow-xs"
                style={{ backgroundColor: accentColor }}
              />
            </label>
          </div>
        </div>
      </section>

      {/* 3. BUBBLES, CORNERS, WALLPAPER & TYPOGRAPHY */}
      <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.bubbleColorLabel}</label>
            <input
              type="color"
              value={draft.bubble_color ?? accentColor}
              onChange={(e) => setDraft((d) => ({ ...d, bubble_color: e.target.value }))}
              className="w-full h-11 rounded-xl cursor-pointer bg-transparent border border-[var(--border-hairline)] p-1"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.bubbleShapeLabel}</label>
            <select
              value={draft.bubble_shape ?? 'rounded'}
              onChange={(e) => {
                const shape = e.target.value as UserSettings['bubble_shape'];
                setDraft((d) => ({ ...d, bubble_shape: shape }));
                updateExtChat(
                  { message_corner_radius: shape === 'pill' ? 22 : shape === 'sharp' ? 6 : 16 },
                  true,
                );
              }}
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="rounded">{t.settings.bubbleRounded}</option>
              <option value="pill">{t.settings.bubblePill}</option>
              <option value="sharp">{t.settings.bubbleSharp}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium">
              <label htmlFor="message-corners-range">{t.settings.chatMessageCornersLabel}</label>
              <span className="font-mono-num">{cornerRadiusPx}px</span>
            </div>
            <input
              id="message-corners-range"
              type="range"
              min="4"
              max="24"
              step="2"
              value={cornerRadiusPx}
              onChange={(e) => updateExtChat({ message_corner_radius: Number(e.target.value) }, true)}
              className="w-full accent-[var(--accent)] h-11"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.fontSizeLabel}</label>
            <select
              value={draft.font_size ?? 'md'}
              onChange={(e) =>
                setDraft((d) => ({ ...d, font_size: e.target.value as UserSettings['font_size'] }))
              }
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="sm">{t.settings.fontSmall}</option>
              <option value="md">{t.settings.fontMedium}</option>
              <option value="lg">{t.settings.fontLarge}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.wallpaperLabel}</label>
            <select
              value={draft.chat_wallpaper ?? 'default'}
              onChange={(e) => setDraft((d) => ({ ...d, chat_wallpaper: e.target.value }))}
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="default">{t.settings.wallpaperDefault}</option>
              <option value="ambient">{t.settings.wallpaperAmbient}</option>
              <option value="grid">{t.settings.wallpaperGrid}</option>
              <option value="midnight">{t.settings.wallpaperMidnight}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.typefaceLabel}</label>
            <select
              value={draft.typeface ?? 'dm-sans'}
              onChange={(e) => setDraft((d) => ({ ...d, typeface: e.target.value }))}
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="dm-sans">{t.settings.typefaceGeometric}</option>
              <option value="editorial">{t.settings.typefaceEditorial}</option>
              <option value="mono">{t.settings.typefaceMono}</option>
              <option value="classic">{t.settings.typefaceClassic}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium">
              <label htmlFor="glass-transparency-range">{t.settings.glassTransparencyLabel}</label>
              <span className="font-mono-num">
                {Math.round(Number(draft.glass_transparency ?? 0.72) * 100)}%
              </span>
            </div>
            <input
              id="glass-transparency-range"
              type="range"
              min="0.20"
              max="1.00"
              step="0.04"
              value={Number(draft.glass_transparency ?? 0.72)}
              onChange={(e) =>
                setDraft((d) => ({ ...d, glass_transparency: Number(e.target.value) }))
              }
              className="w-full accent-[var(--accent)] h-11"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.voiceSpeedLabel}</label>
            <select
              value={String(draft.voice_playback_speed ?? 1)}
              onChange={(e) =>
                setDraft((d) => ({ ...d, voice_playback_speed: Number(e.target.value) }))
              }
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="1">1x</option>
              <option value="1.5">1.5x</option>
              <option value="2">2x</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.chatAutoNightModeLabel}</label>
            <select
              value={extChat.auto_night_mode}
              onChange={(e) => updateExtChat({ auto_night_mode: e.target.value as AutoNightMode })}
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="disabled">{t.settings.chatAutoNightDisabled}</option>
              <option value="system">{t.settings.chatAutoNightSystem}</option>
              <option value="scheduled">{t.settings.chatAutoNightScheduled}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.photoQualityLabel}</label>
            <select
              value={draft.default_photo_quality ?? 'high'}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  default_photo_quality: e.target.value as UserSettings['default_photo_quality'],
                }))
              }
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="compressed">{t.settings.qualityCompressed}</option>
              <option value="high">{t.settings.qualityHigh}</option>
              <option value="original">{t.settings.qualityOriginal}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.videoQualityLabel}</label>
            <select
              value={draft.default_video_quality ?? '720p'}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  default_video_quality: e.target.value as UserSettings['default_video_quality'],
                }))
              }
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="360p">360p</option>
              <option value="480p">480p</option>
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
              <option value="4k">2K / 4K</option>
            </select>
          </div>
        </div>
      </section>

      {/* 4. STICKERS, EMOJI & ANIMATIONS */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.chatStickersSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            icon={<Sparkles className="w-4 h-4" />}
            label={t.settings.chatBigEmoji}
            checked={extChat.big_emoji}
            onChange={(checked) => updateExtChat({ big_emoji: checked })}
          />
          <ToggleSwitchRow
            icon={<Film className="w-4 h-4" />}
            label={t.settings.chatLoopStickers}
            checked={extChat.loop_stickers}
            onChange={(checked) => updateExtChat({ loop_stickers: checked })}
          />
          <ToggleSwitchRow
            icon={<Sliders className="w-4 h-4" />}
            label={t.settings.chatSuggestStickers}
            checked={extChat.suggest_stickers_by_emoji}
            onChange={(checked) => updateExtChat({ suggest_stickers_by_emoji: checked })}
          />
          <ToggleSwitchRow
            icon={<Zap className="w-4 h-4" />}
            label={t.settings.chatPowerSaving}
            checked={extChat.power_saving_animations}
            onChange={(checked) => updateExtChat({ power_saving_animations: checked })}
          />
          <ToggleSwitchRow
            icon={<Moon className="w-4 h-4" />}
            label={t.settings.chatDimWallpaperDark}
            checked={extChat.dim_wallpaper_dark}
            onChange={(checked) => updateExtChat({ dim_wallpaper_dark: checked })}
          />
        </section>
      </div>

      {/* 5. MEDIA, PLAYBACK & INPUT */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.chatMediaPlaybackSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            icon={<MessageSquare className="w-4 h-4" />}
            label={t.settings.chatSendByEnter}
            checked={extChat.send_by_enter}
            onChange={(checked) => updateExtChat({ send_by_enter: checked })}
          />
          <ToggleSwitchRow
            icon={<Mic className="w-4 h-4" />}
            label={t.settings.chatRaiseToSpeak}
            checked={extChat.raise_to_speak}
            onChange={(checked) => updateExtChat({ raise_to_speak: checked })}
          />
          <ToggleSwitchRow
            icon={<Film className="w-4 h-4" />}
            label={t.settings.videoAutoplayLabel}
            checked={Boolean(draft.video_autoplay)}
            onChange={(checked) => setDraft((d) => ({ ...d, video_autoplay: checked }))}
          />
          <ToggleSwitchRow
            icon={<ImageIcon className="w-4 h-4" />}
            label={t.settings.chatAutoplayGifs}
            checked={extChat.autoplay_gifs}
            onChange={(checked) => updateExtChat({ autoplay_gifs: checked })}
          />
          <ToggleSwitchRow
            icon={<Volume2 className="w-4 h-4" />}
            label={t.settings.chatStreamMedia}
            checked={extChat.stream_media}
            onChange={(checked) => updateExtChat({ stream_media: checked })}
          />
          <ToggleSwitchRow
            icon={<ExternalLink className="w-4 h-4" />}
            label={t.settings.chatInAppBrowser}
            checked={extChat.in_app_browser}
            onChange={(checked) => updateExtChat({ in_app_browser: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.showTimestampsLabel}
            checked={Boolean(draft.show_timestamps)}
            onChange={(checked) => setDraft((d) => ({ ...d, show_timestamps: checked }))}
          />
          <ToggleSwitchRow
            label={t.settings.showReadReceiptsLabel}
            checked={Boolean(draft.show_read_receipts)}
            onChange={(checked) => setDraft((d) => ({ ...d, show_read_receipts: checked }))}
          />
          <ToggleSwitchRow
            label={t.settings.showTypingLabel}
            checked={Boolean(draft.show_typing_indicators)}
            onChange={(checked) => setDraft((d) => ({ ...d, show_typing_indicators: checked }))}
          />
        </section>
      </div>

      {/* 6. CHAT LIST VIEW, SWIPE ACTION & UNITS */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.chatListSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.chatListLinesLabel}</label>
            <select
              value={String(extChat.chat_list_lines)}
              onChange={(e) =>
                updateExtChat({ chat_list_lines: Number(e.target.value) as ChatListLines })
              }
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="2">{t.settings.chatListLines2}</option>
              <option value="3">{t.settings.chatListLines3}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.settings.chatSwipeActionLabel}</label>
            <select
              value={extChat.swipe_action}
              onChange={(e) =>
                updateExtChat({ swipe_action: e.target.value as SwipeActionType })
              }
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="archive">{t.settings.chatSwipeArchive}</option>
              <option value="pin">{t.settings.chatSwipePin}</option>
              <option value="mute">{t.settings.chatSwipeMute}</option>
              <option value="delete">{t.settings.chatSwipeDelete}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium inline-flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>{t.settings.chatDistanceUnitsLabel}</span>
            </label>
            <select
              value={extChat.distance_units}
              onChange={(e) =>
                updateExtChat({ distance_units: e.target.value as DistanceUnitMode })
              }
              className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
            >
              <option value="auto">{t.settings.chatDistanceAuto}</option>
              <option value="km">{t.settings.chatDistanceKm}</option>
              <option value="mi">{t.settings.chatDistanceMi}</option>
            </select>
          </div>
        </section>
      </div>

      <button
        type="button"
        onClick={() =>
          void onSaveDbSettings({
            bubble_color: draft.bubble_color,
            bubble_shape: draft.bubble_shape,
            font_size: draft.font_size,
            chat_wallpaper: draft.chat_wallpaper,
            typeface: draft.typeface,
            glass_transparency: draft.glass_transparency,
            voice_playback_speed: draft.voice_playback_speed,
            default_photo_quality: draft.default_photo_quality,
            default_video_quality: draft.default_video_quality,
            show_timestamps: draft.show_timestamps,
            show_read_receipts: draft.show_read_receipts,
            show_typing_indicators: draft.show_typing_indicators,
            video_autoplay: draft.video_autoplay,
          })
        }
        className="w-full sm:w-auto min-h-[44px] px-6 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors"
      >
        {t.settings.saveSettings}
      </button>
    </div>
  );
};
