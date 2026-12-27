-- ==============================================================================
-- SEMEN — Migration 0007: Completeness, Suspension Hardening, Notification
--         Triggers, Server-Side Channel Discussions & Extended Realtime
-- ==============================================================================
-- Sequential additive migration after:
--   - 0001_initial_schema.sql
--   - 0002_initial_schema_without_storage_policies.sql (or 0002_rls_and_storage.sql)
--   - 0003_party_media_access_hardening.sql
--   - 0005_private_chat_realtime.sql
--   - 0006_full_platform_completion.sql
-- Contains NO storage.objects DDL and NO 0004 device-session revocation changes.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Do-Not-Disturb Time Window Evaluation Helper
-- ------------------------------------------------------------------------------
create or replace function private.is_user_in_dnd(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_dnd_enabled boolean;
  v_start time;
  v_end time;
  v_now time := (now() at time zone 'UTC')::time;
begin
  if p_user_id is null then
    return false;
  end if;

  select us.dnd_enabled, us.dnd_start, us.dnd_end
  into v_dnd_enabled, v_start, v_end
  from public.user_settings us
  where us.user_id = p_user_id;

  if not found or not coalesce(v_dnd_enabled, false) then
    return false;
  end if;

  -- If DND is enabled with no specific start/end schedule, suppress alerts continuously
  if v_start is null or v_end is null or v_start = v_end then
    return true;
  end if;

  if v_start < v_end then
    return v_now >= v_start and v_now <= v_end;
  end if;

  -- Overnight DND window (e.g. 22:00 -> 07:00)
  return v_now >= v_start or v_now <= v_end;
end;
$$;

revoke all on function private.is_user_in_dnd(uuid) from public, anon;
grant execute on function private.is_user_in_dnd(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 2. Server-Side Channel Discussion Group & Thread RPCs
-- ------------------------------------------------------------------------------
create or replace function public.enable_channel_discussions(p_channel_id uuid)
returns public.discussion_groups
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_channel public.channels%rowtype;
  v_dg public.discussion_groups%rowtype;
  v_group_id uuid;
  v_owner_id uuid;
begin
  if v_uid is null or not private.is_user_active_not_suspended() then
    raise exception 'Active non-suspended SEMEN account required.';
  end if;

  if p_channel_id is null then
    raise exception 'Channel ID is required.';
  end if;

  if not (private.can_manage_channel_discussions(p_channel_id) or private.is_admin_or_owner()) then
    raise exception 'Not authorized to manage discussions for this channel.';
  end if;

  select * into v_channel
  from public.channels
  where id = p_channel_id
  for update;

  if not found then
    raise exception 'Channel not found.';
  end if;

  select * into v_dg
  from public.discussion_groups
  where channel_id = p_channel_id;

  if found then
    if v_channel.linked_discussion_group_id is distinct from v_dg.group_id then
      update public.channels
      set linked_discussion_group_id = v_dg.group_id
      where id = p_channel_id;
    end if;
    return v_dg;
  end if;

  v_owner_id := coalesce(v_channel.creator_id, v_uid);

  insert into public.groups (
    name,
    description,
    visibility,
    creator_id,
    allow_member_messages,
    allow_media_sharing,
    allow_file_sharing,
    is_discussion_group
  )
  values (
    left(v_channel.name || ' Discussion', 80),
    'Linked discussion group for ' || left(v_channel.name, 200),
    v_channel.visibility,
    v_owner_id,
    true,
    true,
    true,
    true
  )
  returning id into v_group_id;

  update public.channels
  set linked_discussion_group_id = v_group_id
  where id = p_channel_id;

  insert into public.discussion_groups (channel_id, group_id)
  values (p_channel_id, v_group_id)
  on conflict (channel_id) do update
    set group_id = public.discussion_groups.group_id
  returning * into v_dg;

  -- Enroll active channel members into the linked discussion group
  insert into public.group_members (group_id, user_id, status)
  select v_group_id, cm.user_id, 'active'
  from public.channel_members cm
  where cm.channel_id = p_channel_id
  on conflict (group_id, user_id) do nothing;

  insert into public.group_members (group_id, user_id, status)
  values (v_group_id, v_owner_id, 'active')
  on conflict (group_id, user_id) do nothing;

  insert into public.group_members (group_id, user_id, status)
  values (v_group_id, v_uid, 'active')
  on conflict (group_id, user_id) do nothing;

  -- Sync discussion group admin managers from channel creator / discussion admins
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
  values (
    v_group_id,
    v_owner_id,
    (v_owner_id = v_uid or private.is_owner()),
    true,
    true,
    true,
    true,
    true
  )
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
  select
    v_group_id,
    cm.user_id,
    false,
    true,
    true,
    false,
    false,
    false
  from public.channel_members cm
  where cm.channel_id = p_channel_id
    and cm.is_admin = true
    and (
      cm.user_id <> v_uid
      or v_owner_id = v_uid
      or private.is_owner()
    )
    and (
      coalesce((cm.permissions ->> 'can_manage_discussions')::boolean, false) = true
      or coalesce((cm.permissions ->> 'can_manage_admins')::boolean, false) = true
    )
  on conflict (group_id, user_id) do nothing;

  return v_dg;
end;
$$;

revoke all on function public.enable_channel_discussions(uuid) from public, anon;
grant execute on function public.enable_channel_discussions(uuid) to authenticated;

create or replace function public.open_channel_discussion_thread(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.channel_posts%rowtype;
  v_dg public.discussion_groups%rowtype;
  v_thread public.discussion_threads%rowtype;
  v_member_status text;
begin
  if v_uid is null or not private.is_registered_semen_user() then
    raise exception 'Authentication with a registered SEMEN account required.';
  end if;

  if p_post_id is null or not private.can_access_channel_post(p_post_id) then
    raise exception 'Not authorized to access this channel post.';
  end if;

  select * into v_post
  from public.channel_posts
  where id = p_post_id;

  if not found or not v_post.comments_enabled then
    return null;
  end if;

  select * into v_dg
  from public.discussion_groups
  where channel_id = v_post.channel_id;

  if not found then
    if (private.can_manage_channel_discussions(v_post.channel_id) or private.is_admin_or_owner())
       and private.is_user_active_not_suspended() then
      v_dg := public.enable_channel_discussions(v_post.channel_id);
    else
      return null;
    end if;
  end if;

  -- Ensure authorized channel viewer/subscriber is enrolled in linked discussion group
  select gm.status into v_member_status
  from public.group_members gm
  where gm.group_id = v_dg.group_id
    and gm.user_id = v_uid
  for update;

  if v_member_status = 'banned' then
    raise exception 'You are banned from this discussion group.';
  end if;

  if v_member_status is null or v_member_status <> 'active' then
    if not private.is_user_active_not_suspended() then
      raise exception 'Active non-suspended account required to join discussions.';
    end if;

    perform set_config('semen.allow_invite_activation', 'on', true);

    insert into public.group_members (group_id, user_id, status)
    values (v_dg.group_id, v_uid, 'active')
    on conflict (group_id, user_id) do update
      set status = 'active'
      where public.group_members.status <> 'banned';

    perform set_config('semen.allow_invite_activation', 'off', true);
  end if;

  select * into v_thread
  from public.discussion_threads
  where post_id = p_post_id;

  if not found then
    insert into public.discussion_threads (post_id, discussion_group_id)
    values (p_post_id, v_dg.id)
    on conflict (post_id) do nothing;

    select * into v_thread
    from public.discussion_threads
    where post_id = p_post_id;
  end if;

  return to_jsonb(v_thread);
end;
$$;

revoke all on function public.open_channel_discussion_thread(uuid) from public, anon;
grant execute on function public.open_channel_discussion_thread(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Harden Invite & Direct Conversation RPCs Against Suspended Accounts
-- ------------------------------------------------------------------------------
create or replace function public.join_group_with_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_link record;
  v_existing_status text;
begin
  if v_uid is null or not private.is_user_active_not_suspended() then
    raise exception 'Active non-suspended SEMEN account required.';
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
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_link record;
begin
  if v_uid is null or not private.is_user_active_not_suspended() then
    raise exception 'Active non-suspended SEMEN account required.';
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
    if not private.is_user_active_not_suspended() then
      raise exception 'Active non-suspended SEMEN account required to start new chats.';
    end if;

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
-- 4. Suspended User Write Enforcement Across All Protected Resources
-- ------------------------------------------------------------------------------
-- Contacts (reads allowed, writes require active non-suspended user)
drop policy if exists "contacts_own" on public.contacts;
drop policy if exists "contacts_select_own" on public.contacts;
drop policy if exists "contacts_insert_own" on public.contacts;
drop policy if exists "contacts_update_own" on public.contacts;
drop policy if exists "contacts_delete_own" on public.contacts;

create policy "contacts_select_own"
  on public.contacts for select
  to authenticated
  using (owner_id = auth.uid() and private.is_registered_semen_user());

create policy "contacts_insert_own"
  on public.contacts for insert
  to authenticated
  with check (owner_id = auth.uid() and private.is_user_active_not_suspended());

create policy "contacts_update_own"
  on public.contacts for update
  to authenticated
  using (owner_id = auth.uid() and private.is_user_active_not_suspended())
  with check (owner_id = auth.uid() and private.is_user_active_not_suspended());

create policy "contacts_delete_own"
  on public.contacts for delete
  to authenticated
  using (owner_id = auth.uid() and private.is_user_active_not_suspended());

-- Message Requests
drop policy if exists "message_requests_insert_sender" on public.message_requests;
create policy "message_requests_insert_sender"
  on public.message_requests for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and private.is_user_active_not_suspended()
    and not private.is_blocked_between(sender_id, recipient_id)
  );

drop policy if exists "message_requests_update_recipient" on public.message_requests;
create policy "message_requests_update_recipient"
  on public.message_requests for update
  to authenticated
  using (recipient_id = auth.uid() and private.is_user_active_not_suspended())
  with check (recipient_id = auth.uid() and private.is_user_active_not_suspended());

-- Conversations & Participants
drop policy if exists "conversations_create" on public.conversations;
create policy "conversations_create"
  on public.conversations for insert
  to authenticated
  with check (created_by = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "conv_participants_insert_creator_only" on public.conversation_participants;
create policy "conv_participants_insert_creator_only"
  on public.conversation_participants for insert
  to authenticated
  with check (
    private.is_user_active_not_suspended()
    and exists (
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

-- Messages Update (block edits by suspended users while preserving staff moderation)
drop policy if exists "messages_update_sender_or_admin" on public.messages;
create policy "messages_update_sender_or_admin"
  on public.messages for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
        sender_id = auth.uid()
        or (group_id is not null and private.can_manage_group_messages(group_id))
      )
    )
  )
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
        sender_id = auth.uid()
        or (group_id is not null and private.can_manage_group_messages(group_id))
      )
    )
  );

