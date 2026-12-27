import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { PushNotifications, type ActionPerformed, type Token } from '@capacitor/push-notifications';
import { isSafeNotificationPath } from './push';
import { supabase } from './supabase';

const FCM_TOKEN_STORAGE_KEY = 'semen.native_fcm_token';
const DEFAULT_ANDROID_CHANNEL_ID = 'semen_default';

export function isNativePushPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getStoredNativeFcmToken(): string | null {
  try {
    const val = window.localStorage.getItem(FCM_TOKEN_STORAGE_KEY);
    return val && val.length >= 20 ? val : null;
  } catch {
    return null;
  }
}

function storeNativeFcmToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(FCM_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(FCM_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/privacy errors
  }
}

function buildNativeDeviceLabel(): string {
  const platform = Capacitor.getPlatform() === 'ios' ? 'iOS App' : 'Android APK';
  return `SEMEN ${platform}`;
}

export async function getNativeNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNativePushPlatform()) return 'unsupported';
  try {
    const status = await PushNotifications.checkPermissions();
    if (status.receive === 'granted') return 'granted';
    if (status.receive === 'denied') return 'denied';
    return 'default';
  } catch {
    return 'unsupported';
  }
}

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (!isNativePushPlatform()) return;
  try {
    await PushNotifications.createChannel({
      id: DEFAULT_ANDROID_CHANNEL_ID,
      name: 'SEMEN Messages & Alerts',
      description: 'Messages, calls, mentions, and party notifications',
      importance: 4,
      visibility: 0,
      sound: 'default',
      vibration: true,
      lights: true,
    });
  } catch {
    // Safe no-op on Android < 8 or unconfigured runtimes
  }
}

export async function saveNativeFcmTokenToSupabase(userId: string, token: string): Promise<boolean> {
  if (!supabase || !userId || !token || token.length < 20) return false;
  const { error } = await supabase.from('fcm_push_tokens').upsert(
    {
      user_id: userId,
      token,
      platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
      device_label: buildNativeDeviceLabel().slice(0, 120),
    },
    { onConflict: 'token' },
  );
  return !error;
}

export async function unregisterNativeFcmPush(userId: string | null): Promise<boolean> {
  if (!isNativePushPlatform()) return true;
  const existingToken = getStoredNativeFcmToken();
  if (supabase && userId && existingToken) {
    await supabase
      .from('fcm_push_tokens')
      .delete()
      .eq('user_id', userId)
      .eq('token', existingToken);
  }
  storeNativeFcmToken(null);
  try {
    await PushNotifications.unregister();
  } catch {
    // Ignore if already unregistered
  }
  return true;
}

export interface NativePushRegistrationResult {
  status: 'subscribed' | 'permission_denied' | 'unsupported' | 'error';
  token?: string;
  message?: string;
}

export async function registerNativeFcmPush(userId: string | null): Promise<NativePushRegistrationResult> {
  if (!isNativePushPlatform()) {
    return { status: 'unsupported' };
  }
  if (!userId || !supabase) {
    return { status: 'error', message: 'User session is required for native push.' };
  }

  try {
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== 'granted') {
      return { status: 'permission_denied' };
    }

    await ensureAndroidNotificationChannel();

    const token = await new Promise<string>((resolve, reject) => {
      let settled = false;
      const handles: PluginListenerHandle[] = [];

      const cleanup = () => {
        for (const h of handles) {
          void h.remove().catch(() => {});
        }
      };

      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('FCM registration timed out. Verify google-services.json is configured.'));
      }, 10_000);

      void (async () => {
        handles.push(
          await PushNotifications.addListener('registration', (ev: Token) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeout);
            cleanup();
            resolve(ev.value);
          }),
        );
        handles.push(
          await PushNotifications.addListener('registrationError', (err: { error: string }) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeout);
            cleanup();
            reject(new Error(err?.error || 'FCM registration failed.'));
          }),
        );
        await PushNotifications.register();
      })().catch((err) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        cleanup();
        reject(err);
      });
    });

    storeNativeFcmToken(token);
    const saved = await saveNativeFcmTokenToSupabase(userId, token);
    if (!saved) {
      return { status: 'error', message: 'Failed to save FCM token to Supabase.' };
    }
    return { status: 'subscribed', token };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Native push registration failed.',
    };
  }
}

export async function attachNativePushTapListener(): Promise<() => void> {
  if (!isNativePushPlatform()) return () => {};
  const handles: PluginListenerHandle[] = [];

  try {
    handles.push(
      await PushNotifications.addListener(
        'pushNotificationActionPerformed',
        (action: ActionPerformed) => {
          const data = action.notification?.data as Record<string, unknown> | undefined;
          const rawPath =
            typeof data?.url === 'string'
              ? data.url
              : typeof data?.link_path === 'string'
              ? data.link_path
              : '/app/chats';
          const safePath = isSafeNotificationPath(rawPath);
          if (typeof window !== 'undefined' && window.location.pathname + window.location.search !== safePath) {
            window.history.pushState({}, '', safePath);
            window.dispatchEvent(new PopStateEvent('popstate'));
          }
        },
      ),
    );
  } catch {
    // Ignore listener setup errors on unconfigured runtimes
  }

  return () => {
    for (const h of handles) {
      void h.remove().catch(() => {});
    }
  };
}
