import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  CloudOff,
  Download,
  ExternalLink,
  FileText,
  HardDriveDownload,
  Info,
  MapPin,
  Music,
  Navigation,
  Radio,
  SmilePlus,
  UserRound,
} from 'lucide-react';
import { shouldAutoDownloadMedia, type StorageBucket } from '../../lib/storage';
import { useCachedMedia } from '../../hooks/useCachedMedia';
import { EMOJI_TOKEN_REGEX } from '../../lib/telegramChat';
import { AppleEmoji } from './AppleEmoji';
import { TelegramMapView } from './TelegramMapView';
import { TelegramMediaLightbox } from './TelegramMediaLightbox';
import { TelegramVoicePlayer } from './TelegramVoicePlayer';
import { useLanguage } from '../../contexts/LanguageContext';
import type { MessageAttachment, MessageReaction, UserSettings } from '../../types/database';

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏'] as const;

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface LocationPayload {
  lat: number;
  lng: number;
  label: string;
  isLive?: boolean;
  liveUntil?: string | null;
}

export interface PollOptionItem {
  id: string;
  text: string;
  voterIds: string[];
}

export interface PollPayload {
  question: string;
  options: PollOptionItem[];
  isAnonymous: boolean;
  allowsMultipleAnswers: boolean;
  isQuiz: boolean;
  correctOptionId?: string | null;
  explanation?: string | null;
  hideResultsUntilVote?: boolean;
}

export interface ContactSharePayload {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  personal_status?: string;
}

export function extractLocationPayload(
  type: string,
  payload: unknown,
  fallbackBody?: string,
): LocationPayload | null {
  if (type !== 'location') return null;
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const lat = Number(record.lat);
    const lng = Number(record.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const label =
        typeof record.label === 'string' && record.label.trim()
          ? record.label.trim()
          : fallbackBody || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      const isLive = Boolean(record.isLive ?? record.is_live);
      const liveUntil =
        typeof record.liveUntil === 'string'
          ? record.liveUntil
          : typeof record.live_until === 'string'
          ? record.live_until
          : null;
      return { lat, lng, label, isLive, liveUntil };
    }
  }
  return null;
}

export function extractPollPayload(type: string, payload: unknown): PollPayload | null {
  if (type !== 'poll' || !payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const rawPoll = (record.poll && typeof record.poll === 'object' ? record.poll : record) as Record<
    string,
    unknown
  >;
  if (typeof rawPoll.question !== 'string' || !Array.isArray(rawPoll.options)) return null;
  const options: PollOptionItem[] = rawPoll.options
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
    .map((o, i) => ({
      id: typeof o.id === 'string' ? o.id : `opt-${i}`,
      text: typeof o.text === 'string' ? o.text : '',
      voterIds: Array.isArray(o.voterIds)
        ? o.voterIds.filter((v): v is string => typeof v === 'string')
        : [],
    }))
    .filter((o) => o.text.trim().length > 0);
  if (options.length < 2) return null;
  return {
    question: rawPoll.question,
    options,
    isAnonymous: Boolean(rawPoll.isAnonymous),
    allowsMultipleAnswers: Boolean(rawPoll.allowsMultipleAnswers),
    isQuiz: Boolean(rawPoll.isQuiz),
    correctOptionId: typeof rawPoll.correctOptionId === 'string' ? rawPoll.correctOptionId : null,
    explanation: typeof rawPoll.explanation === 'string' ? rawPoll.explanation : null,
    hideResultsUntilVote: Boolean(rawPoll.hideResultsUntilVote),
  };
}

export function extractContactSharePayload(payload: unknown): ContactSharePayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  if (record.kind !== 'contact' || !record.contact || typeof record.contact !== 'object') return null;
  const c = record.contact as Record<string, unknown>;
  if (typeof c.user_id !== 'string' || typeof c.username !== 'string') return null;
  return {
    user_id: c.user_id,
    username: c.username,
    display_name: typeof c.display_name === 'string' && c.display_name ? c.display_name : c.username,
    avatar_url: typeof c.avatar_url === 'string' ? c.avatar_url : null,
    personal_status: typeof c.personal_status === 'string' ? c.personal_status : undefined,
  };
}