-- Message Reactions
drop policy if exists "message_reactions_insert_authorized" on public.message_reactions;
create policy "message_reactions_insert_authorized"
  on public.message_reactions for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and private.is_user_active_not_suspended()
    and (
      (message_id is not null and private.can_access_message(message_id))
      or (channel_post_id is not null and private.can_access_channel_post(channel_post_id))
    )
  );

drop policy if exists "message_reactions_delete_own" on public.message_reactions;
create policy "message_reactions_delete_own"
  on public.message_reactions for delete
  to authenticated
  using (user_id = auth.uid() and private.is_user_active_not_suspended());

-- Message Attachments
drop policy if exists "message_attachments_insert_own" on public.message_attachments;
create policy "message_attachments_insert_own"
  on public.message_attachments for insert
  to authenticated
  with check (
    uploader_id = auth.uid()
    and private.is_user_active_not_suspended()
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
  using (
    private.is_admin_or_owner()
    or (uploader_id = auth.uid() and private.is_user_active_not_suspended())
  );

-- Starred Messages & Reply Reminders
drop policy if exists "starred_messages_own" on public.starred_messages;
drop policy if exists "starred_messages_select_own" on public.starred_messages;
drop policy if exists "starred_messages_write_own" on public.starred_messages;
drop policy if exists "starred_messages_delete_own" on public.starred_messages;

create policy "starred_messages_select_own"
  on public.starred_messages for select
  to authenticated
  using (user_id = auth.uid());

create policy "starred_messages_write_own"
  on public.starred_messages for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and private.is_user_active_not_suspended()
    and private.can_access_message(message_id)
  );

