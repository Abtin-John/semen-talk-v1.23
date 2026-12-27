import React, { useEffect, useRef, useState } from 'react';
import { Bold, Code, EyeOff, Italic, Smile, Sparkles, Type } from 'lucide-react';
import { EMOJI_CATEGORIES, TELEGRAM_STICKERS } from '../../lib/telegramChat';
import { AppleEmoji } from './AppleEmoji';
import { useLanguage } from '../../contexts/LanguageContext';

interface EmojiStickerPickerProps {
  disabled?: boolean;
  onInsertEmoji: (emoji: string) => void;
  onSendSticker: (emoji: string) => void;
  onApplyFormat: (prefix: string, suffix: string) => void;
}

export const EmojiStickerPicker: React.FC<EmojiStickerPickerProps> = ({
  disabled = false,
  onInsertEmoji,
  onSendSticker,
  onApplyFormat,
}) => {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'emoji' | 'stickers' | 'format'>('emoji');
  const [catIdx, setCatIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const activeCategory = EMOJI_CATEGORIES[catIdx] ?? EMOJI_CATEGORIES[0];

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-label={t.chats.emojiTab}
        title={t.chats.emojiTab}
        className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
          open
            ? 'bg-[var(--accent)] text-white'
            : 'text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)]'
        }`}
      >
        <Smile className="w-[18px] h-[18px]" />
      </button>

      {open && (
        <div className="absolute bottom-full mb-2.5 end-0 z-30 w-72 sm:w-80 rounded-3xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/96 border border-[var(--border-hairline)] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* 3-Tab Switcher: Emoji | Stickers | Format */}
          <div className="grid grid-cols-3 border-b border-[var(--border-hairline)] p-1 gap-1 bg-[var(--bg-subtle)]/55">
            <button
              type="button"
              onClick={() => setTab('emoji')}
              className={`h-8 rounded-2xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                tab === 'emoji'
                  ? 'bg-[var(--bg-surface-elevated)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Smile className="w-3.5 h-3.5" />
              <span>{t.chats.emojiTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('stickers')}
              className={`h-8 rounded-2xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                tab === 'stickers'
                  ? 'bg-[var(--bg-surface-elevated)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t.chats.stickersTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('format')}
              className={`h-8 rounded-2xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                tab === 'format'
                  ? 'bg-[var(--bg-surface-elevated)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>{t.chats.formatTab}</span>
            </button>
          </div>

          {tab === 'emoji' && (
            <div className="p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 pb-1 border-b border-[var(--border-hairline)]">
                {EMOJI_CATEGORIES.map((cat, idx) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCatIdx(idx)}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
                      idx === catIdx ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <AppleEmoji emoji={cat.icon} sizeClass="w-5 h-5" />
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {activeCategory.emojis.map((em, i) => (
                  <button
                    key={`${em}-${i}`}
                    type="button"
                    onClick={() => onInsertEmoji(em)}
                    className="w-8 h-8 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer transition-transform active:scale-90 hover:scale-110"
                  >
                    <AppleEmoji emoji={em} sizeClass="w-6 h-6" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'stickers' && (
            <div className="p-2.5 max-h-56 overflow-y-auto">
              <div className="grid grid-cols-4 gap-2">
                {TELEGRAM_STICKERS.map((st) => (
                  <button
                    key={st.emoji}
                    type="button"
                    onClick={() => {
                      onSendSticker(st.emoji);
                      setOpen(false);
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 p-2 rounded-2xl hover:bg-[var(--accent-soft)] transition-all hover:scale-105 active:scale-95 cursor-pointer"
                  >
                    <AppleEmoji emoji={st.emoji} sizeClass="w-10 h-10" />
                    <span className="text-[10px] font-medium text-[var(--text-secondary)] truncate w-full text-center">
                      {lang === 'fa' ? st.labelFa : st.labelEn}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'format' && (
            <div className="p-3 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onApplyFormat('**', '**');
                    setOpen(false);
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs font-bold cursor-pointer transition-colors"
                >
                  <Bold className="w-4 h-4 text-[var(--accent)]" />
                  <span>{t.chats.formatBold}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyFormat('*', '*');
                    setOpen(false);
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs italic font-medium cursor-pointer transition-colors"
                >
                  <Italic className="w-4 h-4 text-[var(--accent)]" />
                  <span>{t.chats.formatItalic}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyFormat('`', '`');
                    setOpen(false);
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs font-mono-num cursor-pointer transition-colors"
                >
                  <Code className="w-4 h-4 text-[var(--accent)]" />
                  <span>{t.chats.formatCode}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyFormat('||', '||');
                    setOpen(false);
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs font-medium cursor-pointer transition-colors"
                >
                  <EyeOff className="w-4 h-4 text-[var(--accent)]" />
                  <span>{t.chats.formatSpoiler}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
