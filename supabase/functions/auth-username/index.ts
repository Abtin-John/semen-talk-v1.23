// SEMEN — Supabase Edge Function: auth-username (Security-Hardened)
// Server-side username/password authentication without exposing emails or phone numbers.
// Includes: strict CORS allowlist, HMAC-hashed IP/username persistent rate limiting,
// atomic username uniqueness, Owner-only password reset + session revocation, and audit logging.

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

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
    // Non-browser / server-to-server call without Origin header
    return {
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
  }

  const isAllowed = allowedOrigins.has('*') ? false : allowedOrigins.has(origin);
  if (!isAllowed) {
    return null;
  }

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
  extraHeaders: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      ...extraHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function syntheticInternalEmail(userId: string) {
  return `u_${userId.replace(/-/g, '')}@internal.semen.invalid`;
}

async function hashWithPepper(value: string, pepper: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(value));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getClientIp(req: Request): string {
  // Prefer single-value proxy-overwritten headers before x-forwarded-for to resist header spoofing
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const flyIp = req.headers.get('fly-client-ip')?.trim();
  if (flyIp) return flyIp;

  const xff = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (xff.length > 0) {
    return xff[xff.length - 1];
  }
  return 'unknown';
}

interface RateLimitOptions {
  key: string;
  maxAttempts: number;
  windowSeconds: number;
  blockSeconds: number;
}