create policy "starred_messages_delete_own"
  on public.starred_messages for delete
  to authenticated
  using (user_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "reply_reminders_own" on public.reply_reminders;
drop policy if exists "reply_reminders_select_own" on public.reply_reminders;
drop policy if exists "reply_reminders_insert_own" on public.reply_reminders;
drop policy if exists "reply_reminders_update_own" on public.reply_reminders;
drop policy if exists "reply_reminders_delete_own" on public.reply_reminders;

create policy "reply_reminders_select_own"
  on public.reply_reminders for select
  to authenticated
  using (user_id = auth.uid());

create policy "reply_reminders_insert_own"
  on public.reply_reminders for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and private.is_user_active_not_suspended()
    and private.can_access_message(message_id)
  );

create policy "reply_reminders_update_own"
  on public.reply_reminders for update
  to authenticated
  using (user_id = auth.uid() and private.is_user_active_not_suspended())
  with check (user_id = auth.uid() and private.is_user_active_not_suspended());

create policy "reply_reminders_delete_own"
  on public.reply_reminders for delete
  to authenticated
  using (user_id = auth.uid() and private.is_user_active_not_suspended());

-- Groups & Members & Admins & Links
drop policy if exists "groups_insert" on public.groups;
create policy "groups_insert"
  on public.groups for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "groups_update" on public.groups;
create policy "groups_update"
  on public.groups for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (private.can_manage_group_info(id) and private.is_user_active_not_suspended())
  )
  with check (
    private.is_admin_or_owner()
    or (private.can_manage_group_info(id) and private.is_user_active_not_suspended())
  );

