import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  CalendarHeart,
  Cake,
  Heart,
  Megaphone,
  MessageCircle,
  Pin,
  Radio,
  RotateCcw,
  Sparkles,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import { isIOSNonStandalone } from '../../lib/notifications';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useToast } from '../../contexts/ToastContext';
import {
  DEFAULT_EXTENDED_NOTIFICATION_PREFS,
  loadExtendedSettingsPrefs,
  saveExtendedSettingsPrefs,
  type ExtendedNotificationPrefs,
  type RepeatNotifyInterval,
  type VibrationMode,
} from '../../lib/settingsPrefs';
import type { UserSettings } from '../../types/database';

interface NotificationsSectionProps {
  draft: Partial<UserSettings>;
  setDraft: React.Dispatch<React.SetStateAction<Partial<UserSettings>>>;
  onSaveDbSettings: (patch: Partial<UserSettings>) => Promise<void>;
  notifPerm: NotificationPermission | 'unsupported';
  onRequestBrowserAlerts: () => Promise<void>;
}

const ToggleSwitchRow: React.FC<{
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  icon?: React.ReactNode;
}> = ({ label, hint, checked, onChange, icon }) => (
  <label className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer select-none min-h-[52px]">
    <span className="flex items-center gap-3 min-w-0">
      {icon && <span className="text-[var(--text-secondary)] shrink-0">{icon}</span>}
      <span className="min-w-0">
        <span className="block text-sm font-medium text-[var(--text-primary)] truncate">{label}</span>
        {hint && (
          <span className="block text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
            {hint}
          </span>
        )}
      </span>
    </span>
    <span className="relative inline-flex shrink-0 items-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span className="w-11 h-6 rounded-full bg-[var(--bg-subtle-hover)] border border-[var(--border-hairline)] peer-checked:bg-[var(--accent)] peer-checked:border-[var(--accent)] transition-colors" />
      <span className="absolute start-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
    </span>
  </label>
);

