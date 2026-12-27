-- ==============================================================================
-- SEMEN — Migration 0002: Hardened Row Level Security (RLS), Privacy View & Storage
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Non-Exposed Private Security Schema & Least-Privilege Table Hardening
-- ------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Defense-in-depth: anon has zero direct table/sequence privileges in public
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- ------------------------------------------------------------------------------
-- 2. Private Security Helper Functions (SECURITY DEFINER, pinned pg_catalog)
-- ------------------------------------------------------------------------------
create or replace function private.is_registered_semen_user()
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.username_mappings where user_id = auth.uid()
  );
$$;

create or replace function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.admin_roles where user_id = auth.uid() and role = 'owner'
  );
$$;

create or replace function private.is_admin_or_owner()
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.admin_roles where user_id = auth.uid() and role in ('owner', 'admin')
  );
$$;

create or replace function private.is_blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    (auth.uid() in (a, b) or private.is_admin_or_owner())
    and exists (
      select 1 from public.blocks
      where (blocker_id = a and blocked_id = b)
         or (blocker_id = b and blocked_id = a)
    );
$$;

create or replace function private.is_in_user_contacts(owner_uid uuid, viewer_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    (viewer_uid = auth.uid() or owner_uid = auth.uid() or private.is_admin_or_owner())
    and exists (
      select 1 from public.contacts
      where owner_id = owner_uid and contact_user_id = viewer_uid
    );
$$;

create or replace function private.is_conversation_member(conv_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.conversation_participants
    where conversation_id = conv_id and user_id = auth.uid()
  );
$$;

create or replace function private.is_group_member(g_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.group_members
    where group_id = g_id and user_id = auth.uid() and status = 'active'
  );
$$;

create or replace function private.is_group_admin(g_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.group_admins ga
      join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
      where ga.group_id = g_id and ga.user_id = auth.uid()
        and gm.status = 'active'
    ) or exists (
      select 1 from public.groups g
      where g.id = g_id and g.creator_id = auth.uid()
        and not exists (
          select 1 from public.group_members gm
          where gm.group_id = g.id and gm.user_id = auth.uid() and gm.status = 'banned'
        )
    )
  );
$$;

create or replace function private.can_manage_group_members(g_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.group_admins ga
      join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
      where ga.group_id = g_id and ga.user_id = auth.uid()
        and gm.status = 'active'
        and (ga.is_primary_manager or ga.can_manage_members)
    ) or exists (
      select 1 from public.groups g
      where g.id = g_id and g.creator_id = auth.uid()
        and not exists (
          select 1 from public.group_members gm
          where gm.group_id = g.id and gm.user_id = auth.uid() and gm.status = 'banned'
        )
    )
  );
$$;

create or replace function private.can_manage_group_info(g_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.group_admins ga
      join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
      where ga.group_id = g_id and ga.user_id = auth.uid()
        and gm.status = 'active'
        and (ga.is_primary_manager or ga.can_manage_info)
    ) or exists (
      select 1 from public.groups g
      where g.id = g_id and g.creator_id = auth.uid()
        and not exists (
          select 1 from public.group_members gm
          where gm.group_id = g.id and gm.user_id = auth.uid() and gm.status = 'banned'
        )
    )
  );
$$;

create or replace function private.can_manage_group_links(g_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.group_admins ga
      join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
      where ga.group_id = g_id and ga.user_id = auth.uid()
        and gm.status = 'active'
        and (ga.is_primary_manager or ga.can_manage_links)
    ) or exists (
      select 1 from public.groups g
      where g.id = g_id and g.creator_id = auth.uid()
        and not exists (
          select 1 from public.group_members gm
          where gm.group_id = g.id and gm.user_id = auth.uid() and gm.status = 'banned'
        )
    )
  );
$$;

create or replace function private.can_manage_group_messages(g_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.group_admins ga
      join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
      where ga.group_id = g_id and ga.user_id = auth.uid()
        and gm.status = 'active'
        and (ga.is_primary_manager or ga.can_manage_messages)
    ) or exists (
      select 1 from public.groups g
      where g.id = g_id and g.creator_id = auth.uid()
        and not exists (
          select 1 from public.group_members gm
          where gm.group_id = g.id and gm.user_id = auth.uid() and gm.status = 'banned'
        )
    )
  );
$$;

create or replace function private.can_promote_group_admins(g_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.group_admins ga
      join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
      where ga.group_id = g_id and ga.user_id = auth.uid()
        and gm.status = 'active'
        and (ga.is_primary_manager or ga.can_promote_admins)
    ) or exists (
      select 1 from public.groups g
      where g.id = g_id and g.creator_id = auth.uid()
        and not exists (
          select 1 from public.group_members gm
          where gm.group_id = g.id and gm.user_id = auth.uid() and gm.status = 'banned'
        )
    )
  );
$$;

create or replace function private.is_channel_member(c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.channel_members
    where channel_id = c_id and user_id = auth.uid()
  );
$$;

create or replace function private.is_channel_admin(c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.channel_members
      where channel_id = c_id and user_id = auth.uid() and is_admin = true
    ) or exists (
      select 1 from public.channels
      where id = c_id and creator_id = auth.uid()
    )
  );
$$;