drop policy if exists "group_members_insert_authorized" on public.group_members;
create policy "group_members_insert_authorized"
  on public.group_members for insert
  to authenticated
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
        private.can_manage_group_members(group_id)
        or (
          user_id = auth.uid()
          and status = 'active'
          and exists (
            select 1 from public.groups g
            where g.id = group_id
              and (g.visibility = 'public' or g.creator_id = auth.uid())
          )
        )
      )
    )
  );

drop policy if exists "group_members_update_authorized" on public.group_members;
create policy "group_members_update_authorized"
  on public.group_members for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
        private.can_manage_group_members(group_id)
        or (user_id = auth.uid() and status <> 'banned')
      )
    )
  )
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
        private.can_manage_group_members(group_id)
        or (user_id = auth.uid() and status <> 'banned')
      )
    )
  );

drop policy if exists "group_members_delete" on public.group_members;
create policy "group_members_delete"
  on public.group_members for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
        private.can_manage_group_members(group_id)
        or (user_id = auth.uid() and status <> 'banned')
      )
    )
  );

drop policy if exists "group_admins_manage" on public.group_admins;
create policy "group_admins_manage"
  on public.group_admins for all
  to authenticated
  using (
    private.is_owner()
    or (
      private.is_user_active_not_suspended()
      and private.can_promote_group_admins(group_id)
      and (
        not is_primary_manager
        or exists (select 1 from public.groups g where g.id = group_id and g.creator_id = auth.uid())
      )
    )
  )
  with check (
    private.is_owner()
    or (
      private.is_user_active_not_suspended()
      and private.can_promote_group_admins(group_id)
      and (
        not is_primary_manager
        or exists (select 1 from public.groups g where g.id = group_id and g.creator_id = auth.uid())
      )
    )
  );

drop policy if exists "group_links_manage" on public.group_invitation_links;
drop policy if exists "group_links_select" on public.group_invitation_links;
drop policy if exists "group_links_write" on public.group_invitation_links;

create policy "group_links_select"
  on public.group_invitation_links for select
  to authenticated
  using (private.can_manage_group_links(group_id) or private.is_admin_or_owner());

create policy "group_links_write"
  on public.group_invitation_links for all
  to authenticated
  using (
    private.is_admin_or_owner()
    or (private.can_manage_group_links(group_id) and private.is_user_active_not_suspended())
  )
  with check (
    private.is_admin_or_owner()
    or (private.can_manage_group_links(group_id) and private.is_user_active_not_suspended())
  );

-- Channels & Members & Posts & Discussions
drop policy if exists "channels_insert" on public.channels;
create policy "channels_insert"
  on public.channels for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "channels_update" on public.channels;
create policy "channels_update"
  on public.channels for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (creator_id = auth.uid() or private.can_manage_channel_admins(id))
    )
  )
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (creator_id = auth.uid() or private.can_manage_channel_admins(id))
    )
  );

drop policy if exists "channel_members_insert_authorized" on public.channel_members;
create policy "channel_members_insert_authorized"
  on public.channel_members for insert
  to authenticated
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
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
      )
    )
  );

drop policy if exists "channel_members_update_authorized" on public.channel_members;
create policy "channel_members_update_authorized"
  on public.channel_members for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (private.can_manage_channel_admins(channel_id) or user_id = auth.uid())
    )
  )
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (
        (
          private.can_manage_channel_admins(channel_id)
          and (
            not coalesce((permissions ->> 'can_manage_admins')::boolean, false)
            or exists (select 1 from public.channels c where c.id = channel_id and c.creator_id = auth.uid())
            or private.is_owner()
          )
        )
        or user_id = auth.uid()
      )
    )
  );

drop policy if exists "channel_members_delete_authorized" on public.channel_members;
create policy "channel_members_delete_authorized"
  on public.channel_members for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (private.can_manage_channel_admins(channel_id) or user_id = auth.uid())
    )
  );

drop policy if exists "channel_links_manage" on public.channel_invitation_links;
drop policy if exists "channel_links_select" on public.channel_invitation_links;
drop policy if exists "channel_links_write" on public.channel_invitation_links;

create policy "channel_links_select"
  on public.channel_invitation_links for select
  to authenticated
  using (private.can_manage_channel_admins(channel_id) or private.is_admin_or_owner());

create policy "channel_links_write"
  on public.channel_invitation_links for all
  to authenticated
  using (
    private.is_admin_or_owner()
    or (private.can_manage_channel_admins(channel_id) and private.is_user_active_not_suspended())
  )
  with check (
    private.is_admin_or_owner()
    or (private.can_manage_channel_admins(channel_id) and private.is_user_active_not_suspended())
  );

