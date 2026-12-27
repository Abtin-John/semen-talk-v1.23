-- ==============================================================================
-- SEMEN — Migration 0001: Normalized PostgreSQL Schema (Security-Hardened)
-- ==============================================================================
-- Covers: Identity & Username Mappings, Profiles, Roles & Audit Logs, Auth Rate
-- Limits, Contacts, Blocks, Message Requests, Private/Group Conversations,
-- Messages, Reactions, Attachments, Groups & Invite Links, Channels & Linked
-- Discussion Threads, Semen Party (Proposals, Voting, RSVPs, Hybrid Expenses,
-- Memories & Media), Notifications, Devices, Settings, and Moderation Reports.
-- ==============================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ------------------------------------------------------------------------------
-- 1. Domain Enums
-- ------------------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('owner', 'admin', 'member');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.visibility_level as enum ('everyone', 'contacts', 'nobody');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.conversation_type as enum ('direct', 'saved_messages', 'group_chat');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.message_type as enum (
    'text', 'photo', 'video', 'document', 'file', 'voice', 'circular_video', 'location', 'poll', 'system'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.message_request_status as enum ('pending', 'accepted', 'deleted', 'blocked');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.community_visibility as enum ('public', 'private');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.party_status as enum ('proposed', 'approved', 'completed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.party_rsvp_status as enum ('coming', 'late', 'not_coming');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.expense_split_mode as enum ('shared', 'individual');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.report_status as enum ('open', 'reviewing', 'resolved', 'dismissed');
exception when duplicate_object then null; end $$;

-- ------------------------------------------------------------------------------
-- 2. Shared Timestamp Trigger
-- ------------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. Identity, Profiles, Username Mappings, Roles, Rate Limits & Audit Logs
-- ------------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[a-zA-Z0-9_]{3,20}$'),
  display_name text not null default '',
  bio text not null default '',
  avatar_url text,
  cover_url text,
  birthday date,
  personal_status text not null default 'Available',
  profile_theme_color text not null default '#7B4DFF',
  is_online boolean not null default false,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username));
create index if not exists idx_profiles_username_trgm
  on public.profiles using gin (username gin_trgm_ops);
create index if not exists idx_profiles_display_name_trgm
  on public.profiles using gin (display_name gin_trgm_ops);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Atomic username mapping (tracks immutable auth.users.id -> current username)
create table if not exists public.username_mappings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[a-zA-Z0-9_]{3,20}$'),
  username_lower text generated always as (lower(username)) stored,
  previous_username text,
  changed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create unique index if not exists idx_username_mappings_lower
  on public.username_mappings (username_lower);

-- Prevent direct client-side username column tampering on profiles
create or replace function public.protect_profile_username_sync()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  if new.username is distinct from old.username
     and coalesce(current_setting('role', true), '') <> 'service_role'
     and coalesce(current_setting('semen.allow_username_sync', true), '') <> 'on' then
    raise exception 'Username changes must use change_my_username().';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_username_sync on public.profiles;
create trigger trg_protect_profile_username_sync
  before update on public.profiles
  for each row execute function public.protect_profile_username_sync();

create table if not exists public.admin_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role public.app_role not null default 'member',
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Guarantee mathematically at most one Owner account exists in the database
create unique index if not exists idx_admin_roles_single_owner
  on public.admin_roles ((true))
  where role = 'owner';

drop trigger if exists trg_admin_roles_updated_at on public.admin_roles;
create trigger trg_admin_roles_updated_at
  before update on public.admin_roles
  for each row execute function public.set_updated_at();

-- Protected immutable audit logs (must exist before role governance trigger)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at on public.audit_logs (created_at desc);
create index if not exists idx_audit_logs_actor on public.audit_logs (actor_id);

-- Prevent deleting or demoting the final Owner AND enforce Owner-only admin governance
create or replace function public.protect_last_owner()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
declare
  owner_count integer;
