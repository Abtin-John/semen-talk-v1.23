import React, { useEffect, useState } from 'react';
import {
  BellOff,
  Bookmark,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Copy,
  Forward,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  appendSavedMessage,
  loadSavedMessages,
  saveSavedMessages,
  type SavedMessageItem,
  type ScheduledChatItem,
} from '../../lib/telegramChat';
import { isPureEmojiMessage } from './MessageMediaAndReactions';
import { RichFormattedText } from './RichFormattedText';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';

/* 1. In-Chat Search Bar */
export const InChatSearchBar: React.FC<{
  query: string;
  onChangeQuery: (q: string) => void;
  matchCount: number;
  activeMatchIdx: number;
  onPrevMatch: () => void;
  onNextMatch: () => void;
  onClose: () => void;
}> = ({
  query,
  onChangeQuery,
  matchCount,
  activeMatchIdx,
  onPrevMatch,
  onNextMatch,
  onClose,
}) => {
  const { t } = useLanguage();

  return (
    <div className="mx-3 mb-1.5 px-3 py-1.5 rounded-2xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] shadow-sm flex items-center gap-2 shrink-0">
      <Search className="w-4 h-4 text-[var(--accent)] shrink-0" />
      <input
        type="search"
        dir="auto"
        autoFocus
        value={query}
        onChange={(e) => onChangeQuery(e.target.value)}
        placeholder={t.chats.searchInChatPlaceholder}
        className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none py-1"
      />
      {query.trim().length > 0 && (
        <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
          {matchCount === 0 ? t.chats.searchNoResults : `${activeMatchIdx + 1} / ${matchCount}`}
        </span>
      )}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onPrevMatch}
          aria-label="Previous match"
          className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] disabled:opacity-35 cursor-pointer"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onNextMatch}
          aria-label="Next match"
          className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] disabled:opacity-35 cursor-pointer"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.common.close}
          className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

/* 2. Floating Scroll-to-Bottom Button */
export const ScrollToBottomButton: React.FC<{
  visible: boolean;
  onClick: () => void;
}> = ({ visible, onClick }) => {
  const { t } = useLanguage();
  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t.chats.scrollToBottom}
      title={t.chats.scrollToBottom}
      className="absolute bottom-20 end-4 z-20 w-10 h-10 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] shadow-lg flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-all active:scale-95 cursor-pointer"
    >
      <ChevronDown className="w-5 h-5" />
    </button>
  );
};

/* 3. Multi-Select Action Bar */
export const MultiSelectActionBar: React.FC<{
  count: number;
  onCopySelected: () => void;
  onForwardSelected: () => void;
  onDeleteSelected: () => void;
  onCancel: () => void;
}> = ({ count, onCopySelected, onForwardSelected, onDeleteSelected, onCancel }) => {
  const { t } = useLanguage();

  return (
    <div className="px-3 py-2.5 backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/95 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onCancel}
          aria-label={t.common.cancel}
          className="w-8 h-8 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <span className="text-xs font-bold font-mono-num text-[var(--text-primary)] truncate">
          {count} {t.chats.selectedCountSuffix}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={count === 0}
          onClick={onCopySelected}
          className="h-9 px-3 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span className="hidden sm:inline">{t.chats.copyMessage}</span>
        </button>
        <button
          type="button"
          disabled={count === 0}
          onClick={onForwardSelected}
          className="h-9 px-3 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
        >
          <Forward className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>{t.chats.forwardMessage}</span>
        </button>
        <button
          type="button"
          disabled={count === 0}
          onClick={onDeleteSelected}
          className="h-9 px-3 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-500 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{t.chats.deleteBtn}</span>
        </button>
      </div>
    </div>
  );
};