drop policy if exists "channel_posts_insert_authorized" on public.channel_posts;
create policy "channel_posts_insert_authorized"
  on public.channel_posts for insert
  to authenticated
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (author_id is null or author_id = auth.uid())
      and private.can_post_channel(channel_id)
    )
  );

drop policy if exists "channel_posts_update_authorized" on public.channel_posts;
create policy "channel_posts_update_authorized"
  on public.channel_posts for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (private.can_edit_channel_posts(channel_id) and private.is_user_active_not_suspended())
  )
  with check (
    private.is_admin_or_owner()
    or (private.can_edit_channel_posts(channel_id) and private.is_user_active_not_suspended())
  );

drop policy if exists "channel_posts_delete_authorized" on public.channel_posts;
create policy "channel_posts_delete_authorized"
  on public.channel_posts for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (private.can_delete_channel_posts(channel_id) and private.is_user_active_not_suspended())
  );

drop policy if exists "discussion_groups_insert_authorized" on public.discussion_groups;
create policy "discussion_groups_insert_authorized"
  on public.discussion_groups for insert
  to authenticated
  with check (
    private.is_admin_or_owner()
    or (private.can_manage_channel_discussions(channel_id) and private.is_user_active_not_suspended())
  );

drop policy if exists "discussion_groups_update_authorized" on public.discussion_groups;
create policy "discussion_groups_update_authorized"
  on public.discussion_groups for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (private.can_manage_channel_discussions(channel_id) and private.is_user_active_not_suspended())
  )
  with check (
    private.is_admin_or_owner()
    or (private.can_manage_channel_discussions(channel_id) and private.is_user_active_not_suspended())
  );

drop policy if exists "discussion_groups_delete_authorized" on public.discussion_groups;
create policy "discussion_groups_delete_authorized"
  on public.discussion_groups for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (private.can_manage_channel_discussions(channel_id) and private.is_user_active_not_suspended())
  );

drop policy if exists "discussion_threads_insert_authorized" on public.discussion_threads;
create policy "discussion_threads_insert_authorized"
  on public.discussion_threads for insert
  to authenticated
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.discussion_groups dg
        where dg.id = discussion_group_id
          and private.can_manage_channel_discussions(dg.channel_id)
      )
    )
  );

drop policy if exists "discussion_threads_update_authorized" on public.discussion_threads;
create policy "discussion_threads_update_authorized"
  on public.discussion_threads for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.discussion_groups dg
        where dg.id = discussion_group_id
          and private.can_manage_channel_discussions(dg.channel_id)
      )
    )
  )
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.discussion_groups dg
        where dg.id = discussion_group_id
          and private.can_manage_channel_discussions(dg.channel_id)
      )
    )
  );

drop policy if exists "discussion_threads_delete_authorized" on public.discussion_threads;
create policy "discussion_threads_delete_authorized"
  on public.discussion_threads for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.discussion_groups dg
        where dg.id = discussion_group_id
          and private.can_manage_channel_discussions(dg.channel_id)
      )
    )
  );

-- Semen Party Proposals, Votes, RSVPs, Expenses, Shares, Memories, Media
drop policy if exists "party_proposals_insert" on public.party_proposals;
create policy "party_proposals_insert"
  on public.party_proposals for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "party_proposals_update" on public.party_proposals;
create policy "party_proposals_update"
  on public.party_proposals for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (creator_id = auth.uid() and private.is_user_active_not_suspended())
  )
  with check (
    private.is_admin_or_owner()
    or (creator_id = auth.uid() and private.is_user_active_not_suspended())
  );

drop policy if exists "party_proposals_delete" on public.party_proposals;
create policy "party_proposals_delete"
  on public.party_proposals for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (creator_id = auth.uid() and private.is_user_active_not_suspended())
  );

drop policy if exists "party_votes_write_own" on public.party_votes;
create policy "party_votes_write_own"
  on public.party_votes for insert
  to authenticated
  with check (user_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "party_votes_update_own" on public.party_votes;
create policy "party_votes_update_own"
  on public.party_votes for update
  to authenticated
  using (user_id = auth.uid() and private.is_user_active_not_suspended())
  with check (user_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "party_votes_delete_own" on public.party_votes;
create policy "party_votes_delete_own"
  on public.party_votes for delete
  to authenticated
  using (user_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "party_rsvps_insert_own" on public.party_rsvps;
create policy "party_rsvps_insert_own"
  on public.party_rsvps for insert
  to authenticated
  with check (
    (user_id = auth.uid() and private.is_user_active_not_suspended())
    or private.is_admin_or_owner()
  );

drop policy if exists "party_rsvps_update_own" on public.party_rsvps;
create policy "party_rsvps_update_own"
  on public.party_rsvps for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (user_id = auth.uid() and private.is_user_active_not_suspended())
  )
  with check (
    (user_id = auth.uid() and private.is_user_active_not_suspended())
    or private.is_admin_or_owner()
  );

drop policy if exists "party_rsvps_delete_own" on public.party_rsvps;
create policy "party_rsvps_delete_own"
  on public.party_rsvps for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (user_id = auth.uid() and private.is_user_active_not_suspended())
  );

drop policy if exists "party_expenses_insert" on public.party_expenses;
create policy "party_expenses_insert"
  on public.party_expenses for insert
  to authenticated
  with check (creator_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "party_expenses_update" on public.party_expenses;
create policy "party_expenses_update"
  on public.party_expenses for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (creator_id = auth.uid() or payer_id = auth.uid())
    )
  )
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and (creator_id = auth.uid() or payer_id = auth.uid())
    )
  );