begin
  if (tg_op = 'DELETE' and old.role = 'owner') or
     (tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner') then
    select count(*) into owner_count from public.admin_roles where role = 'owner' and user_id <> old.user_id;
    if owner_count = 0 then
      raise exception 'Cannot remove or demote the sole application Owner.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_protect_last_owner on public.admin_roles;
create trigger trg_protect_last_owner
  before update or delete on public.admin_roles
  for each row execute function public.protect_last_owner();

create or replace function public.enforce_admin_role_governance()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_caller uuid := auth.uid();
  v_caller_role text := case
    when coalesce(current_setting('role', true), '') in ('', 'none') then session_user::text
    else current_setting('role', true)
  end;
  v_is_owner boolean := false;
begin
  -- Edge Function / service_role bootstrap is allowed
  if v_caller_role = 'service_role' then
    return coalesce(new, old);
  end if;

  -- Allow internal FK ON DELETE CASCADE / ON DELETE SET NULL triggered by auth.users -> profiles deletion
  if v_caller_role in ('supabase_auth_admin', 'supabase_admin', 'postgres') then
    if tg_op = 'DELETE'
       and not exists (select 1 from public.profiles p where p.id = old.user_id) then
      return old;
    end if;
    if tg_op = 'UPDATE'
       and old.assigned_by is not null
       and new.assigned_by is null
       and new.user_id is not distinct from old.user_id
       and new.role is not distinct from old.role
       and not exists (select 1 from public.profiles p where p.id = old.assigned_by) then
      return new;
    end if;
  end if;

  if v_caller is null then
    raise exception 'Authentication required for role management.';
  end if;

  select exists (
    select 1 from public.admin_roles where user_id = v_caller and role = 'owner'
  ) into v_is_owner;

  if not v_is_owner then
    raise exception 'Only the Owner can add, modify, or remove Admins.';
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    if new.user_id = v_caller then
      raise exception 'Owner cannot alter their own role via this path.';
    end if;
    if new.role = 'owner' then
      raise exception 'Ownership cannot be granted via client role updates.';
    end if;
    if tg_op = 'UPDATE' and old.role = 'owner' then
      raise exception 'Cannot modify an Owner account role.';
    end if;
    new.assigned_by := v_caller;
  elsif tg_op = 'DELETE' and old.role = 'owner' then
    raise exception 'Cannot delete an Owner role row.';
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_caller,
    case
      when tg_op = 'INSERT' then 'role_assigned'
      when tg_op = 'UPDATE' then 'role_updated'
      else 'role_removed'
    end,
    'admin_role',
    coalesce(new.user_id, old.user_id)::text,
    jsonb_build_object(
      'old_role', case when tg_op in ('UPDATE', 'DELETE') then old.role else null end,
      'new_role', case when tg_op in ('INSERT', 'UPDATE') then new.role else null end
    )
  );

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_enforce_admin_role_governance on public.admin_roles;
create trigger trg_enforce_admin_role_governance
  before insert or update or delete on public.admin_roles
  for each row execute function public.enforce_admin_role_governance();

