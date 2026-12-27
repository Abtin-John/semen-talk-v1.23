// SEMEN — Supabase Edge Function: webrtc-ice-config
// Returns STUN servers + optional short-lived TURN credentials exclusively for
// authenticated, non-suspended SEMEN users.
//
// SECURITY & PRIVACY GUARANTEES:
//   - Never transports, relays, or stores any audio/video media.
//   - Never hardcodes or exposes private TURN secrets in frontend bundles.
//   - Verifies caller identity via Supabase Auth JWT on every request.
//   - Enforces strict CORS allowlist (never wildcard '*' on authenticated endpoints).
//   - Sets Cache-Control: no-store and never logs credentials.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN_SERVERS: IceServerEntry[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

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
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
  }

  const isAllowed = allowedOrigins.has('*') ? false : allowedOrigins.has(origin);
  if (!isAllowed) return null;

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

async function generateCoturnHmacCredential(
  userId: string,
  sharedSecret: string,
  ttlSeconds: number,
): Promise<{ username: string; credential: string }> {
  const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
  const username = `${expiry}:${userId}`;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(sharedSecret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(username));
  const bytes = new Uint8Array(sig);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const credential = btoa(binary);
  return { username, credential };
}

async function fetchCloudflareTurnServers(
  tokenId: string,
  apiToken: string,
  ttlSeconds: number,
): Promise<IceServerEntry[] | null> {
  const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(tokenId)}/credentials/generate-ice-servers`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ttl: ttlSeconds }),
  });

  if (!res.ok) return null;
  const payload = (await res.json()) as { iceServers?: IceServerEntry | IceServerEntry[] };
  if (!payload?.iceServers) return null;
  const list = Array.isArray(payload.iceServers) ? payload.iceServers : [payload.iceServers];
  return list.filter((entry) => Boolean(entry?.urls));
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

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ error: 'Server authentication environment is incomplete.' }, 500, corsHeaders);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return jsonResponse({ error: 'Missing bearer token.' }, 401, corsHeaders);
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Unauthorized.' }, 401, corsHeaders);
  }

  // Ensure suspended users cannot request TURN credentials
  const { data: roleRow } = await userClient
    .from('user_roles')
    .select('is_suspended')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (roleRow?.is_suspended) {
    return jsonResponse({ error: 'Account is suspended.' }, 403, corsHeaders);
  }

  const ttlSeconds = 3600;
  const iceServers: IceServerEntry[] = [...DEFAULT_STUN_SERVERS];
  let turnConfigured = false;

  // Option A: Cloudflare Realtime TURN ephemeral credentials (recommended managed TURN)
  const cfTokenId = (Deno.env.get('CLOUDFLARE_TURN_TOKEN_ID') ?? '').trim();
  const cfApiToken = (Deno.env.get('CLOUDFLARE_TURN_API_TOKEN') ?? '').trim();
  if (cfTokenId && cfApiToken) {
    try {
      const cfServers = await fetchCloudflareTurnServers(cfTokenId, cfApiToken, ttlSeconds);
      if (cfServers && cfServers.length > 0) {
        iceServers.push(...cfServers);
        turnConfigured = true;
      }
    } catch {
      // Fall through cleanly to next TURN option or STUN-only P2P
    }
  }

  // Option B: Self-hosted coturn time-limited HMAC REST credentials (RFC 5389 / coturn use-auth-secret)
  const rawTurnUrls = (Deno.env.get('TURN_URLS') ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^turns?:/.test(u));

  if (!turnConfigured && rawTurnUrls.length > 0) {
    const sharedSecret = (Deno.env.get('TURN_SHARED_SECRET') ?? '').trim();
    const staticUsername = (Deno.env.get('TURN_USERNAME') ?? '').trim();
    const staticCredential = (Deno.env.get('TURN_CREDENTIAL') ?? '').trim();

    if (sharedSecret) {
      const creds = await generateCoturnHmacCredential(userData.user.id, sharedSecret, ttlSeconds);
      iceServers.push({
        urls: rawTurnUrls,
        username: creds.username,
        credential: creds.credential,
      });
      turnConfigured = true;
    } else if (staticUsername && staticCredential) {
      iceServers.push({
        urls: rawTurnUrls,
        username: staticUsername,
        credential: staticCredential,
      });
      turnConfigured = true;
    }
  }

  return jsonResponse(
    {
      iceServers,
      turnConfigured,
      iceTransportPolicy: 'all',
      ttlSeconds,
    },
    200,
    corsHeaders,
  );
});