drop policy if exists "party_expenses_delete" on public.party_expenses;
create policy "party_expenses_delete"
  on public.party_expenses for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (creator_id = auth.uid() and private.is_user_active_not_suspended())
  );

drop policy if exists "party_expense_shares_write" on public.party_expense_shares;
drop policy if exists "party_expense_shares_insert" on public.party_expense_shares;
drop policy if exists "party_expense_shares_update" on public.party_expense_shares;
drop policy if exists "party_expense_shares_delete" on public.party_expense_shares;

create policy "party_expense_shares_insert"
  on public.party_expense_shares for insert
  to authenticated
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.party_expenses pe
        where pe.id = expense_id and pe.creator_id = auth.uid()
      )
    )
  );

create policy "party_expense_shares_update"
  on public.party_expense_shares for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.party_expenses pe
        where pe.id = expense_id and pe.creator_id = auth.uid()
      )
    )
  )
  with check (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.party_expenses pe
        where pe.id = expense_id and pe.creator_id = auth.uid()
      )
    )
  );

create policy "party_expense_shares_delete"
  on public.party_expense_shares for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (
      private.is_user_active_not_suspended()
      and exists (
        select 1 from public.party_expenses pe
        where pe.id = expense_id and pe.creator_id = auth.uid()
      )
    )
  );

drop policy if exists "party_memories_insert_own" on public.party_memories;
create policy "party_memories_insert_own"
  on public.party_memories for insert
  to authenticated
  with check (author_id = auth.uid() and private.is_user_active_not_suspended());

drop policy if exists "party_memories_update_own_or_staff" on public.party_memories;
create policy "party_memories_update_own_or_staff"
  on public.party_memories for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (author_id = auth.uid() and private.is_user_active_not_suspended())
  )
  with check (
    private.is_admin_or_owner()
    or (author_id = auth.uid() and private.is_user_active_not_suspended())
  );

drop policy if exists "party_memories_delete_own_or_staff" on public.party_memories;
create policy "party_memories_delete_own_or_staff"
  on public.party_memories for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (author_id = auth.uid() and private.is_user_active_not_suspended())
  );

drop policy if exists "party_media_insert_own" on public.party_media;
create policy "party_media_insert_own"
  on public.party_media for insert
  to authenticated
  with check (
    uploader_id = auth.uid()
    and private.is_user_active_not_suspended()
    and (storage.foldername(storage_path))[1] = auth.uid()::text
  );

drop policy if exists "party_media_update_own_or_staff" on public.party_media;
create policy "party_media_update_own_or_staff"
  on public.party_media for update
  to authenticated
  using (
    private.is_admin_or_owner()
    or (uploader_id = auth.uid() and private.is_user_active_not_suspended())
  )
  with check (
    (
      private.is_admin_or_owner()
      or (uploader_id = auth.uid() and private.is_user_active_not_suspended())
    )
    and (storage.foldername(storage_path))[1] = uploader_id::text
  );

drop policy if exists "party_media_delete_own_or_staff" on public.party_media;
create policy "party_media_delete_own_or_staff"
  on public.party_media for delete
  to authenticated
  using (
    private.is_admin_or_owner()
    or (uploader_id = auth.uid() and private.is_user_active_not_suspended())
  );