const LAUGH_EMOJIS = new Set(['😂', '🤣', '😹', '😆', '😄', '😁', '😜', '🤪', '😝', '😸', '🤭']);
const HEART_EMOJIS = new Set([
  '❤️', '❤', '🩷', '🩵', '💜', '💙', '💚', '💛', '🧡', '🤍', '🖤',
  '💖', '💗', '💓', '💞', '💕', '💘', '💝', '❤️‍🔥', '🫶', '😍', '🥰', '😘',
]);
const FIRE_EMOJIS = new Set(['🔥', '⚡', '💥', '✨', '🌟', '⭐', '🚀', '🎉', '🥳', '🪩', '🎆', '🎇', '🐦‍🔥']);
const CRY_EMOJIS = new Set(['😭', '😢', '🥺', '🥹', '😞', '😔', '😿']);
const CLAP_EMOJIS = new Set(['👏', '🙌', '👍', '👎', '🤝', '✌️', '🤞', '👌', '🤙', '💪', '🙏', '🫡', '🥂', '🍻']);
const WOW_EMOJIS = new Set(['🤯', '😮', '😲', '😱', '🫨', '🫠', '🤔', '👀', '😎', '🤩', '😏', '🙃']);

export function getEmojiMotionClass(emoji: string): string {
  const clean = emoji.replace(/\uFE0F/g, '');
  if (LAUGH_EMOJIS.has(emoji) || LAUGH_EMOJIS.has(clean)) return 'emoji-motion-laugh';
  if (HEART_EMOJIS.has(emoji) || HEART_EMOJIS.has(clean)) return 'emoji-motion-heart';
  if (FIRE_EMOJIS.has(emoji) || FIRE_EMOJIS.has(clean)) return 'emoji-motion-fire';
  if (CRY_EMOJIS.has(emoji) || CRY_EMOJIS.has(clean)) return 'emoji-motion-cry';
  if (CLAP_EMOJIS.has(emoji) || CLAP_EMOJIS.has(clean)) return 'emoji-motion-clap';
  if (WOW_EMOJIS.has(emoji) || WOW_EMOJIS.has(clean)) return 'emoji-motion-wow';
  return 'emoji-motion-default';
}

export function isPureEmojiMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const withoutSpaces = trimmed.replace(/\s+/g, '');
  const matches = withoutSpaces.match(EMOJI_TOKEN_REGEX);
  if (!matches || matches.length === 0 || matches.length > 3) return false;
  return matches.join('') === withoutSpaces;
}

