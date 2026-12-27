// SEMEN — Supabase Edge Function: web-push-send
// Dispatches encrypted RFC 8291/8292 Web Push notifications using VAPID credentials
// stored strictly in Supabase Edge Function secrets.
//
// Supported Modes:
//   1. POST { "action": "public-key" } (Authenticated Bearer JWT)
//      Returns the public VAPID key so the browser PushManager can subscribe.
//   2. POST { "action": "test" } (Authenticated Bearer JWT)
//      Sends an encrypted test Web Push notification strictly to the caller's own devices.
//   3. Database Webhook POST on `public.notifications` INSERT
//      Authenticated via constant-time `x-webhook-secret` header matching WEB_PUSH_WEBHOOK_SECRET.
//      Respects recipient user_settings (DND, category toggles, lockscreen_preview) and prunes
//      expired (404/410) push subscriptions automatically.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import webpush from 'npm:web-push@3.6.7';

interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface FcmTokenRow {
  id: string;
  user_id: string;
  token: string;
  platform: string;
}

interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cachedFcmAccessToken: { token: string; expiresAtMs: number; projectId: string } | null = null;

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeJson(obj: Record<string, unknown>): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

function parseFcmServiceAccount(raw: string): FcmServiceAccount | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as Partial<FcmServiceAccount>;
    const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
    const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key.replace(/\\n/g, '\n').trim() : '';
    // Restrict project_id strictly to valid GCP project ID chars to prevent URL injection
    if (!/^[a-z0-9-]{6,63}$/.test(projectId)) return null;
    if (!clientEmail.includes('@') || !privateKey.includes('BEGIN PRIVATE KEY')) return null;
    return { project_id: projectId, client_email: clientEmail, private_key: privateKey };
  } catch {
    return null;
  }
}

async function importPkcs8PrivateKey(pem: string): Promise<CryptoKey> {
  const body = pem
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s+/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return crypto.subtle.importKey(
    'pkcs8',
    bytes,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

async function getFcmAccessToken(sa: FcmServiceAccount): Promise<string | null> {
  const nowMs = Date.now();
  if (
    cachedFcmAccessToken &&
    cachedFcmAccessToken.projectId === sa.project_id &&
    cachedFcmAccessToken.expiresAtMs - 60_000 > nowMs
  ) {
    return cachedFcmAccessToken.token;
  }

  try {
    const nowSec = Math.floor(nowMs / 1000);
    const header = base64UrlEncodeJson({ alg: 'RS256', typ: 'JWT' });
    const claimSet = base64UrlEncodeJson({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    });
    const signingInput = `${header}.${claimSet}`;
    const cryptoKey = await importPkcs8PrivateKey(sa.private_key);
    const sigBuffer = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      new TextEncoder().encode(signingInput),
    );
    const jwt = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(sigBuffer))}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    });
    if (!tokenRes.ok) return null;
    const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
    if (typeof tokenData.access_token !== 'string' || !tokenData.access_token) return null;
    const expiresInSec = typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600;
    cachedFcmAccessToken = {
      token: tokenData.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
      projectId: sa.project_id,
    };
    return tokenData.access_token;
  } catch {
    return null;
  }
}

async function dispatchToFcmTokens(
  serviceClient: ReturnType<typeof createClient>,
  sa: FcmServiceAccount,
  tokens: FcmTokenRow[],
  payload: {
    title: string;
    body: string;
    url: string;
    tag: string;
    silent?: boolean;
  },
): Promise<{ sent: number; pruned: number }> {
  if (tokens.length === 0) return { sent: 0, pruned: 0 };
  const accessToken = await getFcmAccessToken(sa);
  if (!accessToken) return { sent: 0, pruned: 0 };

  let sent = 0;
  let pruned = 0;
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;

  for (const row of tokens) {
    try {
      const fcmRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          message: {
            token: row.token,
            notification: {
              title: payload.title,
              body: payload.body,
            },
            data: {
              url: payload.url,
              tag: payload.tag,
            },
            android: {
              priority: 'HIGH',
              notification: {
                channel_id: 'semen_default',
                tag: payload.tag,
                default_sound: !payload.silent,
                default_vibrate_timings: !payload.silent,
              },
            },
          },
        }),
      });

      if (fcmRes.ok) {
        sent += 1;
      } else if (fcmRes.status === 404 || fcmRes.status === 410) {
        await serviceClient.from('fcm_push_tokens').delete().eq('id', row.id);
        pruned += 1;
      } else {
        const errJson = (await fcmRes.json().catch(() => null)) as
          | { error?: { details?: Array<{ errorCode?: string }> } }
          | null;
        const hasUnregistered = errJson?.error?.details?.some(
          (d) => d.errorCode === 'UNREGISTERED' || d.errorCode === 'INVALID_ARGUMENT',
        );
        if (hasUnregistered) {
          await serviceClient.from('fcm_push_tokens').delete().eq('id', row.id);
          pruned += 1;
        }
      }
    } catch {
      // Continue dispatching remaining devices
    }
  }

  return { sent, pruned };
}

