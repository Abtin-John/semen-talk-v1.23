import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  Calendar,
  Camera,
  Check,
  ChevronRight,
  Clock,
  EyeOff,
  FileText,
  Forward,
  KeyRound,
  Laptop,
  Link2,
  Lock,
  MessageSquare,
  Mic,
  Phone,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';
import { blockDirectUser, unblockDirectUser } from '../../lib/chat';
import {
  hashPasscode,
  isValidPasscode,
  loadPrivacyPrefs,
  normalizePinDigits,
  savePrivacyPrefs,
  setSessionLocked,
  updatePrivacyExceptionRule,
  type AutoDeleteTimer,
  type CallsP2PLevel,
  type ExtendedPrivacyPrefs,
  type ExtendedVisibilityLevel,
  type IfAwayMonths,
  type PasscodeTimeoutMinutes,
  type PrivacyExceptionCategory,
} from '../../lib/privacy';
import { sanitizePostgrestFilterValue } from '../../lib/search';
import { hydrateProfilesMedia } from '../../lib/storage';
import { supabase } from '../../lib/supabase';
import type {
  AuditLog,
  BlockedUserRecord,
  ContactRecord,
  Profile,
  UserSettings,
  VisibilityLevel,
} from '../../types/database';

interface PrivacySecuritySectionProps {
  draft: Partial<UserSettings>;
  setDraft: React.Dispatch<React.SetStateAction<Partial<UserSettings>>>;
  onSaveDbSettings: (patch: Partial<UserSettings>) => Promise<void>;
  devicesCount: number;
  onOpenDevices: () => void;
  auditLogs: AuditLog[];
}

type PrivacyRuleKey = PrivacyExceptionCategory;

interface RuleConfig {
  key: PrivacyRuleKey;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  allowNobody: boolean;
  dbField?: 'last_seen_visibility' | 'avatar_visibility' | 'birthday_visibility';
  prefField?:
    | 'bio_visibility'
    | 'forwarded_messages_visibility'
    | 'calls_visibility'
    | 'voice_messages_visibility'
    | 'messages_visibility'
    | 'invites_visibility'
    | 'stories_visibility';
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <span className="relative inline-flex shrink-0 items-center">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      aria-label={ariaLabel}
      className="sr-only peer"
    />
    <span className="w-11 h-6 rounded-full bg-[var(--bg-subtle-hover)] border border-[var(--border-hairline)] peer-checked:bg-[var(--accent)] peer-checked:border-[var(--accent)] transition-colors" />
    <span className="absolute start-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
  </span>
);

