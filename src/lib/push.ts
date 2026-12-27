import {
  getSupabaseAnonKey,
  getSupabaseEdgeFunctionUrl,
  isSupabaseConfigured,
  supabase,
} from './supabase';

export interface SerializedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type PushSubscribeResult =
  | { status: 'subscribed'; endpoint: string }
  | { status: 'unsupported' }
  | { status: 'permission_denied' }
  | { status: 'vapid_unconfigured' }
  | { status: 'error'; message: string };

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.googleapis.com',
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
  '.webpush.opera.com',
  '.push.samsungosp.com',
  '.push.vivaldi.net',
];

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);

/**
 * Converts a URL-safe base64 VAPID public key into a Uint8Array suitable for
 * `PushManager.subscribe({ applicationServerKey })`.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const cleaned = base64String.trim();
  const padding = '='.repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, '+').replace(/_/g, '/');

  let rawData: string;
  if (typeof atob === 'function') {
    rawData = atob(base64);
  } else {
    rawData = Buffer.from(base64, 'base64').toString('binary');
  }

  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Validates that a Web Push endpoint uses HTTPS and belongs to a known browser push service.
 */
export function isAllowedPushEndpointUrl(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      /^[\d.]+$/.test(host) ||
      host.includes(':')
    ) {
      return false;
    }
    if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) return true;
    return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

/**
 * Validates that a notification click target stays strictly on a safe relative same-origin path.
 */
export function isSafeNotificationPath(rawPath: string | null | undefined): string {
  if (typeof rawPath !== 'string') return '/app/chats';
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/app/chats';
  return trimmed;
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    window.isSecureContext
  );
}

/**
 * Ensures an active Service Worker registration exists with `/service-worker.js`
 * (or the active VitePWA worker which imports `/service-worker.js`).
 */
export async function ensurePushServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;

  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing?.active) {
      return existing;
    }

    const registered = await navigator.serviceWorker.register('/service-worker.js', {
      scope: '/',
    });

    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((resolve) =>
        window.setTimeout(() => resolve(registered), 4_000),
      ),
    ]);

    return ready ?? registered;
  } catch {
    try {
      return await Promise.race<ServiceWorkerRegistration | null>([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2_000)),
      ]);
    } catch {
      return null;
    }
  }
}

function getEnvVapidPublicKey(): string | null {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const key = (env?.VITE_VAPID_PUBLIC_KEY ?? '').trim();
  return key.length >= 32 ? key : null;
}

/**
 * Resolves the public VAPID key from `VITE_VAPID_PUBLIC_KEY` first, or falls back
 * to fetching it from the authenticated `web-push-send` Supabase Edge Function.
 */
export async function resolveVapidPublicKey(accessToken?: string | null): Promise<string | null> {
  const localKey = getEnvVapidPublicKey();
  if (localKey) return localKey;

  if (!isSupabaseConfigured || !accessToken) return null;

  const url = getSupabaseEdgeFunctionUrl('web-push-send');
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: 'public-key' }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { configured?: boolean; publicKey?: string | null };
    if (data?.configured && typeof data.publicKey === 'string' && data.publicKey.trim().length >= 32) {
      return data.publicKey.trim();
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function serializePushSubscription(sub: PushSubscription): SerializedPushSubscription | null {
  const json = sub.toJSON();
  const endpoint = (json.endpoint ?? sub.endpoint ?? '').trim();
  const p256dh = (json.keys?.p256dh ?? '').trim();
  const auth = (json.keys?.auth ?? '').trim();
  if (!endpoint || !p256dh || !auth) return null;
  if (!isAllowedPushEndpointUrl(endpoint)) return null;
  return { endpoint, p256dh, auth };
}

function buildDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
    ? 'Android'
    : /Mac OS X/i.test(ua)
    ? 'macOS'
    : /Windows/i.test(ua)
    ? 'Windows'
    : 'Linux';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : /Chrome\//i.test(ua)
    ? 'Chrome'
    : /Safari\//i.test(ua)
    ? 'Safari'
    : 'Browser';
  return `${os} · ${browser}`;
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  const reg = await ensurePushServiceWorkerRegistration();
  if (!reg || !reg.pushManager) return null;
  try {
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function savePushSubscriptionToSupabase(
  userId: string,
  sub: PushSubscription,
): Promise<boolean> {
  if (!supabase) return false;
  const serialized = serializePushSubscription(sub);
  if (!serialized) return false;

  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: serialized.endpoint,
      p256dh: serialized.p256dh,
      auth: serialized.auth,
      user_agent: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 500),
      device_label: buildDeviceLabel().slice(0, 120),
    },
    { onConflict: 'endpoint' },
  );

  return !error;
}

export async function subscribeDeviceToWebPush(params: {
  userId: string | null;
  accessToken: string | null;
}): Promise<PushSubscribeResult> {
  if (!isWebPushSupported()) {
    return { status: 'unsupported' };
  }

  let perm = window.Notification.permission;
  if (perm === 'default') {
    perm = await window.Notification.requestPermission();
  }
  if (perm !== 'granted') {
    return { status: 'permission_denied' };
  }

  if (!params.userId || !supabase) {
    return { status: 'error', message: 'User session is required for Web Push.' };
  }

  const reg = await ensurePushServiceWorkerRegistration();
  if (!reg || !reg.pushManager) {
    return { status: 'unsupported' };
  }

  const vapidPublicKey = await resolveVapidPublicKey(params.accessToken);
  if (!vapidPublicKey) {
    return { status: 'vapid_unconfigured' };
  }

  try {
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const saved = await savePushSubscriptionToSupabase(params.userId, subscription);
    if (!saved) {
      return { status: 'error', message: 'Failed to save push subscription.' };
    }

    return { status: 'subscribed', endpoint: subscription.endpoint };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Push subscription failed.',
    };
  }
}

export async function unsubscribeDeviceFromWebPush(userId: string | null): Promise<boolean> {
  const existing = await getExistingPushSubscription();
  if (!existing) return true;

  const endpoint = existing.endpoint;
  try {
    await existing.unsubscribe();
  } catch {
    // Continue cleaning up server row even if browser already revoked it
  }

  if (supabase && userId && endpoint) {
    await supabase
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('endpoint', endpoint);
  }
  return true;
}

export async function triggerServerWebPushTest(params: {
  accessToken: string | null;
  title: string;
  body: string;
}): Promise<{ ok: boolean; sent: number }> {
  if (!isSupabaseConfigured || !params.accessToken) {
    return { ok: false, sent: 0 };
  }
  const url = getSupabaseEdgeFunctionUrl('web-push-send');
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) return { ok: false, sent: 0 };

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        action: 'test',
        title: params.title,
        body: params.body,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, sent: 0 };
    const data = (await res.json()) as { sent?: number };
    const sent = Number(data?.sent ?? 0);
    return { ok: sent > 0, sent };
  } catch {
    return { ok: false, sent: 0 };
  } finally {
    window.clearTimeout(timer);
  }
}