interface NotificationWebhookRecord {
  id?: string;
  user_id?: string;
  category?: string;
  title?: string;
  body?: string;
  link_path?: string | null;
}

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

function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Explicitly block loopback, localhost, and raw IP literals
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

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i += 1) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

function parseAllowedOrigins(): Set<string> {
  const raw = [
    Deno.env.get('ALLOWED_ORIGINS') ?? '',
    Deno.env.get('APP_URL') ?? '',
    Deno.env.get('SITE_URL') ?? '',
  ]
    .join(',')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

  if (raw.length === 0) {
    return new Set(['http://localhost:3000', 'http://127.0.0.1:3000']);
  }
  return new Set(raw);
}

function buildCorsHeaders(req: Request, allowedOrigins: Set<string>): Record<string, string> | null {
  const origin = (req.headers.get('Origin') ?? '').trim().replace(/\/$/, '');
  if (!origin) {
    return {
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
  }
  const isAllowed = allowedOrigins.has('*') ? false : allowedOrigins.has(origin);
  if (!isAllowed) return null;

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  corsHeaders: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeLinkPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/app/chats';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/app/chats';
  return trimmed.slice(0, 256);
}

async function dispatchToSubscriptions(
  serviceClient: ReturnType<typeof createClient>,
  subscriptions: PushSubscriptionRow[],
  payload: Record<string, unknown>,
): Promise<{ sent: number; pruned: number }> {
  let sent = 0;
  let pruned = 0;
  const serialized = JSON.stringify(payload);

  for (const sub of subscriptions) {
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      continue;
    }

    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        serialized,
        { TTL: 86_400 },
      );
      sent += 1;
    } catch (err) {
      const statusCode =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      // Clean up expired or revoked browser push endpoints automatically
      if (statusCode === 404 || statusCode === 410) {
        await serviceClient.from('push_subscriptions').delete().eq('id', sub.id);
        pruned += 1;
      }
    }
  }

  return { sent, pruned };
}

