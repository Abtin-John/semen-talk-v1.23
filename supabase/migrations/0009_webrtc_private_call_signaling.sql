-- ==============================================================================
-- SEMEN Migration 0009: Authorized Private Realtime Broadcast Channels for 1-to-1 Calls
-- ==============================================================================
-- Enforces strict participant-only authorization on Supabase Realtime Broadcast
-- channels used for ephemeral 1-to-1 WebRTC signaling.
--
-- ZERO MEDIA STORAGE:
--   - No audio/video tables, no media storage buckets, and no persistent signaling
--     history tables are created.
--   - All media travels directly peer-to-peer via WebRTC (DTLS-SRTP).
--   - Supabase Realtime Broadcast relays only ephemeral JSON signaling packets.
--
-- Channel topics authorized by this migration:
--   1. call-inbox:<user_uuid>
--      - SELECT (subscribe): strictly only the owning authenticated user (auth.uid()).
--      - INSERT (broadcast invite/cancel/busy): only the owner OR an authenticated,
--        non-suspended user who shares an existing unblocked 1-to-1 direct conversation
--        with the target user.
--   2. call-session:<conversation_uuid>:<call_uuid>
--      - SELECT & INSERT: strictly only the 2 authenticated, non-suspended, unblocked
--        participants of that existing 1-to-1 direct conversation (type = 'direct').
-- ==============================================================================

create or replace function private.can_listen_call_inbox(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, private, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_target_text text;
  v_target_uid uuid;
begin
  if v_uid is null or p_topic is null then
    return false;
  end if;

  if not private.is_user_active_not_suspended() then
    return false;
  end if;

  if p_topic !~ '^call-inbox:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return false;
  end if;

  v_target_text := substring(p_topic from '^call-inbox:(.+)$');
  v_target_uid := v_target_text::uuid;

  return v_target_uid = v_uid;
end;
$$;

create or replace function private.can_send_call_inbox(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, private, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_target_text text;
  v_target_uid uuid;
begin
  if v_uid is null or p_topic is null then
    return false;
  end if;

  if not private.is_user_active_not_suspended() then
    return false;
  end if;

  if p_topic !~ '^call-inbox:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return false;
  end if;

  v_target_text := substring(p_topic from '^call-inbox:(.+)$');
  v_target_uid := v_target_text::uuid;

  if v_target_uid = v_uid then
    return true;
  end if;

  if private.is_blocked_between(v_uid, v_target_uid) then
    return false;
  end if;

  -- Require an existing 1-to-1 direct conversation between caller and target receiver
  return exists (
    select 1
    from public.conversations c
    join public.conversation_participants cp1
      on cp1.conversation_id = c.id and cp1.user_id = v_uid
    join public.conversation_participants cp2
      on cp2.conversation_id = c.id and cp2.user_id = v_target_uid
    where c.type = 'direct'
      and (
        select count(*)
        from public.conversation_participants cp_all
        where cp_all.conversation_id = c.id
      ) = 2
  );
end;
$$;

create or replace function private.can_access_call_session(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, private, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_matches text[];
  v_conv_id uuid;
  v_other_uid uuid;
  v_participant_count integer;
begin
  if v_uid is null or p_topic is null then
    return false;
  end if;

  if not private.is_user_active_not_suspended() then
    return false;
  end if;

  v_matches := regexp_match(
    p_topic,
    '^call-session:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}):([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$'
  );
  if v_matches is null then
    return false;
  end if;

  v_conv_id := v_matches[1]::uuid;

  -- Verify strictly 1-to-1 direct conversation containing auth.uid()
  if not exists (
    select 1
    from public.conversations c
    join public.conversation_participants cp
      on cp.conversation_id = c.id and cp.user_id = v_uid
    where c.id = v_conv_id
      and c.type = 'direct'
  ) then
    return false;
  end if;

  select count(*)::integer
  into v_participant_count
  from public.conversation_participants
  where conversation_id = v_conv_id;

  if v_participant_count <> 2 then
    return false;
  end if;

  select user_id
  into v_other_uid
  from public.conversation_participants
  where conversation_id = v_conv_id
    and user_id <> v_uid
  limit 1;

  if v_other_uid is null then
    return false;
  end if;

  if private.is_blocked_between(v_uid, v_other_uid) then
    return false;
  end if;

  return true;
end;
$$;

revoke all on function private.can_listen_call_inbox(text) from public;
revoke all on function private.can_send_call_inbox(text) from public;
revoke all on function private.can_access_call_session(text) from public;
grant execute on function private.can_listen_call_inbox(text) to authenticated;
grant execute on function private.can_send_call_inbox(text) to authenticated;
grant execute on function private.can_access_call_session(text) to authenticated;

-- Apply RLS policies to realtime.messages exclusively for SEMEN call-* broadcast topics.
-- Does not weaken or modify any existing public schema RLS policies.
do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'realtime'
      and table_name = 'messages'
  ) then
    execute 'alter table realtime.messages enable row level security';

    execute 'drop policy if exists "semen_call_broadcast_select" on realtime.messages';
    execute $pol$
      create policy "semen_call_broadcast_select"
        on realtime.messages
        for select
        to authenticated
        using (
          extension = 'broadcast'
          and (
            private.can_listen_call_inbox(topic)
            or private.can_access_call_session(topic)
          )
        )
    $pol$;

    execute 'drop policy if exists "semen_call_broadcast_insert" on realtime.messages';
    execute $pol$
      create policy "semen_call_broadcast_insert"
        on realtime.messages
        for insert
        to authenticated
        with check (
          extension = 'broadcast'
          and (
            private.can_send_call_inbox(topic)
            or private.can_access_call_session(topic)
          )
        )
    $pol$;
  end if;
end $$;
