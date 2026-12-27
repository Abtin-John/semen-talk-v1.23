-- ==============================================================================
-- SEMEN — Migration 0005: Real 1-to-1 Private Chat, Unread Counts & Realtime
-- ==============================================================================
-- Safe to apply incrementally after:
--   - 0001_initial_schema.sql
--   - 0002_initial_schema_without_storage_policies.sql (or 0002_rls_and_storage.sql)
--   - 0003_party_media_access_hardening.sql
-- Contains no storage.objects DDL (safe for Supabase SQL Editor execution).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Direct Conversation Pair Uniqueness & Server-Managed Preview Columns
-- ------------------------------------------------------------------------------
alter table public.conversations
  add column if not exists direct_pair_key text,
  add column if not exists last_message_id uuid,
  add column if not exists last_message_preview text not null default '',
  add column if not exists last_message_sender_id uuid references public.profiles(id) on delete set null;

do $$ begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'conversations_last_message_id_fkey'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_last_message_id_fkey
      foreign key (last_message_id) references public.messages(id) on delete set null;
  end if;
end $$;

create unique index if not exists idx_conversations_direct_pair
  on public.conversations (direct_pair_key)
  where type = 'direct' and direct_pair_key is not null;

create index if not exists idx_conversations_last_message_at
  on public.conversations (last_message_at desc nulls last);

-- Prevent empty text messages at the database layer as well
alter table public.messages
  drop constraint if exists chk_messages_nonempty_text;
alter table public.messages
  add constraint chk_messages_nonempty_text
  check (type <> 'text' or deleted_for_all or char_length(trim(body)) > 0);

-- ------------------------------------------------------------------------------
-- 2. Tighten Direct Message Insert Policy Against Mutual Blocks
-- ------------------------------------------------------------------------------
drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and private.is_registered_semen_user()
    and (
      (
        conversation_id is not null
        and private.is_conversation_member(conversation_id)
        and not exists (
          select 1
          from public.conversations c
          join public.conversation_participants cp on cp.conversation_id = c.id
          where c.id = messages.conversation_id
            and c.type = 'direct'
            and cp.user_id <> auth.uid()
            and private.is_blocked_between(auth.uid(), cp.user_id)
        )
      )
      or (group_id is not null and private.is_group_member(group_id))
      or (discussion_thread_id is not null and exists (
        select 1 from public.discussion_threads dt
        join public.discussion_groups dg on dg.id = dt.discussion_group_id
        where dt.id = discussion_thread_id
          and private.is_group_member(dg.group_id)
          and not dt.is_locked
      ))
    )
  );

-- ------------------------------------------------------------------------------
-- 3. Server-Authoritative Conversation Last-Message Sync Trigger
-- ------------------------------------------------------------------------------
create or replace function public.sync_conversation_last_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_latest record;
  v_preview text;
begin
  if new.conversation_id is null then
    return new;
  end if;

  if tg_op = 'INSERT' and not new.deleted_for_all then
    v_preview := case
      when new.type = 'text' then left(trim(regexp_replace(coalesce(new.body, ''), '\s+', ' ', 'g')), 140)
      else '[' || new.type::text || ']'
    end;

    update public.conversations
    set
      last_message_at = new.created_at,
      last_message_id = new.id,
      last_message_sender_id = new.sender_id,
      last_message_preview = v_preview
    where id = new.conversation_id
      and (last_message_at is null or new.created_at >= last_message_at);

    return new;
  end if;

  -- On UPDATE (edits / delete-for-all), recompute from the latest visible message
  select m.id, m.sender_id, m.type, m.body, m.created_at
  into v_latest
  from public.messages m
  where m.conversation_id = new.conversation_id
    and not m.deleted_for_all
  order by m.created_at desc, m.id desc
  limit 1;

  if found then
    v_preview := case
      when v_latest.type = 'text' then left(trim(regexp_replace(coalesce(v_latest.body, ''), '\s+', ' ', 'g')), 140)
      else '[' || v_latest.type::text || ']'
    end;

    update public.conversations
    set
      last_message_at = v_latest.created_at,
      last_message_id = v_latest.id,
      last_message_sender_id = v_latest.sender_id,
      last_message_preview = v_preview
    where id = new.conversation_id;
  else
    update public.conversations
    set
      last_message_at = null,
      last_message_id = null,
      last_message_sender_id = null,
      last_message_preview = ''
    where id = new.conversation_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_conversation_last_message on public.messages;