-- ------------------------------------------------------------------------------
-- 5. Complete Notification Triggers (Replies, Mentions, Requests, Birthdays, DND)
-- ------------------------------------------------------------------------------
create or replace function public.notify_on_new_message()
returns trigger
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_sender_username text;
  v_preview text;
  v_group_name text;
  v_reply_author_id uuid;
  v_link text;
  v_mentioned_usernames text[] := '{}'::text[];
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

  -- Collect normalized @username mentions from message body
  if coalesce(new.body, '') <> '' then
    select coalesce(array_agg(distinct lower(m[1])), '{}'::text[])
    into v_mentioned_usernames
    from regexp_matches(new.body, '@([a-zA-Z0-9_]{3,20})', 'g') as m;
  end if;

  -- Determine link path and reply recipient
  if new.conversation_id is not null then
    v_link := '/app/chats?c=' || new.conversation_id::text;
  elsif new.group_id is not null then
    v_link := '/app/chats?tab=groups&g=' || new.group_id::text;
    select name into v_group_name from public.groups where id = new.group_id;
  elsif new.discussion_thread_id is not null then
    select '/app/chats?tab=channels&ch=' || dg.channel_id::text
    into v_link
    from public.discussion_threads dt
    join public.discussion_groups dg on dg.id = dt.discussion_group_id
    where dt.id = new.discussion_thread_id;
  end if;

  if new.reply_to_id is not null then
    select m.sender_id into v_reply_author_id
    from public.messages m
    where m.id = new.reply_to_id;
  end if;

  -- Direct conversation notifications (reply vs mention vs private_message)
  if new.conversation_id is not null then
    insert into public.notifications (user_id, category, title, body, link_path)
    select
      cp.user_id,
      case
        when cp.user_id = v_reply_author_id and coalesce(us.notify_replies, true) then 'reply'
        when p.username is not null and lower(p.username) = any(v_mentioned_usernames) and coalesce(us.notify_mentions, true) then 'mention'
        else 'private_message'
      end,
      '@' || coalesce(v_sender_username, 'member'),
      v_preview,
      coalesce(v_link, '/app/chats')
    from public.conversation_participants cp
    join public.profiles p on p.id = cp.user_id
    left join public.user_settings us on us.user_id = cp.user_id
    where cp.conversation_id = new.conversation_id
      and cp.user_id <> new.sender_id
      and not cp.is_muted
      and not private.is_user_in_dnd(cp.user_id)
      and (
        (cp.user_id = v_reply_author_id and coalesce(us.notify_replies, true))
        or (lower(p.username) = any(v_mentioned_usernames) and coalesce(us.notify_mentions, true))
        or coalesce(us.notify_private, true)
      );

  -- Group notifications (reply vs mention vs group_message)
  elsif new.group_id is not null then
    insert into public.notifications (user_id, category, title, body, link_path)
    select
      gm.user_id,
      case
        when gm.user_id = v_reply_author_id and coalesce(us.notify_replies, true) then 'reply'
        when lower(p.username) = any(v_mentioned_usernames) and coalesce(us.notify_mentions, true) then 'mention'
        else 'group_message'
      end,
      coalesce(v_group_name, 'Group') || ' · @' || coalesce(v_sender_username, 'member'),
      v_preview,
      coalesce(v_link, '/app/chats?tab=groups')
    from public.group_members gm
    join public.profiles p on p.id = gm.user_id
    left join public.user_settings us on us.user_id = gm.user_id
    where gm.group_id = new.group_id
      and gm.status = 'active'
      and gm.user_id <> new.sender_id
      and not gm.is_muted
      and not private.is_user_in_dnd(gm.user_id)
      and (
        (gm.user_id = v_reply_author_id and coalesce(us.notify_replies, true))
        or (lower(p.username) = any(v_mentioned_usernames) and coalesce(us.notify_mentions, true))
        or coalesce(us.notify_groups, true)
      );

  -- Channel discussion thread replies / mentions
  elsif new.discussion_thread_id is not null then
    insert into public.notifications (user_id, category, title, body, link_path)
    select
      gm.user_id,
      case
        when gm.user_id = v_reply_author_id then 'reply'
        else 'mention'
      end,
      '@' || coalesce(v_sender_username, 'member'),
      v_preview,
      coalesce(v_link, '/app/chats?tab=channels')
    from public.discussion_threads dt
    join public.discussion_groups dg on dg.id = dt.discussion_group_id
    join public.group_members gm on gm.group_id = dg.group_id and gm.status = 'active'
    join public.profiles p on p.id = gm.user_id
    left join public.user_settings us on us.user_id = gm.user_id
    where dt.id = new.discussion_thread_id
      and gm.user_id <> new.sender_id
      and not gm.is_muted
      and not private.is_user_in_dnd(gm.user_id)
      and (
        (gm.user_id = v_reply_author_id and coalesce(us.notify_replies, true))
        or (lower(p.username) = any(v_mentioned_usernames) and coalesce(us.notify_mentions, true))
      );
  end if;

  return new;
end;
$$;

create or replace function public.notify_on_new_channel_post()
returns trigger
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_channel_name text;
  v_preview text;
  v_mentioned_usernames text[] := '{}'::text[];