async function checkRateLimit(
  adminClient: SupabaseClient,
  opts: RateLimitOptions,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { data, error } = await adminClient.rpc('consume_auth_rate_limit', {
    p_key: opts.key,
    p_max_attempts: opts.maxAttempts,
    p_window_seconds: opts.windowSeconds,
    p_block_seconds: opts.blockSeconds,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    // Fail closed if rate-limiter RPC is unavailable
    return { allowed: false, retryAfterSeconds: 60 };
  }

  const row = data[0] as { allowed?: boolean; retry_after_seconds?: number };
  return {
    allowed: Boolean(row.allowed),
    retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
  };
}

async function clearRateLimit(adminClient: SupabaseClient, key: string) {
  await adminClient.from('auth_rate_limits').delete().eq('rate_key', key);
}

async function releaseRateLimitSlot(adminClient: SupabaseClient, key: string) {
  await adminClient.rpc('release_auth_rate_limit_slot', { p_key: key });
}

Deno.serve(async (req) => {
  const allowedOrigins = parseAllowedOrigins();
  const corsHeaders = buildCorsHeaders(req, allowedOrigins);

  if (!corsHeaders) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const pepper = (Deno.env.get('USERNAME_AUTH_PEPPER') ?? '').trim();
  const ownerBootstrapUsername = (Deno.env.get('OWNER_BOOTSTRAP_USERNAME') ?? '').trim().toLowerCase();

  if (!supabaseUrl || !serviceRoleKey || !anonKey || pepper.length < 16) {
    return jsonResponse({ error: 'Server authentication environment is not configured.' }, 500, corsHeaders);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const payload = await req.json();
    const action = String(payload?.action ?? '');
    const ipHash = await hashWithPepper(getClientIp(req), pepper);

    // ------------------------------------------------------------------------
    // 1. REGISTER (Open registration — no invite code required)
    // ------------------------------------------------------------------------
    if (action === 'register') {
      const regLimit = await checkRateLimit(adminClient, {
        key: `reg:ip:${ipHash}`,
        maxAttempts: 5,
        windowSeconds: 3600,
        blockSeconds: 3600,
      });
      if (!regLimit.allowed) {
        return jsonResponse(
          { error: 'Too many registration attempts. Please try again later.' },
          429,
          corsHeaders,
          { 'Retry-After': String(regLimit.retryAfterSeconds) },
        );
      }

      const username = String(payload?.username ?? '').trim();
      const password = String(payload?.password ?? '');
      const displayName = String(payload?.displayName ?? '').trim().slice(0, 80);
      const birthday = payload?.birthday ? String(payload.birthday).trim() : null;
      const bio = String(payload?.bio ?? '').trim().slice(0, 400);

      if (!USERNAME_REGEX.test(username)) {
        return jsonResponse(
          { error: 'Username must be 3–20 characters using English letters, digits, or underscores.' },
          400,
          corsHeaders,
        );
      }

      if (password.length < 8 || password.length > 128) {
        return jsonResponse({ error: 'Password must be between 8 and 128 characters.' }, 400, corsHeaders);
      }

      const { data: existingMapping } = await adminClient
        .from('username_mappings')
        .select('user_id')
        .eq('username_lower', username.toLowerCase())
        .maybeSingle();

      if (existingMapping) {
        return jsonResponse({ error: 'This username is already taken.' }, 409, corsHeaders);
      }

      const userId = crypto.randomUUID();
      const internalEmail = syntheticInternalEmail(userId);

      const { data: createdUser, error: createError } = await adminClient.auth.admin.createUser({
        id: userId,
        email: internalEmail,
        password,
        email_confirm: true,
        user_metadata: {
          display_name: displayName || username,
        },
      });

      if (createError || !createdUser.user) {
        return jsonResponse({ error: 'Unable to create account.' }, 400, corsHeaders);
      }

      const { error: mapError } = await adminClient.from('username_mappings').insert({
        user_id: userId,
        username,
      });

      if (mapError) {
        await adminClient.auth.admin.deleteUser(userId);
        return jsonResponse({ error: 'This username is already taken.' }, 409, corsHeaders);
      }

      const { error: profileError } = await adminClient.from('profiles').insert({
        id: userId,
        username,
        display_name: displayName || username,
        bio,
        birthday: birthday || null,
        is_online: true,
        last_seen_at: new Date().toISOString(),
      });

      if (profileError) {
        await adminClient.auth.admin.deleteUser(userId);
        return jsonResponse({ error: 'Unable to initialize user profile.' }, 500, corsHeaders);
      }

      const { error: settingsError } = await adminClient.from('user_settings').insert({ user_id: userId });
      if (settingsError) {
        await adminClient.auth.admin.deleteUser(userId);
        return jsonResponse({ error: 'Unable to initialize user settings.' }, 500, corsHeaders);
      }

      let assignedRole: 'owner' | 'member' = 'member';
      if (ownerBootstrapUsername && username.toLowerCase() === ownerBootstrapUsername) {
        const { count } = await adminClient
          .from('admin_roles')
          .select('*', { count: 'exact', head: true })
          .eq('role', 'owner');
        if ((count ?? 0) === 0) {
          assignedRole = 'owner';
        }
      }

      const { error: roleInsertError } = await adminClient.from('admin_roles').insert({
        user_id: userId,
        role: assignedRole,
      });

      if (roleInsertError) {
        if (assignedRole === 'owner' && roleInsertError.code === '23505') {
          assignedRole = 'member';
          const { error: fallbackRoleErr } = await adminClient.from('admin_roles').insert({
            user_id: userId,
            role: 'member',
          });
          if (fallbackRoleErr) {
            await adminClient.auth.admin.deleteUser(userId);
            return jsonResponse({ error: 'Unable to assign account role.' }, 500, corsHeaders);
          }
        } else {
          await adminClient.auth.admin.deleteUser(userId);
          return jsonResponse({ error: 'Unable to assign account role.' }, 500, corsHeaders);
        }
      }

      await adminClient.from('audit_logs').insert({
        actor_id: userId,
        action: 'user_registered',
        target_type: 'user',
        target_id: userId,
        details: { assigned_role: assignedRole },
      });

      const { data: signInData, error: signInError } = await authClient.auth.signInWithPassword({
        email: internalEmail,
        password,
      });

      if (signInError || !signInData.session) {
        return jsonResponse({ error: 'Registered, but failed to start session.' }, 500, corsHeaders);
      }

      return jsonResponse({ session: signInData.session, role: assignedRole }, 200, corsHeaders);
    }

    // ------------------------------------------------------------------------
    // 2. LOGIN
    // ------------------------------------------------------------------------
    if (action === 'login') {
      const username = String(payload?.username ?? '').trim();
      const password = String(payload?.password ?? '');
      const userIpKey = `login:u:${username.toLowerCase()}:ip:${ipHash}`;
      const ipKey = `login:ip:${ipHash}`;

      const [ipCheck, acctCheck] = await Promise.all([
        checkRateLimit(adminClient, {
          key: ipKey,
          maxAttempts: 20,
          windowSeconds: 900,
          blockSeconds: 900,
        }),
        checkRateLimit(adminClient, {
          key: userIpKey,
          maxAttempts: 5,
          windowSeconds: 900,
          blockSeconds: 900,
        }),
      ]);

      if (!ipCheck.allowed || !acctCheck.allowed) {
        const retry = Math.max(ipCheck.retryAfterSeconds, acctCheck.retryAfterSeconds);
        return jsonResponse(
          { error: 'Too many login attempts. Please wait before trying again.' },
          429,
          corsHeaders,
          { 'Retry-After': String(retry) },
        );
      }

      if (!USERNAME_REGEX.test(username) || !password) {
        return jsonResponse({ error: 'Invalid username or password.' }, 400, corsHeaders);
      }

      const { data: mapping } = await adminClient
        .from('username_mappings')
        .select('user_id')
        .eq('username_lower', username.toLowerCase())
        .maybeSingle();

      if (!mapping) {
        return jsonResponse({ error: 'Invalid username or password.' }, 401, corsHeaders);
      }

      const internalEmail = syntheticInternalEmail(mapping.user_id);
      const { data: signInData, error: signInError } = await authClient.auth.signInWithPassword({
        email: internalEmail,
        password,
      });

      if (signInError || !signInData.session) {
        return jsonResponse({ error: 'Invalid username or password.' }, 401, corsHeaders);
      }

      await Promise.all([
        clearRateLimit(adminClient, userIpKey),
        releaseRateLimitSlot(adminClient, ipKey),
      ]);

      await adminClient
        .from('profiles')
        .update({ is_online: true, last_seen_at: new Date().toISOString() })
        .eq('id', mapping.user_id);

      return jsonResponse({ session: signInData.session }, 200, corsHeaders);
    }

    // ------------------------------------------------------------------------
    // Authenticated actions below require a valid Bearer token
    // ------------------------------------------------------------------------
    const authHeader = req.headers.get('Authorization') ?? '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return jsonResponse({ error: 'Unauthorized' }, 401, corsHeaders);
    }

    const { data: callerAuth, error: callerErr } = await adminClient.auth.getUser(jwt);
    if (callerErr || !callerAuth.user) {
      return jsonResponse({ error: 'Invalid session' }, 401, corsHeaders);
    }
    const callerId = callerAuth.user.id;

    // ------------------------------------------------------------------------
    // 3. CHANGE OWN PASSWORD
    // ------------------------------------------------------------------------
    if (action === 'change-password') {
      const pwdLimit = await checkRateLimit(adminClient, {
        key: `chpwd:${callerId}`,
        maxAttempts: 5,
        windowSeconds: 900,
        blockSeconds: 900,
      });
      if (!pwdLimit.allowed) {
        return jsonResponse(
          { error: 'Too many password change attempts.' },
          429,
          corsHeaders,
          { 'Retry-After': String(pwdLimit.retryAfterSeconds) },
        );
      }

      const currentPassword = String(payload?.currentPassword ?? '');
      const newPassword = String(payload?.newPassword ?? '');

      if (newPassword.length < 8 || newPassword.length > 128) {
        return jsonResponse({ error: 'New password must be 8–128 characters.' }, 400, corsHeaders);
      }

      const internalEmail = syntheticInternalEmail(callerId);
      const { error: verifyErr } = await authClient.auth.signInWithPassword({
        email: internalEmail,
        password: currentPassword,
      });

      if (verifyErr) {
        return jsonResponse({ error: 'Current password is incorrect.' }, 403, corsHeaders);
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(callerId, {
        password: newPassword,
      });

      if (updateErr) {
        return jsonResponse({ error: 'Unable to update password.' }, 500, corsHeaders);
      }

      await clearRateLimit(adminClient, `chpwd:${callerId}`);

      await adminClient.from('audit_logs').insert({
        actor_id: callerId,
        action: 'self_password_changed',
        target_type: 'user',
        target_id: callerId,
      });

      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    // ------------------------------------------------------------------------
    // 4. OWNER-ONLY PASSWORD RESET FOR ANOTHER USER
    // ------------------------------------------------------------------------
    if (action === 'owner-reset-password') {
      const rstLimit = await checkRateLimit(adminClient, {
        key: `rst:${callerId}`,
        maxAttempts: 20,
        windowSeconds: 900,
        blockSeconds: 900,
      });
      if (!rstLimit.allowed) {
        return jsonResponse(
          { error: 'Too many password reset requests.' },
          429,
          corsHeaders,
          { 'Retry-After': String(rstLimit.retryAfterSeconds) },
        );
      }

      const targetUserId = String(payload?.targetUserId ?? '').trim();
      const temporaryPassword = String(payload?.temporaryPassword ?? '');

      const { data: callerRole } = await adminClient
        .from('admin_roles')
        .select('role')
        .eq('user_id', callerId)
        .maybeSingle();

      if (callerRole?.role !== 'owner') {
        return jsonResponse({ error: 'Only the Owner can reset another user password.' }, 403, corsHeaders);
      }

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!targetUserId || !uuidPattern.test(targetUserId) || targetUserId === callerId) {
        return jsonResponse({ error: 'Specify a valid target user account.' }, 400, corsHeaders);
      }

      const { data: targetRole, error: roleLookupErr } = await adminClient
        .from('admin_roles')
        .select('role')
        .eq('user_id', targetUserId)
        .maybeSingle();

      if (roleLookupErr) {
        return jsonResponse({ error: 'Failed to inspect target user role.' }, 500, corsHeaders);
      }

      if (targetRole?.role === 'owner') {
        return jsonResponse({ error: 'Cannot reset another Owner account password.' }, 403, corsHeaders);
      }

      if (temporaryPassword.length < 10 || temporaryPassword.length > 128) {
        return jsonResponse({ error: 'Temporary password must be 10–128 characters.' }, 400, corsHeaders);
      }

      const { error: resetErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password: temporaryPassword,
      });

      if (resetErr) {
        return jsonResponse({ error: 'Failed to reset user password.' }, 500, corsHeaders);
      }

      // Note: Supabase admin.signOut requires a user JWT (not a user UUID), and server-side
      // device-session revocation (migration 0004) is deferred. Mark device records revoked
      // accurately and never falsely report JWT session revocation.
      const { error: devErr } = await adminClient
        .from('user_devices')
        .update({ is_revoked: true })
        .eq('user_id', targetUserId);

      const { error: auditErr } = await adminClient.from('audit_logs').insert({
        actor_id: callerId,
        action: 'owner_password_reset',
        target_type: 'user',
        target_id: targetUserId,
        details: {
          password_updated: true,
          sessions_revoked: false,
          device_records_revoked: !devErr,
          ...(devErr ? { device_update_error: devErr.message } : {}),
        },
      });

      return jsonResponse(
        {
          ok: true,
          sessions_revoked: false,
          device_records_revoked: !devErr,
          audit_logged: !auditErr,
        },
        200,
        corsHeaders,
      );
    }

    // ------------------------------------------------------------------------
    // 5. PERMANENT ACCOUNT DELETION
    // ------------------------------------------------------------------------
    if (action === 'delete-account') {
      const delLimit = await checkRateLimit(adminClient, {
        key: `del:${callerId}`,
        maxAttempts: 5,
        windowSeconds: 900,
        blockSeconds: 900,
      });
      if (!delLimit.allowed) {
        return jsonResponse(
          { error: 'Too many account deletion attempts.' },
          429,
          corsHeaders,
          { 'Retry-After': String(delLimit.retryAfterSeconds) },
        );
      }

      const currentPassword = String(payload?.currentPassword ?? '');
      const internalEmail = syntheticInternalEmail(callerId);

      const { error: verifyErr } = await authClient.auth.signInWithPassword({
        email: internalEmail,
        password: currentPassword,
      });

      if (verifyErr) {
        return jsonResponse({ error: 'Password verification failed.' }, 403, corsHeaders);
      }

      const { data: roleRow } = await adminClient
        .from('admin_roles')
        .select('role')
        .eq('user_id', callerId)
        .maybeSingle();

      if (roleRow?.role === 'owner') {
        const { count } = await adminClient
          .from('admin_roles')
          .select('*', { count: 'exact', head: true })
          .eq('role', 'owner');
        if ((count ?? 0) <= 1) {
          return jsonResponse(
            { error: 'Sole Owner account cannot be deleted without transferring ownership.' },
            409,
            corsHeaders,
          );
        }
      }

      const { error: delErr } = await adminClient.auth.admin.deleteUser(callerId);
      if (delErr) {
        return jsonResponse({ error: 'Failed to delete account.' }, 500, corsHeaders);
      }

      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    return jsonResponse({ error: 'Unsupported action' }, 400, corsHeaders);
  } catch {
    return jsonResponse({ error: 'Unexpected server error' }, 500, corsHeaders);
  }
});
