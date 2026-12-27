-- ==============================================================================
-- SEMEN — Migration 0011: Media Retention Policy & Server Storage Cleanup
-- ==============================================================================
-- Retention Rules:
--   1. Chat media ('chat-media', 'voice-notes'): expires after 48 hours on server.
--   2. Party gallery media ('party-media' / public.party_media): expires after 7 days (1 week).
--   3. Profile avatars & covers ('avatars', 'covers') and party event posters
--      (party_proposals.poster_url): NEVER auto-deleted (permanent).
--
-- Clients persist downloaded/viewed media in local device IndexedDB so items
-- opened before expiry remain permanently playable/viewable on that device,
-- while un-downloaded items become inaccessible after expiry and are purged from
-- Supabase Storage by the `media-retention-cleanup` Edge Function.
-- ==============================================================================

alter table public.message_attachments
  add column if not exists is_expired boolean not null default false,
  add column if not exists expired_at timestamptz;

alter table public.party_media
  add column if not exists is_expired boolean not null default false,
  add column if not exists expired_at timestamptz;

create index if not exists idx_message_attachments_retention
  on public.message_attachments (storage_bucket, created_at)
  where is_expired = false;

create index if not exists idx_party_media_retention
  on public.party_media (created_at)
  where is_expired = false;

-- Enforce retention cutoffs at the storage authorization layer immediately,
-- even before the scheduled cleanup Edge Function deletes the underlying file.
-- Profile avatars & covers (`can_read_profile_media`) are completely untouched.
create or replace function private.can_read_private_storage_object(bucket text, obj_path text)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    (
      bucket in ('chat-media', 'voice-notes')
      and exists (
        select 1
        from public.message_attachments ma
        where ma.storage_bucket = bucket
          and ma.storage_path = obj_path
          and ma.is_expired = false
          and ma.created_at > now() - interval '48 hours'
          and (
            ma.uploader_id = auth.uid()
            or (ma.message_id is not null and private.can_access_message(ma.message_id))
            or (ma.channel_post_id is not null and private.can_access_channel_post(ma.channel_post_id))
          )
      )
    )
    or (
      bucket = 'party-media'
      and (
        exists (
          select 1
          from public.party_media pm
          where pm.storage_path = obj_path
            and pm.is_expired = false
            and pm.created_at > now() - interval '7 days'
            and private.can_access_party_media(pm.party_id, pm.uploader_id)
        )
        or (
          private.is_registered_semen_user()
          and exists (
            select 1
            from public.party_proposals pp
            where pp.poster_url = obj_path
          )
        )
      )
    )
  );
$$;

revoke all on function private.can_read_private_storage_object(text, text) from public, anon;
grant execute on function private.can_read_private_storage_object(text, text) to authenticated;

-- Helper for DB-side metadata expiration marking (used by pg_cron fallback).
-- Note: Physical storage object deletion from S3/Storage buckets is performed by
-- the `media-retention-cleanup` Edge Function via Storage API.
create or replace function public.mark_expired_media_metadata()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_chat_count integer := 0;
  v_party_count integer := 0;
begin
  update public.message_attachments
  set is_expired = true,
      expired_at = coalesce(expired_at, now())
  where storage_bucket in ('chat-media', 'voice-notes')
    and is_expired = false
    and created_at <= now() - interval '48 hours';
  get diagnostics v_chat_count = row_count;

  update public.party_media
  set is_expired = true,
      expired_at = coalesce(expired_at, now())
  where is_expired = false
    and created_at <= now() - interval '7 days';
  get diagnostics v_party_count = row_count;

  return jsonb_build_object(
    'chat_marked', v_chat_count,
    'party_marked', v_party_count,
    'ran_at', now()
  );
end;
$$;

revoke all on function public.mark_expired_media_metadata() from public, anon, authenticated;

-- Optional pg_cron schedule if pg_cron extension is enabled in the project.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('semen-mark-expired-media-hourly');
  end if;
exception
  when others then null;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'semen-mark-expired-media-hourly',
      '15 * * * *',
      $cron$select public.mark_expired_media_metadata();$cron$
    );
  end if;
exception
  when others then null;
end;
$$;
