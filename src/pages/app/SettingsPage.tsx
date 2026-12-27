import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Globe,
  HardDrive,
  HelpCircle,
  Laptop,
  Lock,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Sun,
  Trash2,
  User as UserIcon,
  UserCog,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { BrandIcon } from '../../components/BrandIcon';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import { ChatSettingsSection } from '../../components/settings/ChatSettingsSection';
import { DataStorageSection } from '../../components/settings/DataStorageSection';
import { NotificationsSection } from '../../components/settings/NotificationsSection';
import { PrivacySecuritySection } from '../../components/settings/PrivacySecuritySection';
import {
  clearAllLocalMediaCache,
  getLocalMediaCacheStats,
  subscribeLocalMediaCacheUpdates,
  type LocalMediaCacheStats,
} from '../../lib/localMediaCache';
import { triggerServerMediaCleanup } from '../../lib/mediaRetention';
import { clearSignedUrlCache } from '../../lib/storage';
import type { AuditLog, ThemeMode, UserDevice, UserSettings } from '../../types/database';

type SettingsSection =
  | 'account'
  | 'chat'
  | 'privacy'
  | 'notifications'
  | 'storage'
  | 'devices'
  | 'language'
  | 'about';

const VALID_SECTIONS = new Set<SettingsSection>([
  'account',
  'chat',
  'privacy',
  'notifications',
  'storage',
  'devices',
  'language',
  'about',
]);