export const NotificationsSection: React.FC<NotificationsSectionProps> = ({
  draft,
  setDraft,
  onSaveDbSettings,
  notifPerm,
  onRequestBrowserAlerts,
}) => {
  const { profile } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const {
    unreadCount,
    openDrawer,
    sendTestAlert,
    pushSupported,
    pushSubscribed,
    pushBusy,
    vapidConfigured,
    subscribeWebPush,
    unsubscribeWebPush,
  } = useNotifications();
  const userId = profile?.id ?? null;
  const iosNeedsInstall = isIOSNonStandalone();

  const [extNotif, setExtNotif] = useState<ExtendedNotificationPrefs>(
    () => loadExtendedSettingsPrefs(userId).notifications,
  );
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setExtNotif(loadExtendedSettingsPrefs(userId).notifications);
  }, [userId]);

  const updateExtNotif = (patch: Partial<ExtendedNotificationPrefs>) => {
    const updated = saveExtendedSettingsPrefs(userId, (prev) => ({
      ...prev,
      notifications: { ...prev.notifications, ...patch },
    }));
    setExtNotif(updated.notifications);
    showToast(t.common.savedSuccess, 'success');
  };

  const handleResetAll = async () => {
    const resetExt = saveExtendedSettingsPrefs(userId, (prev) => ({
      ...prev,
      notifications: { ...DEFAULT_EXTENDED_NOTIFICATION_PREFS },
    }));
    setExtNotif(resetExt.notifications);
    const dbReset: Partial<UserSettings> = {
      notify_private: true,
      notify_groups: true,
      notify_channels: true,
      notify_mentions: true,
      notify_replies: true,
      notify_requests: true,
      notify_parties: true,
      notify_birthdays: true,
      notify_announcements: true,
      notification_sound: 'chime',
      dnd_enabled: false,
      dnd_start: null,
      dnd_end: null,
      lockscreen_preview: true,
    };
    setDraft((d) => ({ ...d, ...dbReset }));
    setConfirmReset(false);
    await onSaveDbSettings(dbReset);
  };

  return (
    <div className="space-y-5">
      {/* Device Notification Permission & Instant Test Card */}
      <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  notifPerm === 'granted'
                    ? 'bg-emerald-500'
                    : notifPerm === 'denied'
                    ? 'bg-rose-500'
                    : 'bg-amber-500'
                }`}
              />
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {notifPerm === 'granted'
                  ? t.notifications.deviceStatusActive
                  : notifPerm === 'denied'
                  ? t.notifications.deviceStatusBlocked
                  : notifPerm === 'unsupported'
                  ? t.notifications.deviceStatusUnsupported
                  : t.notifications.deviceStatusOff}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {notifPerm === 'unsupported'
                ? t.settings.browserNotifyUnsupported
                : t.settings.browserNotifySupport.replace('{status}', notifPerm)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {notifPerm === 'default' && !iosNeedsInstall && (
              <button
                type="button"
                onClick={() => void onRequestBrowserAlerts()}
                className="min-h-[38px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                {t.notifications.enableBrowserAlerts}
              </button>
            )}
            {notifPerm === 'granted' && (
              <button
                type="button"
                onClick={() => void sendTestAlert()}
                className="min-h-[38px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                {t.notifications.testAlertBtn}
              </button>
            )}
            {pushSupported && notifPerm === 'granted' && (
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void (pushSubscribed ? unsubscribeWebPush() : subscribeWebPush())}
                className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                  pushSubscribed
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
                    : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle-hover)]'
                }`}
              >
                {pushSubscribed
                  ? t.notifications.pushUnsubscribeBtn
                  : t.notifications.pushSubscribeBtn}
              </button>
            )}
            <button
              type="button"
              onClick={openDrawer}
              className="min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>{t.notifications.openHistoryBtn}</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-white text-[10px] font-bold font-mono-num">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {pushSupported && notifPerm === 'granted' && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
            <span
              className={`font-medium ${
                pushSubscribed
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {pushSubscribed
                ? t.notifications.pushSubscribedBadge
                : t.notifications.pushUnsubscribedBadge}
            </span>
            {!vapidConfigured && !pushSubscribed && (
              <span className="text-[11px] text-[var(--text-muted)]">
                {t.notifications.pushVapidMissingHint}
              </span>
            )}
          </div>
        )}

        {iosNeedsInstall && (
          <p className="text-xs text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
            {t.notifications.iosInstallHint}
          </p>
        )}

        {notifPerm === 'denied' && (
          <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
            {t.notifications.deniedHelpHint}
          </p>
        )}
      </section>

      {/* 1. NOTIFICATIONS FOR CHATS (Private, Groups, Channels, Stories, Reactions + Mentions/Replies/Requests/Party) */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.notifyChatsSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            icon={<MessageCircle className="w-4 h-4 text-sky-500" />}
            label={t.settings.notifyPrivateLabel}
            checked={Boolean(draft.notify_private)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_private: checked }))}
          />
          <ToggleSwitchRow
            icon={<Users className="w-4 h-4 text-emerald-500" />}
            label={t.settings.notifyGroupsLabel}
            checked={Boolean(draft.notify_groups)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_groups: checked }))}
          />
          <ToggleSwitchRow
            icon={<Radio className="w-4 h-4 text-violet-500" />}
            label={t.settings.notifyChannelsLabel}
            checked={Boolean(draft.notify_channels)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_channels: checked }))}
          />
          <ToggleSwitchRow
            icon={<Sparkles className="w-4 h-4 text-amber-500" />}
            label={t.settings.notifyStoriesLabel}
            checked={extNotif.notify_stories}
            onChange={(checked) => updateExtNotif({ notify_stories: checked })}
          />
          <ToggleSwitchRow
            icon={<Heart className="w-4 h-4 text-rose-500" />}
            label={t.settings.notifyReactionsLabel}
            checked={extNotif.notify_reactions}
            onChange={(checked) => updateExtNotif({ notify_reactions: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.notifyMentionsLabel}
            checked={Boolean(draft.notify_mentions)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_mentions: checked }))}
          />
          <ToggleSwitchRow
            label={t.settings.notifyRepliesLabel}
            checked={Boolean(draft.notify_replies)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_replies: checked }))}
          />
          <ToggleSwitchRow
            label={t.settings.notifyRequestsLabel}
            checked={Boolean(draft.notify_requests)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_requests: checked }))}
          />
          <ToggleSwitchRow
            icon={<CalendarHeart className="w-4 h-4 text-pink-500" />}
            label={t.settings.notifyPartiesLabel}
            checked={Boolean(draft.notify_parties)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_parties: checked }))}
          />
          <ToggleSwitchRow
            icon={<Cake className="w-4 h-4 text-orange-500" />}
            label={t.settings.notifyBirthdaysLabel}
            checked={Boolean(draft.notify_birthdays)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_birthdays: checked }))}
          />
          <ToggleSwitchRow
            icon={<Megaphone className="w-4 h-4 text-indigo-500" />}
            label={t.settings.notifyAnnouncementsLabel}
            checked={Boolean(draft.notify_announcements)}
            onChange={(checked) => setDraft((d) => ({ ...d, notify_announcements: checked }))}
          />
        </section>
      </div>

      {/* 2. BADGE COUNTER */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.notifyBadgeSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            label={t.settings.notifyBadgeIncludeMuted}
            checked={extNotif.badge_include_muted}
            onChange={(checked) => updateExtNotif({ badge_include_muted: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.notifyBadgeIncludeArchived}
            checked={extNotif.badge_include_archived}
            onChange={(checked) => updateExtNotif({ badge_include_archived: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.notifyBadgeCountMessages}
            checked={extNotif.badge_count_messages}
            onChange={(checked) => updateExtNotif({ badge_count_messages: checked })}
          />
        </section>
      </div>

      {/* 3. IN-APP NOTIFICATIONS */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.notifyInAppSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            icon={<Volume2 className="w-4 h-4" />}
            label={t.settings.notifyInAppSounds}
            checked={extNotif.in_app_sounds}
            onChange={(checked) => updateExtNotif({ in_app_sounds: checked })}
          />
          <ToggleSwitchRow
            icon={<BellRing className="w-4 h-4" />}
            label={t.settings.notifyInAppVibrate}
            checked={extNotif.in_app_vibrate}
            onChange={(checked) => updateExtNotif({ in_app_vibrate: checked })}
          />
          <ToggleSwitchRow
            icon={<Bell className="w-4 h-4" />}
            label={t.settings.notifyInAppPreview}
            checked={extNotif.in_app_preview}
            onChange={(checked) => updateExtNotif({ in_app_preview: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.notifyInChatSounds}
            checked={extNotif.in_chat_sounds}
            onChange={(checked) => updateExtNotif({ in_chat_sounds: checked })}
          />
        </section>
      </div>

      {/* 4. EVENTS */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.notifyEventsSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            icon={<UserPlus className="w-4 h-4" />}
            label={t.settings.notifyContactJoinedLabel}
            hint={t.settings.notifyContactJoinedHint}
            checked={extNotif.notify_contact_joined}
            onChange={(checked) => updateExtNotif({ notify_contact_joined: checked })}
          />
          <ToggleSwitchRow
            icon={<Pin className="w-4 h-4" />}
            label={t.settings.notifyPinnedMessagesLabel}
            checked={extNotif.notify_pinned_messages}
            onChange={(checked) => updateExtNotif({ notify_pinned_messages: checked })}
          />
        </section>
      </div>

      {/* 5. SOUND, VIBRATION, DND & LOCKSCREEN PREVIEW */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.notifyCallsScheduleSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            label={t.settings.dndLabel}
            checked={Boolean(draft.dnd_enabled)}
            onChange={(checked) => setDraft((d) => ({ ...d, dnd_enabled: checked }))}
          />
          <ToggleSwitchRow
            label={t.settings.lockscreenPreviewLabel}
            checked={Boolean(draft.lockscreen_preview)}
            onChange={(checked) => setDraft((d) => ({ ...d, lockscreen_preview: checked }))}
          />
          <ToggleSwitchRow
            label={t.settings.notifyShowSenderOnly}
            checked={extNotif.show_sender_only}
            onChange={(checked) => updateExtNotif({ show_sender_only: checked })}
          />
        </section>

        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.settings.notificationSoundLabel}</label>
              <select
                value={draft.notification_sound ?? 'chime'}
                onChange={(e) => setDraft((d) => ({ ...d, notification_sound: e.target.value }))}
                className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm"
              >
                <option value="chime">{t.settings.soundChime}</option>
                <option value="ping">{t.settings.soundPing}</option>
                <option value="soft">{t.settings.soundSoft}</option>
                <option value="none">{t.settings.soundNone}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.settings.notifyVibrationLabel}</label>
              <select
                value={extNotif.vibration_mode}
                onChange={(e) =>
                  updateExtNotif({ vibration_mode: e.target.value as VibrationMode })
                }
                className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm"
              >
                <option value="default">{t.settings.notifyVibrationDefault}</option>
                <option value="short">{t.settings.notifyVibrationShort}</option>
                <option value="long">{t.settings.notifyVibrationLong}</option>
                <option value="off">{t.settings.notifyVibrationOff}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.settings.notifyRepeatLabel}</label>
              <select
                value={extNotif.repeat_notifications}
                onChange={(e) =>
                  updateExtNotif({
                    repeat_notifications: e.target.value as RepeatNotifyInterval,
                  })
                }
                className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm"
              >
                <option value="never">{t.settings.notifyRepeatNever}</option>
                <option value="5m">{t.settings.notifyRepeat5m}</option>
                <option value="15m">{t.settings.notifyRepeat15m}</option>
                <option value="1h">{t.settings.notifyRepeat1h}</option>
                <option value="4h">{t.settings.notifyRepeat4h}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.settings.dndStartLabel}</label>
              <input
                type="time"
                dir="ltr"
                value={draft.dnd_start?.slice(0, 5) ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, dnd_start: e.target.value || null }))}
                className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm font-mono-num"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.settings.dndEndLabel}</label>
              <input
                type="time"
                dir="ltr"
                value={draft.dnd_end?.slice(0, 5) ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, dnd_end: e.target.value || null }))}
                className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm font-mono-num"
              />
            </div>
          </div>
        </section>
      </div>

      {/* 6. CONNECTION & BACKGROUND + RESET */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.notifyOtherSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            label={t.settings.notifyKeepAliveLabel}
            checked={extNotif.keep_alive_service}
            onChange={(checked) => updateExtNotif({ keep_alive_service: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.notifyBackgroundConnLabel}
            checked={extNotif.background_connection}
            onChange={(checked) => updateExtNotif({ background_connection: checked })}
          />
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="w-full flex items-center gap-3 px-4 py-3.5 text-rose-500 hover:bg-rose-500/8 transition-colors text-start cursor-pointer min-h-[52px]"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span className="text-sm font-medium">{t.settings.notifyResetAllBtn}</span>
            </button>
          ) : (
            <div className="px-4 py-3.5 bg-rose-500/5 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">
                {t.settings.notifyResetAllConfirm}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => void handleResetAll()}
                  className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                >
                  {t.settings.confirmActionBtn}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      <button
        type="button"
        onClick={() =>
          void onSaveDbSettings({
            notify_private: draft.notify_private,
            notify_groups: draft.notify_groups,
            notify_channels: draft.notify_channels,
            notify_mentions: draft.notify_mentions,
            notify_replies: draft.notify_replies,
            notify_requests: draft.notify_requests,
            notify_parties: draft.notify_parties,
            notify_birthdays: draft.notify_birthdays,
            notify_announcements: draft.notify_announcements,
            notification_sound: draft.notification_sound,
            dnd_enabled: draft.dnd_enabled,
            dnd_start: draft.dnd_start || null,
            dnd_end: draft.dnd_end || null,
            lockscreen_preview: draft.lockscreen_preview,
          })
        }
        className="w-full sm:w-auto min-h-[44px] px-6 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors"
      >
        {t.settings.saveSettings}
      </button>
    </div>
  );
};