Deno.serve(async (req: Request) => {
  const allowedOrigins = parseAllowedOrigins();
  const corsHeaders = buildCorsHeaders(req, allowedOrigins);
  if (!corsHeaders) {
    return jsonResponse({ error: 'Origin not allowed.' }, 403);
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();
  const supabaseServiceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  const vapidPublicKey = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim();
  const vapidPrivateKey = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim();
  const vapidSubject = (Deno.env.get('VAPID_SUBJECT') ?? 'mailto:notifications@semen.app').trim();
  const webhookSecret = (Deno.env.get('WEB_PUSH_WEBHOOK_SECRET') ?? '').trim();
  const fcmServiceAccount = parseFcmServiceAccount(Deno.env.get('FCM_SERVICE_ACCOUNT_JSON') ?? '');

  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ error: 'Supabase environment incomplete.' }, 500, corsHeaders);
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = await req.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400, corsHeaders);
  }

  // Mode 1 & 2: Authenticated user requests (public-key lookup or self-test push)
  const authHeader = req.headers.get('Authorization') ?? '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (body.action === 'public-key' || body.action === 'test') {
    if (!bearerToken) {
      return jsonResponse({ error: 'Missing bearer token.' }, 401, corsHeaders);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${bearerToken}` } },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser(bearerToken);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Unauthorized.' }, 401, corsHeaders);
    }

    const { data: roleRow } = await userClient
      .from('user_roles')
      .select('is_suspended')
      .eq('user_id', userData.user.id)
      .maybeSingle();

    if (roleRow?.is_suspended) {
      return jsonResponse({ error: 'Account is suspended.' }, 403, corsHeaders);
    }

    if (body.action === 'public-key') {
      const configured = Boolean(vapidPublicKey && vapidPrivateKey);
      return jsonResponse(
        {
          configured,
          fcmConfigured: Boolean(fcmServiceAccount),
          publicKey: configured ? vapidPublicKey : null,
        },
        200,
        corsHeaders,
      );
    }

    // Mode 2: Send real Web Push and/or FCM test strictly to the authenticated caller's own devices
    const webPushReady = Boolean(vapidPublicKey && vapidPrivateKey);
    const fcmReady = Boolean(fcmServiceAccount);
    if (!webPushReady && !fcmReady) {
      return jsonResponse(
        { error: 'Neither VAPID keys nor FCM service account are configured on the server.', configured: false },
        503,
        corsHeaders,
      );
    }

    const [{ data: ownSubs, error: subErr }, { data: ownFcmTokens }] = await Promise.all([
      userClient
        .from('push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth')
        .eq('user_id', userData.user.id),
      userClient
        .from('fcm_push_tokens')
        .select('id, user_id, token, platform')
        .eq('user_id', userData.user.id),
    ]);

    if (subErr && !fcmReady) {
      return jsonResponse({ error: 'Failed to load push subscriptions.' }, 500, corsHeaders);
    }

    const subs = (ownSubs ?? []) as PushSubscriptionRow[];
    const fcmTokens = (ownFcmTokens ?? []) as FcmTokenRow[];
    if (subs.length === 0 && fcmTokens.length === 0) {
      return jsonResponse({ sent: 0, pruned: 0, message: 'No active subscriptions found.' }, 200, corsHeaders);
    }

    const pruneClient = supabaseServiceKey
      ? createClient(supabaseUrl, supabaseServiceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : userClient;

    const title = typeof body.title === 'string' && body.title.trim() ? body.title.slice(0, 100) : 'SEMEN Push Active';
    const text =
      typeof body.body === 'string' && body.body.trim()
        ? body.body.slice(0, 200)
        : 'Real-time background notifications are working on this device.';
    const tag = `semen-push-test-${Date.now()}`;

    let totalSent = 0;
    let totalPruned = 0;

    if (webPushReady && subs.length > 0) {
      webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
      const wpRes = await dispatchToSubscriptions(pruneClient, subs, {
        title,
        body: text,
        url: '/app/settings?s=notifications',
        tag,
        renotify: true,
      });
      totalSent += wpRes.sent;
      totalPruned += wpRes.pruned;
    }

    if (fcmReady && fcmServiceAccount && fcmTokens.length > 0) {
      const fcmRes = await dispatchToFcmTokens(pruneClient, fcmServiceAccount, fcmTokens, {
        title,
        body: text,
        url: '/app/settings?s=notifications',
        tag,
      });
      totalSent += fcmRes.sent;
      totalPruned += fcmRes.pruned;
    }

    return jsonResponse(
      { sent: totalSent, pruned: totalPruned, configured: true, fcmConfigured: fcmReady },
      200,
      corsHeaders,
    );
  }

  // Mode 3: Supabase Database Webhook on `public.notifications` INSERT
  const incomingSecret = (req.headers.get('x-webhook-secret') ?? '').trim();
  if (!webhookSecret || !timingSafeEqual(incomingSecret, webhookSecret)) {
    return jsonResponse({ error: 'Forbidden.' }, 403, corsHeaders);
  }

  const webPushReady = Boolean(vapidPublicKey && vapidPrivateKey);
  const fcmReady = Boolean(fcmServiceAccount);
  if (!supabaseServiceKey || (!webPushReady && !fcmReady)) {
    return jsonResponse({ error: 'Push server secrets incomplete.' }, 503, corsHeaders);
  }

  const record = (body.record ?? body.new) as NotificationWebhookRecord | undefined;
  if (!record || typeof record.user_id !== 'string' || !record.user_id) {
    return jsonResponse({ error: 'Missing notification record.' }, 400, corsHeaders);
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [{ data: subsData }, { data: fcmData }, { data: settingsData }, { count: unreadCount }] =
    await Promise.all([
      serviceClient
        .from('push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth')
        .eq('user_id', record.user_id),
      serviceClient
        .from('fcm_push_tokens')
        .select('id, user_id, token, platform')
        .eq('user_id', record.user_id),
      serviceClient
        .from('user_settings')
        .select('lockscreen_preview, notification_sound')
        .eq('user_id', record.user_id)
        .maybeSingle(),
      serviceClient
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', record.user_id)
        .eq('is_read', false),
    ]);

  const subscriptions = (subsData ?? []) as PushSubscriptionRow[];
  const fcmTokens = (fcmData ?? []) as FcmTokenRow[];
  if (subscriptions.length === 0 && fcmTokens.length === 0) {
    return jsonResponse({ sent: 0, pruned: 0 }, 200, corsHeaders);
  }

  const showPreview = settingsData?.lockscreen_preview ?? true;
  const silent = String(settingsData?.notification_sound ?? 'chime').toLowerCase() === 'none';
  const title = typeof record.title === 'string' && record.title.trim() ? record.title.slice(0, 120) : 'SEMEN';
  const messageBody = showPreview && typeof record.body === 'string' ? record.body.slice(0, 240) : '';
  const url = sanitizeLinkPath(record.link_path);
  const tag = typeof record.id === 'string' ? record.id : `semen-${Date.now()}`;

  let totalSent = 0;
  let totalPruned = 0;

  if (webPushReady && subscriptions.length > 0) {
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    const wpRes = await dispatchToSubscriptions(serviceClient, subscriptions, {
      title,
      body: messageBody,
      url,
      tag,
      silent,
      unreadCount: typeof unreadCount === 'number' ? unreadCount : undefined,
    });
    totalSent += wpRes.sent;
    totalPruned += wpRes.pruned;
  }

  if (fcmReady && fcmServiceAccount && fcmTokens.length > 0) {
    const fcmRes = await dispatchToFcmTokens(serviceClient, fcmServiceAccount, fcmTokens, {
      title,
      body: messageBody,
      url,
      tag,
      silent,
    });
    totalSent += fcmRes.sent;
    totalPruned += fcmRes.pruned;
  }

  return jsonResponse({ sent: totalSent, pruned: totalPruned }, 200, corsHeaders);
});
