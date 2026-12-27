-- ==============================================================================
-- SEMEN — Migration 0003: Party-Media Participation & Block Hardening
-- ==============================================================================
-- Safe to apply incrementally after:
--   - 0001_initial_schema.sql
--   - 0002_initial_schema_without_storage_policies.sql (or 0002_rls_and_storage.sql)
-- Contains no storage.objects DDL (safe for Supabase SQL Editor execution).
-- ==============================================================================

-- 1. Party-scoped media access helper (participant check + mutual block isolation)
create or replace function private.can_access_party_media(p_party_id uuid, p_uploader_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    auth.uid() is not null
    and private.is_registered_semen_user()
    and (
      p_uploader_id = auth.uid()
      or private.is_admin_or_owner()
      or (
        p_party_id is not null
        and p_uploader_id is not null
        and not private.is_blocked_between(auth.uid(), p_uploader_id)
        and (
          exists (
            select 1
            from public.party_proposals pp
            where pp.id = p_party_id
              and pp.creator_id = auth.uid()
          )
          or exists (
            select 1
            from public.party_rsvps pr
            where pr.party_id = p_party_id
              and pr.user_id = auth.uid()
              and (pr.status in ('coming', 'late') or pr.attended is true)
          )
          or exists (
            select 1
            from public.party_expenses pe
            left join public.party_expense_shares pes
              on pes.expense_id = pe.id
             and pes.user_id = auth.uid()
            where pe.party_id = p_party_id
              and (
                pe.creator_id = auth.uid()
                or pe.payer_id = auth.uid()
                or pes.user_id is not null
              )
          )
        )
      )
    );
$$;

revoke all on function private.can_access_party_media(uuid, uuid) from public, anon;
grant execute on function private.can_access_party_media(uuid, uuid) to authenticated;

-- 2. Restrict public.party_media SELECT policy to authorized party participants
drop policy if exists "party_media_select" on public.party_media;
create policy "party_media_select"
  on public.party_media for select
  to authenticated
  using (private.can_access_party_media(party_id, uploader_id));

-- 3. Update private storage object reader: preserve chat-media/voice-notes,
--    require party_media row + private.can_access_party_media for party-media.
create or replace function private.can_read_private_storage_object(bucket text, obj_path text)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    (storage.foldername(obj_path))[1] = auth.uid()::text
    or (
      bucket in ('chat-media', 'voice-notes')
      and exists (
        select 1 from public.message_attachments ma
        where ma.storage_bucket = bucket
          and ma.storage_path = obj_path
          and (
            (ma.message_id is not null and private.can_access_message(ma.message_id))
            or (ma.channel_post_id is not null and private.can_access_channel_post(ma.channel_post_id))
          )
      )
    )
    or (
      bucket = 'party-media'
      and exists (
        select 1 from public.party_media pm
        where pm.storage_path = obj_path
          and private.can_access_party_media(pm.party_id, pm.uploader_id)
      )
    )
  );
$$;

revoke all on function private.can_read_private_storage_object(text, text) from public, anon;
grant execute on function private.can_read_private_storage_object(text, text) to authenticated;
