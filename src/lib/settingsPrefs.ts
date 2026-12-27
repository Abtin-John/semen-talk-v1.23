export type KeepMediaPeriod = '3d' | '1w' | '1m' | 'forever';
export type MaxCacheSize = '500mb' | '1gb' | '5gb' | '16gb' | 'unlimited';
export type LessCallDataMode = 'never' | 'mobile' | 'always';
export type ChatListLines = 2 | 3;
export type SwipeActionType = 'archive' | 'pin' | 'mute' | 'delete';
export type DistanceUnitMode = 'auto' | 'km' | 'mi';
export type AutoNightMode = 'disabled' | 'system' | 'scheduled';
export type RepeatNotifyInterval = 'never' | '5m' | '15m' | '1h' | '4h';
export type VibrationMode = 'default' | 'short' | 'long' | 'off';

export interface MediaDownloadFilter {
  photos: boolean;
  videos: boolean;
  files: boolean;
}

export interface ExtendedChatSettingsPrefs {
  message_corner_radius: number; // 4 to 24
  dim_wallpaper_dark: boolean;
  auto_night_mode: AutoNightMode;
  raise_to_speak: boolean;
  send_by_enter: boolean;
  big_emoji: boolean;
  loop_stickers: boolean;
  suggest_stickers_by_emoji: boolean;
  autoplay_gifs: boolean;
  stream_media: boolean;
  in_app_browser: boolean;
  power_saving_animations: boolean;
  chat_list_lines: ChatListLines;
  swipe_action: SwipeActionType;
  distance_units: DistanceUnitMode;
  auto_save_private: boolean;
  auto_save_groups: boolean;
  auto_save_channels: boolean;
}

export interface ExtendedNotificationPrefs {
  notify_stories: boolean;
  notify_reactions: boolean;
  notify_contact_joined: boolean;
  notify_pinned_messages: boolean;
  show_sender_only: boolean;
  badge_include_muted: boolean;
  badge_include_archived: boolean;
  badge_count_messages: boolean;
  in_app_sounds: boolean;
  in_app_vibrate: boolean;
  in_app_preview: boolean;
  in_chat_sounds: boolean;
  vibration_mode: VibrationMode;
  repeat_notifications: RepeatNotifyInterval;
  keep_alive_service: boolean;
  background_connection: boolean;
}

export interface ExtendedStoragePrefs {
  keep_media: KeepMediaPeriod;
  max_cache_size: MaxCacheSize;
  wifi_media: MediaDownloadFilter;
  mobile_media: MediaDownloadFilter;
  roaming_media: MediaDownloadFilter;
  save_gallery_private: boolean;
  save_gallery_groups: boolean;
  save_gallery_channels: boolean;
  stream_videos_audio: boolean;
  autoplay_gifs: boolean;
  less_data_calls: LessCallDataMode;
  in_app_browser: boolean;
  pause_music_recording: boolean;
  proxy_enabled: boolean;
  proxy_host: string;
  proxy_port: string;
  network_stats_reset_at: string | null;
}

export interface ExtendedUserSettingsPrefs {
  chat: ExtendedChatSettingsPrefs;
  notifications: ExtendedNotificationPrefs;
  storage: ExtendedStoragePrefs;
}

export const DEFAULT_EXTENDED_CHAT_PREFS: ExtendedChatSettingsPrefs = {
  message_corner_radius: 16,
  dim_wallpaper_dark: true,
  auto_night_mode: 'system',
  raise_to_speak: false,
  send_by_enter: true,
  big_emoji: true,
  loop_stickers: true,
  suggest_stickers_by_emoji: true,
  autoplay_gifs: true,
  stream_media: true,
  in_app_browser: true,
  power_saving_animations: false,
  chat_list_lines: 2,
  swipe_action: 'archive',
  distance_units: 'auto',
  auto_save_private: false,
  auto_save_groups: false,
  auto_save_channels: false,
};

export const DEFAULT_EXTENDED_NOTIFICATION_PREFS: ExtendedNotificationPrefs = {
  notify_stories: true,
  notify_reactions: true,
  notify_contact_joined: true,
  notify_pinned_messages: true,
  show_sender_only: false,
  badge_include_muted: false,
  badge_include_archived: false,
  badge_count_messages: true,
  in_app_sounds: true,
  in_app_vibrate: true,
  in_app_preview: true,
  in_chat_sounds: true,
  vibration_mode: 'default',
  repeat_notifications: 'never',
  keep_alive_service: true,
  background_connection: true,
};

export const DEFAULT_EXTENDED_STORAGE_PREFS: ExtendedStoragePrefs = {
  keep_media: '1m',
  max_cache_size: '5gb',
  wifi_media: { photos: true, videos: true, files: true },
  mobile_media: { photos: true, videos: false, files: false },
  roaming_media: { photos: false, videos: false, files: false },
  save_gallery_private: false,
  save_gallery_groups: false,
  save_gallery_channels: false,
  stream_videos_audio: true,
  autoplay_gifs: true,
  less_data_calls: 'mobile',
  in_app_browser: true,
  pause_music_recording: true,
  proxy_enabled: false,
  proxy_host: '',
  proxy_port: '1080',
  network_stats_reset_at: null,
};

export const DEFAULT_EXTENDED_SETTINGS_PREFS: ExtendedUserSettingsPrefs = {
  chat: DEFAULT_EXTENDED_CHAT_PREFS,
  notifications: DEFAULT_EXTENDED_NOTIFICATION_PREFS,
  storage: DEFAULT_EXTENDED_STORAGE_PREFS,
};

const STORAGE_KEY_PREFIX = 'semen.extended_settings.v1.';

export function cloneDefaultExtendedSettings(): ExtendedUserSettingsPrefs {
  return {
    chat: { ...DEFAULT_EXTENDED_CHAT_PREFS },
    notifications: { ...DEFAULT_EXTENDED_NOTIFICATION_PREFS },
    storage: {
      ...DEFAULT_EXTENDED_STORAGE_PREFS,
      wifi_media: { ...DEFAULT_EXTENDED_STORAGE_PREFS.wifi_media },
      mobile_media: { ...DEFAULT_EXTENDED_STORAGE_PREFS.mobile_media },
      roaming_media: { ...DEFAULT_EXTENDED_STORAGE_PREFS.roaming_media },
    },
  };
}

export function loadExtendedSettingsPrefs(
  userId: string | null | undefined,
): ExtendedUserSettingsPrefs {
  const fallback = cloneDefaultExtendedSettings();
  if (!userId || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${userId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ExtendedUserSettingsPrefs>;
    return {
      chat: { ...fallback.chat, ...(parsed.chat ?? {}) },
      notifications: { ...fallback.notifications, ...(parsed.notifications ?? {}) },
      storage: {
        ...fallback.storage,
        ...(parsed.storage ?? {}),
        wifi_media: { ...fallback.storage.wifi_media, ...(parsed.storage?.wifi_media ?? {}) },
        mobile_media: { ...fallback.storage.mobile_media, ...(parsed.storage?.mobile_media ?? {}) },
        roaming_media: {
          ...fallback.storage.roaming_media,
          ...(parsed.storage?.roaming_media ?? {}),
        },
      },
    };
  } catch {
    return fallback;
  }
}

export function saveExtendedSettingsPrefs(
  userId: string | null | undefined,
  updater: (prev: ExtendedUserSettingsPrefs) => ExtendedUserSettingsPrefs,
): ExtendedUserSettingsPrefs {
  const current = loadExtendedSettingsPrefs(userId);
  const next = updater(current);
  if (userId && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${userId}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return next;
}