create or replace function private.can_post_channel(c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.channels
      where id = c_id and creator_id = auth.uid()
    ) or exists (
      select 1 from public.channel_members
      where channel_id = c_id and user_id = auth.uid() and is_admin = true
        and coalesce((permissions ->> 'can_post')::boolean, false) = true
    )
  );
$$;

create or replace function private.can_edit_channel_posts(c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.channels
      where id = c_id and creator_id = auth.uid()
    ) or exists (
      select 1 from public.channel_members
      where channel_id = c_id and user_id = auth.uid() and is_admin = true
        and coalesce((permissions ->> 'can_edit')::boolean, false) = true
    )
  );
$$;

create or replace function private.can_delete_channel_posts(c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.channels
      where id = c_id and creator_id = auth.uid()
    ) or exists (
      select 1 from public.channel_members
      where channel_id = c_id and user_id = auth.uid() and is_admin = true
        and coalesce((permissions ->> 'can_delete')::boolean, false) = true
    )
  );
$$;

create or replace function private.can_manage_channel_discussions(c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.channels
      where id = c_id and creator_id = auth.uid()
    ) or exists (
      select 1 from public.channel_members
      where channel_id = c_id and user_id = auth.uid() and is_admin = true
        and coalesce((permissions ->> 'can_manage_discussions')::boolean, false) = true
    )
  );
$$;

create or replace function private.can_manage_channel_admins(c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.channels
      where id = c_id and creator_id = auth.uid()
    ) or exists (
      select 1 from public.channel_members
      where channel_id = c_id and user_id = auth.uid() and is_admin = true
        and coalesce((permissions ->> 'can_manage_admins')::boolean, false) = true
    ) or private.is_owner()
  );
$$;

create or replace function private.can_access_message(m_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.messages m
    where m.id = m_id
      and not m.deleted_for_all
      and not (auth.uid() = any(m.deleted_by_users))
      and (
        (m.conversation_id is not null and private.is_conversation_member(m.conversation_id))
        or (m.group_id is not null and private.is_group_member(m.group_id))
        or (m.discussion_thread_id is not null and exists (
          select 1 from public.discussion_threads dt
          join public.discussion_groups dg on dg.id = dt.discussion_group_id
          where dt.id = m.discussion_thread_id and private.is_group_member(dg.group_id)
        ))
      )
  );
$$;

create or replace function private.can_access_channel_post(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.channel_posts cp
    join public.channels c on c.id = cp.channel_id
    where cp.id = p_id
      and (cp.published_at <= now() or private.is_channel_admin(cp.channel_id))
      and (
        c.visibility = 'public'
        or private.is_channel_member(cp.channel_id)
        or private.is_admin_or_owner()
      )
  );
$$;

create or replace function private.can_read_profile_media(bucket text, obj_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_folder text := (storage.foldername(obj_path))[1];
  v_owner_uid uuid;
  v_vis public.visibility_level;
begin
  if auth.uid() is null or bucket not in ('avatars', 'covers') then
    return false;
  end if;

  if v_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  v_owner_uid := v_folder::uuid;

  if v_owner_uid = auth.uid() then
    return true;
  end if;

  if not private.is_registered_semen_user() then
    return false;
  end if;

  if private.is_blocked_between(auth.uid(), v_owner_uid) then
    return false;
  end if;

  select coalesce(us.avatar_visibility, 'everyone'::public.visibility_level)
  into v_vis
  from public.profiles p
  left join public.user_settings us on us.user_id = p.id
  where p.id = v_owner_uid;

  if not found then
    return false;
  end if;

  if v_vis = 'everyone' then
    return true;
  elsif v_vis = 'contacts' then
    return private.is_in_user_contacts(v_owner_uid, auth.uid());
  end if;

  return false;
end;
$$;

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
      and private.is_registered_semen_user()
      and exists (
        select 1 from public.party_media pm
        where pm.storage_path = obj_path
      )
    )
  );
$$;

