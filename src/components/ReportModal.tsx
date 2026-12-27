import React, { useState } from 'react';
import { Flag, Loader2, X } from 'lucide-react';
import { submitReport } from '../lib/admin';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import type { ReportRecord } from '../types/database';

interface ReportModalProps {
  open: boolean;
  reporterId: string;
  targetType: ReportRecord['target_type'];
  targetId?: string | null;
  targetLabel?: string;
  onClose: () => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  open,
  reporterId,
  targetType,
  targetId = null,
  targetLabel,
  onClose,
}) => {
  const { t } = useLanguage();
  const { showToast } = useToast();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || submitting) return;
    setSubmitting(true);
    try {
      await submitReport({
        reporterId,
        targetType,
        targetId,
        reason,
        details,
      });
      setReason('');
      setDetails('');
      showToast(t.report.submittedSuccess, 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="glass-elevated w-full max-w-md rounded-3xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-rose-500">
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 flex items-center justify-center">
              <Flag className="w-4 h-4" />
            </div>
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">{t.report.modalTitle}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {targetLabel && (
          <div className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] px-3.5 py-2.5 rounded-xl truncate border border-[var(--border-hairline)]">
            {targetLabel}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-secondary)]">{t.report.reasonLabel}</label>
          <input
            type="text"
            required
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t.report.reasonPlaceholder}
            className="app-input w-full min-h-[42px] px-3.5 rounded-xl text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-secondary)]">{t.report.detailsLabel}</label>
          <textarea
            rows={3}
            maxLength={2000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={t.report.detailsPlaceholder}
            className="app-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={submitting || !reason.trim()}
            className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{t.report.submitBtn}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
