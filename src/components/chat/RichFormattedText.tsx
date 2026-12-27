import React, { useState } from 'react';
import { parseTelegramFormattedText } from '../../lib/telegramChat';
import { isPureEmojiMessage, renderEmojiAwareText } from './MessageMediaAndReactions';
import { useLanguage } from '../../contexts/LanguageContext';

interface RichFormattedTextProps {
  text: string;
  isOwn?: boolean;
  isIncomingNew?: boolean;
  searchHighlight?: string;
  bigEmoji?: boolean;
}

const SpoilerSpan: React.FC<{ text: string; isOwn?: boolean; hint: string }> = ({
  text,
  isOwn = false,
  hint,
}) => {
  const [revealed, setRevealed] = useState(false);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setRevealed((v) => !v);
      }}
      title={revealed ? undefined : hint}
      aria-label={hint}
      className={`inline-block rounded-md px-1.5 py-0.5 mx-0.5 transition-all duration-300 cursor-pointer select-none ${
        revealed
          ? isOwn
            ? 'bg-white/20 text-white'
            : 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
          : isOwn
          ? 'bg-white/30 text-transparent blur-[4px] hover:blur-[3px]'
          : 'bg-[var(--text-muted)]/35 text-transparent blur-[4px] hover:blur-[3px]'
      }`}
    >
      <span className={revealed ? '' : 'opacity-0'}>{text}</span>
    </button>
  );
};

export const RichFormattedText: React.FC<RichFormattedTextProps> = ({
  text,
  isOwn = false,
  isIncomingNew = false,
  searchHighlight = '',
  bigEmoji = true,
}) => {
  const { t } = useLanguage();

  if (!text) return null;

  // Big animated sticker / emoji message check (preserve Telegram big emoji behavior)
  if (!searchHighlight && bigEmoji && isPureEmojiMessage(text)) {
    return <>{renderEmojiAwareText(text, isIncomingNew, true)}</>;
  }

  const segments = parseTelegramFormattedText(text);
  const query = searchHighlight.trim().toLowerCase();

  const renderWithHighlight = (plain: string) => {
    if (!query) return renderEmojiAwareText(plain, isIncomingNew);
    const lower = plain.toLowerCase();
    const idx = lower.indexOf(query);
    if (idx === -1) return renderEmojiAwareText(plain, isIncomingNew);
    const before = plain.slice(0, idx);
    const match = plain.slice(idx, idx + query.length);
    const after = plain.slice(idx + query.length);
    return (
      <>
        {before && renderEmojiAwareText(before, false)}
        <mark className="rounded px-0.5 bg-amber-300/85 text-zinc-950 font-semibold">{match}</mark>
        {after && renderEmojiAwareText(after, false)}
      </>
    );
  };

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.type === 'spoiler') {
          return <SpoilerSpan key={i} text={seg.text} isOwn={isOwn} hint={t.chats.spoilerHiddenHint} />;
        }
        if (seg.type === 'code') {
          return (
            <code
              key={i}
              dir="ltr"
              onClick={(e) => {
                e.stopPropagation();
                void navigator.clipboard?.writeText(seg.text);
              }}
              className={`inline-block font-mono-num text-[0.88em] px-1.5 py-0.5 rounded-md mx-0.5 cursor-pointer ${
                isOwn ? 'bg-black/25 text-white' : 'bg-[var(--bg-subtle)] text-[var(--accent)] border border-[var(--border-hairline)]'
              }`}
            >
              {seg.text}
            </code>
          );
        }
        if (seg.type === 'bold') {
          return (
            <strong key={i} className="font-bold">
              {renderWithHighlight(seg.text)}
            </strong>
          );
        }
        if (seg.type === 'italic') {
          return (
            <em key={i} className="italic">
              {renderWithHighlight(seg.text)}
            </em>
          );
        }
        if (seg.type === 'link') {
          return (
            <a
              key={i}
              href={seg.href}
              target="_blank"
              rel="noopener noreferrer"
              dir="ltr"
              onClick={(e) => e.stopPropagation()}
              className={`underline underline-offset-2 break-all ${
                isOwn ? 'text-white font-medium' : 'text-[var(--accent)] font-medium'
              }`}
            >
              {seg.text}
            </a>
          );
        }
        if (seg.type === 'mention') {
          return (
            <span
              key={i}
              dir="ltr"
              className={`font-semibold ${isOwn ? 'text-white/95 underline decoration-white/50' : 'text-[var(--accent)]'}`}
            >
              {seg.text}
            </span>
          );
        }
        return <React.Fragment key={i}>{renderWithHighlight(seg.text)}</React.Fragment>;
      })}
    </>
  );
};