create or replace function private.fetch_visible_profiles()
returns table (
  id uuid,
  username text,
  display_name text,
  bio text,
  avatar_url text,
  cover_url text,
  birthday date,
  personal_status text,
  profile_theme_color text,
  is_online boolean,
  last_seen_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = private, public, pg_catalog
as $$
  select
    p.id,
    p.username,
    p.display_name,
    p.bio,
    case
      when p.id = auth.uid() then p.avatar_url
      when coalesce(us.avatar_visibility, 'everyone') = 'everyone' then p.avatar_url
      when us.avatar_visibility = 'contacts' and private.is_in_user_contacts(p.id, auth.uid()) then p.avatar_url
      else null
    end as avatar_url,
    case
      when p.id = auth.uid() then p.cover_url
      when coalesce(us.avatar_visibility, 'everyone') = 'everyone' then p.cover_url
      when us.avatar_visibility = 'contacts' and private.is_in_user_contacts(p.id, auth.uid()) then p.cover_url
      else null
    end as cover_url,
    case
      when p.id = auth.uid() then p.birthday
      when coalesce(us.birthday_visibility, 'contacts') = 'everyone' then p.birthday
      when coalesce(us.birthday_visibility, 'contacts') = 'contacts' and private.is_in_user_contacts(p.id, auth.uid()) then p.birthday
      else null
    end as birthday,
    p.personal_status,
    p.profile_theme_color,
    case
      when p.id = auth.uid() then p.is_online
      when coalesce(us.hide_online_status, false) = true then false
      when coalesce(us.last_seen_visibility, 'everyone') = 'nobody' then false
      when us.last_seen_visibility = 'contacts' and not private.is_in_user_contacts(p.id, auth.uid()) then false
      else p.is_online
    end as is_online,
    case
      when p.id = auth.uid() then p.last_seen_at
      when coalesce(us.hide_online_status, false) = true then null
      when coalesce(us.last_seen_visibility, 'everyone') = 'nobody' then null
      when us.last_seen_visibility = 'contacts' and not private.is_in_user_contacts(p.id, auth.uid()) then null
      else p.last_seen_at
    end as last_seen_at,
    p.created_at,
    p.updated_at
  from public.profiles p
  left join public.user_settings us on us.user_id = p.id
  where auth.uid() is not null
    and private.is_registered_semen_user()
    and (
      p.id = auth.uid()
      or not private.is_blocked_between(auth.uid(), p.id)
    );
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Enable RLS Across All Tables
-- ------------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.username_mappings enable row level security;
alter table public.admin_roles enable row level security;
alter table public.audit_logs enable row level security;
alter table public.auth_rate_limits enable row level security;
alter table public.user_settings enable row level security;
alter table public.user_devices enable row level security;
alter table public.contacts enable row level security;
alter table public.blocks enable row level security;
alter table public.message_requests enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_admins enable row level security;
alter table public.group_invitation_links enable row level security;
alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.channel_invitation_links enable row level security;
alter table public.channel_posts enable row level security;
alter table public.discussion_groups enable row level security;
alter table public.discussion_threads enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_attachments enable row level security;
alter table public.starred_messages enable row level security;
alter table public.reply_reminders enable row level security;
alter table public.party_proposals enable row level security;
alter table public.party_votes enable row level security;
alter table public.party_rsvps enable row level security;
alter table public.party_expenses enable row level security;
alter table public.party_expense_shares enable row level security;
alter table public.party_memories enable row level security;
alter table public.party_media enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;

-- Note: auth_rate_limits intentionally has ZERO client policies (service_role only).

-- ------------------------------------------------------------------------------
-- 4. Privacy-Safe Profile View + Locked Raw Profiles, Usernames, Roles, Audit
-- ------------------------------------------------------------------------------
drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_select_own_or_staff" on public.profiles;
create policy "profiles_select_own_or_staff"
  on public.profiles for select
  to authenticated
  using (
    id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- security_invoker = true + security_barrier = true wrapping non-exposed private.fetch_visible_profiles()
drop view if exists public.visible_profiles;
create view public.visible_profiles
with (security_invoker = true, security_barrier = true)
as
select * from private.fetch_visible_profiles();

revoke all on public.visible_profiles from public, anon;
grant select on public.visible_profiles to authenticated;

drop policy if exists "username_mappings_select" on public.username_mappings;
drop policy if exists "username_mappings_select_own_or_staff" on public.username_mappings;
create policy "username_mappings_select_own_or_staff"
  on public.username_mappings for select
  to authenticated
  using (
    user_id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "admin_roles_select" on public.admin_roles;
drop policy if exists "admin_roles_select_own_or_staff" on public.admin_roles;
create policy "admin_roles_select_own_or_staff"
  on public.admin_roles for select
  to authenticated
  using (
    user_id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "admin_roles_owner_manage" on public.admin_roles;
drop policy if exists "admin_roles_owner_insert" on public.admin_roles;
create policy "admin_roles_owner_insert"
  on public.admin_roles for insert
  to authenticated
  with check (
    private.is_owner()
    and user_id <> auth.uid()
    and role in ('admin', 'member')
  );

drop policy if exists "admin_roles_owner_update" on public.admin_roles;
create policy "admin_roles_owner_update"
  on public.admin_roles for update
  to authenticated
  using (
    private.is_owner()
    and user_id <> auth.uid()
    and role <> 'owner'
  )
  with check (
    private.is_owner()
    and user_id <> auth.uid()
    and role in ('admin', 'member')
  );

drop policy if exists "admin_roles_owner_delete" on public.admin_roles;
create policy "admin_roles_owner_delete"
  on public.admin_roles for delete
  to authenticated
  using (
    private.is_owner()
    and user_id <> auth.uid()
    and role <> 'owner'
  );

drop policy if exists "audit_logs_select_staff" on public.audit_logs;
create policy "audit_logs_select_staff"
  on public.audit_logs for select
  to authenticated
  using (private.is_admin_or_owner());

drop policy if exists "user_settings_own" on public.user_settings;
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own"
  on public.user_settings for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own"
  on public.user_settings for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "user_devices_own" on public.user_devices;
create policy "user_devices_own"
  on public.user_devices for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ------------------------------------------------------------------------------
-- 5. Contacts, Blocks, Message Requests
-- ------------------------------------------------------------------------------
drop policy if exists "contacts_own" on public.contacts;
create policy "contacts_own"
  on public.contacts for all
  to authenticated
  using (owner_id = auth.uid() and private.is_registered_semen_user())
  with check (owner_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "blocks_own" on public.blocks;
create policy "blocks_own"
  on public.blocks for all
  to authenticated
  using (blocker_id = auth.uid() and private.is_registered_semen_user())
  with check (blocker_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "message_requests_participants" on public.message_requests;
create policy "message_requests_participants"
  on public.message_requests for select
  to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

drop policy if exists "message_requests_insert_sender" on public.message_requests;
create policy "message_requests_insert_sender"
  on public.message_requests for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and private.is_registered_semen_user()
    and not private.is_blocked_between(sender_id, recipient_id)
  );

drop policy if exists "message_requests_update_recipient" on public.message_requests;
create policy "message_requests_update_recipient"
  on public.message_requests for update
  to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- ------------------------------------------------------------------------------
-- 6. Conversations, Messages & Reactions
-- ------------------------------------------------------------------------------
drop policy if exists "conversations_member_select" on public.conversations;
create policy "conversations_member_select"
  on public.conversations for select
  to authenticated
  using (
    private.is_conversation_member(id)
    or (created_by = auth.uid() and private.is_registered_semen_user())
  );

drop policy if exists "conversations_create" on public.conversations;
create policy "conversations_create"
  on public.conversations for insert
  to authenticated
  with check (created_by = auth.uid() and private.is_registered_semen_user());

drop policy if exists "conv_participants_select" on public.conversation_participants;
create policy "conv_participants_select"
  on public.conversation_participants for select
  to authenticated
  using (private.is_conversation_member(conversation_id));

drop policy if exists "conv_participants_manage_own" on public.conversation_participants;
create policy "conv_participants_manage_own"
  on public.conversation_participants for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "conv_participants_insert_creator" on public.conversation_participants;
drop policy if exists "conv_participants_insert_creator_only" on public.conversation_participants;
create policy "conv_participants_insert_creator_only"
  on public.conversation_participants for insert
  to authenticated
  with check (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.created_by = auth.uid()
    )
    and (
      user_id = auth.uid()
      or (
        not private.is_blocked_between(auth.uid(), user_id)
        and (
          private.is_in_user_contacts(user_id, auth.uid())
          or exists (
            select 1 from public.message_requests mr
            where mr.status = 'accepted'
              and ((mr.sender_id = auth.uid() and mr.recipient_id = user_id)
                or (mr.sender_id = user_id and mr.recipient_id = auth.uid()))
          )
        )
      )
    )
  );

drop policy if exists "messages_select" on public.messages;
create policy "messages_select"
  on public.messages for select
  to authenticated
  using (private.can_access_message(id));

drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and private.is_registered_semen_user()
    and (
      (conversation_id is not null and private.is_conversation_member(conversation_id))
      or (group_id is not null and private.is_group_member(group_id))
      or (discussion_thread_id is not null and exists (
        select 1 from public.discussion_threads dt
        join public.discussion_groups dg on dg.id = dt.discussion_group_id
        where dt.id = discussion_thread_id and private.is_group_member(dg.group_id) and not dt.is_locked
      ))
    )
  );

drop policy if exists "messages_update_sender_or_admin" on public.messages;
create policy "messages_update_sender_or_admin"
  on public.messages for update
  to authenticated
  using (
    sender_id = auth.uid()
    or (group_id is not null and private.can_manage_group_messages(group_id))
    or private.is_admin_or_owner()
  )
  with check (
    sender_id = auth.uid()
    or (group_id is not null and private.can_manage_group_messages(group_id))
    or private.is_admin_or_owner()
  );

drop policy if exists "message_reactions_member" on public.message_reactions;
drop policy if exists "message_reactions_select_authorized" on public.message_reactions;
create policy "message_reactions_select_authorized"
  on public.message_reactions for select
  to authenticated
  using (
    (message_id is not null and private.can_access_message(message_id))
    or (channel_post_id is not null and private.can_access_channel_post(channel_post_id))
  );

drop policy if exists "message_reactions_insert_authorized" on public.message_reactions;
create policy "message_reactions_insert_authorized"
  on public.message_reactions for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and private.is_registered_semen_user()
    and (
      (message_id is not null and private.can_access_message(message_id))
      or (channel_post_id is not null and private.can_access_channel_post(channel_post_id))
    )
  );

drop policy if exists "message_reactions_delete_own" on public.message_reactions;
create policy "message_reactions_delete_own"
  on public.message_reactions for delete
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "message_attachments_access" on public.message_attachments;
create policy "message_attachments_access"
  on public.message_attachments for select
  to authenticated
  using (
    uploader_id = auth.uid()
    or (message_id is not null and private.can_access_message(message_id))
    or (channel_post_id is not null and private.can_access_channel_post(channel_post_id))
  );

drop policy if exists "message_attachments_insert_own" on public.message_attachments;
create policy "message_attachments_insert_own"
  on public.message_attachments for insert
  to authenticated
  with check (
    uploader_id = auth.uid()
    and private.is_registered_semen_user()
    and (storage.foldername(storage_path))[1] = auth.uid()::text
    and (
      (message_id is not null and channel_post_id is null and private.can_access_message(message_id))
      or (
        channel_post_id is not null and message_id is null
        and exists (
          select 1 from public.channel_posts cp
          where cp.id = channel_post_id and private.can_post_channel(cp.channel_id)
        )
      )
    )
  );

drop policy if exists "message_attachments_delete_own" on public.message_attachments;
create policy "message_attachments_delete_own"
  on public.message_attachments for delete
  to authenticated
  using (uploader_id = auth.uid() or private.is_admin_or_owner());

drop policy if exists "starred_messages_own" on public.starred_messages;
create policy "starred_messages_own"
  on public.starred_messages for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and private.can_access_message(message_id));

drop policy if exists "reply_reminders_own" on public.reply_reminders;
create policy "reply_reminders_own"
  on public.reply_reminders for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and private.can_access_message(message_id));

