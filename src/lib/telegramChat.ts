export type FormattedSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string }
  | { type: 'spoiler'; text: string }
  | { type: 'link'; text: string; href: string }
  | { type: 'mention'; text: string; username: string };

/**
 * Parses Telegram-compatible inline formatting tokens:
 * - ||spoiler||
 * - `mono code`
 * - **bold**
 * - *italic*
 * - https://... or http://... links
 * - @username mentions
 */
export function parseTelegramFormattedText(input: string): FormattedSegment[] {
  if (!input) return [];

  const tokenRegex =
    /(\|\|.+?\|\||`[^`\n]+`|\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|https?:\/\/[^\s<>()]+|@[a-zA-Z0-9_]{3,32})/g;

  const segments: FormattedSegment[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(tokenRegex)) {
    const idx = match.index ?? 0;
    const raw = match[0];

    if (idx > lastIndex) {
      segments.push({ type: 'text', text: input.slice(lastIndex, idx) });
    }

    if (raw.startsWith('||') && raw.endsWith('||') && raw.length > 4) {
      segments.push({ type: 'spoiler', text: raw.slice(2, -2) });
    } else if (raw.startsWith('`') && raw.endsWith('`') && raw.length > 2) {
      segments.push({ type: 'code', text: raw.slice(1, -1) });
    } else if (raw.startsWith('**') && raw.endsWith('**') && raw.length > 4) {
      segments.push({ type: 'bold', text: raw.slice(2, -2) });
    } else if (raw.startsWith('*') && raw.endsWith('*') && raw.length > 2) {
      segments.push({ type: 'italic', text: raw.slice(1, -1) });
    } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
      segments.push({ type: 'link', text: raw, href: raw });
    } else if (raw.startsWith('@')) {
      segments.push({ type: 'mention', text: raw, username: raw.slice(1) });
    } else {
      segments.push({ type: 'text', text: raw });
    }

    lastIndex = idx + raw.length;
  }

  if (lastIndex < input.length) {
    segments.push({ type: 'text', text: input.slice(lastIndex) });
  }

  return segments;
}

export const APPLE_EMOJI_CDN_BASE =
  'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@16.0.0/img/apple/64';

export const EMOJI_TOKEN_REGEX =
  /((?:[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|[\u{1F3FB}-\u{1F3FF}])?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|[\u{1F3FB}-\u{1F3FF}])?)*))/gu;

export function getAppleEmojiAssetCandidates(emoji: string): string[] {
  if (!emoji) return [];
  const cp = Array.from(emoji)
    .map((ch) => ch.codePointAt(0)?.toString(16).toLowerCase())
    .filter((hex): hex is string => Boolean(hex));
  if (cp.length === 0) return [];

  const slugs = new Set<string>();
  slugs.add(cp.join('-'));
  if (cp.includes('fe0f')) {
    slugs.add(cp.filter((x) => x !== 'fe0f').join('-'));
  } else if (!cp.includes('200d')) {
    slugs.add([cp[0], 'fe0f', ...cp.slice(1)].join('-'));
  }

  return Array.from(slugs).map((slug) => `${APPLE_EMOJI_CDN_BASE}/${slug}.png`);
}

export interface EmojiCategory {
  id: string;
  icon: string;
  emojis: string[];
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    icon: '😀',
    emojis: [
      '😀', '😂', '🥹', '😍', '🥰', '😎', '🤩', '🥳',
      '🫠', '🫨', '🫡', '🩷', '🤔', '😮', '😭', '🤯',
      '😏', '😴', '🙂‍↔️', '🙂‍↕️', '🫶', '❤️', '❤️‍🔥', '💜',
    ],
  },
  {
    id: 'ios18',
    icon: '🐦‍🔥',
    emojis: [
      '🐦‍🔥', '🙂‍↔️', '🙂‍↕️', '🍋‍🟩', '🍄‍🟫', '🩷', '🩵', '🩶',
      '🪽', '🪼', '🪩', '🫠', '🫡', '🫨', '🫛', '🫚',
      '🛜', '🫶', '🥹', '❤️‍🔥', '🦋', '🌸', '✨', '🚀',
    ],
  },
  {
    id: 'gestures',
    icon: '👍',
    emojis: [
      '👍', '👎', '👏', '🙌', '🤝', '✌️', '🤞', '👌',
      '🤙', '💪', '🙏', '👀', '❤️', '🩷', '🩵', '💔',
      '🔥', '⚡', '👑', '💎', '🌟', '🎉', '🥂', '🍻',
    ],
  },
  {
    id: 'party',
    icon: '🎉',
    emojis: [
      '🎉', '🪩', '🥂', '🍻', '🍕', '🎂', '🎵', '🎸',
      '☕', '🌹', '🍋‍🟩', '🍄‍🟫', '🔥', '🚀', '💎', '🌟',
    ],
  },
];

export const TELEGRAM_STICKERS: { emoji: string; labelEn: string; labelFa: string }[] = [
  { emoji: '🐦‍🔥', labelEn: 'Phoenix', labelFa: 'ققنوس' },
  { emoji: '🥳', labelEn: 'Party Time', labelFa: 'شروع پارتی' },
  { emoji: '🔥', labelEn: 'Lit', labelFa: 'عالیه' },
  { emoji: '🫶', labelEn: 'Love', labelFa: 'عشق' },
  { emoji: '😎', labelEn: 'Cool', labelFa: 'خفن' },
  { emoji: '🚀', labelEn: 'To The Moon', labelFa: 'بزن بریم' },
  { emoji: '🫡', labelEn: 'Aye Aye', labelFa: 'در خدمتم' },
  { emoji: '🫠', labelEn: 'Melting', labelFa: 'آب شدم' },
  { emoji: '🤯', labelEn: 'Mind Blown', labelFa: 'پشمام' },
  { emoji: '🪩', labelEn: 'Disco', labelFa: 'دیسکو' },
  { emoji: '🥂', labelEn: 'Cheers', labelFa: 'به سلامتی' },
  { emoji: '💜', labelEn: 'SEMEN', labelFa: 'سمن' },
];

export type DisappearingTimerValue = 'off' | '24h' | '7d' | '1m';
export type SlowModeSeconds = 0 | 10 | 30 | 60 | 300 | 900;

export const SLOW_MODE_OPTIONS: SlowModeSeconds[] = [0, 10, 30, 60, 300, 900];

export interface ScheduledChatItem {
  id: string;
  scopeKey: string;
  body: string;
  scheduledFor: string;
  isSilent: boolean;
  commentsEnabled?: boolean;
  createdAt: string;
}

export interface SavedMessageItem {
  id: string;
  body: string;
  createdAt: string;
  forwardedFromLabel?: string;
}

const DISAPPEARING_PREFIX = 'semen.chat.disappearing.';
const SLOW_MODE_PREFIX = 'semen.group.slowmode.';
const SLOW_MODE_SENT_PREFIX = 'semen.group.slowsent.';
const SCHEDULED_PREFIX = 'semen.chat.scheduled.';
const SAVED_MESSAGES_PREFIX = 'semen.chat.saved_messages.';

function safeStorageGet(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // ignore quota errors
  }
}

export function getChatDisappearingTimer(scopeKey: string): DisappearingTimerValue {
  const raw = safeStorageGet(`${DISAPPEARING_PREFIX}${scopeKey}`);
  if (raw === '24h' || raw === '7d' || raw === '1m') return raw;
  return 'off';
}

export function setChatDisappearingTimer(scopeKey: string, val: DisappearingTimerValue): void {
  safeStorageSet(`${DISAPPEARING_PREFIX}${scopeKey}`, val);
}

export function getGroupSlowMode(groupId: string): SlowModeSeconds {
  const raw = Number(safeStorageGet(`${SLOW_MODE_PREFIX}${groupId}`) ?? 0);
  if (raw === 10 || raw === 30 || raw === 60 || raw === 300 || raw === 900) return raw;
  return 0;
}

export function setGroupSlowMode(groupId: string, seconds: SlowModeSeconds): void {
  safeStorageSet(`${SLOW_MODE_PREFIX}${groupId}`, String(seconds));
}

export function getSlowModeLastSentAt(groupId: string, userId: string): number {
  const raw = Number(safeStorageGet(`${SLOW_MODE_SENT_PREFIX}${groupId}.${userId}`) ?? 0);
  return Number.isFinite(raw) ? raw : 0;
}

export function recordSlowModeSentAt(groupId: string, userId: string, nowMs = Date.now()): void {
  safeStorageSet(`${SLOW_MODE_SENT_PREFIX}${groupId}.${userId}`, String(nowMs));
}

export function getRemainingSlowModeSeconds(
  slowModeSec: SlowModeSeconds,
  lastSentMs: number,
  nowMs = Date.now(),
): number {
  if (!slowModeSec || !lastSentMs) return 0;
  const elapsedSec = Math.floor((nowMs - lastSentMs) / 1000);
  return Math.max(0, slowModeSec - elapsedSec);
}

export function formatSlowModeDuration(seconds: SlowModeSeconds, lang: 'en' | 'fa'): string {
  if (seconds === 0) return lang === 'fa' ? 'خاموش' : 'Off';
  if (seconds < 60) return lang === 'fa' ? `${seconds} ثانیه` : `${seconds}s`;
  const mins = Math.round(seconds / 60);
  return lang === 'fa' ? `${mins} دقیقه` : `${mins}m`;
}

export function loadScheduledItems(scopeKey: string): ScheduledChatItem[] {
  const raw = safeStorageGet(`${SCHEDULED_PREFIX}${scopeKey}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ScheduledChatItem[]) : [];
  } catch {
    return [];
  }
}

export function saveScheduledItems(scopeKey: string, items: ScheduledChatItem[]): void {
  safeStorageSet(`${SCHEDULED_PREFIX}${scopeKey}`, JSON.stringify(items));
}

export function loadSavedMessages(userId: string): SavedMessageItem[] {
  const raw = safeStorageGet(`${SAVED_MESSAGES_PREFIX}${userId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedMessageItem[]) : [];
  } catch {
    return [];
  }
}

export function saveSavedMessages(userId: string, items: SavedMessageItem[]): void {
  safeStorageSet(`${SAVED_MESSAGES_PREFIX}${userId}`, JSON.stringify(items));
}

export function appendSavedMessage(
  userId: string,
  body: string,
  forwardedFromLabel?: string,
): SavedMessageItem[] {
  const current = loadSavedMessages(userId);
  const next: SavedMessageItem[] = [
    ...current,
    {
      id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      body: body.trim(),
      createdAt: new Date().toISOString(),
      forwardedFromLabel,
    },
  ];
  saveSavedMessages(userId, next);
  return next;
}