-- Edge Function persistent rate-limit bucket (service_role only, locked by RLS)
create table if not exists public.auth_rate_limits (
  rate_key text primary key,
  attempt_count integer not null default 1,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_auth_rate_limits_window on public.auth_rate_limits (window_started_at);

-- Atomic race-free rate limiter (service_role only)
create or replace function public.consume_auth_rate_limit(
  p_key text,
  p_max_attempts integer,
  p_window_seconds integer,
  p_block_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_now timestamptz := now();
  v_row public.auth_rate_limits%rowtype;
begin
  insert into public.auth_rate_limits as arl (
    rate_key, attempt_count, window_started_at, blocked_until, updated_at
  )
  values (p_key, 1, v_now, null, v_now)
  on conflict (rate_key) do update
  set
    attempt_count = case
      when arl.blocked_until is not null and arl.blocked_until > v_now then arl.attempt_count
      when arl.window_started_at + make_interval(secs => p_window_seconds) <= v_now then 1
      else arl.attempt_count + 1
    end,
    window_started_at = case
      when arl.blocked_until is not null and arl.blocked_until > v_now then arl.window_started_at
      when arl.window_started_at + make_interval(secs => p_window_seconds) <= v_now then v_now
      else arl.window_started_at
    end,
    blocked_until = case
      when arl.blocked_until is not null and arl.blocked_until > v_now then arl.blocked_until
      when arl.window_started_at + make_interval(secs => p_window_seconds) <= v_now then null
      when arl.attempt_count + 1 > p_max_attempts then v_now + make_interval(secs => p_block_seconds)
      else null
    end,
    updated_at = v_now
  returning * into v_row;

  if v_row.blocked_until is not null and v_row.blocked_until > v_now then
    return query select false, greatest(1, ceil(extract(epoch from (v_row.blocked_until - v_now)))::integer);
  else
    return query select true, 0;
  end if;
end;
$$;

revoke all on function public.consume_auth_rate_limit(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_auth_rate_limit(text, integer, integer, integer) to service_role;

-- Release a single rate-limit attempt slot after a successful login (prevents NAT lockouts)
create or replace function public.release_auth_rate_limit_slot(p_key text)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  update public.auth_rate_limits
  set
    attempt_count = greatest(0, attempt_count - 1),
    updated_at = now()
  where rate_key = p_key
    and (blocked_until is null or blocked_until <= now());
end;
$$;

revoke all on function public.release_auth_rate_limit_slot(text) from public, anon, authenticated;
grant execute on function public.release_auth_rate_limit_slot(text) to service_role;

-- Atomic, zero-cooldown username change RPC
create or replace function public.change_my_username(p_new_username text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := trim(coalesce(p_new_username, ''));
  v_old text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_clean !~ '^[a-zA-Z0-9_]{3,20}$' then
    raise exception 'Username must be 3-20 characters using English letters, digits, or underscore only.';
  end if;

  -- Serialize concurrent claims on the target lowercase username
  perform pg_advisory_xact_lock(hashtext(lower(v_clean)));

  select username into v_old
  from public.username_mappings
  where user_id = v_uid
  for update;

  if not found then
    raise exception 'Username mapping not found for this account.';
  end if;

  if v_old = v_clean then
    return jsonb_build_object('username', v_clean, 'previous_username', v_old);
  end if;

  if exists (
    select 1 from public.username_mappings
    where username_lower = lower(v_clean) and user_id <> v_uid
  ) then
    raise exception 'Username is already taken.';
  end if;

  update public.username_mappings
    set previous_username = v_old,
        username = v_clean,
        changed_at = now()
    where user_id = v_uid;

  perform set_config('semen.allow_username_sync', 'on', true);

  update public.profiles
    set username = v_clean
    where id = v_uid;

  perform set_config('semen.allow_username_sync', 'off', true);

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_uid,
    'username_changed',
    'profile',
    v_uid::text,
    jsonb_build_object('previous_username', v_old, 'new_username', v_clean)
  );

  return jsonb_build_object('username', v_clean, 'previous_username', v_old);
end;
$$;

revoke all on function public.change_my_username(text) from public, anon;
grant execute on function public.change_my_username(text) to authenticated;

-- ------------------------------------------------------------------------------
-- 4. User Settings & Connected Devices
-- ------------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme_mode text not null default 'system' check (theme_mode in ('light', 'dark', 'system')),
  language text not null default 'en' check (language in ('en', 'fa')),
  -- Privacy visibility
  hide_online_status boolean not null default false,
  last_seen_visibility public.visibility_level not null default 'everyone',
  avatar_visibility public.visibility_level not null default 'everyone',
  birthday_visibility public.visibility_level not null default 'contacts',
  app_lock_enabled boolean not null default false,
  app_lock_pin_hash text,
  two_factor_enabled boolean not null default false,
  -- Chat appearance & behavior
  chat_wallpaper text not null default 'default',
  bubble_color text not null default '#7B4DFF',
  glass_transparency numeric(3,2) not null default 0.72 check (glass_transparency between 0.20 and 1.00),
  font_size text not null default 'md' check (font_size in ('sm', 'md', 'lg')),
  typeface text not null default 'dm-sans',
  bubble_shape text not null default 'rounded' check (bubble_shape in ('rounded', 'pill', 'sharp')),
  show_timestamps boolean not null default true,
  show_read_receipts boolean not null default true,
  show_typing_indicators boolean not null default true,
  video_autoplay boolean not null default true,
  voice_playback_speed numeric(3,2) not null default 1.00,
  default_photo_quality text not null default 'high' check (default_photo_quality in ('compressed', 'high', 'original')),
  default_video_quality text not null default '720p' check (default_video_quality in ('360p', '480p', '720p', '1080p', '4k')),
  -- Notifications
  notify_private boolean not null default true,
  notify_groups boolean not null default true,
  notify_channels boolean not null default true,
  notify_mentions boolean not null default true,
  notify_replies boolean not null default true,
  notify_requests boolean not null default true,
  notify_parties boolean not null default true,
  notify_birthdays boolean not null default true,
  notify_announcements boolean not null default true,
  notification_sound text not null default 'chime',
  dnd_enabled boolean not null default false,
  dnd_start time,
  dnd_end time,
  lockscreen_preview boolean not null default true,
  -- Storage & downloads
  auto_download_wifi boolean not null default true,
  auto_download_mobile boolean not null default false,
  auto_download_roaming boolean not null default false,
  max_auto_download_mb integer not null default 15,
  bandwidth_limit_kbps integer,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_settings_updated_at on public.user_settings;
create trigger trg_user_settings_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_fingerprint text not null,
  device_name text not null,
  os_name text not null,
  browser_name text not null default '',
  approximate_location text,
  ip_hash text,
  is_revoked boolean not null default false,
  last_active_at timestamptz not null default now(),
  logged_in_at timestamptz not null default now(),
  unique (user_id, device_fingerprint)
);

create index if not exists idx_user_devices_user on public.user_devices (user_id, last_active_at desc);

-- ------------------------------------------------------------------------------
-- 5. Contacts, Blocks & Message Requests
-- ------------------------------------------------------------------------------
create table if not exists public.contacts (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  contact_user_id uuid not null references public.profiles(id) on delete cascade,
  is_favorite boolean not null default false,
  nickname text,
  created_at timestamptz not null default now(),
  primary key (owner_id, contact_user_id),
  check (owner_id <> contact_user_id)
);

create index if not exists idx_contacts_owner on public.contacts (owner_id);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index if not exists idx_blocks_blocked on public.blocks (blocked_id);

create table if not exists public.message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  status public.message_request_status not null default 'pending',
  first_message_preview text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sender_id, recipient_id),
  check (sender_id <> recipient_id)
);

drop trigger if exists trg_message_requests_updated_at on public.message_requests;
create trigger trg_message_requests_updated_at
  before update on public.message_requests
  for each row execute function public.set_updated_at();

create or replace function public.protect_message_request_immutable_fields()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  if coalesce(current_setting('role', true), '') = 'service_role' then
    return new;
  end if;
  if new.sender_id is distinct from old.sender_id
     or new.recipient_id is distinct from old.recipient_id then
    raise exception 'Message request sender and recipient cannot be reassigned.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_message_request_immutable_fields on public.message_requests;
create trigger trg_protect_message_request_immutable_fields
  before update on public.message_requests
  for each row execute function public.protect_message_request_immutable_fields();