begin
  if new.is_archived or new.published_at > now() then
    return new;
  end if;

  select name into v_channel_name from public.channels where id = new.channel_id;
  v_preview := case
    when new.post_type = 'text' then left(trim(regexp_replace(coalesce(new.body, ''), '\s+', ' ', 'g')), 120)
    else '[' || new.post_type::text || ']'
  end;

  if coalesce(new.body, '') <> '' then
    select coalesce(array_agg(distinct lower(m[1])), '{}'::text[])
    into v_mentioned_usernames
    from regexp_matches(new.body, '@([a-zA-Z0-9_]{3,20})', 'g') as m;
  end if;

  insert into public.notifications (user_id, category, title, body, link_path)
  select
    cm.user_id,
    case
      when lower(p.username) = any(v_mentioned_usernames) and coalesce(us.notify_mentions, true) then 'mention'
      else 'channel_post'
    end,
    coalesce(v_channel_name, 'Channel'),
    v_preview,
    '/app/chats?tab=channels&ch=' || new.channel_id::text
  from public.channel_members cm
  join public.profiles p on p.id = cm.user_id
  left join public.user_settings us on us.user_id = cm.user_id
  where cm.channel_id = new.channel_id
    and cm.user_id is distinct from new.author_id
    and not cm.is_muted
    and not private.is_user_in_dnd(cm.user_id)
    and (
      (lower(p.username) = any(v_mentioned_usernames) and coalesce(us.notify_mentions, true))
      or coalesce(us.notify_channels, true)
    );

  return new;
end;
$$;

create or replace function public.notify_on_party_activity()
returns trigger
language plpgsql
security definer
set search_path = private, public, pg_catalog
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
      and not private.is_user_in_dnd(p.id);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.notifications (user_id, category, title, body, link_path)
    select distinct
      recipients.u_id,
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
      and not private.is_user_in_dnd(recipients.u_id);
  end if;

  return new;
end;
$$;

create or replace function public.notify_on_message_request()
returns trigger
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_sender_username text;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  if private.is_user_in_dnd(new.recipient_id) then
    return new;
  end if;

  if exists (
    select 1 from public.user_settings us
    where us.user_id = new.recipient_id
      and us.notify_requests = false
  ) then
    return new;
  end if;

  select username into v_sender_username
  from public.profiles
  where id = new.sender_id;

  insert into public.notifications (user_id, category, title, body, link_path)
  values (
    new.recipient_id,
    'message_request',
    '@' || coalesce(v_sender_username, 'member'),
    'Sent a message request',
    '/app/chats'
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_on_message_request on public.message_requests;
create trigger trg_notify_on_message_request
  after insert on public.message_requests
  for each row execute function public.notify_on_message_request();

create or replace function public.sync_birthday_notifications()
returns integer
language plpgsql
security definer
set search_path = private, public, pg_catalog
as $$
declare
  v_uid uuid := auth.uid();
  v_notify_birthdays boolean := true;
  v_inserted integer := 0;
begin
  if v_uid is null or not private.is_registered_semen_user() then
    return 0;
  end if;

  select coalesce(us.notify_birthdays, true)
  into v_notify_birthdays
  from public.user_settings us
  where us.user_id = v_uid;

  if not coalesce(v_notify_birthdays, true) or private.is_user_in_dnd(v_uid) then
    return 0;
  end if;

  insert into public.notifications (user_id, category, title, body, link_path)
  select
    v_uid,
    'birthday',
    '@' || p.username,
    coalesce(nullif(trim(p.display_name), ''), p.username) || ' — Birthday today',
    '/app/contacts'
  from public.contacts c
  join public.profiles p on p.id = c.contact_user_id
  left join public.user_settings us on us.user_id = p.id
  where c.owner_id = v_uid
    and not p.is_suspended
    and not private.is_blocked_between(v_uid, p.id)
    and p.birthday is not null
    and coalesce(us.birthday_visibility, 'contacts'::public.visibility_level) in ('everyone'::public.visibility_level, 'contacts'::public.visibility_level)
    and extract(month from p.birthday) = extract(month from current_date)
    and extract(day from p.birthday) = extract(day from current_date)
    and not exists (
      select 1 from public.notifications n
      where n.user_id = v_uid
        and n.category = 'birthday'
        and n.title = '@' || p.username
        and n.created_at::date = current_date
    );

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.sync_birthday_notifications() from public, anon;
grant execute on function public.sync_birthday_notifications() to authenticated;

-- ------------------------------------------------------------------------------
-- 6. Complete Supabase Realtime Publication Coverage
-- ------------------------------------------------------------------------------
do $$
declare
  v_tbl text;
  v_tables text[] := array[
    'discussion_groups',
    'discussion_threads',
    'contacts',
    'blocks',
    'message_requests',
    'reports'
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