/* 4. Schedule Message Modal & Scheduled Queue Drawer */
export const ScheduleMessageModal: React.FC<{
  open: boolean;
  draftPreview: string;
  scheduledItems: ScheduledChatItem[];
  onClose: () => void;
  onSchedule: (scheduledIso: string, isSilent: boolean) => void;
  onSendScheduledNow: (item: ScheduledChatItem) => void;
  onDeleteScheduled: (id: string) => void;
}> = ({
  open,
  draftPreview,
  scheduledItems,
  onClose,
  onSchedule,
  onSendScheduledNow,
  onDeleteScheduled,
}) => {
  const { t, lang } = useLanguage();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
  const [silent, setSilent] = useState(false);

  const getDefaultLocalDatetime = () => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const [customDatetime, setCustomDatetime] = useState(getDefaultLocalDatetime);

  useEffect(() => {
    if (open) {
      setCustomDatetime(getDefaultLocalDatetime());
    }
  }, [open]);

  if (!open) return null;

  const pickPreset = (minutesFromNow?: number, fixedHour?: number, addDays = 0) => {
    const d = new Date();
    if (typeof minutesFromNow === 'number') {
      d.setMinutes(d.getMinutes() + minutesFromNow);
    } else if (typeof fixedHour === 'number') {
      d.setDate(d.getDate() + addDays);
      d.setHours(fixedHour, 0, 0, 0);
      if (d.getTime() <= Date.now()) {
        d.setDate(d.getDate() + 1);
      }
    }
    onSchedule(d.toISOString(), silent);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="px-4 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-[var(--accent)]" />
            <h3 className="font-display text-sm font-bold">{t.chats.scheduledMessagesTitle}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          {draftPreview.trim().length > 0 && (
            <div className="space-y-3 p-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
              <p dir="auto" className="text-xs text-[var(--text-primary)] line-clamp-3 font-medium">
                {draftPreview.trim()}
              </p>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => pickPreset(15)}
                  className="py-2 px-3 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--accent-soft)] text-xs font-medium text-[var(--accent)] cursor-pointer transition-colors"
                >
                  {t.chats.schedule15m}
                </button>
                <button
                  type="button"
                  onClick={() => pickPreset(60)}
                  className="py-2 px-3 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--accent-soft)] text-xs font-medium text-[var(--accent)] cursor-pointer transition-colors"
                >
                  {t.chats.schedule1h}
                </button>
                <button
                  type="button"
                  onClick={() => pickPreset(undefined, 21, 0)}
                  className="py-2 px-3 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--accent-soft)] text-xs font-medium text-[var(--accent)] cursor-pointer transition-colors"
                >
                  {t.chats.scheduleTonight}
                </button>
                <button
                  type="button"
                  onClick={() => pickPreset(undefined, 9, 1)}
                  className="py-2 px-3 rounded-xl bg-[var(--bg-surface-elevated)] hover:bg-[var(--accent-soft)] text-xs font-medium text-[var(--accent)] cursor-pointer transition-colors"
                >
                  {t.chats.scheduleTomorrow}
                </button>
              </div>

              <div className="space-y-2 pt-1">
                <label className="block text-[11px] font-semibold text-[var(--text-muted)]">
                  {t.chats.scheduleTimeLabel}
                </label>
                <input
                  type="datetime-local"
                  dir="ltr"
                  value={customDatetime}
                  onChange={(e) => setCustomDatetime(e.target.value)}
                  className="app-input w-full h-10 px-3 rounded-xl text-xs font-mono-num"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={silent}
                  onChange={(e) => setSilent(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>{t.chats.sendSilently}</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  const parsed = new Date(customDatetime);
                  const iso = Number.isFinite(parsed.getTime())
                    ? parsed.toISOString()
                    : new Date(Date.now() + 15 * 60 * 1000).toISOString();
                  onSchedule(iso, silent);
                }}
                className="w-full h-10 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
              >
                {t.chats.scheduleConfirmBtn}
              </button>
            </div>
          )}

          {scheduledItems.length > 0 && (
            <div className="space-y-2">
              {scheduledItems.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-2xl glass-panel space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--accent)] font-mono-num">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="w-3.5 h-3.5" />
                      {new Date(item.scheduledFor).toLocaleString(locale, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {item.isSilent && <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                  </div>
                  <p dir="auto" className="text-[var(--text-primary)] whitespace-pre-wrap">
                    {item.body}
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onDeleteScheduled(item.id)}
                      className="px-2.5 py-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      {t.chats.deleteBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSendScheduledNow(item)}
                      className="px-3 py-1 rounded-lg bg-[var(--accent)] text-white font-medium cursor-pointer"
                    >
                      {t.chats.scheduleSendNow}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* 5. Personal Telegram Saved Messages Workspace */
export const SavedMessagesPanel: React.FC<{
  userId: string;
  onBack?: () => void;
}> = ({ userId, onBack }) => {
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';

  const [items, setItems] = useState<SavedMessageItem[]>(() => loadSavedMessages(userId));
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setItems(loadSavedMessages(userId));
  }, [userId]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const next = appendSavedMessage(userId, draft);
    setItems(next);
    setDraft('');
  };

  const handleDelete = (id: string) => {
    const next = items.filter((it) => it.id !== id);
    saveSavedMessages(userId, next);
    setItems(next);
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      <header className="sticky top-0 z-20 px-3 py-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/55 to-transparent backdrop-blur-[2px] shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={t.chats.backToChats}
              className="w-10 h-10 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="mx-auto h-11 ps-1.5 pe-4 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
              <Bookmark className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-[13.5px] font-bold truncate leading-tight">
                {t.chats.savedMessagesTitle}
              </h2>
              <p className="text-[10.5px] text-[var(--text-muted)] truncate leading-none mt-0.5">
                {t.chats.savedMessagesSubtitle}
              </p>
            </div>
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-2.5">
        {items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 max-w-sm mx-auto">
            <div className="w-14 h-14 rounded-3xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Bookmark className="w-7 h-7" />
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              {t.chats.savedMessagesEmpty}
            </p>
          </div>
        ) : (
          items.map((item) => {
            const isBubblelessEmoji = isPureEmojiMessage(item.body);
            return (
              <div key={item.id} className="flex flex-col items-end">
                <div
                  className={`max-w-[85%] sm:max-w-[70%] space-y-1.5 flex flex-col items-end ${
                    isBubblelessEmoji
                      ? 'p-0 bg-transparent shadow-none border-0'
                      : 'rounded-[20px] rounded-ee-[5px] bg-[var(--accent)] text-white px-3.5 py-2.5 text-sm shadow-sm'
                  }`}
                >
                  {item.forwardedFromLabel && (
                    <div
                      className={`flex items-center gap-1 text-[10px] font-semibold ${
                        isBubblelessEmoji
                          ? 'px-2.5 py-1 rounded-full backdrop-blur-md bg-[var(--bg-surface-elevated)]/88 border border-[var(--border-hairline)] text-[var(--accent)] shadow-xs'
                          : 'text-white/80'
                      }`}
                    >
                      <Forward className="w-3 h-3" />
                      <span>{t.chats.forwardedTag}: {item.forwardedFromLabel}</span>
                    </div>
                  )}
                  <p dir="auto" className={isBubblelessEmoji ? 'leading-none' : 'whitespace-pre-wrap break-words leading-relaxed'}>
                    <RichFormattedText text={item.body} isOwn={!isBubblelessEmoji} />
                  </p>
                  <div
                    className={`flex items-center justify-end gap-2 text-[10px] font-mono-num ${
                      isBubblelessEmoji
                        ? 'w-fit px-2 py-0.5 rounded-full bg-black/35 backdrop-blur-md text-white shadow-xs'
                        : 'text-white/75'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(item.body);
                        showToast(t.chats.copiedMessage, 'success');
                      }}
                      className="hover:text-white cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="hover:text-rose-200 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    <span>
                      {new Date(item.createdAt).toLocaleTimeString(locale, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <footer className="px-2.5 sm:px-4 pb-3 pt-1.5 bg-gradient-to-t from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/45 to-transparent shrink-0">
        <form onSubmit={handleSave} className="flex items-end gap-2">
          <div className="flex-1 rounded-[26px] backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] focus-within:border-[var(--accent)] px-3.5 py-1 shadow-sm">
            <input
              type="text"
              dir="auto"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t.chats.typeMessagePlaceholder}
              className="w-full min-h-[38px] bg-transparent text-sm focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label={t.chats.sendMessage}
            className="w-11 h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white flex items-center justify-center shadow-md cursor-pointer shrink-0"
          >
            <Send className="w-[18px] h-[18px] rtl:-scale-x-100" />
          </button>
        </form>
      </footer>
    </div>
  );
};