-- ------------------------------------------------------------------------------
-- 6. Private Conversations & Messaging
-- ------------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  type public.conversation_type not null default 'direct',
  created_by uuid references public.profiles(id) on delete set null,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  folder_name text not null default 'all',
  is_archived boolean not null default false,
  is_muted boolean not null default false,
  custom_sound text,
  custom_appearance jsonb not null default '{}'::jsonb,
  last_read_at timestamptz,
  cleared_before_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists idx_conv_participants_user on public.conversation_participants (user_id);

create or replace function public.protect_conversation_participant_keys()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  if coalesce(current_setting('role', true), '') = 'service_role' then
    return new;
  end if;
  if new.conversation_id is distinct from old.conversation_id
     or new.user_id is distinct from old.user_id then
    raise exception 'Conversation participant identity cannot be reassigned.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_conv_participant_keys on public.conversation_participants;
create trigger trg_protect_conv_participant_keys
  before update on public.conversation_participants
  for each row execute function public.protect_conversation_participant_keys();

-- ------------------------------------------------------------------------------
-- 7. Groups & Channels (and Linked Discussion Groups)
-- ------------------------------------------------------------------------------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  description text not null default '',
  avatar_url text,
  visibility public.community_visibility not null default 'private',
  creator_id uuid references public.profiles(id) on delete set null,
  welcome_message text,
  rules text,
  allow_member_messages boolean not null default true,
  allow_media_sharing boolean not null default true,
  allow_file_sharing boolean not null default true,
  is_discussion_group boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_groups_updated_at on public.groups;
create trigger trg_groups_updated_at
  before update on public.groups
  for each row execute function public.set_updated_at();

create or replace function public.protect_community_creator()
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

  if new.creator_id is distinct from old.creator_id then
    -- Allow FK ON DELETE SET NULL when creator's auth.users/profiles row is deleted
    if v_caller_role in ('supabase_auth_admin', 'supabase_admin', 'postgres')
       and old.creator_id is not null
       and new.creator_id is null
       and not exists (select 1 from public.profiles p where p.id = old.creator_id) then
      return new;
    end if;

    if auth.uid() is null or not exists (
      select 1 from public.admin_roles where user_id = auth.uid() and role = 'owner'
    ) then
      raise exception 'Only the Owner can transfer community creator ownership.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_group_creator on public.groups;
create trigger trg_protect_group_creator
  before update on public.groups
  for each row execute function public.protect_community_creator();

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'pending', 'banned')),
  group_avatar_url text,
  is_muted boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists idx_group_members_user on public.group_members (user_id);

