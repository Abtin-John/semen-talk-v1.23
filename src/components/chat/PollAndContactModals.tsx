import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Check, Loader2, Plus, Search, Trash2, UserRound, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { hydrateProfilesMedia } from '../../lib/storage';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ContactRecord, Profile } from '../../types/database';
import type { ContactSharePayload, PollPayload } from './MessageMediaAndReactions';

interface PollCreatorModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitPoll: (poll: PollPayload) => Promise<void> | void;
}

export const PollCreatorModal: React.FC<PollCreatorModalProps> = ({ open, onClose, onSubmitPoll }) => {
  const { t } = useLanguage();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [allowsMultipleAnswers, setAllowsMultipleAnswers] = useState(false);
  const [isQuiz, setIsQuiz] = useState(false);
  const [correctIndex, setCorrectIndex] = useState<number>(0);
  const [explanation, setExplanation] = useState('');
  const [hideResultsUntilVote, setHideResultsUntilVote] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuestion('');
    setOptions(['', '']);
    setIsAnonymous(true);
    setAllowsMultipleAnswers(false);
    setIsQuiz(false);
    setCorrectIndex(0);
    setExplanation('');
    setHideResultsUntilVote(false);
  }, [open]);

  if (!open) return null;

  const cleanOptions = options.map((o) => o.trim()).filter(Boolean);
  const canCreate = question.trim().length > 0 && cleanOptions.length >= 2 && (!isQuiz || Boolean(options[correctIndex]?.trim()));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || submitting) return;
    setSubmitting(true);
    try {
      const builtOptions = options
        .map((text, idx) => ({ id: `opt-${idx}`, text: text.trim(), voterIds: [] as string[] }))
        .filter((o) => o.text.length > 0);
      const correctOpt = isQuiz ? `opt-${correctIndex}` : null;
      await onSubmitPoll({
        question: question.trim(),
        options: builtOptions,
        isAnonymous,
        allowsMultipleAnswers: isQuiz ? false : allowsMultipleAnswers,
        isQuiz,
        correctOptionId: correctOpt,
        explanation: isQuiz && explanation.trim() ? explanation.trim() : null,
        hideResultsUntilVote,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="glass-elevated w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold inline-flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[var(--accent)]" />
            <span>{t.chats.pollCreateTitle}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--text-secondary)]">
            {t.chats.pollQuestionLabel}
          </label>
          <input
            type="text"
            dir="auto"
            required
            maxLength={255}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t.chats.pollQuestionPlaceholder}
            className="app-input w-full min-h-[44px] px-3.5 rounded-2xl text-sm"
            autoFocus
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {t.chats.pollOptionsHeading}
            </span>
            {isQuiz && (
              <span className="text-[10.5px] text-[var(--accent)] font-medium">
                {t.chats.pollSelectCorrectHint}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                {isQuiz && (
                  <button
                    type="button"
                    onClick={() => setCorrectIndex(idx)}
                    aria-label={t.chats.pollCorrectBadge}
                    className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      correctIndex === idx
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'border-[var(--border-strong)] hover:border-emerald-500'
                    }`}
                  >
                    {correctIndex === idx && <Check className="w-3.5 h-3.5" />}
                  </button>
                )}
                <input
                  type="text"
                  dir="auto"
                  maxLength={100}
                  value={opt}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((row, i) => (i === idx ? e.target.value : row)))
                  }
                  placeholder={`${t.chats.pollOptionPlaceholder} ${idx + 1}`}
                  className="app-input flex-1 min-h-[40px] px-3 rounded-xl text-sm"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      setOptions((prev) => prev.filter((_, i) => i !== idx));
                      if (correctIndex >= idx && correctIndex > 0) setCorrectIndex((c) => c - 1);
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {options.length < 10 && (
            <button
              type="button"
              onClick={() => setOptions((prev) => [...prev, ''])}
              className="w-full min-h-[38px] rounded-xl border border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.chats.addPollOption}</span>
            </button>
          )}
        </div>

        {/* Latest Telegram Poll Settings */}
        <div className="space-y-2 pt-1">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            {t.chats.pollSettingsHeading}
          </div>

          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-subtle)] cursor-pointer select-none">
            <span className="text-xs font-medium">{t.chats.pollAnonymous}</span>
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={(e) => setIsAnonymous(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-subtle)] cursor-pointer select-none">
            <span className="text-xs font-medium">{t.chats.pollMultipleAnswers}</span>
            <input
              type="checkbox"
              checked={allowsMultipleAnswers}
              disabled={isQuiz}
              onChange={(e) => {
                setAllowsMultipleAnswers(e.target.checked);
                if (e.target.checked) setIsQuiz(false);
              }}
              className="w-4 h-4 accent-[var(--accent)] disabled:opacity-40"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-subtle)] cursor-pointer select-none">
            <span className="text-xs font-medium">{t.chats.pollQuizMode}</span>
            <input
              type="checkbox"
              checked={isQuiz}
              onChange={(e) => {
                setIsQuiz(e.target.checked);
                if (e.target.checked) setAllowsMultipleAnswers(false);
              }}
              className="w-4 h-4 accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-subtle)] cursor-pointer select-none">
            <span className="text-xs font-medium">{t.chats.pollHideResults}</span>
            <input
              type="checkbox"
              checked={hideResultsUntilVote}
              onChange={(e) => setHideResultsUntilVote(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)]"
            />
          </label>
        </div>

        {isQuiz && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">
              {t.chats.pollExplanationLabel}
            </label>
            <input
              type="text"
              dir="auto"
              maxLength={200}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder={t.chats.pollExplanationPlaceholder}
              className="app-input w-full min-h-[40px] px-3 rounded-xl text-xs"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={!canCreate || submitting}
          className="w-full min-h-[44px] rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-sm font-semibold cursor-pointer transition-colors"
        >
          {submitting ? t.chats.sending : t.chats.pollCreateBtn}
        </button>
      </form>
    </div>
  );
};

interface ShareContactModalProps {
  open: boolean;
  onClose: () => void;
  onSelectContact: (contact: ContactSharePayload) => Promise<void> | void;
}

export const ShareContactModal: React.FC<ShareContactModalProps> = ({
  open,
  onClose,
  onSelectContact,
}) => {
  const { profile } = useAuth();
  const { t } = useLanguage();
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    if (!supabase || !profile) return;
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const { data: rows } = await supabase
          .from('contacts')
          .select('*')
          .eq('owner_id', profile.id)
          .order('created_at', { ascending: false });
        const list = (rows ?? []) as ContactRecord[];
        const ids = list.map((r) => r.contact_user_id);
        let profMap = new Map<string, Profile>();
        if (ids.length > 0) {
          const { data: profs } = await supabase
            .from('visible_profiles')
            .select('*')
            .in('id', ids);
          const hydrated = await hydrateProfilesMedia((profs ?? []) as Profile[]);
          profMap = new Map(hydrated.map((p) => [p.id, p]));
        }
        if (active) {
          setContacts(list.map((r) => ({ ...r, profile: profMap.get(r.contact_user_id) })));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, profile]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((c) => {
      if (!c.profile) return false;
      if (!q) return true;
      const name = (c.nickname || c.profile.display_name || c.profile.username).toLowerCase();
      return name.includes(q) || c.profile.username.toLowerCase().includes(q);
    });
  }, [contacts, query]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-elevated w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-3.5 max-h-[82vh] flex flex-col"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold inline-flex items-center gap-2">
            <UserRound className="w-4 h-4 text-[var(--accent)]" />
            <span>{t.chats.shareContactTitle}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.chats.shareContactSearchPlaceholder}
            className="w-full h-10 ps-10 pe-3 rounded-full bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--accent)] focus:bg-[var(--bg-surface-elevated)] text-xs focus:outline-none"
          />
        </div>

        <div className="flex-1 min-h-[180px] overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-muted)]">
              {t.chats.noContactsToShare}
            </p>
          ) : (
            filtered.map((c) => {
              const p = c.profile!;
              const label = c.nickname || p.display_name || p.username;
              const isBusy = sendingId === p.id;
              return (
                <button
                  key={c.contact_user_id}
                  type="button"
                  disabled={Boolean(sendingId)}
                  onClick={async () => {
                    setSendingId(p.id);
                    try {
                      await onSelectContact({
                        user_id: p.id,
                        username: p.username,
                        display_name: label,
                        avatar_url: p.avatar_url,
                        personal_status: p.personal_status,
                      });
                      onClose();
                    } finally {
                      setSendingId(null);
                    }
                  }}
                  className="w-full py-2.5 px-2 flex items-center gap-3 hover:bg-[var(--bg-subtle)] rounded-xl transition-colors text-start cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold text-sm overflow-hidden shrink-0">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt={label} className="w-full h-full object-cover" />
                    ) : (
                      label.slice(0, 1).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{label}</div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-num truncate" dir="ltr">
                      @{p.username}
                    </div>
                  </div>
                  {isBusy && <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
