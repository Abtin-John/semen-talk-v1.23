-- ==============================================================================
-- SEMEN — Migration 0006: Groups, Channels, Party, Notifications, Search & Admin
-- ==============================================================================
-- Sequential additive migration after:
--   - 0001_initial_schema.sql
--   - 0002_initial_schema_without_storage_policies.sql (or 0002_rls_and_storage.sql)
--   - 0003_party_media_access_hardening.sql
--   - 0005_private_chat_realtime.sql
-- Contains NO storage.objects DDL and NO 0004 device-session revocation changes.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Account Moderation Flags & Group Activity Columns
-- ------------------------------------------------------------------------------
alter table public.profiles
  add column if not exists is_suspended boolean not null default false,
  add column if not exists restriction_reason text,
  add column if not exists restricted_until timestamptz,
  add column if not exists restricted_by uuid references public.profiles(id) on delete set null;

-- Prevent clients from directly clearing their own suspension flags on profile updates
create or replace function public.protect_profile_moderation_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_caller_role text := case
    when coalesce(current_setting('role', true), '') in ('', 'none') then session_user::text
    else current_setting('role', true)
  end;
begin
  if v_caller_role = 'service_role' then
    return new;
  end if;

  if current_user in ('postgres', 'supabase_admin')
     and v_caller_role in ('', 'none', 'postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if coalesce(current_setting('semen.allow_moderation_update', true), '') = 'on' then
    return new;
  end if;

  -- Allow internal FK ON DELETE SET NULL on restricted_by
  if v_caller_role in ('supabase_auth_admin', 'supabase_admin', 'postgres')
     and old.restricted_by is not null
     and new.restricted_by is null
     and not exists (select 1 from public.profiles p where p.id = old.restricted_by) then
    return new;
  end if;

  if new.is_suspended is distinct from old.is_suspended
     or new.restriction_reason is distinct from old.restriction_reason
     or new.restricted_until is distinct from old.restricted_until
     or new.restricted_by is distinct from old.restricted_by then
    raise exception 'Moderation status can only be modified by authorized staff.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_moderation_fields on public.profiles;
create trigger trg_protect_profile_moderation_fields
  before update on public.profiles
  for each row execute function public.protect_profile_moderation_fields();

alter table public.groups
  add column if not exists last_message_at timestamptz,
  add column if not exists last_message_preview text not null default '',
  add column if not exists last_message_sender_id uuid references public.profiles(id) on delete set null;

create index if not exists idx_groups_last_message_at
  on public.groups (last_message_at desc nulls last);

-- ------------------------------------------------------------------------------
-- 2. Group Last-Message Sync Trigger & Hardened Message/Community Write Checks
-- ------------------------------------------------------------------------------
create or replace function public.sync_group_last_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_latest record;
  v_preview text;
begin
  if new.group_id is null then
    return new;
  end if;

  if tg_op = 'INSERT' and not new.deleted_for_all then
    v_preview := case
      when new.type = 'text' then left(trim(regexp_replace(coalesce(new.body, ''), '\s+', ' ', 'g')), 140)
      else '[' || new.type::text || ']'
    end;

    update public.groups
    set
      last_message_at = new.created_at,
      last_message_sender_id = new.sender_id,
      last_message_preview = v_preview
    where id = new.group_id
      and (last_message_at is null or new.created_at >= last_message_at);

    return new;
  end if;

  select m.id, m.sender_id, m.type, m.body, m.created_at
  into v_latest
  from public.messages m
  where m.group_id = new.group_id
    and not m.deleted_for_all
  order by m.created_at desc, m.id desc
  limit 1;

  if found then
    v_preview := case
      when v_latest.type = 'text' then left(trim(regexp_replace(coalesce(v_latest.body, ''), '\s+', ' ', 'g')), 140)
      else '[' || v_latest.type::text || ']'
    end;

    update public.groups
    set
      last_message_at = v_latest.created_at,
      last_message_sender_id = v_latest.sender_id,
      last_message_preview = v_preview
    where id = new.group_id;
  else
    update public.groups
    set
      last_message_at = null,
      last_message_sender_id = null,
      last_message_preview = ''
    where id = new.group_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_group_last_message on public.messages;
create trigger trg_sync_group_last_message
  after insert or update of body, deleted_for_all on public.messages
  for each row execute function public.sync_group_last_message();

create or replace function private.is_user_active_not_suspended()
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    auth.uid() is not null
    and private.is_registered_semen_user()
    and not exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.is_suspended = true
        and (p.restricted_until is null or p.restricted_until > now())
    );