export function renderEmojiAwareText(
  text: string,
  isIncomingNew = false,
  enableBigEmoji = true,
): React.ReactNode {
  if (!text) return null;
  if (enableBigEmoji && isPureEmojiMessage(text)) {
    const tokens = text.trim().match(EMOJI_TOKEN_REGEX) ?? [text.trim()];
    const count = tokens.length;
    const sizeClass =
      count === 1
        ? 'w-20 h-20 sm:w-24 sm:h-24'
        : count === 2
        ? 'w-16 h-16 sm:w-[70px] sm:h-[70px]'
        : 'w-12 h-12 sm:w-14 sm:h-14';
    const fallbackTextClass =
      count === 1
        ? 'text-[4.5rem] sm:text-[5.25rem]'
        : count === 2
        ? 'text-[3.5rem] sm:text-[4rem]'
        : 'text-[2.75rem] sm:text-[3.1rem]';

    return (
      <span
        className={`inline-flex items-center gap-2 py-1 select-none ${isIncomingNew ? 'emoji-incoming-motion' : ''}`}
      >
        {tokens.map((tok, i) => (
          <span
            key={`${i}-${tok}`}
            className="inline-flex items-center justify-center emoji-incoming-motion"
            style={{ animationDelay: `${i * 75}ms` }}
          >
            <span
              className={`inline-flex items-center justify-center drop-shadow-[0_6px_14px_rgba(0,0,0,0.2)] transition-transform duration-200 hover:scale-110 active:scale-95 ${getEmojiMotionClass(tok)}`}
              style={{ animationDelay: `${i * 140}ms` }}
            >
              <AppleEmoji
                emoji={tok}
                sizeClass={sizeClass}
                fallbackTextClass={fallbackTextClass}
                eager
              />
            </span>
          </span>
        ))}
      </span>
    );
  }

  const parts = text.split(EMOJI_TOKEN_REGEX);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) => {
    if (!part) return null;
    if (idx % 2 === 1) {
      return (
        <AppleEmoji
          key={idx}
          emoji={part}
          sizeClass="w-[1.24em] h-[1.24em]"
          className={`mx-[0.03em] ${isIncomingNew ? 'emoji-incoming-motion' : ''}`}
        />
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function formatLiveRemaining(liveUntil: string | null | undefined, nowMs: number, isFa: boolean): { active: boolean; text: string } {
  if (!liveUntil) {
    return { active: true, text: isFa ? 'موقعیت زنده' : 'Live Location' };
  }
  const diffMs = new Date(liveUntil).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) {
    return { active: false, text: isFa ? 'اشتراک زنده پایان یافت' : 'Live sharing ended' };
  }
  const mins = Math.ceil(diffMs / 60000);
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return {
      active: true,
      text: isFa
        ? remMins > 0
          ? `زنده · ${hours} ساعت و ${remMins} د`
          : `زنده · ${hours} ساعت مانده`
        : remMins > 0
        ? `Live · ${hours}h ${remMins}m`
        : `Live · ${hours}h left`,
    };
  }
  return {
    active: true,
    text: isFa ? `زنده · ${mins} دقیقه مانده` : `Live · ${mins}m left`,
  };
}

export const MessageLocationCard: React.FC<{
  location: LocationPayload;
  isOwn?: boolean;
}> = ({ location }) => {
  const { lang, t } = useLanguage();
  const isFa = lang === 'fa';
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!location.isLive) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [location.isLive]);

  const liveStatus = location.isLive ? formatLiveRemaining(location.liveUntil, nowMs, isFa) : null;
  const isLiveActive = Boolean(location.isLive && liveStatus?.active);
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${location.lat},${location.lng}`)}`;
  const googleDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${location.lat},${location.lng}`)}`;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-[260px] sm:w-[300px] rounded-[20px] overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)]/95 backdrop-blur-xl shadow-md transition-all hover:shadow-lg text-[var(--text-primary)]"
    >
      <a
        href={googleMapsUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="block relative group cursor-pointer"
        aria-label={isFa ? 'باز کردن در گوگل مپ' : 'Open in Google Maps'}
      >
        <TelegramMapView
          lat={location.lat}
          lng={location.lng}
          isLive={isLiveActive}
          interactive={false}
          className="w-full h-36 sm:h-40"
        />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/45 via-black/15 to-transparent" />

        {liveStatus && (
          <div
            className={`absolute top-2.5 start-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-semibold backdrop-blur-md shadow-sm ${
              isLiveActive
                ? 'bg-emerald-500/90 text-white'
                : 'bg-black/60 text-white/85'
            }`}
          >
            {isLiveActive ? (
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            ) : (
              <Radio className="w-3 h-3" />
            )}
            <span>{liveStatus.text}</span>
          </div>
        )}

        <div className="absolute top-2.5 end-2.5 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/55 backdrop-blur-md text-white text-[10px] font-semibold shadow-sm group-hover:bg-[var(--accent)] transition-colors">
          <span>Google Maps</span>
          <ExternalLink className="w-3 h-3" />
        </div>
      </a>

      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-0 flex-1 group"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className={`w-3.5 h-3.5 shrink-0 ${isLiveActive ? 'text-emerald-500' : 'text-[var(--accent)]'}`} />
            <span className="font-semibold text-[13px] truncate group-hover:text-[var(--accent)] transition-colors">
              {location.label}
            </span>
          </div>
          <div className="text-[11px] font-mono-num text-[var(--text-muted)] truncate mt-0.5">
            {location.lat.toFixed(5)}, {location.lng.toFixed(5)} · {t.chats.openMap}
          </div>
        </a>

        <a
          href={googleDirectionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={isFa ? 'مسیریابی در گوگل مپ' : 'Directions in Google Maps'}
          aria-label={isFa ? 'مسیریابی در گوگل مپ' : 'Directions in Google Maps'}
          className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white flex items-center justify-center shrink-0 transition-colors"
        >
          <Navigation className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
};

export const MessageContactCard: React.FC<{
  contact: ContactSharePayload;
  isOwn?: boolean;
  onInspectContact?: (contact: ContactSharePayload) => void;
}> = ({ contact, isOwn = false, onInspectContact }) => {
  const { t } = useLanguage();
  const displayName = contact.display_name || contact.username;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onInspectContact?.(contact);
      }}
      className={`w-full min-w-[210px] flex items-center gap-3 px-3 py-2.5 rounded-2xl text-start transition-colors mb-1 cursor-pointer ${
        isOwn
          ? 'bg-white/15 text-white hover:bg-white/25'
          : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]'
      }`}
    >
      <div
        className={`w-11 h-11 rounded-full flex items-center justify-center font-bold text-sm overflow-hidden shrink-0 ${
          isOwn ? 'bg-white/20 text-white' : 'bg-[var(--accent-soft)] text-[var(--accent)]'
        }`}
      >
        {contact.avatar_url ? (
          <img src={contact.avatar_url} alt={displayName} className="w-full h-full object-cover" />
        ) : (
          <UserRound className="w-5 h-5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className={`text-[10px] font-semibold uppercase tracking-wide ${isOwn ? 'text-white/75' : 'text-[var(--accent)]'}`}>
          {t.chats.sharedContactBadge}
        </div>
        <div className="text-[13.5px] font-bold truncate">{displayName}</div>
        <div className={`text-[11px] font-mono-num truncate ${isOwn ? 'text-white/80' : 'text-[var(--text-muted)]'}`} dir="ltr">
          @{contact.username}
        </div>
      </div>
      <span
        className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold shrink-0 ${
          isOwn ? 'bg-white/20 text-white' : 'bg-[var(--bg-surface-elevated)] text-[var(--accent)] border border-[var(--border-hairline)]'
        }`}
      >
        {t.chats.viewContactProfile}
      </span>
    </button>
  );
};

export const MessagePollCard: React.FC<{
  poll: PollPayload;
  currentUserId: string;
  isOwn?: boolean;
  onVote: (selectedOptionIds: string[]) => void;
}> = ({ poll, currentUserId, isOwn = false, onVote }) => {
  const { t } = useLanguage();
  const existingSelectedIds = poll.options
    .filter((opt) => opt.voterIds.includes(currentUserId))
    .map((opt) => opt.id);
  const hasVoted = existingSelectedIds.length > 0;
  const [pendingMulti, setPendingMulti] = useState<string[]>(existingSelectedIds);

  useEffect(() => {
    setPendingMulti(existingSelectedIds);
  }, [poll.options, currentUserId]);

  const uniqueVoters = new Set<string>();
  let totalOptionVotes = 0;
  for (const opt of poll.options) {
    totalOptionVotes += opt.voterIds.length;
    for (const v of opt.voterIds) uniqueVoters.add(v);
  }
  const totalVoters = uniqueVoters.size;
  const showResults = !poll.hideResultsUntilVote || hasVoted;

  const badgeText = poll.isQuiz
    ? t.chats.pollQuizBadge
    : poll.allowsMultipleAnswers
    ? t.chats.pollMultipleBadge
    : poll.isAnonymous
    ? t.chats.pollAnonymousBadge
    : t.chats.pollPublicBadge;

  const handleOptionClick = (optId: string) => {
    if (poll.isQuiz && hasVoted) return;
    if (poll.allowsMultipleAnswers) {
      setPendingMulti((prev: string[]) =>
        prev.includes(optId) ? prev.filter((id) => id !== optId) : [...prev, optId],
      );
      return;
    }
    if (existingSelectedIds.includes(optId)) return;
    onVote([optId]);
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="min-w-[235px] sm:min-w-[265px] max-w-full space-y-2.5 py-0.5"
    >
      <div className="space-y-1">
        <div
          className={`inline-flex items-center gap-1.5 text-[10.5px] font-semibold ${
            isOwn ? 'text-white/80' : 'text-[var(--accent)]'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>{badgeText}</span>
        </div>
        <div dir="auto" className="text-[14px] font-bold leading-snug">
          {poll.question}
        </div>
      </div>

      <div className="space-y-1.5">
        {poll.options.map((opt) => {
          const isSelected = poll.allowsMultipleAnswers
            ? pendingMulti.includes(opt.id)
            : existingSelectedIds.includes(opt.id);
          const count = opt.voterIds.length;
          const pct =
            totalOptionVotes > 0 ? Math.round((count / totalOptionVotes) * 100) : 0;
          const isCorrect = poll.isQuiz && hasVoted && poll.correctOptionId === opt.id;
          const isWrongSelected =
            poll.isQuiz && hasVoted && existingSelectedIds.includes(opt.id) && poll.correctOptionId !== opt.id;

          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleOptionClick(opt.id)}
              className={`relative w-full overflow-hidden rounded-xl px-3 py-2 text-start text-xs transition-all cursor-pointer border ${
                isCorrect
                  ? 'border-emerald-400 bg-emerald-500/20'
                  : isWrongSelected
                  ? 'border-rose-400 bg-rose-500/20'
                  : isSelected
                  ? isOwn
                    ? 'border-white/70 bg-white/20'
                    : 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : isOwn
                  ? 'border-white/20 bg-white/10 hover:bg-white/15'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)]'
              }`}
            >
              {showResults && (
                <span
                  style={{ width: `${pct}%` }}
                  className={`absolute inset-y-0 start-0 transition-all duration-300 pointer-events-none ${
                    isCorrect
                      ? 'bg-emerald-500/25'
                      : isWrongSelected
                      ? 'bg-rose-500/25'
                      : isOwn
                      ? 'bg-white/20'
                      : 'bg-[var(--accent)]/18'
                  }`}
                />
              )}
              <div className="relative flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      isCorrect
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : isWrongSelected
                        ? 'bg-rose-500 border-rose-500 text-white'
                        : isSelected
                        ? isOwn
                          ? 'bg-white border-white text-[var(--accent)]'
                          : 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : isOwn
                        ? 'border-white/55'
                        : 'border-[var(--text-muted)]'
                    }`}
                  >
                    {(isSelected || isCorrect) && <Check className="w-2.5 h-2.5" />}
                  </span>
                  <span dir="auto" className="font-medium truncate">
                    {opt.text}
                  </span>
                </div>
                {showResults && (
                  <span className="font-mono-num text-[11px] font-bold shrink-0">
                    {pct}%
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {poll.allowsMultipleAnswers && pendingMulti.length > 0 && (
        <button
          type="button"
          onClick={() => onVote(pendingMulti)}
          className={`w-full py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
            isOwn
              ? 'bg-white text-[var(--accent)] hover:bg-white/90'
              : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
          }`}
        >
          {t.chats.pollVoteBtn}
        </button>
      )}

      {poll.isQuiz && hasVoted && poll.explanation && (
        <div
          className={`flex items-start gap-1.5 p-2 rounded-xl text-[11px] leading-relaxed ${
            isOwn ? 'bg-black/20 text-white/90' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span dir="auto">{poll.explanation}</span>
        </div>
      )}

      <div
        className={`flex items-center justify-between text-[10.5px] font-mono-num ${
          isOwn ? 'text-white/75' : 'text-[var(--text-muted)]'
        }`}
      >
        <span>
          {totalVoters} {t.chats.pollVotesCount}
        </span>
        {poll.isQuiz && hasVoted && (
          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
            <CheckCircle2 className="w-3 h-3" />
            {t.chats.pollCorrectBadge}
          </span>
        )}
      </div>
    </div>
  );
};