export const SettingsPage: React.FC = () => {
  const {
    session,
    profile,
    settings,
    role,
    deviceFingerprint,
    changeUsername,
    changePassword,
    updateSettings,
    logout,
    deleteAccount,
  } = useAuth();
  const { t, lang, setLang } = useLanguage();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
  const [searchParams, setSearchParams] = useSearchParams();
  const rawSection = searchParams.get('s') as SettingsSection | null;
  const section: SettingsSection | null = rawSection && VALID_SECTIONS.has(rawSection) ? rawSection : null;

  // Account forms
  const [newUsername, setNewUsername] = useState(profile?.username ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Settings draft synced with Supabase
  const [draft, setDraft] = useState<Partial<UserSettings>>({});

  // Devices & Storage & Staff Governance
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [cloudBytes, setCloudBytes] = useState<number>(0);
  const [localCacheStats, setLocalCacheStats] = useState<LocalMediaCacheStats>({
    totalBytes: 0,
    itemCount: 0,
    breakdown: { photosBytes: 0, videosBytes: 0, audioBytes: 0, partyBytes: 0, docsBytes: 0 },
  });
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const { permission: notifPerm, requestPermission: requestDeviceNotificationPermission } =
    useNotifications();

  // Support report form
  const [reportType, setReportType] = useState<'bug' | 'suggestion'>('bug');
  const [reportReason, setReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');

  useEffect(() => {
    if (profile) setNewUsername(profile.username);
  }, [profile]);

  useEffect(() => {
    if (settings) setDraft(settings);
  }, [settings]);

  const loadDevicesAndStorage = useCallback(async () => {
    if (!supabase || !profile) return;
    const [devRes, attRes, partyMediaRes] = await Promise.all([
      supabase
        .from('user_devices')
        .select('*')
        .eq('user_id', profile.id)
        .eq('is_revoked', false)
        .order('last_active_at', { ascending: false }),
      supabase.from('message_attachments').select('file_size_bytes').eq('uploader_id', profile.id),
      supabase.from('party_media').select('file_size_bytes').eq('uploader_id', profile.id),
    ]);

    if (devRes.data) setDevices(devRes.data as UserDevice[]);

    const total =
      (attRes.data ?? []).reduce((acc, r) => acc + Number((r as { file_size_bytes?: number }).file_size_bytes ?? 0), 0) +
      (partyMediaRes.data ?? []).reduce((acc, r) => acc + Number((r as { file_size_bytes?: number }).file_size_bytes ?? 0), 0);
    setCloudBytes(total);

    if (role === 'owner' || role === 'admin') {
      const { data: logs } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);
      if (logs) setAuditLogs(logs as AuditLog[]);
    }
  }, [profile, role]);

  const refreshLocalCacheStats = useCallback(async () => {
    const stats = await getLocalMediaCacheStats();
    setLocalCacheStats(stats);
  }, []);

  useEffect(() => {
    void loadDevicesAndStorage();
    void refreshLocalCacheStats();
    return subscribeLocalMediaCacheUpdates(() => {
      void refreshLocalCacheStats();
    });
  }, [loadDevicesAndStorage, refreshLocalCacheStats]);

  const handleThemeSelect = (mode: ThemeMode) => {
    setTheme(mode);
    setDraft((d) => ({ ...d, theme_mode: mode }));
    if (session) {
      void updateSettings({ theme_mode: mode }).catch(() => {});
    }
  };

  const handleLanguageSelect = (nextLang: 'en' | 'fa') => {
    setLang(nextLang);
    setDraft((d) => ({ ...d, language: nextLang }));
    if (session) {
      void updateSettings({ language: nextLang }).catch(() => {});
    }
    showToast(t.common.savedSuccess, 'success');
  };

  const handleUsernameUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await changeUsername(newUsername.trim());
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleSaveSettings = async (patch: Partial<UserSettings>) => {
    try {
      await updateSettings(patch);
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!supabase || !profile) return;
    const { error } = await supabase
      .from('user_devices')
      .update({ is_revoked: true })
      .eq('id', deviceId)
      .eq('user_id', profile.id);
    if (error) showToast(error.message, 'error');
    else {
      showToast(t.common.savedSuccess, 'success');
      await loadDevicesAndStorage();
    }
  };

  const handleRevokeOtherDevices = async () => {
    if (!supabase || !profile) return;
    const { error } = await supabase
      .from('user_devices')
      .update({ is_revoked: true })
      .eq('user_id', profile.id)
      .neq('device_fingerprint', deviceFingerprint);
    if (error) showToast(error.message, 'error');
    else {
      showToast(t.common.savedSuccess, 'success');
      await loadDevicesAndStorage();
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await deleteAccount(deletePassword);
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportReason.trim()) return;
    if (!supabase || !profile) return;
    const { error } = await supabase.from('reports').insert({
      reporter_id: profile.id,
      target_type: reportType,
      reason: reportReason.trim(),
      details: reportDetails.trim(),
    });
    if (error) showToast(error.message, 'error');
    else {
      setReportReason('');
      setReportDetails('');
      showToast(t.common.savedSuccess, 'success');
    }
  };

  const clearLocalCache = async () => {
    await clearAllLocalMediaCache();
    clearSignedUrlCache();
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
    await refreshLocalCacheStats();
    showToast(t.common.savedSuccess, 'success');
  };

  const requestBrowserAlerts = async () => {
    await requestDeviceNotificationPermission();
  };

  const roleDisplay =
    role === 'owner'
      ? t.admin.roleOwner
      : role === 'admin'
      ? t.admin.roleAdmin
      : t.admin.roleMember;

  const themeDisplay =
    theme === 'light'
      ? t.controls.themeLight
      : theme === 'dark'
      ? t.controls.themeDark
      : t.controls.themeSystem;

  const menuPreferences: {
    id: SettingsSection;
    label: string;
    value?: string;
    iconBg: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'chat',
      label: t.settings.menuChat,
      value: themeDisplay,
      iconBg: 'bg-sky-500',
      icon: <MessageSquare className="w-4 h-4" />,
    },
    {
      id: 'privacy',
      label: t.settings.menuPrivacy,
      iconBg: 'bg-slate-500',
      icon: <Lock className="w-4 h-4" />,
    },
    {
      id: 'notifications',
      label: t.settings.menuNotifications,
      iconBg: 'bg-rose-500',
      icon: <Bell className="w-4 h-4" />,
    },
    {
      id: 'storage',
      label: t.settings.menuStorage,
      value: `${(cloudBytes / (1024 * 1024)).toFixed(1)} MB`,
      iconBg: 'bg-emerald-500',
      icon: <HardDrive className="w-4 h-4" />,
    },
    {
      id: 'devices',
      label: t.settings.menuDevices,
      value: devices.length > 0 ? String(devices.length) : undefined,
      iconBg: 'bg-amber-500',
      icon: <Laptop className="w-4 h-4" />,
    },
    {
      id: 'language',
      label: t.settings.menuLanguage,
      value: lang === 'fa' ? 'فارسی' : 'English',
      iconBg: 'bg-violet-500',
      icon: <Globe className="w-4 h-4" />,
    },
  ];

  const menuSupport: {
    id: SettingsSection;
    label: string;
    iconBg: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'about',
      label: t.settings.menuAbout,
      iconBg: 'bg-teal-500',
      icon: <HelpCircle className="w-4 h-4" />,
    },
  ];

  const allMenuItems = [
    { id: 'account' as SettingsSection, label: t.settings.menuAccount },
    ...menuPreferences,
    ...menuSupport,
  ];
  const activeMenuItem = section ? allMenuItems.find((m) => m.id === section) : null;

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      {!section ? (
        <>
          {/* Telegram Top Profile Identity Card */}
          {profile && (
            <section className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
              <button
                type="button"
                onClick={() => navigate('/app/profile')}
                className="flex items-center gap-3.5 min-w-0 text-start cursor-pointer group w-full sm:w-auto"
              >
                <div className="w-16 h-16 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center text-xl font-bold overflow-hidden shrink-0 ring-2 ring-[var(--border-hairline)]">
                  {profile.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={profile.username}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (profile.display_name || profile.username).slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight truncate group-hover:text-[var(--accent)] transition-colors">
                    {profile.display_name || profile.username}
                  </h1>
                  <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5 truncate">
                    <span className="font-mono-num" dir="ltr">@{profile.username}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{profile.personal_status}</span>
                  </div>
                </div>
              </button>

              {/* Quick Light / Dark / System Segmented Switch inside Settings */}
              <div
                role="group"
                aria-label={t.settings.themeLabel}
                className="inline-flex items-center p-1 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] shrink-0 w-full sm:w-auto justify-between sm:justify-start"
              >
                {([
                  { id: 'light', label: t.controls.themeLight, icon: <Sun className="w-3.5 h-3.5" /> },
                  { id: 'dark', label: t.controls.themeDark, icon: <Moon className="w-3.5 h-3.5" /> },
                  { id: 'system', label: t.controls.themeSystem, icon: <Monitor className="w-3.5 h-3.5" /> },
                ] as { id: ThemeMode; label: string; icon: React.ReactNode }[]).map((m) => {
                  const active = theme === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleThemeSelect(m.id)}
                      aria-pressed={active}
                      className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[var(--accent)] text-white shadow-xs'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {m.icon}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Telegram Group 1: My Profile & Account */}
          <nav
            aria-label={t.settings.title}
            className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => navigate('/app/profile')}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition-colors text-start min-h-[54px] cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className="w-8 h-8 rounded-[10px] bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                  <UserIcon className="w-4 h-4" />
                </span>
                <span className="text-sm font-medium truncate">{t.settings.myProfileRow}</span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setSearchParams({ s: 'account' })}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition-colors text-start min-h-[54px] cursor-pointer"
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <span className="w-8 h-8 rounded-[10px] bg-pink-500 text-white flex items-center justify-center shrink-0">
                  <UserCog className="w-4 h-4" />
                </span>
                <span className="text-sm font-medium truncate">{t.settings.menuAccount}</span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                {profile && (
                  <span className="text-xs text-[var(--text-muted)] font-mono-num" dir="ltr">
                    @{profile.username}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
              </span>
            </button>
          </nav>

          {/* Telegram Group 2: Preferences */}
          <nav
            aria-label={t.settings.menuChat}
            className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden"
          >
            {menuPreferences.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSearchParams({ s: item.id })}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition-colors text-start min-h-[54px] cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-8 h-8 rounded-[10px] ${item.iconBg} text-white flex items-center justify-center shrink-0`}>
                    {item.icon}
                  </span>
                  <span className="text-sm font-medium truncate">{item.label}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  {item.value && (
                    <span className="text-xs text-[var(--text-muted)]">{item.value}</span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
                </span>
              </button>
            ))}
          </nav>

          {/* Telegram Group 3: Help & Info */}
          <nav
            aria-label={t.settings.sectionsSupport}
            className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden"
          >
            {menuSupport.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSearchParams({ s: item.id })}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition-colors text-start min-h-[54px] cursor-pointer"
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <span className={`w-8 h-8 rounded-[10px] ${item.iconBg} text-white flex items-center justify-center shrink-0`}>
                    {item.icon}
                  </span>
                  <span className="text-sm font-medium truncate">{item.label}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
              </button>
            ))}
          </nav>

          {/* Telegram Bottom Log Out Row */}
          <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-hidden">
            <button
              type="button"
              onClick={logout}
              className="w-full px-4 py-3.5 flex items-center justify-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-sm font-semibold transition-colors cursor-pointer min-h-[52px]"
            >
              <LogOut className="w-4 h-4" />
              <span>{t.settings.logout}</span>
            </button>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {/* Telegram Latest Sub-Page Header (Icon-Only Liquid Glass Circular Back Button) */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSearchParams({})}
              aria-label={t.settings.backToMenu}
              className="w-10 h-10 rounded-full backdrop-blur-xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm hover:bg-[var(--bg-subtle)] active:scale-95 flex items-center justify-center text-[var(--text-primary)] cursor-pointer transition-all shrink-0"
            >
              <ChevronLeft className="w-5 h-5 rtl:rotate-180" />
            </button>
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight truncate">
              {activeMenuItem?.label ?? t.settings.title}
            </h1>
          </div>

          <div className="space-y-4">
            {/* 1. ACCOUNT */}
            {section === 'account' && (
              <>
                <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-base font-bold">{t.settings.accountSectionTitle}</h2>
                    <button
                      type="button"
                      onClick={logout}
                      className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer transition-colors"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{t.settings.logout}</span>
                    </button>
                  </div>

                  {profile && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-2xl p-4">
                      <div>
                        <div className="text-[var(--text-muted)]">{t.settings.joinDate}</div>
                        <div className="font-mono-num font-medium mt-0.5">
                          {new Date(profile.created_at).toLocaleDateString(locale)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-muted)]">{t.settings.roleLabel}</div>
                        <div className="font-semibold text-[var(--accent)] mt-0.5">{roleDisplay}</div>
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleUsernameUpdate} className="space-y-2">
                    <label htmlFor="settings-username" className="block text-xs font-semibold text-[var(--text-secondary)]">
                      {t.settings.changeUsernameLabel}
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        id="settings-username"
                        type="text"
                        dir="ltr"
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value)}
                        className="flex-1 min-h-[44px] px-3.5 rounded-xl app-input text-sm font-mono-num"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium whitespace-nowrap cursor-pointer transition-colors"
                      >
                        {t.settings.saveUsername}
                      </button>
                    </div>
                  </form>

                  <form onSubmit={handlePasswordUpdate} className="space-y-3 pt-4 border-t border-[var(--border-hairline)]">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">{t.settings.changePasswordTitle}</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="password"
                        dir="ltr"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder={t.settings.currentPassword}
                        className="min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                      />
                      <input
                        type="password"
                        dir="ltr"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={t.settings.newPassword}
                        className="min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[42px] px-4 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer transition-colors"
                    >
                      {t.settings.updatePassword}
                    </button>
                  </form>
                </section>

                <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-rose-500/30 p-5 space-y-3">
                  <h3 className="font-display text-base font-bold text-rose-600 dark:text-rose-400">
                    {t.settings.deleteAccountTitle}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {t.settings.deleteAccountWarn}
                  </p>
                  {!showDeleteConfirm ? (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>{t.settings.deleteAccountBtn}</span>
                    </button>
                  ) : (
                    <form onSubmit={handleDeleteAccount} className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="password"
                        dir="ltr"
                        required
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                        placeholder={t.settings.currentPassword}
                        className="flex-1 min-h-[44px] px-3.5 rounded-xl app-input border-rose-500/40 text-sm"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        {t.common.confirm}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(false)}
                        className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs cursor-pointer"
                      >
                        {t.common.cancel}
                      </button>
                    </form>
                  )}
                </section>
              </>
            )}

            {/* 2. CHAT SETTINGS */}
            {section === 'chat' && (
              <ChatSettingsSection
                draft={draft}
                setDraft={setDraft}
                onSaveDbSettings={handleSaveSettings}
                onSelectTheme={handleThemeSelect}
              />
            )}

            {/* 3. PRIVACY & SECURITY */}
            {section === 'privacy' && (
              <PrivacySecuritySection
                draft={draft}
                setDraft={setDraft}
                onSaveDbSettings={handleSaveSettings}
                devicesCount={devices.length}
                onOpenDevices={() => setSearchParams({ s: 'devices' })}
                auditLogs={auditLogs}
              />
            )}

            {/* 4. NOTIFICATIONS & SOUNDS */}
            {section === 'notifications' && (
              <NotificationsSection
                draft={draft}
                setDraft={setDraft}
                onSaveDbSettings={handleSaveSettings}
                notifPerm={notifPerm}
                onRequestBrowserAlerts={requestBrowserAlerts}
              />
            )}

            {/* 5. DATA & STORAGE */}
            {section === 'storage' && (
              <DataStorageSection
                draft={draft}
                setDraft={setDraft}
                onSaveDbSettings={handleSaveSettings}
                cloudBytes={cloudBytes}
                localCacheStats={localCacheStats}
                onClearLocalCache={clearLocalCache}
                canRunServerCleanup={role === 'owner' || role === 'admin'}
                onRunServerCleanup={async () => {
                  const res = await triggerServerMediaCleanup();
                  await loadDevicesAndStorage();
                  return res;
                }}
              />
            )}

            {/* 6. DEVICES */}
            {section === 'devices' && (
              <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold">{t.settings.devicesTitle}</h2>
                  {devices.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeOtherDevices()}
                      className="min-h-[38px] px-3.5 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer transition-colors"
                    >
                      {t.settings.revokeOthers}
                    </button>
                  )}
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{t.settings.devicesNotice}</p>

                <div className="divide-y divide-[var(--border-hairline)]">
                  {devices.map((dev) => {
                    const isCurrent = dev.device_fingerprint === deviceFingerprint;
                    return (
                      <div key={dev.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="text-sm font-semibold flex items-center gap-2">
                            <span>{dev.device_name}</span>
                            {isCurrent && (
                              <span className="text-xs font-medium text-[var(--accent)]">
                                · {t.settings.currentDevice}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] font-mono-num">
                            {dev.os_name} · {dev.browser_name} · {new Date(dev.last_active_at).toLocaleString(locale)}
                          </div>
                        </div>
                        {!isCurrent && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeDevice(dev.id)}
                            className="min-h-[38px] px-3 rounded-xl border border-[var(--border-hairline)] text-xs font-medium text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                          >
                            {t.settings.revokeDevice}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 7. LANGUAGE */}
            {section === 'language' && (
              <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                {[
                  { code: 'en' as const, title: 'English', subtitle: 'English (LTR)' },
                  { code: 'fa' as const, title: 'فارسی', subtitle: 'Persian (RTL)' },
                ].map((opt) => {
                  const selected = lang === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => handleLanguageSelect(opt.code)}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] text-start transition-colors cursor-pointer min-h-[60px]"
                    >
                      <div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">{opt.title}</div>
                        <div className="text-xs text-[var(--text-muted)]">{opt.subtitle}</div>
                      </div>
                      {selected && (
                        <span className="w-7 h-7 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                          <Check className="w-4 h-4" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </section>
            )}

            {/* 8. ABOUT & HELP */}
            {section === 'about' && (
              <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <BrandIcon size={56} />
                    <div>
                      <h2 className="font-display text-lg font-bold">{t.brand}</h2>
                      <p className="text-xs text-[var(--text-muted)]">{t.settings.aboutVersion}</p>
                    </div>
                  </div>
                  <PWAInstallButton />
                </div>

                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{t.settings.aboutDesc}</p>

                <form onSubmit={handleReportSubmit} className="space-y-3 pt-4 border-t border-[var(--border-hairline)]">
                  <h3 className="text-sm font-semibold">{t.settings.reportFormTitle}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select
                      value={reportType}
                      onChange={(e) => setReportType(e.target.value as 'bug' | 'suggestion')}
                      className="min-h-[42px] px-3 rounded-xl app-input text-sm"
                    >
                      <option value="bug">{t.settings.reportTypeBug}</option>
                      <option value="suggestion">{t.settings.reportTypeSuggestion}</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      placeholder={t.settings.reportSummaryPlaceholder}
                      className="sm:col-span-2 min-h-[42px] px-3.5 rounded-xl app-input text-sm"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder={t.settings.reportDetailsPlaceholder}
                    className="w-full px-3.5 py-2.5 rounded-xl app-input text-sm resize-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {t.settings.reportSubmitBtn}
                  </button>
                </form>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