$$;

revoke all on function private.is_user_active_not_suspended() from public, anon;
grant execute on function private.is_user_active_not_suspended() to authenticated;

drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and private.is_user_active_not_suspended()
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
      or (
        group_id is not null
        and private.is_group_member(group_id)
        and exists (
          select 1 from public.groups g
          where g.id = messages.group_id
            and (g.allow_member_messages = true or private.is_group_admin(g.id))
        )
      )
      or (
        discussion_thread_id is not null
        and exists (
          select 1 from public.discussion_threads dt
          join public.discussion_groups dg on dg.id = dt.discussion_group_id
          where dt.id = discussion_thread_id
            and private.is_group_member(dg.group_id)
            and not dt.is_locked
        )
      )
    )
  );

drop policy if exists "group_members_select" on public.group_members;
create policy "group_members_select"
  on public.group_members for select
  to authenticated
  using (
    private.is_group_member(group_id)
    or private.is_group_admin(group_id)
    or user_id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "party_proposals_delete" on public.party_proposals;
create policy "party_proposals_delete"
  on public.party_proposals for delete
  to authenticated
  using (creator_id = auth.uid() or private.is_admin_or_owner());

-- ------------------------------------------------------------------------------
-- 3. Blocked Users Lookup RPC (Preserves visible_profiles Block Isolation)
-- ------------------------------------------------------------------------------
create or replace function public.get_my_blocked_users()
returns table (
  blocked_id uuid,
  username text,
  display_name text,
  reason text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    b.blocked_id,
    p.username,
    p.display_name,
    b.reason,
    b.created_at
  from public.blocks b
  join public.profiles p on p.id = b.blocked_id
  where auth.uid() is not null
    and private.is_registered_semen_user()
    and b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

revoke all on function public.get_my_blocked_users() from public, anon;
grant execute on function public.get_my_blocked_users() to authenticated;

-- ------------------------------------------------------------------------------
-- 4. Atomic Group & Channel Creation RPCs
-- ------------------------------------------------------------------------------
create or replace function public.create_group_with_owner(
  p_name text,
  p_description text default '',
  p_visibility public.community_visibility default 'private',
  p_allow_member_messages boolean default true,
  p_allow_media_sharing boolean default true,
  p_allow_file_sharing boolean default true,
  p_member_ids uuid[] default '{}'::uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_name text := trim(coalesce(p_name, ''));
  v_group_id uuid;
  v_member_id uuid;
begin
  if not private.is_user_active_not_suspended() then
    raise exception 'Active registered SEMEN account required.';
  end if;

  if char_length(v_clean_name) < 1 or char_length(v_clean_name) > 80 then
    raise exception 'Group name must be between 1 and 80 characters.';
  end if;

  insert into public.groups (
    name,
    description,
    visibility,
    creator_id,
    allow_member_messages,
    allow_media_sharing,
    allow_file_sharing
  )
  values (
    v_clean_name,
    left(trim(coalesce(p_description, '')), 500),
    coalesce(p_visibility, 'private'),
    v_uid,
    coalesce(p_allow_member_messages, true),
    coalesce(p_allow_media_sharing, true),
    coalesce(p_allow_file_sharing, true)
  )
  returning id into v_group_id;

  insert into public.group_members (group_id, user_id, status)
  values (v_group_id, v_uid, 'active')
  on conflict (group_id, user_id) do nothing;

  insert into public.group_admins (
    group_id,
    user_id,
    is_primary_manager,
    can_manage_members,
    can_manage_messages,
    can_manage_info,
    can_manage_links,
    can_promote_admins
  )
  values (v_group_id, v_uid, true, true, true, true, true, true)
  on conflict (group_id, user_id) do nothing;

  if p_member_ids is not null then
    foreach v_member_id in array p_member_ids loop
      if v_member_id is not null
         and v_member_id <> v_uid
         and exists (select 1 from public.username_mappings where user_id = v_member_id)
         and not private.is_blocked_between(v_uid, v_member_id) then
        insert into public.group_members (group_id, user_id, status)
        values (v_group_id, v_member_id, 'active')
        on conflict (group_id, user_id) do nothing;
      end if;
    end loop;
  end if;

  return v_group_id;
end;
$$;

revoke all on function public.create_group_with_owner(text, text, public.community_visibility, boolean, boolean, boolean, uuid[]) from public, anon;
grant execute on function public.create_group_with_owner(text, text, public.community_visibility, boolean, boolean, boolean, uuid[]) to authenticated;

create or replace function public.create_channel_with_owner(
  p_name text,
  p_handle text default null,
  p_description text default '',
  p_visibility public.community_visibility default 'private'
)
returns uuid
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_name text := trim(coalesce(p_name, ''));
  v_clean_handle text := nullif(trim(coalesce(p_handle, '')), '');
  v_channel_id uuid;
begin
  if not private.is_user_active_not_suspended() then
    raise exception 'Active registered SEMEN account required.';
  end if;

  if char_length(v_clean_name) < 1 or char_length(v_clean_name) > 80 then
    raise exception 'Channel name must be between 1 and 80 characters.';
  end if;

  if v_clean_handle is not null and v_clean_handle !~ '^[a-zA-Z0-9_]{3,25}$' then
    raise exception 'Channel handle must be 3-25 alphanumeric/underscore characters.';
  end if;

  insert into public.channels (
    name,
    handle,
    description,
    visibility,
    creator_id
  )
  values (
    v_clean_name,
    v_clean_handle,
    left(trim(coalesce(p_description, '')), 500),
    coalesce(p_visibility, 'private'),
    v_uid
  )
  returning id into v_channel_id;

  insert into public.channel_members (
    channel_id,
    user_id,
    is_admin,
    permissions
  )
  values (
    v_channel_id,
    v_uid,
    true,
    '{"can_post":true,"can_edit":true,"can_delete":true,"can_manage_discussions":true,"can_manage_admins":true}'::jsonb
  )
  on conflict (channel_id, user_id) do nothing;

  return v_channel_id;
end;
$$;

revoke all on function public.create_channel_with_owner(text, text, text, public.community_visibility) from public, anon;
grant execute on function public.create_channel_with_owner(text, text, text, public.community_visibility) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Server-Side Notification Triggers & Staff Announcements
-- ------------------------------------------------------------------------------
create or replace function public.notify_on_new_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_sender_username text;
  v_preview text;
  v_group_name text;
begin
  if new.deleted_for_all or new.is_silent then
    return new;
  end if;

  select username into v_sender_username
  from public.profiles
  where id = new.sender_id;

  v_preview := case
    when new.type = 'text' then left(trim(regexp_replace(coalesce(new.body, ''), '\s+', ' ', 'g')), 120)
    else '[' || new.type::text || ']'
  end;

  if new.conversation_id is not null then
    insert into public.notifications (user_id, category, title, body, link_path)
    select
      cp.user_id,
      'private_message',
      '@' || coalesce(v_sender_username, 'member'),
      v_preview,
      '/app/chats?c=' || new.conversation_id::text
    from public.conversation_participants cp
    left join public.user_settings us on us.user_id = cp.user_id
    where cp.conversation_id = new.conversation_id
      and cp.user_id <> new.sender_id
      and not cp.is_muted
      and coalesce(us.notify_private, true) = true
      and coalesce(us.dnd_enabled, false) = false;
  elsif new.group_id is not null then
    select name into v_group_name from public.groups where id = new.group_id;

    insert into public.notifications (user_id, category, title, body, link_path)
    select
      gm.user_id,
      'group_message',
      coalesce(v_group_name, 'Group') || ' · @' || coalesce(v_sender_username, 'member'),
      v_preview,
      '/app/chats?tab=groups&g=' || new.group_id::text
    from public.group_members gm
    left join public.user_settings us on us.user_id = gm.user_id
    where gm.group_id = new.group_id
      and gm.status = 'active'
      and gm.user_id <> new.sender_id
      and not gm.is_muted
      and coalesce(us.notify_groups, true) = true
      and coalesce(us.dnd_enabled, false) = false;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_on_new_message on public.messages;
create trigger trg_notify_on_new_message
  after insert on public.messages
  for each row execute function public.notify_on_new_message();

create or replace function public.notify_on_new_channel_post()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_channel_name text;
  v_preview text;
begin
  if new.is_archived or new.published_at > now() then
    return new;
  end if;

  select name into v_channel_name from public.channels where id = new.channel_id;
  v_preview := case
    when new.post_type = 'text' then left(trim(regexp_replace(coalesce(new.body, ''), '\s+', ' ', 'g')), 120)
    else '[' || new.post_type::text || ']'
  end;

  insert into public.notifications (user_id, category, title, body, link_path)
  select
    cm.user_id,
    'channel_post',
    coalesce(v_channel_name, 'Channel'),
    v_preview,
    '/app/chats?tab=channels&ch=' || new.channel_id::text
  from public.channel_members cm
  left join public.user_settings us on us.user_id = cm.user_id
  where cm.channel_id = new.channel_id
    and cm.user_id is distinct from new.author_id
    and not cm.is_muted
    and coalesce(us.notify_channels, true) = true
    and coalesce(us.dnd_enabled, false) = false;

  return new;
end;
$$;

drop trigger if exists trg_notify_on_new_channel_post on public.channel_posts;
create trigger trg_notify_on_new_channel_post
  after insert on public.channel_posts
  for each row execute function public.notify_on_new_channel_post();

create or replace function public.notify_on_party_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, category, title, body, link_path)
    select
      p.id,
      'party_invitation',
      new.name,
      new.party_date::text || ' · ' || new.location,
      '/app/party?p=' || new.id::text
    from public.profiles p
    left join public.user_settings us on us.user_id = p.id
    where p.id is distinct from new.creator_id
      and not p.is_suspended
      and coalesce(us.notify_parties, true) = true
      and coalesce(us.dnd_enabled, false) = false;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.notifications (user_id, category, title, body, link_path)
    select distinct
      u_id,
      'party_change',
      new.name,
      'Status: ' || new.status::text,
      '/app/party?p=' || new.id::text
    from (
      select creator_id as u_id from public.party_proposals where id = new.id and creator_id is not null
      union
      select user_id as u_id from public.party_rsvps where party_id = new.id
      union
      select user_id as u_id from public.party_votes where party_id = new.id
    ) recipients
    left join public.user_settings us on us.user_id = recipients.u_id
    where recipients.u_id is distinct from auth.uid()
      and coalesce(us.notify_parties, true) = true
      and coalesce(us.dnd_enabled, false) = false;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_on_party_activity on public.party_proposals;
create trigger trg_notify_on_party_activity
  after insert or update of status on public.party_proposals
  for each row execute function public.notify_on_party_activity();

-- ------------------------------------------------------------------------------
-- 6. Server-Enforced Owner & Admin Governance RPCs
-- ------------------------------------------------------------------------------
create or replace function public.staff_list_users()
returns table (
  user_id uuid,
  username text,
  display_name text,
  role public.app_role,
  is_online boolean,
  last_seen_at timestamptz,
  is_suspended boolean,
  restriction_reason text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    p.id as user_id,
    p.username,
    p.display_name,
    coalesce(ar.role, 'member'::public.app_role) as role,
    p.is_online,
    p.last_seen_at,
    p.is_suspended,
    p.restriction_reason,
    p.created_at
  from public.profiles p
  left join public.admin_roles ar on ar.user_id = p.id
  where private.is_admin_or_owner()
  order by
    case coalesce(ar.role, 'member'::public.app_role)
      when 'owner' then 1
      when 'admin' then 2
      else 3
    end,
    p.created_at asc;
$$;

revoke all on function public.staff_list_users() from public, anon;
grant execute on function public.staff_list_users() to authenticated;

create or replace function public.owner_set_user_role(
  p_target_user_id uuid,
  p_new_role public.app_role
)
returns void
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_current_role public.app_role;
begin
  if not private.is_owner() then
    raise exception 'Only the application Owner can change user roles.';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Cannot change your own role.';
  end if;

  if p_new_role not in ('admin', 'member') then
    raise exception 'Role must be admin or member.';
  end if;

  select role into v_current_role
  from public.admin_roles
  where user_id = p_target_user_id;

  if v_current_role = 'owner' then
    raise exception 'Cannot alter an Owner role.';
  end if;

  if not exists (select 1 from public.profiles where id = p_target_user_id) then
    raise exception 'Target user not found.';
  end if;

  insert into public.admin_roles (user_id, role, assigned_by)
  values (p_target_user_id, p_new_role, v_uid)
  on conflict (user_id) do update
    set role = excluded.role,
        assigned_by = excluded.assigned_by;
end;
$$;

revoke all on function public.owner_set_user_role(uuid, public.app_role) from public, anon;
grant execute on function public.owner_set_user_role(uuid, public.app_role) to authenticated;

create or replace function public.staff_set_user_restriction(
  p_target_user_id uuid,
  p_is_suspended boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_target_role public.app_role;
begin
  if not private.is_admin_or_owner() then
    raise exception 'Staff privileges required.';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Cannot restrict your own account.';
  end if;

  select role into v_target_role
  from public.admin_roles
  where user_id = p_target_user_id;

  if v_target_role = 'owner' then
    raise exception 'Cannot restrict the Owner account.';
  end if;

  if v_target_role = 'admin' and not private.is_owner() then
    raise exception 'Only the Owner can restrict or restore an Admin account.';
  end if;

  perform set_config('semen.allow_moderation_update', 'on', true);

  update public.profiles
  set
    is_suspended = coalesce(p_is_suspended, false),
    restriction_reason = case
      when coalesce(p_is_suspended, false) then nullif(trim(coalesce(p_reason, '')), '')
      else null
    end,
    restricted_by = case when coalesce(p_is_suspended, false) then v_uid else null end
  where id = p_target_user_id;

  perform set_config('semen.allow_moderation_update', 'off', true);

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_uid,
    case when coalesce(p_is_suspended, false) then 'user_restricted' else 'user_restored' end,
    'user',
    p_target_user_id::text,
    jsonb_build_object('reason', nullif(trim(coalesce(p_reason, '')), ''))
  );
end;
$$;

revoke all on function public.staff_set_user_restriction(uuid, boolean, text) from public, anon;
grant execute on function public.staff_set_user_restriction(uuid, boolean, text) to authenticated;

create or replace function public.staff_update_report(
  p_report_id uuid,
  p_status public.report_status,
  p_resolution_notes text default null
)
returns void
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not private.is_admin_or_owner() then
    raise exception 'Staff privileges required.';
  end if;

  update public.reports
  set
    status = p_status,
    reviewed_by = v_uid,
    resolution_notes = nullif(trim(coalesce(p_resolution_notes, '')), ''),
    updated_at = now()
  where id = p_report_id;

  if not found then
    raise exception 'Report not found.';
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_uid,
    'report_updated',
    'report',
    p_report_id::text,
    jsonb_build_object('status', p_status)
  );
end;
$$;

revoke all on function public.staff_update_report(uuid, public.report_status, text) from public, anon;
grant execute on function public.staff_update_report(uuid, public.report_status, text) to authenticated;

create or replace function public.send_staff_announcement(
  p_title text,
  p_body text
)
returns integer
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_title text := trim(coalesce(p_title, ''));
  v_clean_body text := trim(coalesce(p_body, ''));
  v_count integer := 0;
begin
  if not private.is_admin_or_owner() then
    raise exception 'Staff privileges required.';
  end if;

  if char_length(v_clean_title) < 2 then
    raise exception 'Announcement title is required.';
  end if;

  insert into public.notifications (user_id, category, title, body, link_path)
  select
    p.id,
    'announcement',
    left(v_clean_title, 120),
    left(v_clean_body, 500),
    '/app/chats'
  from public.profiles p
  left join public.user_settings us on us.user_id = p.id
  where not p.is_suspended
    and coalesce(us.notify_announcements, true) = true;

  get diagnostics v_count = row_count;

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_uid,
    'announcement_sent',
    'system',
    null,
    jsonb_build_object('title', left(v_clean_title, 120), 'recipients', v_count)
  );

  return v_count;
end;
$$;

revoke all on function public.send_staff_announcement(text, text) from public, anon;
grant execute on function public.send_staff_announcement(text, text) to authenticated;

-- ------------------------------------------------------------------------------
-- 7. Enable Supabase Realtime Across Groups, Channels, Party & Notifications
-- ------------------------------------------------------------------------------
do $$
declare
  v_tbl text;
  v_tables text[] := array[
    'groups',
    'group_members',
    'group_admins',
    'channels',
    'channel_members',
    'channel_posts',
    'message_reactions',
    'message_attachments',
    'party_proposals',
    'party_votes',
    'party_rsvps',
    'party_expenses',
    'party_expense_shares',
    'party_memories',
    'party_media',
    'notifications'
  ];
begin
  foreach v_tbl in array v_tables loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_tbl);
    end if;
  end loop;
end $$;