create table if not exists public.group_admins (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_primary_manager boolean not null default false,
  can_manage_members boolean not null default true,
  can_manage_messages boolean not null default true,
  can_manage_info boolean not null default false,
  can_manage_links boolean not null default true,
  can_promote_admins boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create or replace function public.protect_group_admins_changes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_role text := case
    when coalesce(current_setting('role', true), '') in ('', 'none') then session_user::text
    else current_setting('role', true)
  end;
  v_is_supreme boolean := false;
begin
  if v_caller_role = 'service_role' then
    return coalesce(new, old);
  end if;

  -- Allow internal FK ON DELETE CASCADE when user's profiles/auth.users row is deleted
  if v_caller_role in ('supabase_auth_admin', 'supabase_admin', 'postgres')
     and tg_op = 'DELETE'
     and not exists (select 1 from public.profiles p where p.id = old.user_id) then
    return old;
  end if;

  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select (
    exists (
      select 1 from public.groups g
      where g.id = coalesce(new.group_id, old.group_id)
        and g.creator_id = v_uid
        and not exists (
          select 1 from public.group_members gm
          where gm.group_id = g.id and gm.user_id = v_uid and gm.status = 'banned'
        )
    ) or exists (
      select 1 from public.group_admins ga
      join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
      where ga.group_id = coalesce(new.group_id, old.group_id)
        and ga.user_id = v_uid
        and ga.is_primary_manager = true
        and gm.status = 'active'
    ) or exists (
      select 1 from public.admin_roles ar where ar.user_id = v_uid and ar.role = 'owner'
    )
  ) into v_is_supreme;

  if tg_op = 'INSERT' and not v_is_supreme and new.user_id = v_uid then
    raise exception 'Admins cannot self-assign group admin privileges.';
  end if;

  if tg_op = 'UPDATE' then
    if new.group_id is distinct from old.group_id
       or new.user_id is distinct from old.user_id then
      raise exception 'Group admin keys cannot be reassigned.';
    end if;
    if not v_is_supreme and new.user_id = v_uid then
      raise exception 'Admins cannot self-modify their own permission flags.';
    end if;
  end if;

  if not v_is_supreme then
    if tg_op in ('INSERT', 'UPDATE') and new.is_primary_manager then
      raise exception 'Only the group creator or primary manager can assign primary manager status.';
    end if;
    if tg_op in ('UPDATE', 'DELETE') and old.is_primary_manager then
      raise exception 'Cannot modify or remove a primary manager.';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_protect_group_admins_changes on public.group_admins;
create trigger trg_protect_group_admins_changes
  before insert or update or delete on public.group_admins
  for each row execute function public.protect_group_admins_changes();

create table if not exists public.group_invitation_links (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  max_uses integer,
  use_count integer not null default 0,
  expires_at timestamptz,
  is_revoked boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  handle text unique check (handle is null or handle ~ '^[a-zA-Z0-9_]{3,25}$'),
  description text not null default '',
  avatar_url text,
  visibility public.community_visibility not null default 'private',
  creator_id uuid references public.profiles(id) on delete set null,
  linked_discussion_group_id uuid references public.groups(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_channels_updated_at on public.channels;
create trigger trg_channels_updated_at
  before update on public.channels
  for each row execute function public.set_updated_at();

drop trigger if exists trg_protect_channel_creator on public.channels;
create trigger trg_protect_channel_creator
  before update on public.channels
  for each row execute function public.protect_community_creator();

create table if not exists public.channel_members (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_admin boolean not null default false,
  permissions jsonb not null default '{"can_post":false,"can_edit":false,"can_delete":false,"can_manage_discussions":false,"can_manage_admins":false}'::jsonb,
  is_muted boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.channel_invitation_links (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  max_uses integer,
  use_count integer not null default 0,
  expires_at timestamptz,
  is_revoked boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.channel_posts (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  post_type public.message_type not null default 'text',
  body text not null default '',
  poll_data jsonb,
  view_count integer not null default 0,
  is_pinned boolean not null default false,
  is_archived boolean not null default false,
  comments_enabled boolean not null default true,
  scheduled_for timestamptz,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.discussion_groups (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null unique references public.channels(id) on delete cascade,
  group_id uuid not null unique references public.groups(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.discussion_threads (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null unique references public.channel_posts(id) on delete cascade,
  discussion_group_id uuid not null references public.discussion_groups(id) on delete cascade,
  is_locked boolean not null default false,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------------------
-- 8. Privilege Escalation Prevention Triggers for Groups & Channels
-- ------------------------------------------------------------------------------
create or replace function public.protect_group_member_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_is_group_mgr boolean := false;
begin
  if coalesce(current_setting('role', true), '') = 'service_role' then
    return new;
  end if;

  if new.group_id is distinct from old.group_id
     or new.user_id is distinct from old.user_id then
    raise exception 'Group membership keys cannot be reassigned.';
  end if;

  if new.status is distinct from old.status then
    if coalesce(current_setting('semen.allow_invite_activation', true), '') = 'on'
       and old.status <> 'banned'
       and new.status = 'active'
       and new.user_id = v_uid then
      return new;
    end if;

    select (
      exists (
        select 1 from public.group_admins ga
        join public.group_members gm on gm.group_id = ga.group_id and gm.user_id = ga.user_id
        where ga.group_id = old.group_id and ga.user_id = v_uid
          and gm.status = 'active'
          and (ga.is_primary_manager or ga.can_manage_members)
      ) or exists (
        select 1 from public.groups g
        where g.id = old.group_id and g.creator_id = v_uid
          and not exists (
            select 1 from public.group_members gm
            where gm.group_id = g.id and gm.user_id = v_uid and gm.status = 'banned'
          )
      ) or exists (
        select 1 from public.admin_roles ar
        where ar.user_id = v_uid and ar.role in ('owner', 'admin')
      )
    ) into v_is_group_mgr;

    if not v_is_group_mgr then
      raise exception 'Only group managers can alter membership status.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_group_member_status on public.group_members;
create trigger trg_protect_group_member_status
  before update on public.group_members
  for each row execute function public.protect_group_member_status();

create or replace function public.protect_channel_member_privileges()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_role text := case
    when coalesce(current_setting('role', true), '') in ('', 'none') then session_user::text
    else current_setting('role', true)
  end;
  v_channel_id uuid := coalesce(new.channel_id, old.channel_id);
  v_is_creator_or_owner boolean := false;
  v_is_site_staff boolean := false;
  v_can_manage_admins boolean := false;
  v_perm_key text;
  v_perm_val jsonb;
  v_has_any_perm boolean := false;
  v_old_can_manage_admins boolean := false;
  v_new_can_manage_admins boolean := false;
  v_target_is_creator boolean := false;
begin
  if v_caller_role = 'service_role' then
    return coalesce(new, old);
  end if;

  -- Allow internal FK ON DELETE CASCADE when user's profiles/auth.users row is deleted
  if v_caller_role in ('supabase_auth_admin', 'supabase_admin', 'postgres')
     and tg_op = 'DELETE'
     and not exists (select 1 from public.profiles p where p.id = old.user_id) then
    return old;
  end if;

  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    if new.permissions is null or jsonb_typeof(new.permissions) <> 'object' then
      raise exception 'Channel member permissions must be a JSON object.';
    end if;

    for v_perm_key, v_perm_val in select key, value from jsonb_each(new.permissions) loop
      if v_perm_key not in ('can_post', 'can_edit', 'can_delete', 'can_manage_discussions', 'can_manage_admins') then
        raise exception 'Unsupported channel permission key: %', v_perm_key;
      end if;
      if jsonb_typeof(v_perm_val) <> 'boolean' then
        raise exception 'Channel permission value for % must be boolean.', v_perm_key;
      end if;
    end loop;

    v_has_any_perm :=
      coalesce((new.permissions ->> 'can_post')::boolean, false)
      or coalesce((new.permissions ->> 'can_edit')::boolean, false)
      or coalesce((new.permissions ->> 'can_delete')::boolean, false)
      or coalesce((new.permissions ->> 'can_manage_discussions')::boolean, false)
      or coalesce((new.permissions ->> 'can_manage_admins')::boolean, false);

    if not new.is_admin and v_has_any_perm then
      raise exception 'Non-admin channel members cannot hold admin permissions.';
    end if;

    v_new_can_manage_admins := coalesce((new.permissions ->> 'can_manage_admins')::boolean, false);
  end if;

  select (
    exists (
      select 1 from public.channels c where c.id = v_channel_id and c.creator_id = v_uid
    ) or exists (
      select 1 from public.admin_roles ar where ar.user_id = v_uid and ar.role = 'owner'
    )
  ) into v_is_creator_or_owner;

  select exists (
    select 1 from public.admin_roles ar where ar.user_id = v_uid and ar.role in ('owner', 'admin')
  ) into v_is_site_staff;

  select (
    v_is_creator_or_owner
    or exists (
      select 1 from public.channel_members cm
      where cm.channel_id = v_channel_id
        and cm.user_id = v_uid
        and cm.is_admin = true
        and coalesce((cm.permissions ->> 'can_manage_admins')::boolean, false) = true
    )
  ) into v_can_manage_admins;

  if tg_op = 'INSERT' then
    if new.is_admin or v_has_any_perm then
      if not v_can_manage_admins then
        raise exception 'Only the channel creator or an authorized admin manager can add channel admins.';
      end if;
      if not v_is_creator_or_owner then
        if new.user_id = v_uid then
          raise exception 'Channel members cannot self-assign admin status.';
        end if;
        if v_new_can_manage_admins then
          raise exception 'Only the channel creator can grant admin management permission.';
        end if;
      end if;
    end if;
    return new;
  end if;

  select exists (
    select 1 from public.channels c where c.id = old.channel_id and c.creator_id = old.user_id
  ) into v_target_is_creator;
  v_old_can_manage_admins := coalesce((old.permissions ->> 'can_manage_admins')::boolean, false);

  if tg_op = 'DELETE' then
    if old.user_id = v_uid then
      return old;
    end if;
    if not (v_can_manage_admins or v_is_site_staff) then
      raise exception 'Only authorized channel admin managers can remove other members.';
    end if;
    if not v_is_creator_or_owner then
      if v_target_is_creator then
        raise exception 'Cannot remove the channel creator.';
      end if;
      if not v_is_site_staff and old.is_admin and v_old_can_manage_admins then
        raise exception 'Only the channel creator can remove another admin manager.';
      end if;
    end if;
    return old;
  end if;

  if new.channel_id is distinct from old.channel_id
     or new.user_id is distinct from old.user_id then
    raise exception 'Channel membership keys cannot be reassigned.';
  end if;

  if new.is_admin is distinct from old.is_admin
     or new.permissions is distinct from old.permissions then
    if not v_can_manage_admins then
      raise exception 'Only the channel creator or an authorized admin manager can modify admin status or permissions.';
    end if;
    if not v_is_creator_or_owner then
      if new.user_id = v_uid then
        raise exception 'Channel admins cannot modify their own admin status or permissions.';
      end if;
      if v_target_is_creator then
        raise exception 'Cannot modify the channel creator privileges.';
      end if;
      if v_old_can_manage_admins or v_new_can_manage_admins then
        raise exception 'Only the channel creator can assign or revoke admin management permission.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_channel_member_privileges on public.channel_members;
create trigger trg_protect_channel_member_privileges
  before insert or update or delete on public.channel_members
  for each row execute function public.protect_channel_member_privileges();

-- Secure invitation-link redemption RPCs (prevents direct private membership inserts)
create or replace function public.join_group_with_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_link record;
  v_existing_status text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not exists (select 1 from public.username_mappings where user_id = v_uid) then
    raise exception 'Valid SEMEN username registration required.';
  end if;

  select * into v_link
  from public.group_invitation_links
  where token = trim(coalesce(p_token, ''))
  for update;

  if not found or v_link.is_revoked then
    raise exception 'Invitation link is invalid or revoked.';
  end if;

  if v_link.expires_at is not null and v_link.expires_at <= now() then
    raise exception 'Invitation link has expired.';
  end if;

  select status into v_existing_status
  from public.group_members
  where group_id = v_link.group_id and user_id = v_uid
  for update;

  if v_existing_status = 'banned' then
    raise exception 'You are banned from this group.';
  end if;

  if v_existing_status = 'active' then
    return v_link.group_id;
  end if;

  if v_link.max_uses is not null and v_link.use_count >= v_link.max_uses then
    raise exception 'Invitation link usage limit reached.';
  end if;

  perform set_config('semen.allow_invite_activation', 'on', true);

  insert into public.group_members (group_id, user_id, status)
  values (v_link.group_id, v_uid, 'active')
  on conflict (group_id, user_id) do update
    set status = 'active'
    where public.group_members.status <> 'banned';

  perform set_config('semen.allow_invite_activation', 'off', true);

  update public.group_invitation_links
    set use_count = use_count + 1
    where id = v_link.id;

  return v_link.group_id;
end;
$$;

revoke all on function public.join_group_with_invite(text) from public, anon;
grant execute on function public.join_group_with_invite(text) to authenticated;

create or replace function public.join_channel_with_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_link record;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not exists (select 1 from public.username_mappings where user_id = v_uid) then
    raise exception 'Valid SEMEN username registration required.';
  end if;

  select * into v_link
  from public.channel_invitation_links
  where token = trim(coalesce(p_token, ''))
  for update;

  if not found or v_link.is_revoked then
    raise exception 'Channel invitation link is invalid or revoked.';
  end if;

  if v_link.expires_at is not null and v_link.expires_at <= now() then
    raise exception 'Channel invitation link has expired.';
  end if;

  if exists (
    select 1 from public.channel_members
    where channel_id = v_link.channel_id and user_id = v_uid
  ) then
    return v_link.channel_id;
  end if;

  if v_link.max_uses is not null and v_link.use_count >= v_link.max_uses then
    raise exception 'Channel invitation link usage limit reached.';
  end if;

  insert into public.channel_members (channel_id, user_id, is_admin)
  values (v_link.channel_id, v_uid, false)
  on conflict (channel_id, user_id) do nothing;

  update public.channel_invitation_links
    set use_count = use_count + 1
    where id = v_link.id;

  return v_link.channel_id;
end;
$$;

revoke all on function public.join_channel_with_invite(text) from public, anon;
grant execute on function public.join_channel_with_invite(text) to authenticated;

-- ------------------------------------------------------------------------------
-- 9. Messages, Reactions, Attachments, Stars & Reminders
-- ------------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete cascade,
  group_id uuid references public.groups(id) on delete cascade,
  discussion_thread_id uuid references public.discussion_threads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  type public.message_type not null default 'text',
  body text not null default '',
  reply_to_id uuid references public.messages(id) on delete set null,
  forwarded_from_id uuid references public.messages(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  is_silent boolean not null default false,
  is_pinned boolean not null default false,
  is_edited boolean not null default false,
  edited_at timestamptz,
  scheduled_for timestamptz,
  delivered_at timestamptz,
  deleted_for_all boolean not null default false,
  deleted_by_users uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  check (
    (conversation_id is not null)::integer +
    (group_id is not null)::integer +
    (discussion_thread_id is not null)::integer = 1
  )
);

create index if not exists idx_messages_conversation on public.messages (conversation_id, created_at desc);
create index if not exists idx_messages_group on public.messages (group_id, created_at desc);
create index if not exists idx_messages_body_trgm on public.messages using gin (body gin_trgm_ops);

create or replace function public.protect_message_immutable_fields()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  if coalesce(current_setting('role', true), '') = 'service_role' then
    return new;
  end if;
  if new.sender_id is distinct from old.sender_id
     or new.conversation_id is distinct from old.conversation_id
     or new.group_id is distinct from old.group_id
     or new.discussion_thread_id is distinct from old.discussion_thread_id then
    raise exception 'Message sender and parent chat cannot be reassigned.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_message_immutable_fields on public.messages;
create trigger trg_protect_message_immutable_fields
  before update on public.messages
  for each row execute function public.protect_message_immutable_fields();

create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade,
  channel_post_id uuid references public.channel_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  check ((message_id is not null)::integer + (channel_post_id is not null)::integer = 1),
  unique (message_id, user_id, emoji),
  unique (channel_post_id, user_id, emoji)
);

create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade,
  channel_post_id uuid references public.channel_posts(id) on delete cascade,
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  storage_bucket text not null,
  storage_path text not null,
  media_category text not null check (media_category in ('photo', 'video', 'voice', 'circular_video', 'file', 'document')),
  mime_type text not null,
  file_name text not null,
  file_size_bytes bigint not null default 0,
  duration_seconds integer,
  quality_label text,
  created_at timestamptz not null default now(),
  check ((message_id is not null)::integer + (channel_post_id is not null)::integer = 1)
);

create index if not exists idx_attachments_uploader on public.message_attachments (uploader_id, created_at desc);
create index if not exists idx_attachments_storage on public.message_attachments (storage_bucket, storage_path);

create table if not exists public.starred_messages (
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create table if not exists public.reply_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  remind_at timestamptz not null,
  is_completed boolean not null default false,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------------------
-- 10. Semen Party: Proposals, Voting, RSVPs, Hybrid Expenses & Memories
-- ------------------------------------------------------------------------------
create table if not exists public.party_proposals (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid references public.profiles(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 120),
  party_date date not null,
  start_time time not null,
  location text not null,
  map_link text,
  estimated_cost_per_person numeric(12,2) not null default 0,
  currency text not null default 'USD',
  party_type text not null default 'Gathering',
  program text not null default '',
  description text not null default '',
  poster_url text,
  status public.party_status not null default 'proposed',
  voting_deadline timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_party_proposals_updated_at on public.party_proposals;
create trigger trg_party_proposals_updated_at
  before update on public.party_proposals
  for each row execute function public.set_updated_at();

create table if not exists public.party_votes (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.party_proposals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  vote_scope text not null default 'approval' check (vote_scope in ('approval', 'time_location', 'best_party')),
  approve boolean not null default true,
  preferred_option text,
  created_at timestamptz not null default now(),
  unique (party_id, user_id, vote_scope)
);

create table if not exists public.party_rsvps (
  party_id uuid not null references public.party_proposals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status public.party_rsvp_status not null,
  reason text,
  estimated_arrival_time time,
  attended boolean,
  updated_at timestamptz not null default now(),
  primary key (party_id, user_id),
  check (
    (status = 'coming') or
    (status = 'late' and reason is not null and char_length(trim(reason)) > 0 and estimated_arrival_time is not null) or
    (status = 'not_coming' and reason is not null and char_length(trim(reason)) > 0)
  )
);

create table if not exists public.party_expenses (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.party_proposals(id) on delete cascade,
  creator_id uuid references public.profiles(id) on delete set null,
  payer_id uuid references public.profiles(id) on delete set null,
  name text not null,
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null default 'USD',
  category text not null default 'General',
  split_mode public.expense_split_mode not null default 'shared',
  is_confirmed boolean not null default false,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_party_expenses_updated_at on public.party_expenses;
create trigger trg_party_expenses_updated_at
  before update on public.party_expenses
  for each row execute function public.set_updated_at();

create or replace function public.protect_party_expense_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_role text := case
    when coalesce(current_setting('role', true), '') in ('', 'none') then session_user::text
    else current_setting('role', true)
  end;
  v_is_staff boolean := false;
begin
  if v_caller_role = 'service_role' then
    return new;
  end if;

  -- Allow internal FK ON DELETE SET NULL when creator's or payer's profile is deleted
  if tg_op = 'UPDATE'
     and v_caller_role in ('supabase_auth_admin', 'supabase_admin', 'postgres')
     and new.party_id is not distinct from old.party_id
     and new.name is not distinct from old.name
     and new.amount is not distinct from old.amount
     and new.currency is not distinct from old.currency
     and new.category is not distinct from old.category
     and new.split_mode is not distinct from old.split_mode
     and new.is_confirmed is not distinct from old.is_confirmed
     and (
       (
         old.creator_id is not null
         and new.creator_id is null
         and new.payer_id is not distinct from old.payer_id
         and not exists (select 1 from public.profiles p where p.id = old.creator_id)
       ) or (
         old.payer_id is not null
         and new.payer_id is null
         and new.creator_id is not distinct from old.creator_id
         and not exists (select 1 from public.profiles p where p.id = old.payer_id)
       )
     ) then
    return new;
  end if;

  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select exists (
    select 1 from public.admin_roles where user_id = v_uid and role in ('owner', 'admin')
  ) into v_is_staff;

  if tg_op = 'INSERT' then
    if not v_is_staff and new.payer_id is distinct from v_uid then
      new.is_confirmed := false;
      new.confirmed_at := null;
    elsif new.is_confirmed then
      new.confirmed_at := coalesce(new.confirmed_at, now());
    end if;
    return new;
  end if;

  if new.party_id is distinct from old.party_id
     or new.creator_id is distinct from old.creator_id then
    raise exception 'Expense party and creator cannot be reassigned.';
  end if;

  if not v_is_staff and old.creator_id is distinct from v_uid then
    -- Non-creator payer can only toggle confirmation, not alter expense amount/details
    if new.payer_id is distinct from old.payer_id
       or new.name is distinct from old.name
       or new.amount is distinct from old.amount
       or new.currency is distinct from old.currency
       or new.category is distinct from old.category
       or new.split_mode is distinct from old.split_mode then
      raise exception 'Only the expense creator or staff can edit expense amounts.';
    end if;
  end if;

  if new.is_confirmed is distinct from old.is_confirmed then
    if not v_is_staff and old.payer_id is distinct from v_uid then
      raise exception 'Only the designated payer or staff can confirm an expense.';
    end if;
    new.confirmed_at := case when new.is_confirmed then now() else null end;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_party_expense_confirmation on public.party_expenses;
create trigger trg_protect_party_expense_confirmation
  before insert or update on public.party_expenses
  for each row execute function public.protect_party_expense_confirmation();

create table if not exists public.party_expense_shares (
  expense_id uuid not null references public.party_expenses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_owed numeric(14,2) not null check (amount_owed >= 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  is_settled boolean not null default false,
  primary key (expense_id, user_id)
);

create table if not exists public.party_memories (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.party_proposals(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  activities text not null default '',
  description text not null default '',
  notes text not null default '',
  best_memory text not null default '',
  event_review text not null default '',
  rating integer check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.party_media (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.party_proposals(id) on delete cascade,
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  media_type text not null check (media_type in ('photo', 'video')),
  caption text,
  file_size_bytes bigint not null default 0,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------------------
-- 11. Notifications & Reports
-- ------------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in (
    'private_message', 'group_message', 'channel_post', 'mention', 'reply',
    'message_request', 'party_invitation', 'party_change', 'birthday', 'announcement'
  )),
  title text not null,
  body text not null default '',
  link_path text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications (user_id, is_read, created_at desc);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('user', 'message', 'group', 'channel', 'party', 'bug', 'suggestion')),
  target_id text,
  reason text not null,
  details text not null default '',
  status public.report_status not null default 'open',
  reviewed_by uuid references public.profiles(id) on delete set null,
  resolution_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
