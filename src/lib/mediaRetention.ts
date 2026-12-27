import { supabase } from './supabase';
import type { StorageBucket } from './storage';

export const CHAT_MEDIA_RETENTION_HOURS = 48;
export const PARTY_MEDIA_RETENTION_HOURS = 168; // 7 days (1 week)

export const PROTECTED_PERMANENT_BUCKETS = new Set<StorageBucket>(['avatars', 'covers']);

export function isProtectedPermanentBucket(bucket: string | null | undefined): boolean {
  return bucket === 'avatars' || bucket === 'covers';
}

export function getRetentionHoursForBucket(bucket: string | null | undefined): number | null {
  if (!bucket || isProtectedPermanentBucket(bucket)) {
    return null;
  }
  if (bucket === 'chat-media' || bucket === 'voice-notes') {
    return CHAT_MEDIA_RETENTION_HOURS;
  }
  if (bucket === 'party-media') {
    return PARTY_MEDIA_RETENTION_HOURS;
  }
  return null;
}

export function getMediaExpiresAtMs(
  createdAt: string | null | undefined,
  bucket: string | null | undefined,
): number | null {
  const hours = getRetentionHoursForBucket(bucket);
  if (hours === null || !createdAt) return null;
  const createdMs = new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) return null;
  return createdMs + hours * 3_600_000;
}

export function isMediaExpired(params: {
  createdAt?: string | null;
  bucket: string | null | undefined;
  isExpired?: boolean | null;
  nowMs?: number;
}): boolean {
  if (isProtectedPermanentBucket(params.bucket)) {
    return false;
  }
  if (params.isExpired) {
    return true;
  }
  const expiresAtMs = getMediaExpiresAtMs(params.createdAt, params.bucket);
  if (expiresAtMs === null) {
    return false;
  }
  const now = params.nowMs ?? Date.now();
  return now >= expiresAtMs;
}

export interface MediaRetentionDisplay {
  expired: boolean;
  label: string;
  urgent: boolean;
  hoursRemaining: number;
}

export function formatMediaRetentionLabel(params: {
  createdAt?: string | null;
  bucket: string | null | undefined;
  isExpired?: boolean | null;
  lang: 'en' | 'fa';
  nowMs?: number;
}): MediaRetentionDisplay | null {
  if (isProtectedPermanentBucket(params.bucket)) {
    return null;
  }
  const hoursLimit = getRetentionHoursForBucket(params.bucket);
  if (hoursLimit === null) {
    return null;
  }

  const isFa = params.lang === 'fa';
  const expired = isMediaExpired({
    createdAt: params.createdAt,
    bucket: params.bucket,
    isExpired: params.isExpired,
    nowMs: params.nowMs,
  });

  if (expired) {
    return {
      expired: true,
      label: isFa ? 'حذف‌شده از سرور' : 'Removed from server',
      urgent: true,
      hoursRemaining: 0,
    };
  }

  const expiresAtMs = getMediaExpiresAtMs(params.createdAt, params.bucket);
  if (expiresAtMs === null) {
    return null;
  }

  const now = params.nowMs ?? Date.now();
  const remainingMs = Math.max(0, expiresAtMs - now);
  const totalHours = Math.max(1, Math.ceil(remainingMs / 3_600_000));

  if (remainingMs < 3_600_000) {
    const mins = Math.max(1, Math.ceil(remainingMs / 60_000));
    return {
      expired: false,
      label: isFa ? `${mins} دقیقه تا حذف` : `${mins}m left`,
      urgent: true,
      hoursRemaining: 1,
    };
  }

  if (totalHours >= 48) {
    const days = Math.ceil(totalHours / 24);
    return {
      expired: false,
      label: isFa ? `${days} روز تا حذف` : `${days}d left`,
      urgent: false,
      hoursRemaining: totalHours,
    };
  }

  return {
    expired: false,
    label: isFa ? `${totalHours} ساعت تا حذف` : `${totalHours}h left`,
    urgent: totalHours <= 8,
    hoursRemaining: totalHours,
  };
}

export interface ServerCleanupResult {
  chatExpired: number;
  partyExpired: number;
  storageRemoved: number;
}

export async function triggerServerMediaCleanup(): Promise<ServerCleanupResult> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('You must be signed in.');
  }

  const { data, error } = await supabase.functions.invoke<ServerCleanupResult>(
    'media-retention-cleanup',
    {
      body: { action: 'cleanup' },
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (error) {
    throw new Error(error.message || 'Cleanup failed.');
  }

  return {
    chatExpired: Number(data?.chatExpired ?? 0),
    partyExpired: Number(data?.partyExpired ?? 0),
    storageRemoved: Number(data?.storageRemoved ?? 0),
  };
}