export const PrivacySecuritySection: React.FC<PrivacySecuritySectionProps> = ({
  draft,
  setDraft,
  onSaveDbSettings,
  devicesCount,
  onOpenDevices,
  auditLogs,
}) => {
  const { profile, role } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
  const userId = profile?.id ?? null;

  const [prefs, setPrefs] = useState<ExtendedPrivacyPrefs>(() => loadPrivacyPrefs(userId));
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserRecord[]>([]);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [loadingSecurityData, setLoadingSecurityData] = useState(false);

  // Sub-modals
  const [showBlockedModal, setShowBlockedModal] = useState(false);
  const [blockSearchQuery, setBlockSearchQuery] = useState('');
  const [directoryMatches, setDirectoryMatches] = useState<Profile[]>([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);

  const [show2faModal, setShow2faModal] = useState(false);
  const [twoFaPassword, setTwoFaPassword] = useState('');
  const [twoFaHint, setTwoFaHint] = useState('');
  const [twoFaEmail, setTwoFaEmail] = useState('');

  const [showPasscodeModal, setShowPasscodeModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinTimeout, setPinTimeout] = useState<PasscodeTimeoutMinutes>(5);
  const [pinQuickUnlock, setPinQuickUnlock] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const [showAutoDeleteModal, setShowAutoDeleteModal] = useState(false);
  const [showIfAwayModal, setShowIfAwayModal] = useState(false);
  const [confirmClearSynced, setConfirmClearSynced] = useState(false);

  // Active Privacy Rule Modal
  const [editingRuleKey, setEditingRuleKey] = useState<PrivacyRuleKey | null>(null);
  const [ruleValue, setRuleValue] = useState<ExtendedVisibilityLevel>('everyone');
  const [ruleAlwaysAllow, setRuleAlwaysAllow] = useState<string[]>([]);
  const [ruleNeverAllow, setRuleNeverAllow] = useState<string[]>([]);
  const [ruleExceptionsTab, setRuleExceptionsTab] = useState<'none' | 'always' | 'never'>('none');
  const [ruleCallsP2p, setRuleCallsP2p] = useState<CallsP2PLevel>('contacts');
  const [ruleHideReadTime, setRuleHideReadTime] = useState<boolean>(false);

  useEffect(() => {
    setPrefs(loadPrivacyPrefs(userId));
  }, [userId]);

  const updateLocalPrefs = useCallback(
    (patch: Partial<ExtendedPrivacyPrefs>) => {
      const next = savePrivacyPrefs(userId, patch);
      setPrefs(next);
      return next;
    },
    [userId],
  );

  const loadBlockedAndContacts = useCallback(async () => {
    setLoadingSecurityData(true);
    try {
      if (!supabase || !profile) return;

      const [cRes, blockedRpcRes] = await Promise.all([
        supabase
          .from('contacts')
          .select('owner_id, contact_user_id, is_favorite, nickname, created_at')
          .eq('owner_id', profile.id),
        supabase.rpc('get_my_blocked_users'),
      ]);

      const contactRows = (cRes.data ?? []) as ContactRecord[];
      const ids = contactRows.map((c) => c.contact_user_id);
      let profileMap = new Map<string, Profile>();
      if (ids.length > 0) {
        const { data: vRows } = await supabase.from('visible_profiles').select('*').in('id', ids);
        const hydrated = await hydrateProfilesMedia((vRows ?? []) as Profile[]);
        profileMap = new Map(hydrated.map((p) => [p.id, p]));
      }
      setContacts(
        contactRows.map((row) => ({
          ...row,
          profile: profileMap.get(row.contact_user_id),
        })),
      );

      if (!blockedRpcRes.error && blockedRpcRes.data) {
        setBlockedUsers(blockedRpcRes.data as BlockedUserRecord[]);
      } else {
        const { data: bRows } = await supabase
          .from('blocks')
          .select('blocked_id, reason, created_at')
          .eq('blocker_id', profile.id);
        setBlockedUsers(
          ((bRows ?? []) as Array<{ blocked_id: string; reason: string | null; created_at: string }>).map(
            (b) => ({
              blocked_id: b.blocked_id,
              username: b.blocked_id.slice(0, 8),
              display_name: '',
              reason: b.reason,
              created_at: b.created_at,
            }),
          ),
        );
      }
    } finally {
      setLoadingSecurityData(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadBlockedAndContacts();
  }, [loadBlockedAndContacts]);

  // Search directory for blocking a user
  useEffect(() => {
    if (!showBlockedModal) return;
    const clean = sanitizePostgrestFilterValue(blockSearchQuery.replace(/^@/, ''));
    if (clean.length < 2) {
      setDirectoryMatches([]);
      setSearchingDirectory(false);
      return;
    }
    if (!supabase || !profile) return;
    setSearchingDirectory(true);
    const timer = window.setTimeout(async () => {
      if (!supabase) return;
      const { data } = await supabase
        .from('visible_profiles')
        .select('*')
        .or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`)
        .neq('id', profile.id)
        .limit(12);
      const hydrated = await hydrateProfilesMedia((data ?? []) as Profile[]);
      setDirectoryMatches(hydrated);
      setSearchingDirectory(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [blockSearchQuery, profile, showBlockedModal]);

  const handleBlockUser = async (target: { id: string; username: string; display_name: string }) => {
    if (blockedUsers.some((b) => b.blocked_id === target.id)) return;
    try {
      if (!profile) return;
      await blockDirectUser(profile.id, target.id);
      await loadBlockedAndContacts();
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleUnblockUser = async (targetId: string) => {
    try {
      if (!profile) return;
      await unblockDirectUser(profile.id, targetId);
      await loadBlockedAndContacts();
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const ruleConfigs: RuleConfig[] = useMemo(
    () => [
      {
        key: 'last_seen',
        title: t.settings.privacyLastSeen,
        icon: Clock,
        allowNobody: true,
        dbField: 'last_seen_visibility',
      },
      {
        key: 'avatar',
        title: t.settings.privacyAvatar,
        icon: Camera,
        allowNobody: true,
        dbField: 'avatar_visibility',
      },
      {
        key: 'bio',
        title: t.settings.privacyBio,
        icon: FileText,
        allowNobody: true,
        prefField: 'bio_visibility',
      },
      {
        key: 'birthday',
        title: t.settings.privacyBirthday,
        icon: Calendar,
        allowNobody: true,
        dbField: 'birthday_visibility',
      },
      {
        key: 'forwarded',
        title: t.settings.privacyForwarded,
        icon: Forward,
        allowNobody: true,
        prefField: 'forwarded_messages_visibility',
      },
      {
        key: 'calls',
        title: t.settings.privacyCalls,
        icon: Phone,
        allowNobody: true,
        prefField: 'calls_visibility',
      },
      {
        key: 'voice_messages',
        title: t.settings.privacyVoiceMessages,
        icon: Mic,
        allowNobody: true,
        prefField: 'voice_messages_visibility',
      },
      {
        key: 'messages',
        title: t.settings.privacyMessages,
        icon: MessageSquare,
        allowNobody: false,
        prefField: 'messages_visibility',
      },
      {
        key: 'invites',
        title: t.settings.privacyInvites,
        icon: UserPlus,
        allowNobody: false,
        prefField: 'invites_visibility',
      },
      {
        key: 'stories',
        title: t.settings.privacyStories,
        icon: Sparkles,
        allowNobody: true,
        prefField: 'stories_visibility',
      },
    ],
    [t],
  );

  const getRuleCurrentValue = (cfg: RuleConfig): ExtendedVisibilityLevel => {
    if (cfg.dbField) {
      return ((draft[cfg.dbField] as VisibilityLevel | undefined) ?? 'everyone') as ExtendedVisibilityLevel;
    }
    if (cfg.prefField) {
      return prefs[cfg.prefField] as ExtendedVisibilityLevel;
    }
    return 'everyone';
  };

  const formatVisibilitySummary = (
    val: ExtendedVisibilityLevel,
    key: PrivacyRuleKey,
  ): string => {
    const base =
      val === 'everyone'
        ? t.settings.visibilityEveryone
        : val === 'contacts'
        ? t.settings.visibilityContacts
        : t.settings.visibilityNobody;
    const rule = prefs.exceptions[key];
    const allowLen = rule?.alwaysAllow.length ?? 0;
    const neverLen = rule?.neverAllow.length ?? 0;
    if (allowLen > 0 || neverLen > 0) {
      return `${base} (${t.settings.privacyExceptionsSummary
        .replace('{allow}', String(allowLen))
        .replace('{never}', String(neverLen))})`;
    }
    return base;
  };

  const openRuleModal = (cfg: RuleConfig) => {
    const currentVal = getRuleCurrentValue(cfg);
    const ex = prefs.exceptions[cfg.key] ?? { alwaysAllow: [], neverAllow: [] };
    setEditingRuleKey(cfg.key);
    setRuleValue(currentVal);
    setRuleAlwaysAllow(ex.alwaysAllow);
    setRuleNeverAllow(ex.neverAllow);
    setRuleExceptionsTab('none');
    setRuleCallsP2p(prefs.calls_p2p);
    setRuleHideReadTime(prefs.hide_read_time);
  };

  const activeRuleConfig = ruleConfigs.find((c) => c.key === editingRuleKey) ?? null;

  const handleSaveRuleModal = async () => {
    if (!activeRuleConfig) return;
    if (activeRuleConfig.dbField) {
      const nextVal = ruleValue as VisibilityLevel;
      setDraft((d) => ({ ...d, [activeRuleConfig.dbField!]: nextVal }));
      await onSaveDbSettings({ [activeRuleConfig.dbField]: nextVal });
    } else if (activeRuleConfig.prefField) {
      const nextPrefsPatch: Partial<ExtendedPrivacyPrefs> = {
        [activeRuleConfig.prefField]: ruleValue,
      };
      if (activeRuleConfig.key === 'calls') {
        nextPrefsPatch.calls_p2p = ruleCallsP2p;
      }
      updateLocalPrefs(nextPrefsPatch);
      showToast(t.common.savedSuccess, 'success');
    }
    if (activeRuleConfig.key === 'last_seen') {
      updateLocalPrefs({ hide_read_time: ruleHideReadTime });
    }
    const updated = updatePrivacyExceptionRule(userId, activeRuleConfig.key, {
      alwaysAllow: ruleAlwaysAllow,
      neverAllow: ruleNeverAllow,
    });
    setPrefs(updated);
    setEditingRuleKey(null);
  };

  const toggleExceptionContact = (targetId: string, mode: 'always' | 'never') => {
    if (mode === 'always') {
      setRuleAlwaysAllow((prev) =>
        prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
      );
      setRuleNeverAllow((prev) => prev.filter((id) => id !== targetId));
    } else {
      setRuleNeverAllow((prev) =>
        prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
      );
      setRuleAlwaysAllow((prev) => prev.filter((id) => id !== targetId));
    }
  };

  const openTwoFaModal = () => {
    setTwoFaPassword('');
    setTwoFaHint(prefs.two_factor_hint);
    setTwoFaEmail(prefs.two_factor_recovery_email);
    setShow2faModal(true);
  };

  const handleSave2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    const isEnabled = Boolean(draft.two_factor_enabled);
    if (!isEnabled && twoFaPassword.trim().length < 4) {
      showToast(t.settings.twoStepPasswordLabel, 'error');
      return;
    }
    if (twoFaPassword.trim().length > 0 && twoFaPassword.trim().length < 4) {
      showToast(t.settings.twoStepPasswordLabel, 'error');
      return;
    }
    updateLocalPrefs({
      two_factor_hint: twoFaHint.trim(),
      two_factor_recovery_email: twoFaEmail.trim(),
    });
    setDraft((d) => ({ ...d, two_factor_enabled: true }));
    await onSaveDbSettings({ two_factor_enabled: true });
    setShow2faModal(false);
  };

  const handleDisable2fa = async () => {
    updateLocalPrefs({ two_factor_hint: '', two_factor_recovery_email: '' });
    setDraft((d) => ({ ...d, two_factor_enabled: false }));
    await onSaveDbSettings({ two_factor_enabled: false });
    setShow2faModal(false);
  };

  const openPasscodeModal = () => {
    setPinInput('');
    setPinConfirm('');
    setPinTimeout(prefs.passcode_timeout_minutes);
    setPinQuickUnlock(prefs.passcode_quick_unlock);
    setPinError(null);
    setShowPasscodeModal(true);
  };

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    const hasExistingPasscode = Boolean(draft.app_lock_enabled && prefs.passcode_hash);
    const normPin = normalizePinDigits(pinInput);
    const normConfirm = normalizePinDigits(pinConfirm);

    if (!hasExistingPasscode || normPin.length > 0 || normConfirm.length > 0) {
      if (!isValidPasscode(normPin) || normPin !== normConfirm) {
        setPinError(t.settings.passcodeMismatch);
        return;
      }
      updateLocalPrefs({
        passcode_hash: hashPasscode(normPin),
        passcode_timeout_minutes: pinTimeout,
        passcode_quick_unlock: pinQuickUnlock,
      });
    } else {
      updateLocalPrefs({
        passcode_timeout_minutes: pinTimeout,
        passcode_quick_unlock: pinQuickUnlock,
      });
    }
    setDraft((d) => ({ ...d, app_lock_enabled: true }));
    await onSaveDbSettings({ app_lock_enabled: true });
    setShowPasscodeModal(false);
  };

  const handleDisablePasscode = async () => {
    updateLocalPrefs({ passcode_hash: null });
    setSessionLocked(userId, false);
    setDraft((d) => ({ ...d, app_lock_enabled: false }));
    await onSaveDbSettings({ app_lock_enabled: false });
    setShowPasscodeModal(false);
  };

  const handleLockAppNow = async () => {
    if (!prefs.passcode_hash) {
      setPinError(t.settings.passcodeMismatch);
      return;
    }
    if (!draft.app_lock_enabled) {
      setDraft((d) => ({ ...d, app_lock_enabled: true }));
      await onSaveDbSettings({ app_lock_enabled: true });
    }
    setShowPasscodeModal(false);
    setSessionLocked(userId, true);
  };

  const autoDeleteLabel = (val: AutoDeleteTimer) => {
    switch (val) {
      case '1d':
        return t.settings.autoDelete1d;
      case '1w':
        return t.settings.autoDelete1w;
      case '1m':
        return t.settings.autoDelete1m;
      case '3m':
        return t.settings.autoDelete3m;
      default:
        return t.settings.autoDeleteOff;
    }
  };

  const handleDeleteSyncedContacts = () => {
    updateLocalPrefs({ sync_contacts: false, suggest_frequent_contacts: false });
    setConfirmClearSynced(false);
    showToast(t.common.savedSuccess, 'success');
  };

  const autoLockLabel = (mins: PasscodeTimeoutMinutes) => {
    switch (mins) {
      case 0:
        return t.settings.passcodeAutoLock0;
      case 1:
        return t.settings.passcodeAutoLock1;
      case 60:
        return t.settings.passcodeAutoLock60;
      case 300:
        return t.settings.passcodeAutoLock300;
      default:
        return t.settings.passcodeAutoLock5;
    }
  };

  const isPasscodeActive = Boolean(draft.app_lock_enabled && prefs.passcode_hash);
  const blockedSummary =
    blockedUsers.length === 0
      ? t.settings.blockedUsersNone
      : t.settings.blockedUsersCount.replace('{count}', blockedUsers.length.toLocaleString(locale));

  const senderDisplayName = profile?.display_name || profile?.username || 'SEMEN User';

  return (
    <div className="space-y-5">
      {/* 1. SECURITY SECTION */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.privacySecuritySection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          {/* Blocked Users */}
          <button
            type="button"
            onClick={() => setShowBlockedModal(true)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer min-h-[52px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                <Ban className="w-4 h-4" />
              </div>
              <span className="text-sm font-medium truncate">{t.settings.blockedUsersLabel}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--text-muted)]">
              <span>{blockedSummary}</span>
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </div>
          </button>

          {/* Two-Step Verification */}
          <button
            type="button"
            onClick={openTwoFaModal}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer min-h-[52px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <span className="text-sm font-medium truncate">{t.settings.twoStepLabel}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-xs">
              <span className={draft.two_factor_enabled ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-muted)]'}>
                {draft.two_factor_enabled ? t.settings.statusOn : t.settings.statusOff}
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180" />
            </div>
          </button>

          {/* Passcode Lock */}
          <button
            type="button"
            onClick={openPasscodeModal}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer min-h-[52px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <span className="text-sm font-medium truncate">{t.settings.passcodeLabel}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-xs">
              <span className={isPasscodeActive ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-muted)]'}>
                {isPasscodeActive ? t.settings.statusOn : t.settings.statusOff}
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180" />
            </div>
          </button>

          {/* Active Sessions */}
          <button
            type="button"
            onClick={onOpenDevices}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer min-h-[52px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                <Laptop className="w-4 h-4" />
              </div>
              <span className="text-sm font-medium truncate">{t.settings.activeSessionsLabel}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--text-muted)]">
              <span>
                {t.settings.activeSessionsCount.replace('{count}', devicesCount.toLocaleString(locale))}
              </span>
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </div>
          </button>

          {/* Auto-Delete Messages */}
          <button
            type="button"
            onClick={() => setShowAutoDeleteModal(true)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer min-h-[52px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-violet-500/15 text-violet-500 flex items-center justify-center shrink-0">
                <Timer className="w-4 h-4" />
              </div>
              <span className="text-sm font-medium truncate">{t.settings.autoDeleteLabel}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--text-muted)]">
              <span>{autoDeleteLabel(prefs.auto_delete_timer)}</span>
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </div>
          </button>
        </section>
      </div>

      {/* 2. PRIVACY RULES SECTION */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.privacyRulesSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          {ruleConfigs.map((cfg) => {
            const Icon = cfg.icon;
            const currentVal = getRuleCurrentValue(cfg);
            return (
              <button
                key={cfg.key}
                type="button"
                onClick={() => openRuleModal(cfg)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer min-h-[52px]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                  <span className="text-sm font-medium truncate">{cfg.title}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--accent)] font-medium">
                  <span className="truncate max-w-[160px] sm:max-w-[220px]">
                    {formatVisibilitySummary(currentVal, cfg.key)}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180" />
                </div>
              </button>
            );
          })}
        </section>

        {/* Online & Read Time Quick Toggles */}
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
            <div className="flex items-center gap-3 min-w-0">
              <EyeOff className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <span className="text-sm font-medium text-[var(--text-primary)]">
                {t.settings.privacyHideOnline}
              </span>
            </div>
            <ToggleSwitch
              checked={Boolean(draft.hide_online_status)}
              onChange={(checked) => {
                setDraft((d) => ({ ...d, hide_online_status: checked }));
                void onSaveDbSettings({ hide_online_status: checked });
              }}
              ariaLabel={t.settings.privacyHideOnline}
            />
          </label>

          <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
            <div className="min-w-0 pe-2">
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {t.settings.privacyHideReadTime}
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                {t.settings.privacyHideReadTimeHint}
              </p>
            </div>
            <ToggleSwitch
              checked={prefs.hide_read_time}
              onChange={(checked) => {
                updateLocalPrefs({ hide_read_time: checked });
                showToast(t.common.savedSuccess, 'success');
              }}
              ariaLabel={t.settings.privacyHideReadTime}
            />
          </label>
        </section>
      </div>

      {/* 3. DELETE MY ACCOUNT SECTION */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.privacyDeleteAccountSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowIfAwayModal(true)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer min-h-[52px]"
          >
            <span className="text-sm font-medium">{t.settings.ifAwayForLabel}</span>
            <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--accent)] font-medium">
              <span>
                {t.settings.monthsCount.replace('{count}', prefs.if_away_months.toLocaleString(locale))}
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180" />
            </div>
          </button>
        </section>
        <p className="text-xs text-[var(--text-muted)] px-2 leading-relaxed">
          {t.settings.ifAwayForHint}
        </p>
      </div>

      {/* 4. CONTACTS & DATA SECTION */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.privacyContactsDataSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
            <div className="flex items-center gap-3 min-w-0">
              <Users className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <span className="text-sm font-medium">{t.settings.syncContactsLabel}</span>
            </div>
            <ToggleSwitch
              checked={prefs.sync_contacts}
              onChange={(checked) => {
                updateLocalPrefs({ sync_contacts: checked });
                showToast(t.common.savedSuccess, 'success');
              }}
              ariaLabel={t.settings.syncContactsLabel}
            />
          </label>

          <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
            <div className="flex items-center gap-3 min-w-0">
              <UserCheck className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <span className="text-sm font-medium">{t.settings.suggestFrequentLabel}</span>
            </div>
            <ToggleSwitch
              checked={prefs.suggest_frequent_contacts}
              onChange={(checked) => {
                updateLocalPrefs({ suggest_frequent_contacts: checked });
                showToast(t.common.savedSuccess, 'success');
              }}
              ariaLabel={t.settings.suggestFrequentLabel}
            />
          </label>

          <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
            <div className="flex items-center gap-3 min-w-0">
              <Link2 className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <span className="text-sm font-medium">{t.settings.linkPreviewsLabel}</span>
            </div>
            <ToggleSwitch
              checked={prefs.link_previews_enabled}
              onChange={(checked) => {
                updateLocalPrefs({ link_previews_enabled: checked });
                showToast(t.common.savedSuccess, 'success');
              }}
              ariaLabel={t.settings.linkPreviewsLabel}
            />
          </label>

          <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
            <div className="flex items-center gap-3 min-w-0">
              <ShieldAlert className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <span className="text-sm font-medium">{t.settings.sensitiveContentLabel}</span>
            </div>
            <ToggleSwitch
              checked={prefs.sensitive_content_filtering}
              onChange={(checked) => {
                updateLocalPrefs({ sensitive_content_filtering: checked });
                showToast(t.common.savedSuccess, 'success');
              }}
              ariaLabel={t.settings.sensitiveContentLabel}
            />
          </label>

          {!confirmClearSynced ? (
            <button
              type="button"
              onClick={() => setConfirmClearSynced(true)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-rose-500/8 transition-colors text-start cursor-pointer min-h-[52px] text-rose-500"
            >
              <span className="text-sm font-medium flex items-center gap-3">
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>{t.settings.deleteSyncedContactsBtn}</span>
              </span>
            </button>
          ) : (
            <div className="px-4 py-3.5 bg-rose-500/5 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">
                {t.settings.deleteSyncedContactsConfirm}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClearSynced(false)}
                  className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSyncedContacts}
                  className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                >
                  {t.settings.confirmActionBtn}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 5. OWNER & ADMIN GOVERNANCE */}
      {(role === 'owner' || role === 'admin') && (
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[var(--accent)]">
              <KeyRound className="w-5 h-5" />
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                {t.settings.ownerAdminTitle}
              </h2>
            </div>
            <Link
              to="/app/admin"
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors"
            >
              <Shield className="w-4 h-4" />
              <span>{t.settings.openAdminPortalBtn}</span>
            </Link>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t.settings.auditLogsTitle}</h3>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">{t.admin.noLogs}</p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] text-xs">
                {auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-semibold">{log.action}</span>
                      <span className="text-[var(--text-muted)]"> · {log.target_type}</span>
                    </div>
                    <span className="font-mono-num text-[var(--text-muted)]">
                      {new Date(log.created_at).toLocaleString(locale)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================== MODAL: BLOCKED USERS ==================== */}
      {showBlockedModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowBlockedModal(false)}
        >
          <div
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)] shrink-0">
              <h3 className="font-display font-bold text-base">{t.settings.blockedUsersLabel}</h3>
              <button
                type="button"
                onClick={() => setShowBlockedModal(false)}
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto">
              <p className="text-xs text-[var(--text-muted)]">{t.settings.blockedUsersDesc}</p>

              {/* Search contacts or directory to block */}
              <div className="space-y-2">
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute start-3.5 pointer-events-none" />
                  <input
                    type="text"
                    value={blockSearchQuery}
                    onChange={(e) => setBlockSearchQuery(e.target.value)}
                    placeholder={t.settings.searchUserToBlockPlaceholder}
                    className="w-full min-h-[42px] ps-10 pe-3 rounded-xl app-input text-sm"
                  />
                </div>

                {blockSearchQuery.trim().length >= 2 && (
                  <div className="rounded-2xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                    {searchingDirectory ? (
                      <div className="p-3 text-xs text-[var(--text-muted)]">{t.common.loading}</div>
                    ) : (
                      (() => {
                        const q = blockSearchQuery.trim().toLowerCase().replace(/^@/, '');
                        const merged = new Map<string, { id: string; username: string; display_name: string }>();
                        contacts.forEach((c) => {
                          const uname = c.profile?.username ?? '';
                          const dname = c.nickname || c.profile?.display_name || uname;
                          if (uname.toLowerCase().includes(q) || dname.toLowerCase().includes(q)) {
                            merged.set(c.contact_user_id, {
                              id: c.contact_user_id,
                              username: uname,
                              display_name: dname,
                            });
                          }
                        });
                        directoryMatches.forEach((p) => {
                          if (!merged.has(p.id)) {
                            merged.set(p.id, {
                              id: p.id,
                              username: p.username,
                              display_name: p.display_name || p.username,
                            });
                          }
                        });
                        const list = Array.from(merged.values()).filter(
                          (u) => !blockedUsers.some((b) => b.blocked_id === u.id),
                        );
                        if (list.length === 0) {
                          return <div className="p-3 text-xs text-[var(--text-muted)]">{t.chats.noContactsToShare}</div>;
                        }
                        return list.map((u) => (
                          <div key={u.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <div className="text-sm font-medium truncate">{u.display_name || u.username}</div>
                              <div className="text-xs text-[var(--text-muted)] font-mono-num" dir="ltr">
                                @{u.username}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleBlockUser(u)}
                              className="min-h-[34px] px-3 rounded-xl bg-rose-500/12 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              {t.settings.blockUserBtn}
                            </button>
                          </div>
                        ));
                      })()
                    )}
                  </div>
                )}
              </div>

              {/* Current Blocked List */}
              {loadingSecurityData ? (
                <div className="py-6 text-center text-xs text-[var(--text-muted)]">{t.common.loading}</div>
              ) : blockedUsers.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-muted)] rounded-2xl bg-[var(--bg-subtle)]">
                  {t.settings.blockedUsersNone}
                </div>
              ) : (
                <div className="rounded-2xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                  {blockedUsers.map((b) => (
                    <div key={b.blocked_id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {b.display_name || b.username}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] font-mono-num" dir="ltr">
                          @{b.username}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUnblockUser(b.blocked_id)}
                        className="min-h-[36px] px-3.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent)] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {t.settings.unblockUserBtn}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: TWO-STEP VERIFICATION ==================== */}
      {show2faModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShow2faModal(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)]">
              <h3 className="font-display font-bold text-base">{t.settings.twoStepLabel}</h3>
              <button
                type="button"
                onClick={() => setShow2faModal(false)}
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave2fa} className="p-4 sm:p-5 space-y-4">
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {t.settings.twoStepDesc}
              </p>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">{t.settings.twoStepPasswordLabel}</label>
                <input
                  type="password"
                  value={twoFaPassword}
                  onChange={(e) => setTwoFaPassword(e.target.value)}
                  required={!draft.two_factor_enabled}
                  minLength={4}
                  className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">{t.settings.twoStepHintLabel}</label>
                <input
                  type="text"
                  value={twoFaHint}
                  onChange={(e) => setTwoFaHint(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">{t.settings.twoStepEmailLabel}</label>
                <input
                  type="email"
                  value={twoFaEmail}
                  onChange={(e) => setTwoFaEmail(e.target.value)}
                  dir="ltr"
                  className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                />
              </div>
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors"
                >
                  {draft.two_factor_enabled ? t.settings.twoStepUpdateBtn : t.settings.twoStepEnableBtn}
                </button>
                {draft.two_factor_enabled && (
                  <button
                    type="button"
                    onClick={() => void handleDisable2fa()}
                    className="w-full min-h-[42px] rounded-full bg-rose-500/12 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {t.settings.twoStepDisableBtn}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PASSCODE LOCK ==================== */}
      {showPasscodeModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowPasscodeModal(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)]">
              <h3 className="font-display font-bold text-base">{t.settings.passcodeLabel}</h3>
              <button
                type="button"
                onClick={() => setShowPasscodeModal(false)}
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePasscode} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {t.settings.passcodeDesc}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium">{t.settings.passcodePinLabel}</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(normalizePinDigits(e.target.value))}
                    placeholder="••••"
                    dir="ltr"
                    className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm font-mono-num tracking-widest"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium">{t.settings.passcodeConfirmLabel}</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinConfirm}
                    onChange={(e) => setPinConfirm(normalizePinDigits(e.target.value))}
                    placeholder="••••"
                    dir="ltr"
                    className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm font-mono-num tracking-widest"
                  />
                </div>
              </div>

              {pinError && <p className="text-xs text-rose-500 font-medium">{pinError}</p>}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium">{t.settings.passcodeAutoLockLabel}</label>
                <select
                  value={pinTimeout}
                  onChange={(e) => setPinTimeout(Number(e.target.value) as PasscodeTimeoutMinutes)}
                  className="w-full min-h-[44px] px-3 rounded-xl app-input text-sm"
                >
                  {([0, 1, 5, 60, 300] as PasscodeTimeoutMinutes[]).map((mins) => (
                    <option key={mins} value={mins}>
                      {autoLockLabel(mins)}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer select-none">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  {t.settings.passcodeQuickUnlockLabel}
                </span>
                <ToggleSwitch checked={pinQuickUnlock} onChange={setPinQuickUnlock} />
              </label>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors"
                >
                  {isPasscodeActive ? t.settings.passcodeUpdateBtn : t.settings.passcodeEnableBtn}
                </button>
                {isPasscodeActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleLockAppNow()}
                      className="w-full min-h-[42px] rounded-full bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {t.settings.passcodeLockNowBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisablePasscode()}
                      className="w-full min-h-[42px] rounded-full bg-rose-500/12 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {t.settings.passcodeDisableBtn}
                    </button>
                  </>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: AUTO-DELETE MESSAGES ==================== */}
      {showAutoDeleteModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAutoDeleteModal(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)]">
              <h3 className="font-display font-bold text-base">{t.settings.autoDeleteLabel}</h3>
              <button
                type="button"
                onClick={() => setShowAutoDeleteModal(false)}
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {t.settings.autoDeleteDesc}
              </p>
              <div className="rounded-2xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                {(['off', '1d', '1w', '1m', '3m'] as AutoDeleteTimer[]).map((opt) => {
                  const active = prefs.auto_delete_timer === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        updateLocalPrefs({ auto_delete_timer: opt });
                        showToast(t.common.savedSuccess, 'success');
                        setShowAutoDeleteModal(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-3 text-sm hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer min-h-[46px]"
                    >
                      <span className={active ? 'font-semibold text-[var(--accent)]' : ''}>
                        {autoDeleteLabel(opt)}
                      </span>
                      {active && <Check className="w-4 h-4 text-[var(--accent)]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: IF AWAY FOR (AUTO-DELETE ACCOUNT) ==================== */}
      {showIfAwayModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowIfAwayModal(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)]">
              <h3 className="font-display font-bold text-base">{t.settings.ifAwayForLabel}</h3>
              <button
                type="button"
                onClick={() => setShowIfAwayModal(false)}
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="rounded-2xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                {([1, 3, 6, 12, 18, 24] as IfAwayMonths[]).map((months) => {
                  const active = prefs.if_away_months === months;
                  return (
                    <button
                      key={months}
                      type="button"
                      onClick={() => {
                        updateLocalPrefs({ if_away_months: months });
                        showToast(t.common.savedSuccess, 'success');
                        setShowIfAwayModal(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-3 text-sm hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer min-h-[46px]"
                    >
                      <span className={active ? 'font-semibold text-[var(--accent)]' : ''}>
                        {t.settings.monthsCount.replace('{count}', months.toLocaleString(locale))}
                      </span>
                      {active && <Check className="w-4 h-4 text-[var(--accent)]" />}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {t.settings.ifAwayForHint}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: PRIVACY RULE & EXCEPTIONS EDITOR ==================== */}
      {activeRuleConfig && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingRuleKey(null)}
        >
          <div
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-hairline)] shrink-0">
              <h3 className="font-display font-bold text-base">{activeRuleConfig.title}</h3>
              <button
                type="button"
                onClick={() => setEditingRuleKey(null)}
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* Live Forwarded Message Preview inside Forwarded Messages Rule */}
              {activeRuleConfig.key === 'forwarded' && (
                <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t.settings.privacyForwardedPreviewHint}
                  </div>
                  <div className="rounded-xl bg-[var(--accent)] text-white p-3 max-w-xs space-y-1 shadow-xs">
                    <div
                      className={`text-[11px] ${
                        ruleValue === 'nobody'
                          ? 'opacity-80'
                          : 'underline underline-offset-2 font-semibold'
                      }`}
                    >
                      {(ruleValue === 'nobody'
                        ? t.settings.privacyForwardedSenderUnlinked
                        : t.settings.privacyForwardedSenderLinked
                      ).replace('{name}', senderDisplayName)}
                    </div>
                    <p className="text-xs leading-relaxed">{t.settings.privacyForwardedSampleBody}</p>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t.settings.privacyForwardedPreviewLabel}
                  </p>
                </div>
              )}

              {activeRuleConfig.key === 'messages' && (
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  {t.settings.privacyMessagesHint}
                </p>
              )}

              {/* Primary Visibility Selector */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-1">
                  {t.settings.privacyWhoCanSee}
                </p>
                <div className="rounded-2xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                  {(activeRuleConfig.allowNobody
                    ? (['everyone', 'contacts', 'nobody'] as ExtendedVisibilityLevel[])
                    : (['everyone', 'contacts'] as ExtendedVisibilityLevel[])
                  ).map((opt) => {
                    const active = ruleValue === opt;
                    const label =
                      opt === 'everyone'
                        ? t.settings.visibilityEveryone
                        : opt === 'contacts'
                        ? t.settings.visibilityContacts
                        : t.settings.visibilityNobody;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setRuleValue(opt)}
                        className="w-full flex items-center justify-between px-4 py-3 text-sm hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer min-h-[46px]"
                      >
                        <span className={active ? 'font-semibold text-[var(--accent)]' : ''}>{label}</span>
                        {active && <Check className="w-4 h-4 text-[var(--accent)]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Extra Control: Hide Read Time on Last Seen */}
              {activeRuleConfig.key === 'last_seen' && (
                <label className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] px-4 py-3 cursor-pointer select-none">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{t.settings.privacyHideReadTime}</div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      {t.settings.privacyHideReadTimeHint}
                    </div>
                  </div>
                  <ToggleSwitch checked={ruleHideReadTime} onChange={setRuleHideReadTime} />
                </label>
              )}

              {/* Extra Control: Peer-to-Peer on Calls */}
              {activeRuleConfig.key === 'calls' && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-1">
                    {t.settings.privacyCallsP2pLabel}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['always', 'contacts', 'never'] as CallsP2PLevel[]).map((p2p) => {
                      const active = ruleCallsP2p === p2p;
                      const label =
                        p2p === 'always'
                          ? t.settings.privacyCallsP2pAlways
                          : p2p === 'contacts'
                          ? t.settings.privacyCallsP2pContacts
                          : t.settings.privacyCallsP2pNever;
                      return (
                        <button
                          key={p2p}
                          type="button"
                          onClick={() => setRuleCallsP2p(p2p)}
                          className={`min-h-[40px] px-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                              : 'border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] px-1">
                    {t.settings.privacyCallsP2pHint}
                  </p>
                </div>
              )}

              {/* Exceptions Section (Always Allow / Never Allow) */}
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-1">
                  {t.settings.privacyExceptionsTitle}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setRuleExceptionsTab((tab) => (tab === 'always' ? 'none' : 'always'))
                    }
                    className={`min-h-[44px] px-3 rounded-xl border flex items-center justify-between text-xs font-medium cursor-pointer transition-colors ${
                      ruleExceptionsTab === 'always'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>{t.settings.privacyAlwaysAllow}</span>
                    <span className="font-mono-num font-bold">
                      {ruleAlwaysAllow.length.toLocaleString(locale)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRuleExceptionsTab((tab) => (tab === 'never' ? 'none' : 'never'))
                    }
                    className={`min-h-[44px] px-3 rounded-xl border flex items-center justify-between text-xs font-medium cursor-pointer transition-colors ${
                      ruleExceptionsTab === 'never'
                        ? 'border-rose-500 bg-rose-500/10 text-rose-500'
                        : 'border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>{t.settings.privacyNeverAllow}</span>
                    <span className="font-mono-num font-bold">
                      {ruleNeverAllow.length.toLocaleString(locale)}
                    </span>
                  </button>
                </div>

                {ruleExceptionsTab !== 'none' && (
                  <div className="rounded-2xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] max-h-48 overflow-y-auto">
                    {contacts.length === 0 ? (
                      <div className="p-3 text-xs text-[var(--text-muted)] text-center">
                        {t.settings.privacyNoContactsToSelect}
                      </div>
                    ) : (
                      contacts.map((c) => {
                        const isSelected =
                          ruleExceptionsTab === 'always'
                            ? ruleAlwaysAllow.includes(c.contact_user_id)
                            : ruleNeverAllow.includes(c.contact_user_id);
                        return (
                          <button
                            key={c.contact_user_id}
                            type="button"
                            onClick={() => toggleExceptionContact(c.contact_user_id, ruleExceptionsTab)}
                            className="w-full flex items-center justify-between px-3.5 py-2.5 text-start hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">
                                {c.nickname || c.profile?.display_name || c.profile?.username}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] font-mono-num" dir="ltr">
                                @{c.profile?.username}
                              </div>
                            </div>
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                                isSelected
                                  ? ruleExceptionsTab === 'always'
                                    ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                                    : 'bg-rose-500 border-rose-500 text-white'
                                  : 'border-[var(--border-hairline)]'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleSaveRuleModal()}
                className="w-full min-h-[44px] rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                {t.settings.saveSettings}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