export const CircularVideoNote: React.FC<{
  src: string;
  durationHint?: number | null;
  onPlayStart?: () => void;
}> = ({ src, durationHint = null, onPlayStart }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(() =>
    durationHint && Number.isFinite(durationHint) && durationHint > 0 ? durationHint : 0,
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handleTap = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      onPlayStart?.();
      vid.muted = false;
      setIsMuted(false);
      vid.play().catch(() => {});
      setIsPlaying(true);
      setIsExpanded(true);
    } else {
      vid.pause();
      setIsPlaying(false);
      setIsExpanded(false);
    }
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setCurrentTime(vid.currentTime);
    const knownDuration =
      Number.isFinite(vid.duration) && vid.duration > 0
        ? vid.duration
        : duration > 0
        ? duration
        : durationHint && durationHint > 0
        ? durationHint
        : 0;
    if (Number.isFinite(vid.duration) && vid.duration > 0) {
      setDuration(vid.duration);
    }
    if (knownDuration > 0) {
      setProgress(Math.min(100, (vid.currentTime / knownDuration) * 100));
    }
  };

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
      setDuration(vid.duration);
    }
  };

  const circumference = 2 * Math.PI * 48;
  const strokeDashoffset = circumference - (progress / 100) * circumference;
  const effectiveDuration = duration > 0 ? duration : durationHint && durationHint > 0 ? durationHint : 5;
  const displayTime = isPlaying ? formatTime(currentTime) : formatTime(effectiveDuration);

  return (
    <div
      onClick={handleTap}
      className={`relative rounded-full cursor-pointer group flex items-center justify-center transition-all duration-300 select-none ${
        isExpanded ? 'w-56 h-56 sm:w-64 sm:h-64 my-2' : 'w-40 h-40 sm:w-48 sm:h-48 my-1'
      }`}
    >
      <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 108 108">
        <circle
          cx="54"
          cy="54"
          r="48"
          fill="none"
          stroke="rgba(255,255,255,0.25)"
          strokeWidth="3.5"
        />
        <circle
          cx="54"
          cy="54"
          r="48"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3.5"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          className="transition-all duration-100"
        />
      </svg>
      <div className="w-[calc(100%-10px)] h-[calc(100%-10px)] rounded-full overflow-hidden bg-black relative shadow-lg">
        <video
          ref={videoRef}
          src={src}
          muted={isMuted}
          playsInline
          loop
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onEnded={() => setIsPlaying(false)}
          className="w-full h-full object-cover scale-105 group-hover:scale-100 transition-transform"
        />
        <div className="absolute inset-0 bg-black/25 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center text-xs backdrop-blur-md mb-1">
            {isMuted ? '🔊' : '⏸️'}
          </div>
        </div>
        <div className="absolute bottom-3 inset-x-0 flex justify-center pointer-events-none">
          <span className="px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-mono-num backdrop-blur-md shadow-sm">
            {displayTime}
          </span>
        </div>
      </div>
    </div>
  );
};

