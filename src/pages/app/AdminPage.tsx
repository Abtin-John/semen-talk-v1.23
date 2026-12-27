import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Loader2,
  Megaphone,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  fetchAuditLogs,
  fetchStaffReports,
  fetchStaffUsers,
  sendBroadcastAnnouncement,
  setUserRestriction,
  setUserRole,
  updateReportDecision,
} from '../../lib/admin';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';
import type { AuditLog, ReportRecord, ReportStatus, StaffUserRecord } from '../../types/database';

type AdminTab = 'users' | 'reports' | 'announcements' | 'audit';

export const AdminPage: React.FC = () => {
  const { role, profile, ownerResetUserPassword } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';

  const isStaff = role === 'owner' || role === 'admin';

  const [tab, setTab] = useState<AdminTab>('users');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<StaffUserRecord[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);

  const [suspendReasons, setSuspendReasons] = useState<Record<string, string>>({});
  const [reportDrafts, setReportDrafts] = useState<
    Record<string, { status: ReportStatus; notes: string }>
  >({});

  // Owner password reset
  const [resetTargetId, setResetTargetId] = useState('');
  const [resetTempPass, setResetTempPass] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);

  // Staff broadcast announcement
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceBody, setAnnounceBody] = useState('');
  const [announceSubmitting, setAnnounceSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isStaff) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [userRows, reportRows, logRows] = await Promise.all([
        fetchStaffUsers(),
        fetchStaffReports(),
        fetchAuditLogs(),
      ]);
      setUsers(userRows);
      setReports(reportRows);
      setLogs(logRows);

      const initialDrafts: Record<string, { status: ReportStatus; notes: string }> = {};
      for (const r of reportRows) {
        initialDrafts[r.id] = {
          status: r.status,
          notes: r.resolution_notes ?? '',
        };
      }
      setReportDrafts(initialDrafts);

      const nonOwner = userRows.find((u) => u.user_id !== profile?.id);
      if (nonOwner && !resetTargetId) {
        setResetTargetId(nonOwner.user_id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoading(false);
    }
  }, [isStaff, profile?.id, resetTargetId, showToast, t.common.errorGeneric]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!isStaff) {
    return (
      <div className="glass-panel rounded-3xl p-8 flex items-center gap-3 text-rose-500">
        <ShieldAlert className="w-6 h-6 shrink-0" />
        <p className="text-sm font-medium">{t.admin.restrictedNotice}</p>
      </div>
    );
  }

  const handleToggleRole = async (target: StaffUserRecord) => {
    const nextRole = target.role === 'admin' ? 'member' : 'admin';
    try {
      await setUserRole(target.user_id, nextRole);
      showToast(t.common.savedSuccess, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleToggleRestriction = async (target: StaffUserRecord) => {
    try {
      await setUserRestriction(
        target.user_id,
        !target.is_suspended,
        suspendReasons[target.user_id] ?? '',
      );
      showToast(t.common.savedSuccess, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleOwnerReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTargetId || resetTempPass.length < 10) return;
    setResetSubmitting(true);
    try {
      await ownerResetUserPassword(resetTargetId, resetTempPass);
      setResetTempPass('');
      showToast(t.common.savedSuccess, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleSaveReport = async (reportId: string) => {
    const draft = reportDrafts[reportId];
    if (!draft) return;
    try {
      await updateReportDecision(reportId, draft.status, draft.notes);
      showToast(t.common.savedSuccess, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announceTitle.trim() || !announceBody.trim()) return;
    setAnnounceSubmitting(true);
    try {
      await sendBroadcastAnnouncement(announceTitle, announceBody);
      setAnnounceTitle('');
      setAnnounceBody('');
      showToast(t.admin.announcementSentSuccess, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setAnnounceSubmitting(false);
    }
  };

  const roleBadgeLabel = (r: StaffUserRecord['role']) => {
    if (r === 'owner') return t.admin.roleOwner;
    if (r === 'admin') return t.admin.roleAdmin;
    return t.admin.roleMember;
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2.5">
          <Shield className="w-7 h-7 text-[var(--accent)]" />
          <span>{t.admin.title}</span>
        </h1>
        <p className="text-sm text-[var(--text-secondary)] max-w-2xl">{t.admin.subtitle}</p>
      </div>

      {/* Segmented Tabs */}
      <div className="inline-flex items-center p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-x-auto max-w-full">
        {(
          [
            { id: 'users', label: t.admin.tabUsers },
            { id: 'reports', label: t.admin.tabReports },
            { id: 'announcements', label: t.admin.tabAnnouncements },
            { id: 'audit', label: t.admin.tabAudit },
          ] as { id: AdminTab; label: string }[]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="glass-panel rounded-3xl p-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
        </div>
      ) : (
        <>
          {tab === 'users' && (
            <div className="space-y-5">
              {role === 'owner' && (
                <form onSubmit={handleOwnerReset} className="glass-elevated rounded-3xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center gap-2 text-[var(--accent)]">
                    <KeyRound className="w-5 h-5" />
                    <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                      {t.admin.resetPasswordHeading}
                    </h2>
                  </div>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {t.admin.resetPasswordDesc}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">{t.admin.selectUserLabel}</label>
                      <select
                        value={resetTargetId}
                        onChange={(e) => setResetTargetId(e.target.value)}
                        required
                        className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
                      >
                        {users.map((u) => (
                          <option key={u.user_id} value={u.user_id}>
                            @{u.username} ({u.display_name || u.username})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">{t.admin.tempPasswordLabel}</label>
                      <input
                        type="password"
                        dir="ltr"
                        required
                        minLength={10}
                        value={resetTempPass}
                        onChange={(e) => setResetTempPass(e.target.value)}
                        placeholder="••••••••••"
                        className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="submit"
                        disabled={resetSubmitting || !resetTargetId}
                        className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition-colors"
                      >
                        {resetSubmitting ? t.common.loading : t.admin.resetPasswordBtn}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <section className="glass-panel rounded-3xl divide-y divide-[var(--border-hairline)] overflow-hidden">
                {users.map((u) => {
                  const isSelf = u.user_id === profile?.id;
                  const canRestrict =
                    !isSelf &&
                    u.role !== 'owner' &&
                    (role === 'owner' || (role === 'admin' && u.role === 'member'));

                  return (
                    <div
                      key={u.user_id}
                      className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[var(--bg-subtle)]/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-bold flex items-center justify-center shrink-0">
                          {(u.display_name || u.username).slice(0, 1).toUpperCase()}
                        </div>
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm truncate">
                              {u.display_name || u.username}
                            </span>
                            <span className="font-mono-num text-xs text-[var(--text-muted)]" dir="ltr">
                              @{u.username}
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                              {roleBadgeLabel(u.role)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                u.is_suspended
                                  ? 'bg-rose-500/12 text-rose-500'
                                  : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {u.is_suspended ? t.admin.suspendedBadge : t.admin.activeBadge}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--text-muted)] font-mono-num">
                            {new Date(u.created_at).toLocaleDateString(locale)}
                            {u.restriction_reason ? ` · ${u.restriction_reason}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {role === 'owner' && u.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => void handleToggleRole(u)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer transition-colors"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                            <span>
                              {u.role === 'admin' ? t.admin.demoteToMember : t.admin.promoteToAdmin}
                            </span>
                          </button>
                        )}

                        {canRestrict && (
                          <>
                            {!u.is_suspended && (
                              <input
                                type="text"
                                value={suspendReasons[u.user_id] ?? ''}
                                onChange={(e) =>
                                  setSuspendReasons((prev) => ({
                                    ...prev,
                                    [u.user_id]: e.target.value,
                                  }))
                                }
                                placeholder={t.admin.suspendReasonPlaceholder}
                                className="min-h-[38px] px-3 rounded-xl app-input text-xs w-44"
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => void handleToggleRestriction(u)}
                              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                                u.is_suspended
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  : 'bg-rose-600 hover:bg-rose-700 text-white'
                              }`}
                            >
                              {u.is_suspended ? (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>{t.admin.restoreUser}</span>
                                </>
                              ) : (
                                <>
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>{t.admin.suspendUser}</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            </div>
          )}

          {tab === 'reports' && (
            <section className="glass-panel rounded-3xl p-5 sm:p-6">
              {reports.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)] text-center py-8">{t.admin.noReports}</p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {reports.map((rep) => {
                    const draft = reportDrafts[rep.id] ?? {
                      status: rep.status,
                      notes: rep.resolution_notes ?? '',
                    };
                    return (
                      <div key={rep.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                            <span className="font-semibold text-sm">{rep.reason}</span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                              {rep.target_type}
                            </span>
                          </div>
                          <span className="text-xs font-mono-num text-[var(--text-muted)]">
                            {new Date(rep.created_at).toLocaleString(locale)}
                          </span>
                        </div>
                        {rep.details && (
                          <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                            {rep.details}
                          </p>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                          <select
                            value={draft.status}
                            onChange={(e) =>
                              setReportDrafts((prev) => ({
                                ...prev,
                                [rep.id]: { ...draft, status: e.target.value as ReportStatus },
                              }))
                            }
                            className="min-h-[40px] px-3 rounded-xl app-input text-xs"
                          >
                            <option value="open">{t.admin.reportStatusOpen}</option>
                            <option value="reviewing">{t.admin.reportStatusReviewing}</option>
                            <option value="resolved">{t.admin.reportStatusResolved}</option>
                            <option value="dismissed">{t.admin.reportStatusDismissed}</option>
                          </select>
                          <input
                            type="text"
                            value={draft.notes}
                            onChange={(e) =>
                              setReportDrafts((prev) => ({
                                ...prev,
                                [rep.id]: { ...draft, notes: e.target.value },
                              }))
                            }
                            placeholder={t.admin.resolutionNotesPlaceholder}
                            className="sm:col-span-2 min-h-[40px] px-3.5 rounded-xl app-input text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveReport(rep.id)}
                            className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer transition-colors"
                          >
                            {t.admin.saveReportBtn}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {tab === 'announcements' && (
            <form onSubmit={handleSendAnnouncement} className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4 max-w-2xl">
              <div className="flex items-center gap-2.5 text-[var(--accent)]">
                <Megaphone className="w-5 h-5" />
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  {t.admin.tabAnnouncements}
                </h2>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">{t.admin.announcementTitleLabel}</label>
                <input
                  type="text"
                  required
                  value={announceTitle}
                  onChange={(e) => setAnnounceTitle(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">{t.admin.announcementBodyLabel}</label>
                <textarea
                  rows={4}
                  required
                  value={announceBody}
                  onChange={(e) => setAnnounceBody(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl app-input text-sm resize-none"
                />
              </div>
              <button
                type="submit"
                disabled={announceSubmitting}
                className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-medium cursor-pointer transition-colors"
              >
                {announceSubmitting ? t.common.loading : t.admin.sendAnnouncementBtn}
              </button>
            </form>
          )}

          {tab === 'audit' && (
            <section className="glass-panel rounded-3xl p-5 sm:p-6">
              {logs.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)] text-center py-8">{t.admin.noLogs}</p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] text-xs">
                  {logs.map((log) => (
                    <div key={log.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-sm">{log.action}</div>
                        <div className="text-[var(--text-muted)] font-mono-num">
                          {log.target_type}
                          {log.target_id ? ` · ${log.target_id}` : ''}
                        </div>
                      </div>
                      <span className="font-mono-num text-[var(--text-muted)]">
                        {new Date(log.created_at).toLocaleString(locale)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
};