create trigger trg_sync_conversation_last_message
  after insert or update of body, deleted_for_all on public.messages
  for each row execute function public.sync_conversation_last_message();

-- ------------------------------------------------------------------------------
-- 4. Open or Reuse Unique 1-to-1 Direct Conversation RPC
-- ------------------------------------------------------------------------------
create or replace function public.open_or_create_direct_conversation(p_target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_pair_key text;
  v_conv_id uuid;
begin
  if v_uid is null or not private.is_registered_semen_user() then
    raise exception 'Authentication with a registered SEMEN account is required.';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Select another registered SEMEN user to chat with.';
  end if;

  if not exists (
    select 1 from public.username_mappings where user_id = p_target_user_id
  ) then
    raise exception 'Target user account was not found.';
  end if;

  if private.is_blocked_between(v_uid, p_target_user_id) then
    raise exception 'Cannot start or open a chat with a blocked user.';
  end if;

  v_pair_key := least(v_uid::text, p_target_user_id::text) || ':' || greatest(v_uid::text, p_target_user_id::text);
  perform pg_advisory_xact_lock(hashtext(v_pair_key));

  select c.id into v_conv_id
  from public.conversations c
  where c.type = 'direct'
    and c.direct_pair_key = v_pair_key
  limit 1;

  if v_conv_id is null then
    -- Reuse any pre-existing direct conversation between the two participants and backfill pair key
    select c.id into v_conv_id
    from public.conversations c
    join public.conversation_participants cp1
      on cp1.conversation_id = c.id and cp1.user_id = v_uid
    join public.conversation_participants cp2
      on cp2.conversation_id = c.id and cp2.user_id = p_target_user_id
    where c.type = 'direct'
      and (select count(*) from public.conversation_participants cp3 where cp3.conversation_id = c.id) = 2
    order by c.created_at asc
    limit 1;

    if v_conv_id is not null then
      update public.conversations
      set direct_pair_key = v_pair_key
      where id = v_conv_id;
    end if;
  end if;

  if v_conv_id is null then
    insert into public.conversations (type, created_by, direct_pair_key)
    values ('direct', v_uid, v_pair_key)
    returning id into v_conv_id;

    insert into public.conversation_participants (conversation_id, user_id)
    values (v_conv_id, v_uid), (v_conv_id, p_target_user_id)
    on conflict (conversation_id, user_id) do nothing;
  end if;

  return v_conv_id;
end;
$$;

revoke all on function public.open_or_create_direct_conversation(uuid) from public, anon;
grant execute on function public.open_or_create_direct_conversation(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Server-Timestamped Mark Conversation Read RPC
-- ------------------------------------------------------------------------------
create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_read_at timestamptz;
  v_latest_msg timestamptz;
begin
  if v_uid is null or not private.is_registered_semen_user() then
    raise exception 'Authentication required.';
  end if;

  if not private.is_conversation_member(p_conversation_id) then
    raise exception 'Not authorized to access this conversation.';
  end if;

  select max(m.created_at) into v_latest_msg
  from public.messages m
  where m.conversation_id = p_conversation_id
    and not m.deleted_for_all;

  update public.conversation_participants
  set last_read_at = greatest(
    coalesce(last_read_at, '-infinity'::timestamptz),
    now(),
    coalesce(v_latest_msg, now())
  )
  where conversation_id = p_conversation_id
    and user_id = v_uid
  returning last_read_at into v_read_at;

  return v_read_at;
end;
$$;

revoke all on function public.mark_conversation_read(uuid) from public, anon;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 6. Privacy-Safe Direct Conversations List + Unread Count RPC
-- ------------------------------------------------------------------------------
create or replace function public.get_my_direct_conversations()
returns table (
  conversation_id uuid,
  last_message_at timestamptz,
  last_message_id uuid,
  last_message_preview text,
  last_message_sender_id uuid,
  created_at timestamptz,
  my_last_read_at timestamptz,
  my_is_muted boolean,
  my_is_archived boolean,
  unread_count bigint,
  other_user_id uuid,
  other_username text,
  other_display_name text,
  other_avatar_url text,
  other_personal_status text,
  other_is_online boolean,
  other_last_seen_at timestamptz,
  other_last_read_at timestamptz,
  is_blocked boolean
)
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    c.id as conversation_id,
    c.last_message_at,
    c.last_message_id,
    c.last_message_preview,
    c.last_message_sender_id,
    c.created_at,
    me.last_read_at as my_last_read_at,
    me.is_muted as my_is_muted,
    me.is_archived as my_is_archived,
    (
      select count(*)::bigint
      from public.messages m
      where m.conversation_id = c.id
        and m.sender_id <> auth.uid()
        and not m.deleted_for_all
        and not (auth.uid() = any(m.deleted_by_users))
        and m.created_at > greatest(
          coalesce(me.last_read_at, '-infinity'::timestamptz),
          coalesce(me.cleared_before_at, '-infinity'::timestamptz)
        )
    ) as unread_count,
    p.id as other_user_id,
    p.username as other_username,
    p.display_name as other_display_name,
    case
      when private.is_blocked_between(auth.uid(), p.id) then null
      when coalesce(us.avatar_visibility, 'everyone') = 'everyone' then p.avatar_url
      when us.avatar_visibility = 'contacts' and private.is_in_user_contacts(p.id, auth.uid()) then p.avatar_url
      else null
    end as other_avatar_url,
    case
      when private.is_blocked_between(auth.uid(), p.id) then ''
      else p.personal_status
    end as other_personal_status,
    case
      when private.is_blocked_between(auth.uid(), p.id) then false
      when coalesce(us.hide_online_status, false) = true then false
      when coalesce(us.last_seen_visibility, 'everyone') = 'nobody' then false
      when us.last_seen_visibility = 'contacts' and not private.is_in_user_contacts(p.id, auth.uid()) then false
      else p.is_online
    end as other_is_online,
    case
      when private.is_blocked_between(auth.uid(), p.id) then null
      when coalesce(us.hide_online_status, false) = true then null
      when coalesce(us.last_seen_visibility, 'everyone') = 'nobody' then null
      when us.last_seen_visibility = 'contacts' and not private.is_in_user_contacts(p.id, auth.uid()) then null
      else p.last_seen_at
    end as other_last_seen_at,
    case
      when private.is_blocked_between(auth.uid(), p.id) then null
      when coalesce(us.show_read_receipts, true) = false then null
      else other.last_read_at
    end as other_last_read_at,
    private.is_blocked_between(auth.uid(), p.id) as is_blocked
  from public.conversation_participants me
  join public.conversations c
    on c.id = me.conversation_id
   and c.type = 'direct'
  join public.conversation_participants other
    on other.conversation_id = c.id
   and other.user_id <> auth.uid()
  join public.profiles p
    on p.id = other.user_id
  left join public.user_settings us
    on us.user_id = p.id
  where auth.uid() is not null
    and private.is_registered_semen_user()
    and me.user_id = auth.uid()
  order by coalesce(c.last_message_at, c.created_at) desc;
$$;

revoke all on function public.get_my_direct_conversations() from public, anon;
grant execute on function public.get_my_direct_conversations() to authenticated;

-- ------------------------------------------------------------------------------
-- 7. Enable Supabase Realtime Publication for Private Messaging Tables
-- ------------------------------------------------------------------------------
do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_participants'
  ) then
    alter publication supabase_realtime add table public.conversation_participants;
  end if;
end $$;