interface LightboxSelection {
  url: string;
  mediaType: 'photo' | 'video';
  fileName: string;
  fileSize?: number;
  isCachedLocally?: boolean;
  retentionLabel?: string | null;
  onDownloadClick?: () => void;
}

const CachedAttachmentItem: React.FC<{
  att: MessageAttachment;
  isOwn: boolean;
  videoAutoplay: boolean;
  userSettings: UserSettings | null;
  revealed: boolean;
  onReveal: (id: string) => void;
  onOpenLightbox: (item: LightboxSelection) => void;
}> = ({
  att,
  isOwn,
  videoAutoplay,
  userSettings,
  revealed,
  onReveal,
  onOpenLightbox,
}) => {
  const { t, lang } = useLanguage();
  const bucket = (att.storage_bucket || 'chat-media') as StorageBucket;
  const isAudioFile = att.mime_type?.toLowerCase().startsWith('audio/');
  const isStreamable =
    att.media_category === 'photo' ||
    att.media_category === 'video' ||
    att.media_category === 'circular_video' ||
    att.media_category === 'voice' ||
    isAudioFile;

  const shouldAuto =
    shouldAutoDownloadMedia(att.file_size_bytes, userSettings) && isStreamable;
  const isRevealedOrAuto = revealed || shouldAuto;

  const {
    displayUrl,
    isCachedLocally,
    isExpiredOnServer,
    isAvailable,
    isCachingNow,
    retention,
    saveToDevice,
  } = useCachedMedia({
    bucket,
    storagePath: att.storage_path,
    signedUrl: att.signed_url,
    createdAt: att.created_at,
    isExpired: att.is_expired,
    mediaCategory: att.media_category,
    mimeType: att.mime_type,
    fileName: att.file_name,
    autoCache: isRevealedOrAuto,
    lang,
  });

  // Expired on server AND never saved locally on this device
  if (!isAvailable && isExpiredOnServer) {
    return (
      <div
        className={`flex items-start gap-2.5 px-3 py-2.5 rounded-2xl text-xs border ${
          isOwn
            ? 'bg-black/20 border-white/15 text-white/80'
            : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-muted)]'
        }`}
      >
        <CloudOff className="w-4 h-4 shrink-0 mt-0.5 opacity-80" />
        <div className="min-w-0">
          <div className="font-semibold truncate">{t.chats.mediaExpiredTitle}</div>
          <div className="text-[10.5px] opacity-80 truncate">{att.file_name}</div>
          <div className="text-[10px] opacity-75 mt-0.5 leading-snug">
            {t.chats.mediaExpiredDesc}
          </div>
        </div>
      </div>
    );
  }

  if (!displayUrl) {
    return (
      <div
        className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs ${
          isOwn ? 'bg-white/15 text-white' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
        }`}
      >
        <FileText className="w-4 h-4 shrink-0" />
        <span className="truncate">{att.file_name}</span>
      </div>
    );
  }

  // Require manual tap when auto-download is off AND not yet cached locally
  if (isStreamable && !isCachedLocally && !revealed && !shouldAuto) {
    return (
      <button
        type="button"
        onClick={() => {
          onReveal(att.id);
          void saveToDevice();
        }}
        className={`flex items-center justify-between gap-2.5 w-full px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
          isOwn
            ? 'bg-white/15 text-white hover:bg-white/25'
            : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Download className="w-4 h-4 shrink-0" />
          <div className="min-w-0 text-start">
            <div className="truncate font-medium">
              {t.chats.loadMediaBtn}: {att.file_name}
            </div>
            <div className={`text-[10px] font-mono-num ${isOwn ? 'text-white/75' : 'text-[var(--text-muted)]'}`}>
              {formatFileSize(att.file_size_bytes)}
              {retention && !retention.expired ? ` · ${retention.label}` : ''}
            </div>
          </div>
        </div>
      </button>
    );
  }

  const renderStatusFooter = () => {
    if (!retention && !isCachedLocally) return null;
    return (
      <div
        className={`flex items-center justify-between gap-2 px-1 pt-1 text-[10px] ${
          isOwn ? 'text-white/75' : 'text-[var(--text-muted)]'
        }`}
      >
        {isCachedLocally ? (
          <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
            <CheckCircle2 className="w-3 h-3 shrink-0" />
            <span>{t.chats.mediaSavedOnDevice}</span>
          </span>
        ) : retention && !retention.expired ? (
          <span className="inline-flex items-center gap-1 font-mono-num">
            <Clock className={`w-3 h-3 shrink-0 ${retention.urgent ? 'text-amber-400' : ''}`} />
            <span>{retention.label}</span>
          </span>
        ) : (
          <span />
        )}

        {!isCachedLocally && !isExpiredOnServer && (
          <button
            type="button"
            disabled={isCachingNow}
            onClick={(e) => {
              e.stopPropagation();
              void saveToDevice();
            }}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
              isOwn
                ? 'bg-white/15 hover:bg-white/25 text-white'
                : 'bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[var(--accent)]'
            }`}
          >
            <HardDriveDownload className="w-3 h-3" />
            <span>{isCachingNow ? t.chats.savingToDevice : t.chats.saveToDeviceBtn}</span>
          </button>
        )}
      </div>
    );
  };

  if (att.media_category === 'photo') {
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            void saveToDevice();
            onOpenLightbox({
              url: displayUrl,
              mediaType: 'photo',
              fileName: att.file_name,
              fileSize: att.file_size_bytes,
              isCachedLocally,
              retentionLabel: retention?.label ?? null,
              onDownloadClick: () => void saveToDevice(),
            });
          }}
          className="block rounded-2xl overflow-hidden max-w-full cursor-pointer shadow-sm hover:opacity-95 transition-opacity"
        >
          <img
            src={displayUrl}
            alt={att.file_name}
            className="max-h-72 w-auto object-cover rounded-2xl"
            loading="lazy"
          />
        </button>
        {renderStatusFooter()}
      </div>
    );
  }

  if (att.media_category === 'circular_video') {
    return (
      <div>
        <div className="flex justify-center">
          <CircularVideoNote
            src={displayUrl}
            durationHint={att.duration_seconds}
            onPlayStart={() => void saveToDevice()}
          />
        </div>
        {renderStatusFooter()}
      </div>
    );
  }

  if (att.media_category === 'video') {
    return (
      <div>
        <div
          onClick={() => {
            void saveToDevice();
            onOpenLightbox({
              url: displayUrl,
              mediaType: 'video',
              fileName: att.file_name,
              fileSize: att.file_size_bytes,
              isCachedLocally,
              retentionLabel: retention?.label ?? null,
              onDownloadClick: () => void saveToDevice(),
            });
          }}
          className="relative group cursor-pointer max-w-full rounded-2xl overflow-hidden bg-black shadow-sm"
        >
          <video
            src={displayUrl}
            muted={videoAutoplay}
            playsInline
            className="max-h-72 w-full object-cover"
          />
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <div className="px-3 py-1.5 rounded-full bg-black/75 text-white text-xs font-semibold backdrop-blur-md">
              {t.chats.openMap || 'Open Fullscreen'}
            </div>
          </div>
        </div>
        {renderStatusFooter()}
      </div>
    );
  }

  if (att.media_category === 'voice' || isAudioFile) {
    return (
      <div className="space-y-1">
        {att.media_category !== 'voice' && (
          <div className={`flex items-center gap-1.5 text-xs font-medium ${isOwn ? 'text-white' : 'text-[var(--text-primary)]'}`}>
            <Music className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{att.file_name}</span>
          </div>
        )}
        <TelegramVoicePlayer
          src={displayUrl}
          isOwn={isOwn}
          durationHint={att.duration_seconds}
          onPlayStart={() => void saveToDevice()}
        />
        {renderStatusFooter()}
      </div>
    );
  }

  const isLocalBlob = displayUrl.startsWith('blob:') || displayUrl.startsWith('data:');
  return (
    <div>
      <a
        href={displayUrl}
        download={att.file_name || 'file'}
        target={isLocalBlob ? undefined : '_blank'}
        rel={isLocalBlob ? undefined : 'noopener noreferrer'}
        onClick={() => void saveToDevice()}
        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-colors ${
          isOwn
            ? 'bg-white/15 text-white hover:bg-white/25'
            : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 shrink-0" />
          <div className="min-w-0">
            <div className="truncate font-medium">{att.file_name}</div>
            <div className={`text-[10px] font-mono-num ${isOwn ? 'text-white/70' : 'text-[var(--text-muted)]'}`}>
              {formatFileSize(att.file_size_bytes)}
            </div>
          </div>
        </div>
        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
      </a>
      {renderStatusFooter()}
    </div>
  );
};

export const MessageAttachmentsView: React.FC<{
  attachments: MessageAttachment[];
  isOwn?: boolean;
  videoAutoplay?: boolean;
  voicePlaybackSpeed?: number;
  userSettings?: UserSettings | null;
}> = ({ attachments, isOwn = false, videoAutoplay = false, voicePlaybackSpeed = 1, userSettings = null }) => {
  const [lightboxItem, setLightboxItem] = useState<LightboxSelection | null>(null);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  useEffect(() => {
    for (const el of audioRefs.current.values()) {
      el.playbackRate = voicePlaybackSpeed || 1;
    }
  }, [voicePlaybackSpeed]);

  if (!attachments || attachments.length === 0) return null;

  const revealAttachment = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  return (
    <>
      <div className="space-y-2 mb-1.5">
        {attachments.map((att) => (
          <CachedAttachmentItem
            key={att.id}
            att={att}
            isOwn={isOwn}
            videoAutoplay={videoAutoplay}
            userSettings={userSettings}
            revealed={revealedIds.has(att.id)}
            onReveal={revealAttachment}
            onOpenLightbox={setLightboxItem}
          />
        ))}
      </div>

      {lightboxItem && (
        <TelegramMediaLightbox
          url={lightboxItem.url}
          mediaType={lightboxItem.mediaType}
          fileName={lightboxItem.fileName}
          fileSize={lightboxItem.fileSize}
          isCachedLocally={lightboxItem.isCachedLocally}
          retentionLabel={lightboxItem.retentionLabel}
          onDownloadClick={lightboxItem.onDownloadClick}
          onClose={() => setLightboxItem(null)}
        />
      )}
    </>
  );
};

export const MessageReactionsBar: React.FC<{
  reactions: MessageReaction[];
  currentUserId: string;
  isOwn?: boolean;
  allowInlinePicker?: boolean;
  onToggleEmoji: (emoji: string) => void;
}> = ({ reactions, currentUserId, isOwn = false, allowInlinePicker = false, onToggleEmoji }) => {
  const { t } = useLanguage();
  const [pickerOpen, setPickerOpen] = useState(false);

  const grouped = new Map<string, { count: number; mine: boolean }>();
  for (const r of reactions) {
    const entry = grouped.get(r.emoji) ?? { count: 0, mine: false };
    entry.count += 1;
    if (r.user_id === currentUserId) entry.mine = true;
    grouped.set(r.emoji, entry);
  }

  if (!allowInlinePicker && grouped.size === 0) {
    return null;
  }

  return (
    <div className="relative flex flex-wrap items-center gap-1 mt-1.5">
      {Array.from(grouped.entries()).map(([emoji, info]) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onToggleEmoji(emoji)}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono-num transition-colors cursor-pointer emoji-reaction-pop ${
            info.mine
              ? isOwn
                ? 'bg-white text-[var(--accent)] font-semibold'
                : 'bg-[var(--accent)] text-white font-semibold'
              : isOwn
              ? 'bg-white/20 text-white hover:bg-white/30'
              : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]'
          }`}
        >
          <AppleEmoji emoji={emoji} sizeClass="w-4 h-4" />
          <span>{info.count}</span>
        </button>
      ))}

      {allowInlinePicker && (
        <>
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            aria-label={t.chats.reactBtn}
            className={`p-1 rounded-full text-[11px] transition-colors cursor-pointer ${
              isOwn ? 'text-white/75 hover:text-white hover:bg-white/15' : 'text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <SmilePlus className="w-3.5 h-3.5" />
          </button>

          {pickerOpen && (
            <div className="absolute bottom-full mb-1.5 start-0 z-20 glass-elevated rounded-full px-2 py-1 flex items-center gap-1 shadow-lg">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    onToggleEmoji(emoji);
                  }}
                  className="w-7 h-7 rounded-full hover:bg-[var(--accent-soft)] flex items-center justify-center cursor-pointer transition-transform hover:scale-115"
                >
                  <AppleEmoji emoji={emoji} sizeClass="w-5 h-5" />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