-- ------------------------------------------------------------------------------
-- 7. Groups & Channels (Granular Permissions, No Ban Evasion or Self-Promotion)
-- ------------------------------------------------------------------------------
drop policy if exists "groups_select" on public.groups;
create policy "groups_select"
  on public.groups for select
  to authenticated
  using (
    visibility = 'public'
    or private.is_group_member(id)
    or private.is_group_admin(id)
    or creator_id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "groups_insert" on public.groups;
create policy "groups_insert"
  on public.groups for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "groups_update" on public.groups;
create policy "groups_update"
  on public.groups for update
  to authenticated
  using (private.can_manage_group_info(id) or private.is_admin_or_owner())
  with check (private.can_manage_group_info(id) or private.is_admin_or_owner());

drop policy if exists "group_members_select" on public.group_members;
create policy "group_members_select"
  on public.group_members for select
  to authenticated
  using (private.is_group_member(group_id) or private.is_group_admin(group_id) or user_id = auth.uid());

drop policy if exists "group_members_insert_self_or_admin" on public.group_members;
drop policy if exists "group_members_insert_authorized" on public.group_members;
create policy "group_members_insert_authorized"
  on public.group_members for insert
  to authenticated
  with check (
    private.can_manage_group_members(group_id)
    or (
      user_id = auth.uid()
      and private.is_registered_semen_user()
      and status = 'active'
      and exists (
        select 1 from public.groups g
        where g.id = group_id
          and (g.visibility = 'public' or g.creator_id = auth.uid())
      )
    )
  );

drop policy if exists "group_members_manage_admin" on public.group_members;
drop policy if exists "group_members_update_authorized" on public.group_members;
create policy "group_members_update_authorized"
  on public.group_members for update
  to authenticated
  using (
    private.can_manage_group_members(group_id)
    or private.is_admin_or_owner()
    or (user_id = auth.uid() and status <> 'banned')
  )
  with check (
    private.can_manage_group_members(group_id)
    or private.is_admin_or_owner()
    or (user_id = auth.uid() and status <> 'banned')
  );

drop policy if exists "group_members_delete" on public.group_members;
create policy "group_members_delete"
  on public.group_members for delete
  to authenticated
  using (
    private.can_manage_group_members(group_id)
    or private.is_admin_or_owner()
    or (user_id = auth.uid() and status <> 'banned')
  );

drop policy if exists "group_admins_select" on public.group_admins;
create policy "group_admins_select"
  on public.group_admins for select
  to authenticated
  using (private.is_group_member(group_id) or private.is_group_admin(group_id) or private.is_admin_or_owner());

drop policy if exists "group_admins_manage" on public.group_admins;
create policy "group_admins_manage"
  on public.group_admins for all
  to authenticated
  using (
    private.can_promote_group_admins(group_id)
    and (
      not is_primary_manager
      or exists (select 1 from public.groups g where g.id = group_id and g.creator_id = auth.uid())
      or private.is_owner()
    )
  )
  with check (
    private.can_promote_group_admins(group_id)
    and (
      not is_primary_manager
      or exists (select 1 from public.groups g where g.id = group_id and g.creator_id = auth.uid())
      or private.is_owner()
    )
  );

drop policy if exists "group_links_manage" on public.group_invitation_links;
create policy "group_links_manage"
  on public.group_invitation_links for all
  to authenticated
  using (private.can_manage_group_links(group_id) or private.is_admin_or_owner())
  with check (private.can_manage_group_links(group_id) or private.is_admin_or_owner());

drop policy if exists "channels_select" on public.channels;
create policy "channels_select"
  on public.channels for select
  to authenticated
  using (
    visibility = 'public'
    or private.is_channel_member(id)
    or private.is_channel_admin(id)
    or creator_id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "channels_insert" on public.channels;
create policy "channels_insert"
  on public.channels for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "channels_update" on public.channels;
create policy "channels_update"
  on public.channels for update
  to authenticated
  using (
    creator_id = auth.uid()
    or private.can_manage_channel_admins(id)
    or private.is_admin_or_owner()
  )
  with check (
    creator_id = auth.uid()
    or private.can_manage_channel_admins(id)
    or private.is_admin_or_owner()
  );

drop policy if exists "channel_members_select" on public.channel_members;
create policy "channel_members_select"
  on public.channel_members for select
  to authenticated
  using (
    private.is_channel_member(channel_id)
    or private.is_channel_admin(channel_id)
    or user_id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "channel_members_manage" on public.channel_members;
drop policy if exists "channel_members_insert_authorized" on public.channel_members;
create policy "channel_members_insert_authorized"
  on public.channel_members for insert
  to authenticated
  with check (
    (
      private.can_manage_channel_admins(channel_id)
      and (
        not coalesce((permissions ->> 'can_manage_admins')::boolean, false)
        or exists (select 1 from public.channels c where c.id = channel_id and c.creator_id = auth.uid())
        or private.is_owner()
      )
    )
    or (
      user_id = auth.uid()
      and private.is_registered_semen_user()
      and (
        exists (select 1 from public.channels c where c.id = channel_id and c.creator_id = auth.uid())
        or (
          is_admin = false
          and not coalesce((permissions ->> 'can_post')::boolean, false)
          and not coalesce((permissions ->> 'can_edit')::boolean, false)
          and not coalesce((permissions ->> 'can_delete')::boolean, false)
          and not coalesce((permissions ->> 'can_manage_discussions')::boolean, false)
          and not coalesce((permissions ->> 'can_manage_admins')::boolean, false)
          and exists (select 1 from public.channels c where c.id = channel_id and c.visibility = 'public')
        )
      )
    )
  );

drop policy if exists "channel_members_update_authorized" on public.channel_members;
create policy "channel_members_update_authorized"
  on public.channel_members for update
  to authenticated
  using (private.can_manage_channel_admins(channel_id) or user_id = auth.uid())
  with check (
    (
      private.can_manage_channel_admins(channel_id)
      and (
        not coalesce((permissions ->> 'can_manage_admins')::boolean, false)
        or exists (select 1 from public.channels c where c.id = channel_id and c.creator_id = auth.uid())
        or private.is_owner()
      )
    )
    or user_id = auth.uid()
  );

drop policy if exists "channel_members_delete_authorized" on public.channel_members;
create policy "channel_members_delete_authorized"
  on public.channel_members for delete
  to authenticated
  using (
    private.can_manage_channel_admins(channel_id)
    or user_id = auth.uid()
    or private.is_admin_or_owner()
  );

drop policy if exists "channel_links_manage" on public.channel_invitation_links;
create policy "channel_links_manage"
  on public.channel_invitation_links for all
  to authenticated
  using (private.can_manage_channel_admins(channel_id) or private.is_admin_or_owner())
  with check (private.can_manage_channel_admins(channel_id) or private.is_admin_or_owner());

drop policy if exists "channel_posts_select" on public.channel_posts;
create policy "channel_posts_select"
  on public.channel_posts for select
  to authenticated
  using (private.can_access_channel_post(id));

drop policy if exists "channel_posts_admin_write" on public.channel_posts;
drop policy if exists "channel_posts_insert_authorized" on public.channel_posts;
create policy "channel_posts_insert_authorized"
  on public.channel_posts for insert
  to authenticated
  with check (
    (author_id is null or author_id = auth.uid())
    and (private.can_post_channel(channel_id) or private.is_admin_or_owner())
  );

drop policy if exists "channel_posts_update_authorized" on public.channel_posts;
create policy "channel_posts_update_authorized"
  on public.channel_posts for update
  to authenticated
  using (private.can_edit_channel_posts(channel_id) or private.is_admin_or_owner())
  with check (private.can_edit_channel_posts(channel_id) or private.is_admin_or_owner());

drop policy if exists "channel_posts_delete_authorized" on public.channel_posts;
create policy "channel_posts_delete_authorized"
  on public.channel_posts for delete
  to authenticated
  using (private.can_delete_channel_posts(channel_id) or private.is_admin_or_owner());

drop policy if exists "discussion_groups_select" on public.discussion_groups;
create policy "discussion_groups_select"
  on public.discussion_groups for select
  to authenticated
  using (private.is_channel_member(channel_id) or private.is_group_member(group_id));

drop policy if exists "discussion_groups_insert_authorized" on public.discussion_groups;
create policy "discussion_groups_insert_authorized"
  on public.discussion_groups for insert
  to authenticated
  with check (private.can_manage_channel_discussions(channel_id) or private.is_admin_or_owner());

drop policy if exists "discussion_groups_update_authorized" on public.discussion_groups;
create policy "discussion_groups_update_authorized"
  on public.discussion_groups for update
  to authenticated
  using (private.can_manage_channel_discussions(channel_id) or private.is_admin_or_owner())
  with check (private.can_manage_channel_discussions(channel_id) or private.is_admin_or_owner());

drop policy if exists "discussion_groups_delete_authorized" on public.discussion_groups;
create policy "discussion_groups_delete_authorized"
  on public.discussion_groups for delete
  to authenticated
  using (private.can_manage_channel_discussions(channel_id) or private.is_admin_or_owner());

drop policy if exists "discussion_threads_select" on public.discussion_threads;
create policy "discussion_threads_select"
  on public.discussion_threads for select
  to authenticated
  using (
    exists (
      select 1 from public.discussion_groups dg
      where dg.id = discussion_group_id
        and (private.is_channel_member(dg.channel_id) or private.is_group_member(dg.group_id))
    )
  );

drop policy if exists "discussion_threads_insert_authorized" on public.discussion_threads;
create policy "discussion_threads_insert_authorized"
  on public.discussion_threads for insert
  to authenticated
  with check (
    exists (
      select 1 from public.discussion_groups dg
      where dg.id = discussion_group_id
        and (private.can_manage_channel_discussions(dg.channel_id) or private.is_admin_or_owner())
    )
  );

drop policy if exists "discussion_threads_update_authorized" on public.discussion_threads;
create policy "discussion_threads_update_authorized"
  on public.discussion_threads for update
  to authenticated
  using (
    exists (
      select 1 from public.discussion_groups dg
      where dg.id = discussion_group_id
        and (private.can_manage_channel_discussions(dg.channel_id) or private.is_admin_or_owner())
    )
  )
  with check (
    exists (
      select 1 from public.discussion_groups dg
      where dg.id = discussion_group_id
        and (private.can_manage_channel_discussions(dg.channel_id) or private.is_admin_or_owner())
    )
  );

drop policy if exists "discussion_threads_delete_authorized" on public.discussion_threads;
create policy "discussion_threads_delete_authorized"
  on public.discussion_threads for delete
  to authenticated
  using (
    exists (
      select 1 from public.discussion_groups dg
      where dg.id = discussion_group_id
        and (private.can_manage_channel_discussions(dg.channel_id) or private.is_admin_or_owner())
    )
  );

-- ------------------------------------------------------------------------------
-- 8. Semen Party, Expenses & Memories (Granular Split Policies)
-- ------------------------------------------------------------------------------
drop policy if exists "party_proposals_select" on public.party_proposals;
create policy "party_proposals_select"
  on public.party_proposals for select
  to authenticated
  using (private.is_registered_semen_user());

drop policy if exists "party_proposals_insert" on public.party_proposals;
create policy "party_proposals_insert"
  on public.party_proposals for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "party_proposals_update" on public.party_proposals;
create policy "party_proposals_update"
  on public.party_proposals for update
  to authenticated
  using (creator_id = auth.uid() or private.is_admin_or_owner())
  with check (creator_id = auth.uid() or private.is_admin_or_owner());

drop policy if exists "party_votes_all" on public.party_votes;
drop policy if exists "party_votes_select" on public.party_votes;
create policy "party_votes_select"
  on public.party_votes for select
  to authenticated
  using (private.is_registered_semen_user());

drop policy if exists "party_votes_write_own" on public.party_votes;
create policy "party_votes_write_own"
  on public.party_votes for insert
  to authenticated
  with check (user_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "party_votes_update_own" on public.party_votes;
create policy "party_votes_update_own"
  on public.party_votes for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "party_votes_delete_own" on public.party_votes;
create policy "party_votes_delete_own"
  on public.party_votes for delete
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "party_rsvps_select" on public.party_rsvps;
create policy "party_rsvps_select"
  on public.party_rsvps for select
  to authenticated
  using (private.is_registered_semen_user());

drop policy if exists "party_rsvps_write_own" on public.party_rsvps;
drop policy if exists "party_rsvps_insert_own" on public.party_rsvps;
create policy "party_rsvps_insert_own"
  on public.party_rsvps for insert
  to authenticated
  with check (
    (user_id = auth.uid() and private.is_registered_semen_user())
    or private.is_admin_or_owner()
  );

drop policy if exists "party_rsvps_update_own" on public.party_rsvps;
create policy "party_rsvps_update_own"
  on public.party_rsvps for update
  to authenticated
  using (user_id = auth.uid() or private.is_admin_or_owner())
  with check (
    (user_id = auth.uid() and private.is_registered_semen_user())
    or private.is_admin_or_owner()
  );

drop policy if exists "party_rsvps_delete_own" on public.party_rsvps;
create policy "party_rsvps_delete_own"
  on public.party_rsvps for delete
  to authenticated
  using (user_id = auth.uid() or private.is_admin_or_owner());

drop policy if exists "party_expenses_select" on public.party_expenses;
create policy "party_expenses_select"
  on public.party_expenses for select
  to authenticated
  using (private.is_registered_semen_user());

drop policy if exists "party_expenses_insert" on public.party_expenses;
create policy "party_expenses_insert"
  on public.party_expenses for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "party_expenses_update" on public.party_expenses;
create policy "party_expenses_update"
  on public.party_expenses for update
  to authenticated
  using (creator_id = auth.uid() or payer_id = auth.uid() or private.is_admin_or_owner())
  with check (creator_id = auth.uid() or payer_id = auth.uid() or private.is_admin_or_owner());

drop policy if exists "party_expenses_delete" on public.party_expenses;
create policy "party_expenses_delete"
  on public.party_expenses for delete
  to authenticated
  using (creator_id = auth.uid() or private.is_admin_or_owner());

drop policy if exists "party_expense_shares_select" on public.party_expense_shares;
create policy "party_expense_shares_select"
  on public.party_expense_shares for select
  to authenticated
  using (private.is_registered_semen_user());

drop policy if exists "party_expense_shares_write" on public.party_expense_shares;
create policy "party_expense_shares_write"
  on public.party_expense_shares for all
  to authenticated
  using (
    exists (
      select 1 from public.party_expenses pe
      where pe.id = expense_id and (pe.creator_id = auth.uid() or private.is_admin_or_owner())
    )
  )
  with check (
    exists (
      select 1 from public.party_expenses pe
      where pe.id = expense_id and (pe.creator_id = auth.uid() or private.is_admin_or_owner())
    )
  );

drop policy if exists "party_memories_all" on public.party_memories;
create policy "party_memories_all"
  on public.party_memories for select
  to authenticated
  using (private.is_registered_semen_user());

drop policy if exists "party_memories_write_own" on public.party_memories;
drop policy if exists "party_memories_insert_own" on public.party_memories;
create policy "party_memories_insert_own"
  on public.party_memories for insert
  to authenticated
  with check (author_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "party_memories_update_own_or_staff" on public.party_memories;
create policy "party_memories_update_own_or_staff"
  on public.party_memories for update
  to authenticated
  using (author_id = auth.uid() or private.is_admin_or_owner())
  with check (
    (author_id = auth.uid() and private.is_registered_semen_user())
    or private.is_admin_or_owner()
  );

drop policy if exists "party_memories_delete_own_or_staff" on public.party_memories;
create policy "party_memories_delete_own_or_staff"
  on public.party_memories for delete
  to authenticated
  using (author_id = auth.uid() or private.is_admin_or_owner());

drop policy if exists "party_media_select" on public.party_media;
create policy "party_media_select"
  on public.party_media for select
  to authenticated
  using (private.is_registered_semen_user());

drop policy if exists "party_media_write_own" on public.party_media;
drop policy if exists "party_media_insert_own" on public.party_media;
create policy "party_media_insert_own"
  on public.party_media for insert
  to authenticated
  with check (
    uploader_id = auth.uid()
    and private.is_registered_semen_user()
    and (storage.foldername(storage_path))[1] = auth.uid()::text
  );

drop policy if exists "party_media_update_own_or_staff" on public.party_media;
create policy "party_media_update_own_or_staff"
  on public.party_media for update
  to authenticated
  using (uploader_id = auth.uid() or private.is_admin_or_owner())
  with check (
    (uploader_id = auth.uid() or private.is_admin_or_owner())
    and (storage.foldername(storage_path))[1] = uploader_id::text
  );

drop policy if exists "party_media_delete_own_or_staff" on public.party_media;
create policy "party_media_delete_own_or_staff"
  on public.party_media for delete
  to authenticated
  using (uploader_id = auth.uid() or private.is_admin_or_owner());

-- ------------------------------------------------------------------------------
-- 9. Notifications & Reports
-- ------------------------------------------------------------------------------
drop policy if exists "notifications_own" on public.notifications;
create policy "notifications_own"
  on public.notifications for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own"
  on public.reports for insert
  to authenticated
  with check (reporter_id = auth.uid() and private.is_registered_semen_user());

drop policy if exists "reports_select_own_or_staff" on public.reports;
create policy "reports_select_own_or_staff"
  on public.reports for select
  to authenticated
  using (reporter_id = auth.uid() or private.is_admin_or_owner());

drop policy if exists "reports_update_staff" on public.reports;
create policy "reports_update_staff"
  on public.reports for update
  to authenticated
  using (private.is_admin_or_owner())
  with check (private.is_admin_or_owner());

-- ------------------------------------------------------------------------------
-- 10. Private Storage Buckets (Including avatars & covers with Privacy Settings)
-- ------------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('avatars', 'avatars', false),
  ('covers', 'covers', false),
  ('chat-media', 'chat-media', false),
  ('party-media', 'party-media', false),
  ('voice-notes', 'voice-notes', false)
on conflict (id) do update set public = excluded.public;

drop policy if exists "avatars_public_read" on storage.objects;
drop policy if exists "avatars_authorized_read" on storage.objects;
create policy "avatars_authorized_read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id in ('avatars', 'covers')
    and private.can_read_profile_media(bucket_id, name)
  );

drop policy if exists "avatars_user_write" on storage.objects;
create policy "avatars_user_write"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('avatars', 'covers')
    and private.is_registered_semen_user()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_user_update" on storage.objects;
create policy "avatars_user_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id in ('avatars', 'covers')
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id in ('avatars', 'covers')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_user_delete" on storage.objects;
create policy "avatars_user_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('avatars', 'covers')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "private_media_read" on storage.objects;
drop policy if exists "private_media_read_authorized" on storage.objects;
create policy "private_media_read_authorized"
  on storage.objects for select
  to authenticated
  using (
    bucket_id in ('chat-media', 'party-media', 'voice-notes')
    and private.can_read_private_storage_object(bucket_id, name)
  );

drop policy if exists "private_media_insert" on storage.objects;
create policy "private_media_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('chat-media', 'party-media', 'voice-notes')
    and private.is_registered_semen_user()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "private_media_delete" on storage.objects;
create policy "private_media_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('chat-media', 'party-media', 'voice-notes')
    and ((storage.foldername(name))[1] = auth.uid()::text or private.is_admin_or_owner())
  );

-- ------------------------------------------------------------------------------
-- 11. Remove Legacy Public SECURITY DEFINER Helpers (Prevent RPC Enumeration)
-- ------------------------------------------------------------------------------
drop function if exists public.is_registered_semen_user();
drop function if exists public.current_app_role();
drop function if exists public.is_owner();
drop function if exists public.is_admin_or_owner();
drop function if exists public.is_blocked_between(uuid, uuid);
drop function if exists public.is_in_user_contacts(uuid, uuid);
drop function if exists public.is_conversation_member(uuid);
drop function if exists public.is_group_member(uuid);
drop function if exists public.is_group_admin(uuid);
drop function if exists public.can_promote_group_admins(uuid);
drop function if exists public.is_channel_member(uuid);
drop function if exists public.is_channel_admin(uuid);
drop function if exists public.can_access_message(uuid);
drop function if exists public.can_access_channel_post(uuid);
drop function if exists public.can_read_private_storage_object(text, text);
