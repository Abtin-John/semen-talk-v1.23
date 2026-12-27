// SEMEN — Supabase Edge Function: media-retention-cleanup
// Deletes expired media files from Supabase Storage & marks DB rows expired:
//   - chat-media & voice-notes: older than 48 hours
//   - party-media (party_media rows): older than 7 days (1 week)
//   - NEVER deletes 'avatars', 'covers', or party event posters (party_proposals.poster_url)
//
// Authentication:
//   1. Automated Cron / Webhook: `x-cleanup-secret` matching MEDIA_CLEANUP_SECRET
//   2. Staff manual trigger: Authenticated Bearer JWT of an `owner` or `admin` user

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const CHAT_RETENTION_MS = 48 * 60 * 60 * 1000;
const PARTY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const BATCH_LIMIT = 200;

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
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cleanup-secret',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
  }
  const isAllowed = allowedOrigins.has('*') ? false : allowedOrigins.has(origin);
  if (!isAllowed) return null;

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cleanup-secret',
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
  const cleanupSecret = (Deno.env.get('MEDIA_CLEANUP_SECRET') ?? '').trim();

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return jsonResponse({ error: 'Supabase environment incomplete.' }, 500, corsHeaders);
  }

  const incomingSecret = (req.headers.get('x-cleanup-secret') ?? '').trim();
  const hasValidSecret = Boolean(cleanupSecret && incomingSecret && timingSafeEqual(incomingSecret, cleanupSecret));

  if (!hasValidSecret) {
    const authHeader = req.headers.get('Authorization') ?? '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearerToken) {
      return jsonResponse({ error: 'Unauthorized.' }, 401, corsHeaders);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${bearerToken}` } },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser(bearerToken);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Unauthorized.' }, 401, corsHeaders);
    }

    const serviceCheck = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: roleRow } = await serviceCheck
      .from('admin_roles')
      .select('role')
      .eq('user_id', userData.user.id)
      .maybeSingle();

    if (!roleRow || !['owner', 'admin'].includes(String(roleRow.role))) {
      return jsonResponse({ error: 'Forbidden: staff access required.' }, 403, corsHeaders);
    }
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const nowIso = new Date().toISOString();
  const chatCutoffIso = new Date(Date.now() - CHAT_RETENTION_MS).toISOString();
  const partyCutoffIso = new Date(Date.now() - PARTY_RETENTION_MS).toISOString();

  let chatExpired = 0;
  let partyExpired = 0;
  let storageRemoved = 0;

  // 1. Expire & delete chat-media / voice-notes older than 48 hours
  const { data: expiredChatRows, error: chatFetchErr } = await serviceClient
    .from('message_attachments')
    .select('id, storage_bucket, storage_path')
    .in('storage_bucket', ['chat-media', 'voice-notes'])
    .eq('is_expired', false)
    .lte('created_at', chatCutoffIso)
    .limit(BATCH_LIMIT);

  if (!chatFetchErr && expiredChatRows && expiredChatRows.length > 0) {
    const byBucket = new Map<string, string[]>();
    const ids: string[] = [];

    for (const row of expiredChatRows as Array<{ id: string; storage_bucket: string; storage_path: string }>) {
      ids.push(row.id);
      if (row.storage_bucket === 'chat-media' || row.storage_bucket === 'voice-notes') {
        const list = byBucket.get(row.storage_bucket) ?? [];
        if (row.storage_path) list.push(row.storage_path);
        byBucket.set(row.storage_bucket, list);
      }
    }

    for (const [bucket, paths] of byBucket.entries()) {
      if (paths.length === 0) continue;
      const { data: removed } = await serviceClient.storage.from(bucket).remove(paths);
      storageRemoved += Array.isArray(removed) ? removed.length : paths.length;
    }

    const { error: chatUpdateErr } = await serviceClient
      .from('message_attachments')
      .update({ is_expired: true, expired_at: nowIso })
      .in('id', ids);

    if (!chatUpdateErr) {
      chatExpired = ids.length;
    }
  }

  // 2. Expire & delete party-media gallery rows older than 7 days (1 week)
  // Note: 'avatars', 'covers', and party_proposals.poster_url are NEVER touched.
  const { data: expiredPartyRows, error: partyFetchErr } = await serviceClient
    .from('party_media')
    .select('id, storage_path')
    .eq('is_expired', false)
    .lte('created_at', partyCutoffIso)
    .limit(BATCH_LIMIT);

  if (!partyFetchErr && expiredPartyRows && expiredPartyRows.length > 0) {
    const ids: string[] = [];
    const paths: string[] = [];
    for (const row of expiredPartyRows as Array<{ id: string; storage_path: string }>) {
      ids.push(row.id);
      if (row.storage_path) paths.push(row.storage_path);
    }

    if (paths.length > 0) {
      const { data: removed } = await serviceClient.storage.from('party-media').remove(paths);
      storageRemoved += Array.isArray(removed) ? removed.length : paths.length;
    }

    const { error: partyUpdateErr } = await serviceClient
      .from('party_media')
      .update({ is_expired: true, expired_at: nowIso })
      .in('id', ids);

    if (!partyUpdateErr) {
      partyExpired = ids.length;
    }
  }

  return jsonResponse(
    {
      chatExpired,
      partyExpired,
      storageRemoved,
      ranAt: nowIso,
    },
    200,
    corsHeaders,
  );
});
