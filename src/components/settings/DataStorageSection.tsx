import React, { useEffect, useState } from 'react';
import {
  Activity,
  Clock,
  ExternalLink,
  Film,
  HardDrive,
  Image as ImageIcon,
  PauseCircle,
  Phone,
  Plane,
  PlayCircle,
  RotateCcw,
  Server,
  Smartphone,
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';
import type { LocalMediaCacheStats } from '../../lib/localMediaCache';
import type { ServerCleanupResult } from '../../lib/mediaRetention';
import {
  DEFAULT_EXTENDED_STORAGE_PREFS,
  loadExtendedSettingsPrefs,
  saveExtendedSettingsPrefs,
  type ExtendedStoragePrefs,
  type KeepMediaPeriod,
  type LessCallDataMode,
  type MaxCacheSize,
  type MediaDownloadFilter,
} from '../../lib/settingsPrefs';
import type { UserSettings } from '../../types/database';

interface DataStorageSectionProps {
  draft: Partial<UserSettings>;
  setDraft: React.Dispatch<React.SetStateAction<Partial<UserSettings>>>;
  onSaveDbSettings: (patch: Partial<UserSettings>) => Promise<void>;
  cloudBytes: number;
  localCacheStats?: LocalMediaCacheStats;
  onClearLocalCache: () => Promise<void>;
  canRunServerCleanup?: boolean;
  onRunServerCleanup?: () => Promise<ServerCleanupResult>;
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

const MediaFilterChips: React.FC<{
  filter: MediaDownloadFilter;
  onChange: (next: MediaDownloadFilter) => void;
  labels: { photos: string; videos: string; files: string };
}> = ({ filter, onChange, labels }) => (
  <div className="px-4 pb-3 pt-1 flex flex-wrap gap-2 bg-[var(--bg-subtle)]/40">
    {(['photos', 'videos', 'files'] as Array<keyof MediaDownloadFilter>).map((k) => {
      const active = filter[k];
      return (
        <button
          key={k}
          type="button"
          onClick={() => onChange({ ...filter, [k]: !active })}
          className={`min-h-[32px] px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            active
              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
              : 'bg-[var(--bg-surface-elevated)] border-[var(--border-hairline)] text-[var(--text-muted)]'
          }`}
        >
          {labels[k]}
        </button>
      );
    })}
  </div>
);

export const DataStorageSection: React.FC<DataStorageSectionProps> = ({
  draft,
  setDraft,
  onSaveDbSettings,
  cloudBytes,
  localCacheStats,
  onClearLocalCache,
  canRunServerCleanup = false,
  onRunServerCleanup,
}) => {
  const { profile } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
  const userId = profile?.id ?? null;

  const [extStorage, setExtStorage] = useState<ExtendedStoragePrefs>(
    () => loadExtendedSettingsPrefs(userId).storage,
  );
  const [runningCleanup, setRunningCleanup] = useState(false);

  useEffect(() => {
    setExtStorage(loadExtendedSettingsPrefs(userId).storage);
  }, [userId]);

  const updateExtStorage = (patch: Partial<ExtendedStoragePrefs>, silent = false) => {
    const updated = saveExtendedSettingsPrefs(userId, (prev) => ({
      ...prev,
      storage: { ...prev.storage, ...patch },
    }));
    setExtStorage(updated.storage);
    if (!silent) {
      showToast(t.common.savedSuccess, 'success');
    }
  };

  const handleResetAutoDownload = async () => {
    updateExtStorage({
      wifi_media: { ...DEFAULT_EXTENDED_STORAGE_PREFS.wifi_media },
      mobile_media: { ...DEFAULT_EXTENDED_STORAGE_PREFS.mobile_media },
      roaming_media: { ...DEFAULT_EXTENDED_STORAGE_PREFS.roaming_media },
    });
    const resetDb: Partial<UserSettings> = {
      auto_download_wifi: true,
      auto_download_mobile: false,
      auto_download_roaming: false,
      max_auto_download_mb: 15,
    };
    setDraft((d) => ({ ...d, ...resetDb }));
    await onSaveDbSettings(resetDb);
  };

  const totalMb = (cloudBytes / (1024 * 1024)).toFixed(2);
  const localBytes = localCacheStats?.totalBytes ?? 0;
  const localMb = (localBytes / (1024 * 1024)).toFixed(2);
  const localItems = localCacheStats?.itemCount ?? 0;
  const bd = localCacheStats?.breakdown ?? {
    photosBytes: 0,
    videosBytes: 0,
    audioBytes: 0,
    partyBytes: 0,
    docsBytes: 0,
  };
  const pctFor = (val: number) => (localBytes > 0 ? Math.round((val / localBytes) * 100) : 0);

  const handleCleanupClick = async () => {
    if (!onRunServerCleanup || runningCleanup) return;
    setRunningCleanup(true);
    try {
      const res = await onRunServerCleanup();
      showToast(
        `${t.settings.serverCleanupDone}: ${res.chatExpired + res.partyExpired}`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setRunningCleanup(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. DISK & NETWORK USAGE */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.storageUsageSection}
        </p>

        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                  <HardDrive className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-[var(--text-muted)]">{t.settings.localDeviceCacheTitle}</div>
                  <div className="font-mono-num text-xl font-bold text-[var(--accent)]" dir="ltr">
                    {localMb} MB
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {localItems > 0
                      ? `${localItems} ${t.settings.localDeviceItemsCount}`
                      : t.settings.localDeviceCacheEmpty}
                  </div>
                </div>
              </div>

              <div className="ps-4 border-s border-[var(--border-hairline)]">
                <div className="text-xs text-[var(--text-muted)]">{t.settings.cloudStorageUsage}</div>
                <div className="font-mono-num text-base font-bold text-[var(--text-primary)]" dir="ltr">
                  {totalMb} MB
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onClearLocalCache()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-rose-500/12 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.settings.clearCacheBtn}</span>
            </button>
          </div>

          {/* Segmented Local Device Cache Breakdown Bar */}
          <div className="space-y-1.5">
            <div className="h-2.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden flex">
              {localBytes > 0 && (
                <>
                  <div style={{ width: `${pctFor(bd.photosBytes)}%` }} className="h-full bg-sky-500 transition-all" />
                  <div style={{ width: `${pctFor(bd.videosBytes)}%` }} className="h-full bg-violet-500 transition-all" />
                  <div style={{ width: `${pctFor(bd.audioBytes)}%` }} className="h-full bg-emerald-500 transition-all" />
                  <div style={{ width: `${pctFor(bd.partyBytes + bd.docsBytes)}%` }} className="h-full bg-amber-500 transition-all" />
                </>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">{t.settings.storageCacheBreakdown}</p>
          </div>

          {/* Server Media Retention Policy Notice */}
          <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Clock className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {t.settings.retentionPolicyTitle}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  {t.settings.retentionPolicyDesc}
                </p>
              </div>
            </div>
            {canRunServerCleanup && onRunServerCleanup && (
              <button
                type="button"
                disabled={runningCleanup}
                onClick={() => void handleCleanupClick()}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--accent)] shrink-0 cursor-pointer transition-colors disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t.settings.runServerCleanupBtn}</span>
              </button>
            )}
          </div>

          {/* Keep Media & Max Cache Size */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)]">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.settings.storageKeepMediaLabel}</label>
              <select
                value={extStorage.keep_media}
                onChange={(e) => updateExtStorage({ keep_media: e.target.value as KeepMediaPeriod })}
                className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm"
              >
                <option value="3d">{t.settings.storageKeep3d}</option>
                <option value="1w">{t.settings.storageKeep1w}</option>
                <option value="1m">{t.settings.storageKeep1m}</option>
                <option value="forever">{t.settings.storageKeepForever}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.settings.storageMaxCacheLabel}</label>
              <select
                value={extStorage.max_cache_size}
                onChange={(e) =>
                  updateExtStorage({ max_cache_size: e.target.value as MaxCacheSize })
                }
                className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm"
              >
                <option value="500mb">500 MB</option>
                <option value="1gb">1 GB</option>
                <option value="5gb">5 GB</option>
                <option value="16gb">16 GB</option>
                <option value="unlimited">{t.settings.storageMaxUnlimited}</option>
              </select>
            </div>
          </div>

          {/* Network Usage Summary */}
          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">{t.settings.storageNetworkUsageTitle}</div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t.settings.storageNetworkStatsDesc}
                  {extStorage.network_stats_reset_at && (
                    <span className="ms-1 font-mono-num">
                      ({new Date(extStorage.network_stats_reset_at).toLocaleDateString(locale)})
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                updateExtStorage({ network_stats_reset_at: new Date().toISOString() })
              }
              className="min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer transition-colors"
            >
              {t.settings.storageResetStatsBtn}
            </button>
          </div>
        </section>
      </div>

      {/* 2. AUTOMATIC MEDIA DOWNLOAD */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.storageAutoDownloadSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <div>
            <ToggleSwitchRow
              icon={<Smartphone className="w-4 h-4 text-sky-500" />}
              label={t.settings.autoDownloadMobile}
              checked={Boolean(draft.auto_download_mobile)}
              onChange={(checked) => setDraft((d) => ({ ...d, auto_download_mobile: checked }))}
            />
            {Boolean(draft.auto_download_mobile) && (
              <MediaFilterChips
                filter={extStorage.mobile_media}
                onChange={(next) => updateExtStorage({ mobile_media: next })}
                labels={{
                  photos: t.settings.storageMediaPhotos,
                  videos: t.settings.storageMediaVideos,
                  files: t.settings.storageMediaFiles,
                }}
              />
            )}
          </div>

          <div>
            <ToggleSwitchRow
              icon={<Wifi className="w-4 h-4 text-emerald-500" />}
              label={t.settings.autoDownloadWifi}
              checked={Boolean(draft.auto_download_wifi)}
              onChange={(checked) => setDraft((d) => ({ ...d, auto_download_wifi: checked }))}
            />
            {Boolean(draft.auto_download_wifi) && (
              <MediaFilterChips
                filter={extStorage.wifi_media}
                onChange={(next) => updateExtStorage({ wifi_media: next })}
                labels={{
                  photos: t.settings.storageMediaPhotos,
                  videos: t.settings.storageMediaVideos,
                  files: t.settings.storageMediaFiles,
                }}
              />
            )}
          </div>

          <div>
            <ToggleSwitchRow
              icon={<Plane className="w-4 h-4 text-amber-500" />}
              label={t.settings.autoDownloadRoaming}
              checked={Boolean(draft.auto_download_roaming)}
              onChange={(checked) => setDraft((d) => ({ ...d, auto_download_roaming: checked }))}
            />
            {Boolean(draft.auto_download_roaming) && (
              <MediaFilterChips
                filter={extStorage.roaming_media}
                onChange={(next) => updateExtStorage({ roaming_media: next })}
                labels={{
                  photos: t.settings.storageMediaPhotos,
                  videos: t.settings.storageMediaVideos,
                  files: t.settings.storageMediaFiles,
                }}
              />
            )}
          </div>

          <div className="p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="w-full sm:max-w-xs space-y-1.5">
              <label className="text-xs font-medium">{t.settings.maxAutoDownloadLabel}</label>
              <input
                type="number"
                min="0"
                max="100"
                dir="ltr"
                value={Number(draft.max_auto_download_mb ?? 15)}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    max_auto_download_mb: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full min-h-[42px] px-3.5 rounded-xl app-input text-sm font-mono-num"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleResetAutoDownload()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl text-xs font-medium text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.settings.storageResetAutoDownloadBtn}</span>
            </button>
          </div>
        </section>
      </div>

      {/* 3. SAVE TO GALLERY */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.storageSaveGallerySection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            icon={<ImageIcon className="w-4 h-4" />}
            label={t.settings.storageGalleryPrivate}
            checked={extStorage.save_gallery_private}
            onChange={(checked) => updateExtStorage({ save_gallery_private: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.storageGalleryGroups}
            checked={extStorage.save_gallery_groups}
            onChange={(checked) => updateExtStorage({ save_gallery_groups: checked })}
          />
          <ToggleSwitchRow
            label={t.settings.storageGalleryChannels}
            checked={extStorage.save_gallery_channels}
            onChange={(checked) => updateExtStorage({ save_gallery_channels: checked })}
          />
        </section>
      </div>

      {/* 4. STREAMING, AUTO-PLAY & CALLS */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.storageStreamingSection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <ToggleSwitchRow
            icon={<PlayCircle className="w-4 h-4" />}
            label={t.settings.storageStreamVideosLabel}
            hint={t.settings.storageStreamVideosHint}
            checked={extStorage.stream_videos_audio}
            onChange={(checked) => updateExtStorage({ stream_videos_audio: checked })}
          />
          <ToggleSwitchRow
            icon={<Film className="w-4 h-4" />}
            label={t.settings.videoAutoplayLabel}
            checked={Boolean(draft.video_autoplay)}
            onChange={(checked) => setDraft((d) => ({ ...d, video_autoplay: checked }))}
          />
          <ToggleSwitchRow
            label={t.settings.chatAutoplayGifs}
            checked={extStorage.autoplay_gifs}
            onChange={(checked) => updateExtStorage({ autoplay_gifs: checked })}
          />
          <ToggleSwitchRow
            icon={<ExternalLink className="w-4 h-4" />}
            label={t.settings.chatInAppBrowser}
            checked={extStorage.in_app_browser}
            onChange={(checked) => updateExtStorage({ in_app_browser: checked })}
          />
          <ToggleSwitchRow
            icon={<PauseCircle className="w-4 h-4" />}
            label={t.settings.storagePauseMusicLabel}
            checked={extStorage.pause_music_recording}
            onChange={(checked) => updateExtStorage({ pause_music_recording: checked })}
          />
          <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-3 text-sm font-medium">
              <Phone className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <span>{t.settings.storageLessDataCallsLabel}</span>
            </span>
            <select
              value={extStorage.less_data_calls}
              onChange={(e) =>
                updateExtStorage({ less_data_calls: e.target.value as LessCallDataMode })
              }
              className="min-h-[38px] px-3 rounded-xl app-input text-xs font-medium"
            >
              <option value="never">{t.settings.storageLessCallsNever}</option>
              <option value="mobile">{t.settings.storageLessCallsMobile}</option>
              <option value="always">{t.settings.storageLessCallsAlways}</option>
            </select>
          </div>
        </section>
      </div>

      {/* 5. CONNECTION TYPE & PROXY */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] px-2">
          {t.settings.storageProxySection}
        </p>
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-hidden divide-y divide-[var(--border-hairline)]">
          <ToggleSwitchRow
            icon={<Server className="w-4 h-4" />}
            label={t.settings.storageProxyEnableLabel}
            hint={
              extStorage.proxy_enabled
                ? t.settings.storageProxyCustom
                : t.settings.storageProxyDirect
            }
            checked={extStorage.proxy_enabled}
            onChange={(checked) => updateExtStorage({ proxy_enabled: checked })}
          />
          {extStorage.proxy_enabled && (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <label className="text-xs font-medium">{t.settings.storageProxyHostLabel}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={extStorage.proxy_host}
                  onChange={(e) => updateExtStorage({ proxy_host: e.target.value }, true)}
                  placeholder="proxy.example.com"
                  className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm font-mono-num"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">{t.settings.storageProxyPortLabel}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={extStorage.proxy_port}
                  onChange={(e) => updateExtStorage({ proxy_port: e.target.value }, true)}
                  placeholder="1080"
                  className="w-full min-h-[42px] px-3 rounded-xl app-input text-sm font-mono-num"
                />
              </div>
            </div>
          )}
        </section>
      </div>

      <button
        type="button"
        onClick={() =>
          void onSaveDbSettings({
            auto_download_wifi: draft.auto_download_wifi,
            auto_download_mobile: draft.auto_download_mobile,
            auto_download_roaming: draft.auto_download_roaming,
            max_auto_download_mb: draft.max_auto_download_mb,
            video_autoplay: draft.video_autoplay,
          })
        }
        className="w-full sm:w-auto min-h-[44px] px-6 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors"
      >
        {t.settings.saveSettings}
      </button>
    </div>
  );
};
