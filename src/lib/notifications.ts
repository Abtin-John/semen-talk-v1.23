import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { ExtendedNotificationPrefs, VibrationMode } from './settingsPrefs';
import type { NotificationRecord, UserSettings } from '../types/database';

export async function fetchNotifications(userId: string): Promise<NotificationRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) throw new Error(error.message);
  return (data ?? []) as NotificationRecord[];
}

export async function markNotificationRead(id: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  if (error) throw new Error(error.message);
}

export function subscribeToNotifications(
  userId: string,
  onInsert: (n: NotificationRecord) => void,
  onUpdate: (n: NotificationRecord) => void,
): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel: RealtimeChannel = client
    .channel(`user-notifications:${userId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => payload.new && onInsert(payload.new as NotificationRecord),
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => payload.new && onUpdate(payload.new as NotificationRecord),
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export function parseTimeToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function isWithinDndWindow(
  settings: Pick<UserSettings, 'dnd_enabled' | 'dnd_start' | 'dnd_end'> | null,
  now: Date = new Date(),
): boolean {
  if (!settings?.dnd_enabled) return false;
  const startMin = parseTimeToMinutes(settings.dnd_start);
  const endMin = parseTimeToMinutes(settings.dnd_end);
  if (startMin === null || endMin === null || startMin === endMin) {
    return true;
  }
  const currentMin = now.getHours() * 60 + now.getMinutes();
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin <= endMin;
  }
  // Overnight window (e.g. 22:00 -> 07:00)
  return currentMin >= startMin || currentMin <= endMin;
}

export function isNotificationCategoryEnabled(
  category: NotificationRecord['category'],
  settings: UserSettings | null,
): boolean {
  if (!settings) return true;
  switch (category) {
    case 'private_message':
      return settings.notify_private;
    case 'group_message':
      return settings.notify_groups;
    case 'channel_post':
      return settings.notify_channels;
    case 'mention':
      return settings.notify_mentions;
    case 'reply':
      return settings.notify_replies;
    case 'message_request':
      return settings.notify_requests;
    case 'party_invitation':
    case 'party_change':
      return settings.notify_parties;
    case 'birthday':
      return settings.notify_birthdays;
    case 'announcement':
      return settings.notify_announcements;
    default:
      return true;
  }
}

export function getVibrationPattern(mode?: VibrationMode | null): number[] | undefined {
  switch (mode) {
    case 'off':
      return undefined;
    case 'short':
      return [100];
    case 'long':
      return [280, 90, 280];
    case 'default':
    default:
      return [140, 60, 140];
  }
}

export function triggerDeviceVibration(mode?: VibrationMode | null): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  const pattern = getVibrationPattern(mode);
  if (!pattern) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported vibration environments
  }
}

export function updateAppBadgeCount(count: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(count).catch(() => {});
    } else if (typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // Ignore badge API restrictions
  }
}

export function isIOSNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  if (!isIOS) return false;
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return !isStandalone;
}

export function getDeviceNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export function playNotificationSound(soundName?: string | null): void {
  if (typeof window === 'undefined') return;
  const choice = (soundName || 'chime').toLowerCase();
  if (choice === 'none' || choice === 'off' || choice === 'silent') return;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = choice === 'ping' ? 'triangle' : 'sine';
    const baseFreq = choice === 'soft' ? 523.25 : choice === 'ping' ? 784 : 659.25;
    osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.25, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    osc.onended = () => {
      void ctx.close().catch(() => null);
    };
  } catch {
    // Ignore autoplay/AudioContext restrictions before user interaction
  }
}

export async function syncBirthdayNotifications(): Promise<number> {
  if (!supabase) return 0;
  const { data, error } = await supabase.rpc('sync_birthday_notifications');
  if (error) return 0;
  return Number(data ?? 0);
}

export interface DeviceNotificationOptions {
  title: string;
  body?: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
  renotify?: boolean;
  silent?: boolean;
  vibrate?: number[];
}

/**
 * Displays a native OS/device notification.
 * Prefers ServiceWorkerRegistration.showNotification() so notifications work on
 * Android Chrome, iOS 16.4+ installed PWAs, and desktop browsers; falls back to
 * window.Notification when no active Service Worker is registered.
 */
export async function showDeviceNotification(
  opts: DeviceNotificationOptions,
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;

  const safePath = opts.url && opts.url.startsWith('/') ? opts.url : '/app/chats';

  const swOptions: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: opts.body ?? '',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: opts.tag,
    silent: opts.silent ?? false,
    requireInteraction: opts.requireInteraction ?? false,
    data: { url: safePath },
  };
  if (opts.renotify) {
    swOptions.renotify = true;
  }
  if (opts.vibrate && opts.vibrate.length > 0 && !opts.silent) {
    swOptions.vibrate = opts.vibrate;
  }

  // 1. Prefer Service Worker showNotification (mandatory on Android & iOS PWA)
  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race<ServiceWorkerRegistration | null>([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1_500)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(opts.title || 'SEMEN', swOptions);
        return true;
      }
    } catch {
      // Fall through to window.Notification
    }
  }

  // 2. Fallback to Desktop window.Notification constructor
  try {
    const n = new window.Notification(opts.title || 'SEMEN', {
      body: opts.body ?? '',
      icon: '/pwa-192x192.png',
      tag: opts.tag,
      silent: opts.silent ?? false,
    });
    n.onclick = () => {
      window.focus();
      window.dispatchEvent(
        new CustomEvent('semen:navigate-notification', { detail: { path: safePath } }),
      );
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

const recentDeviceAlertKeys = new Map<string, number>();

/**
 * Prevents duplicate OS notifications when both direct table Realtime listeners
 * (useWebPush) and the `public.notifications` feed receive the same event within a short window.
 */
export function shouldDeduplicateDeviceAlert(key: string, windowMs = 8_000, now = Date.now()): boolean {
  if (!key) return false;
  // Prune expired entries occasionally to keep memory bounded
  if (recentDeviceAlertKeys.size > 100) {
    for (const [k, ts] of recentDeviceAlertKeys.entries()) {
      if (now - ts > windowMs) {
        recentDeviceAlertKeys.delete(k);
      }
    }
  }
  const prev = recentDeviceAlertKeys.get(key);
  if (prev !== undefined && now - prev < windowMs) {
    return true;
  }
  recentDeviceAlertKeys.set(key, now);
  return false;
}

export function buildDeviceAlertDedupKey(
  category: NotificationRecord['category'],
  linkPath: string | null | undefined,
  fallbackId: string,
): string {
  if (category === 'private_message' && linkPath) {
    const match = /[?&]c=([^&]+)/.exec(linkPath);
    if (match?.[1]) return `dm-conv:${match[1]}`;
  }
  if (category === 'party_invitation' && linkPath) {
    const match = /[?&]p=([^&]+)/.exec(linkPath);
    if (match?.[1]) return `party-invite:${match[1]}`;
  }
  return `notif:${fallbackId}`;
}

export function triggerBrowserNotificationIfAllowed(
  notification: NotificationRecord,
  settings: UserSettings | null,
  extPrefs?: Pick<
    ExtendedNotificationPrefs,
    'in_app_sounds' | 'in_app_vibrate' | 'show_sender_only' | 'vibration_mode'
  > | null,
): void {
  if (isWithinDndWindow(settings)) return;
  if (!isNotificationCategoryEnabled(notification.category, settings)) return;

  const dedupKey = buildDeviceAlertDedupKey(
    notification.category,
    notification.link_path,
    notification.id,
  );
  if (shouldDeduplicateDeviceAlert(dedupKey)) return;

  const isForeground = typeof document !== 'undefined' && document.visibilityState === 'visible';
  const allowSound = !isForeground || (extPrefs?.in_app_sounds ?? true);
  const allowVibrate = !isForeground || (extPrefs?.in_app_vibrate ?? true);
  const vibPattern = allowVibrate ? getVibrationPattern(extPrefs?.vibration_mode) : undefined;

  if (allowSound) {
    playNotificationSound(settings?.notification_sound);
  }
  if (allowVibrate && extPrefs?.vibration_mode !== 'off') {
    triggerDeviceVibration(extPrefs?.vibration_mode);
  }

  const showPreview = (settings?.lockscreen_preview ?? true) && !(extPrefs?.show_sender_only ?? false);
  const isSilent = (settings?.notification_sound ?? 'chime').toLowerCase() === 'none';

  void showDeviceNotification({
    title: notification.title || 'SEMEN',
    body: showPreview ? notification.body : '',
    tag: notification.id,
    url: notification.link_path || '/app/chats',
    silent: isSilent,
    vibrate: vibPattern,
  });
}

export async function sendTestDeviceNotification(params: {
  title: string;
  body: string;
  soundName?: string | null;
  vibrationMode?: VibrationMode | null;
}): Promise<boolean> {
  playNotificationSound(params.soundName);
  triggerDeviceVibration(params.vibrationMode);
  return showDeviceNotification({
    title: params.title,
    body: params.body,
    tag: `semen-test-${Date.now()}`,
    url: '/app/settings?s=notifications',
    renotify: true,
    vibrate: getVibrationPattern(params.vibrationMode),
  });
}
