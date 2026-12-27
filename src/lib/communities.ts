import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import {
  deletePrivateMedia,
  hydrateProfilesMedia,
  resolvePrivateMediaUrl,
  uploadPrivateMedia,
  validateMediaFile,
  type StorageBucket,
} from './storage';
import { putLocalMediaBlob } from './localMediaCache';
import {
  CHAT_PAGE_SIZE,
  MAX_MESSAGE_LENGTH,
  applyVoteToPollPayload,
  saveLocalPollVote,
  type MessagesPageResult,
} from './chat';
import type {
  ContactSharePayload,
  PollPayload,
} from '../components/chat/MessageMediaAndReactions';
import type {
  ChannelInviteLink,
  ChannelMemberRecord,
  ChannelPermissions,
  ChannelPost,
  ChannelRecord,
  ChatMessage,
  CommunityVisibility,
  DiscussionGroup,
  DiscussionThread,
  GroupAdminRecord,
  GroupInviteLink,
  GroupMemberRecord,
  GroupRecord,
  MessageAttachment,
  MessageReaction,
  MessageType,
  Profile,
} from '../types/database';

export interface GroupListItem extends GroupRecord {
  myStatus: 'active' | 'pending' | 'banned';
  isMuted: boolean;
  memberCount: number;
}

export interface GroupDetailsBundle {
  group: GroupRecord;
  members: GroupMemberRecord[];
  admins: GroupAdminRecord[];
  invites: GroupInviteLink[];
  profilesMap: Map<string, Profile>;
}

export interface ChannelListItem extends ChannelRecord {
  isAdmin: boolean;
  permissions: ChannelPermissions;
  isMuted: boolean;
  subscriberCount: number;
}

export interface ChannelDetailsBundle {
  channel: ChannelRecord;
  members: ChannelMemberRecord[];
  invites: ChannelInviteLink[];
  discussionGroup: DiscussionGroup | null;
  profilesMap: Map<string, Profile>;
}

// ============================================================================
// GROUPS
// ============================================================================

export async function fetchMyGroups(userId: string): Promise<GroupListItem[]> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data: memberRows, error } = await supabase
    .from('group_members')
    .select('group_id, status, is_muted')
    .eq('user_id', userId);

  if (error) throw new Error(error.message);
  if (!memberRows || memberRows.length === 0) return [];

  const groupIds = memberRows.map((m) => m.group_id);
  const { data: groups, error: grpErr } = await supabase
    .from('groups')
    .select('*')
    .in('id', groupIds)
    .eq('is_discussion_group', false);

  if (grpErr) throw new Error(grpErr.message);

  const memberByGroup = new Map(memberRows.map((m) => [m.group_id, m]));
  const items = await Promise.all(
    ((groups ?? []) as GroupRecord[]).map(async (g) => {
      const m = memberByGroup.get(g.id);
      const avatarUrl = await resolvePrivateMediaUrl('avatars', g.avatar_url);
      return {
        ...g,
        avatar_url: avatarUrl,
        myStatus: (m?.status ?? 'active') as 'active' | 'pending' | 'banned',
        isMuted: Boolean(m?.is_muted),
        memberCount: 0,
      };
    }),
  );

  return items.sort((a, b) => {
    const ta = new Date(a.last_message_at || a.created_at).getTime();
    const tb = new Date(b.last_message_at || b.created_at).getTime();
    return tb - ta;
  });
}

export async function fetchDiscoverablePublicGroups(myGroupIds: Set<string>): Promise<GroupRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('groups')
    .select('*')
    .eq('visibility', 'public')
    .eq('is_discussion_group', false)
    .order('created_at', { ascending: false })
    .limit(30);

  if (error || !data) return [];
  const filtered = (data as GroupRecord[]).filter((g) => !myGroupIds.has(g.id));
  return Promise.all(
    filtered.map(async (g) => ({
      ...g,
      avatar_url: await resolvePrivateMediaUrl('avatars', g.avatar_url),
    })),
  );
}

export async function createGroup(params: {
  name: string;
  description: string;
  visibility: CommunityVisibility;
  allowMemberMessages: boolean;
  allowMediaSharing: boolean;
  allowFileSharing: boolean;
  memberIds: string[];
}): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('create_group_with_owner', {
    p_name: params.name,
    p_description: params.description,
    p_visibility: params.visibility,
    p_allow_member_messages: params.allowMemberMessages,
    p_allow_media_sharing: params.allowMediaSharing,
    p_allow_file_sharing: params.allowFileSharing,
    p_member_ids: params.memberIds,
  });
  if (error || typeof data !== 'string') {
    throw new Error(error?.message ?? 'Unable to create group.');
  }
  return data;
}

export async function joinPublicGroup(groupId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('group_members').insert({
    group_id: groupId,
    user_id: userId,
    status: 'active',
  });
  if (error) throw new Error(error.message);
}

export async function redeemGroupInvite(token: string): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('join_group_with_invite', {
    p_token: token.trim(),
  });
  if (error || typeof data !== 'string') {
    throw new Error(error?.message ?? 'Invalid invitation link.');
  }
  return data;
}

export async function leaveGroup(groupId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function fetchGroupDetails(groupId: string): Promise<GroupDetailsBundle> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const [grpRes, memRes, admRes, invRes] = await Promise.all([
    supabase.from('groups').select('*').eq('id', groupId).single(),
    supabase.from('group_members').select('*').eq('group_id', groupId).order('joined_at', { ascending: true }),
    supabase.from('group_admins').select('*').eq('group_id', groupId),
    supabase.from('group_invitation_links').select('*').eq('group_id', groupId).order('created_at', { ascending: false }),
  ]);

  if (grpRes.error || !grpRes.data) {
    throw new Error(grpRes.error?.message ?? 'Group not found or access denied.');
  }

  const membersRaw = (memRes.data ?? []) as GroupMemberRecord[];
  const adminsRaw = (admRes.data ?? []) as GroupAdminRecord[];
  const adminByUser = new Map(adminsRaw.map((a) => [a.user_id, a]));

  const uids = Array.from(new Set(membersRaw.map((m) => m.user_id)));
  const profilesMap = new Map<string, Profile>();
  if (uids.length > 0) {
    const { data: profData } = await supabase.from('visible_profiles').select('*').in('id', uids);
    const hydrated = await hydrateProfilesMedia((profData ?? []) as Profile[]);
    for (const p of hydrated) {
      profilesMap.set(p.id, p);
    }
  }

  const rawGroup = grpRes.data as GroupRecord;
  const hydratedAvatar = await resolvePrivateMediaUrl('avatars', rawGroup.avatar_url);

  return {
    group: { ...rawGroup, avatar_url: hydratedAvatar },
    members: membersRaw.map((m) => ({
      ...m,
      profile: profilesMap.get(m.user_id),
      admin: adminByUser.get(m.user_id) ?? null,
    })),
    admins: adminsRaw,
    invites: (invRes.data ?? []) as GroupInviteLink[],
    profilesMap,
  };
}

export async function updateGroupInfo(
  groupId: string,
  patch: Partial<
    Pick<
      GroupRecord,
      | 'name'
      | 'description'
      | 'avatar_url'
      | 'visibility'
      | 'welcome_message'
      | 'rules'
      | 'allow_member_messages'
      | 'allow_media_sharing'
      | 'allow_file_sharing'
    >
  >,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('groups').update(patch).eq('id', groupId);
  if (error) throw new Error(error.message);
}

export async function addGroupMember(groupId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('group_members').upsert(
    { group_id: groupId, user_id: userId, status: 'active' },
    { onConflict: 'group_id,user_id' },
  );
  if (error) throw new Error(error.message);
}

export async function setGroupMemberStatus(
  groupId: string,
  userId: string,
  status: 'active' | 'banned',
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('group_members')
    .update({ status })
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function removeGroupMember(groupId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function setGroupMemberMuted(
  groupId: string,
  userId: string,
  isMuted: boolean,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('group_members')
    .update({ is_muted: isMuted })
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function promoteGroupAdmin(
  groupId: string,
  userId: string,
  permissions?: Partial<Omit<GroupAdminRecord, 'group_id' | 'user_id' | 'created_at'>>,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('group_admins').upsert(
    {
      group_id: groupId,
      user_id: userId,
      is_primary_manager: permissions?.is_primary_manager ?? false,
      can_manage_members: permissions?.can_manage_members ?? true,
      can_manage_messages: permissions?.can_manage_messages ?? true,
      can_manage_info: permissions?.can_manage_info ?? true,
      can_manage_links: permissions?.can_manage_links ?? true,
      can_promote_admins: permissions?.can_promote_admins ?? false,
    },
    { onConflict: 'group_id,user_id' },
  );
  if (error) throw new Error(error.message);
}

export async function demoteGroupAdmin(groupId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('group_admins')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function createGroupInviteLink(
  groupId: string,
  userId: string,
  maxUses: number | null = null,
): Promise<GroupInviteLink> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('group_invitation_links')
    .insert({ group_id: groupId, created_by: userId, max_uses: maxUses })
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message ?? 'Failed to create invite link.');
  return data as GroupInviteLink;
}

export async function revokeGroupInviteLink(linkId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('group_invitation_links')
    .update({ is_revoked: true })
    .eq('id', linkId);
  if (error) throw new Error(error.message);
}

export async function fetchGroupMessagesPage(
  groupId: string,
  options?: { beforeCreatedAt?: string; limit?: number },
): Promise<MessagesPageResult> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const pageSize = options?.limit ?? CHAT_PAGE_SIZE;
  let query = supabase
    .from('messages')
    .select('*')
    .eq('group_id', groupId)
    .eq('deleted_for_all', false)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (options?.beforeCreatedAt) {
    query = query.lt('created_at', options.beforeCreatedAt);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rawRows = (data ?? []) as ChatMessage[];
  const hasMore = rawRows.length > pageSize;
  const pageRows = hasMore ? rawRows.slice(0, pageSize) : rawRows;
  return { messages: pageRows.reverse(), hasMore };
}

export async function sendGroupMessage(
  groupId: string,
  senderId: string,
  rawBody: string,
  options?: { replyToId?: string | null; isSilent?: boolean },
): Promise<ChatMessage> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const trimmed = rawBody.trim();
  if (!trimmed) throw new Error('Message cannot be empty.');
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
  }

  const { data, error } = await supabase
    .from('messages')
    .insert({
      group_id: groupId,
      sender_id: senderId,
      type: 'text',
      body: trimmed,
      reply_to_id: options?.replyToId ?? null,
      is_silent: Boolean(options?.isSilent),
    })
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message ?? 'Failed to send group message.');
  return data as ChatMessage;
}

export function subscribeToGroupThread(
  groupId: string,
  handlers: {
    onMessageInsert: (m: ChatMessage) => void;
    onMessageUpdate: (m: ChatMessage) => void;
    onMembersOrAuxChanged: () => void;
    onStatusChange?: (status: string) => void;
  },
): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel: RealtimeChannel = client
    .channel(`group-thread:${groupId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter: `group_id=eq.${groupId}` },
      (payload) => payload.new && handlers.onMessageInsert(payload.new as ChatMessage),
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'messages', filter: `group_id=eq.${groupId}` },
      (payload) => payload.new && handlers.onMessageUpdate(payload.new as ChatMessage),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${groupId}` },
      () => handlers.onMembersOrAuxChanged(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'group_admins', filter: `group_id=eq.${groupId}` },
      () => handlers.onMembersOrAuxChanged(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'message_reactions' },
      () => handlers.onMembersOrAuxChanged(),
    )
    .subscribe((status) => handlers.onStatusChange?.(status));

  return () => {
    void client.removeChannel(channel);
  };
}

// ============================================================================
// CHANNELS & DISCUSSION THREADS
// ============================================================================

const DEFAULT_MEMBER_PERMS: ChannelPermissions = {
  can_post: false,
  can_edit: false,
  can_delete: false,
  can_manage_discussions: false,
  can_manage_admins: false,
};

export async function fetchMyChannels(userId: string): Promise<ChannelListItem[]> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data: memRows, error } = await supabase
    .from('channel_members')
    .select('channel_id, is_admin, permissions, is_muted')
    .eq('user_id', userId);

  if (error) throw new Error(error.message);
  if (!memRows || memRows.length === 0) return [];

  const chIds = memRows.map((m) => m.channel_id);
  const { data: channels, error: chErr } = await supabase
    .from('channels')
    .select('*')
    .in('id', chIds)
    .order('created_at', { ascending: false });

  if (chErr) throw new Error(chErr.message);

  const memByCh = new Map(memRows.map((m) => [m.channel_id, m]));
  return Promise.all(
    ((channels ?? []) as ChannelRecord[]).map(async (c) => {
      const m = memByCh.get(c.id);
      const avatarUrl = await resolvePrivateMediaUrl('avatars', c.avatar_url);
      return {
        ...c,
        avatar_url: avatarUrl,
        isAdmin: Boolean(m?.is_admin),
        permissions: (m?.permissions as ChannelPermissions) ?? DEFAULT_MEMBER_PERMS,
        isMuted: Boolean(m?.is_muted),
        subscriberCount: 0,
      };
    }),
  );
}

export async function fetchDiscoverablePublicChannels(myChannelIds: Set<string>): Promise<ChannelRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('channels')
    .select('*')
    .eq('visibility', 'public')
    .order('created_at', { ascending: false })
    .limit(30);

  if (error || !data) return [];
  const filtered = (data as ChannelRecord[]).filter((c) => !myChannelIds.has(c.id));
  return Promise.all(
    filtered.map(async (c) => ({
      ...c,
      avatar_url: await resolvePrivateMediaUrl('avatars', c.avatar_url),
    })),
  );
}

export async function createChannel(params: {
  name: string;
  handle?: string;
  description: string;
  visibility: CommunityVisibility;
}): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('create_channel_with_owner', {
    p_name: params.name,
    p_handle: params.handle?.trim() || null,
    p_description: params.description,
    p_visibility: params.visibility,
  });
  if (error || typeof data !== 'string') {
    throw new Error(error?.message ?? 'Unable to create channel.');
  }
  return data;
}

export async function subscribePublicChannel(channelId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('channel_members').insert({
    channel_id: channelId,
    user_id: userId,
    is_admin: false,
    permissions: DEFAULT_MEMBER_PERMS,
  });
  if (error) throw new Error(error.message);
}

export async function unsubscribeChannel(channelId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('channel_members')
    .delete()
    .eq('channel_id', channelId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function redeemChannelInvite(token: string): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('join_channel_with_invite', {
    p_token: token.trim(),
  });
  if (error || typeof data !== 'string') {
    throw new Error(error?.message ?? 'Invalid channel invitation link.');
  }
  return data;
}

export async function fetchChannelDetails(channelId: string): Promise<ChannelDetailsBundle> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const [chRes, memRes, invRes, dgRes] = await Promise.all([
    supabase.from('channels').select('*').eq('id', channelId).single(),
    supabase.from('channel_members').select('*').eq('channel_id', channelId).order('joined_at', { ascending: true }),
    supabase.from('channel_invitation_links').select('*').eq('channel_id', channelId).order('created_at', { ascending: false }),
    supabase.from('discussion_groups').select('*').eq('channel_id', channelId).maybeSingle(),
  ]);

  if (chRes.error || !chRes.data) {
    throw new Error(chRes.error?.message ?? 'Channel not found or access denied.');
  }

  const membersRaw = (memRes.data ?? []) as ChannelMemberRecord[];
  const uids = Array.from(new Set(membersRaw.map((m) => m.user_id)));
  const profilesMap = new Map<string, Profile>();
  if (uids.length > 0) {
    const { data: profData } = await supabase.from('visible_profiles').select('*').in('id', uids);
    const hydrated = await hydrateProfilesMedia((profData ?? []) as Profile[]);
    for (const p of hydrated) {
      profilesMap.set(p.id, p);
    }
  }

  const rawChannel = chRes.data as ChannelRecord;
  const hydratedAvatar = await resolvePrivateMediaUrl('avatars', rawChannel.avatar_url);

  return {
    channel: { ...rawChannel, avatar_url: hydratedAvatar },
    members: membersRaw.map((m) => ({ ...m, profile: profilesMap.get(m.user_id) })),
    invites: (invRes.data ?? []) as ChannelInviteLink[],
    discussionGroup: (dgRes.data as DiscussionGroup | null) ?? null,
    profilesMap,
  };
}

export async function updateChannelInfo(
  channelId: string,
  patch: Partial<Pick<ChannelRecord, 'name' | 'description' | 'avatar_url' | 'visibility'>>,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('channels').update(patch).eq('id', channelId);
  if (error) throw new Error(error.message);
}

export async function updateChannelMemberMuted(
  channelId: string,
  userId: string,
  isMuted: boolean,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('channel_members')
    .update({ is_muted: isMuted })
    .eq('channel_id', channelId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function updateChannelMemberAdmin(
  channelId: string,
  userId: string,
  isAdmin: boolean,
  permissions?: Partial<ChannelPermissions>,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const nextPerms: ChannelPermissions = isAdmin
    ? {
        can_post: permissions?.can_post ?? true,
        can_edit: permissions?.can_edit ?? true,
        can_delete: permissions?.can_delete ?? true,
        can_manage_discussions: permissions?.can_manage_discussions ?? true,
        can_manage_admins: permissions?.can_manage_admins ?? false,
      }
    : DEFAULT_MEMBER_PERMS;

  const { error } = await supabase
    .from('channel_members')
    .update({ is_admin: isAdmin, permissions: nextPerms })
    .eq('channel_id', channelId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function createChannelInviteLink(
  channelId: string,
  userId: string,
  maxUses: number | null = null,
): Promise<ChannelInviteLink> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('channel_invitation_links')
    .insert({ channel_id: channelId, created_by: userId, max_uses: maxUses })
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message ?? 'Failed to create invite link.');
  return data as ChannelInviteLink;
}

export async function revokeChannelInviteLink(linkId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('channel_invitation_links')
    .update({ is_revoked: true })
    .eq('id', linkId);
  if (error) throw new Error(error.message);
}

export async function fetchChannelPosts(channelId: string): Promise<{
  posts: ChannelPost[];
  attachments: Map<string, MessageAttachment[]>;
  reactions: Map<string, MessageReaction[]>;
}> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data, error } = await supabase
    .from('channel_posts')
    .select('*')
    .eq('channel_id', channelId)
    .eq('is_archived', false)
    .order('is_pinned', { ascending: false })
    .order('published_at', { ascending: false })
    .limit(60);

  if (error) throw new Error(error.message);
  const posts = (data ?? []) as ChannelPost[];
  const postIds = posts.map((p) => p.id);

  const attachments = new Map<string, MessageAttachment[]>();
  const reactions = new Map<string, MessageReaction[]>();

  if (postIds.length > 0) {
    const [attRes, reactRes] = await Promise.all([
      supabase.from('message_attachments').select('*').in('channel_post_id', postIds),
      supabase.from('message_reactions').select('*').in('channel_post_id', postIds),
    ]);

    if (attRes.data) {
      const hydratedAtts = await Promise.all(
        (attRes.data as MessageAttachment[]).map(async (att) => {
          const url = await resolvePrivateMediaUrl(
            (att.storage_bucket || 'chat-media') as StorageBucket,
            att.storage_path,
            { createdAt: att.created_at, isExpired: att.is_expired },
          );
          return { ...att, signed_url: url };
        }),
      );
      for (const att of hydratedAtts) {
        if (!att.channel_post_id) continue;
        const list = attachments.get(att.channel_post_id) ?? [];
        list.push(att);
        attachments.set(att.channel_post_id, list);
      }
    }

    if (reactRes.data) {
      for (const r of reactRes.data as MessageReaction[]) {
        if (!r.channel_post_id) continue;
        const list = reactions.get(r.channel_post_id) ?? [];
        list.push(r);
        reactions.set(r.channel_post_id, list);
      }
    }
  }

  return { posts, attachments, reactions };
}

export async function publishChannelPost(params: {
  channelId: string;
  authorId: string;
  body: string;
  commentsEnabled?: boolean;
  file?: File | null;
  fileMode?: 'chat' | 'voice' | 'circular_video' | 'music' | 'video' | 'image';
  location?: { lat: number; lng: number; label?: string; isLive?: boolean; liveUntil?: string | null } | null;
  poll?: PollPayload | null;
  contact?: ContactSharePayload | null;
}): Promise<ChannelPost> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const trimmed = params.body.trim();
  if (!trimmed && !params.file && !params.location && !params.poll && !params.contact) {
    throw new Error('Post cannot be empty.');
  }

  let postType: MessageType = 'text';
  let uploaded: Awaited<ReturnType<typeof uploadPrivateMedia>> | null = null;
  let mediaCat: MessageAttachment['media_category'] | null = null;
  let pollData: Record<string, unknown> | null = null;

  if (params.poll) {
    postType = 'poll';
    pollData = {
      kind: 'poll',
      poll: params.poll,
    };
  } else if (params.contact) {
    postType = 'text';
    pollData = {
      kind: 'contact',
      contact: params.contact,
    };
  } else if (params.location) {
    postType = 'location';
    pollData = {
      kind: 'location',
      lat: params.location.lat,
      lng: params.location.lng,
      label: params.location.label?.trim() || null,
      is_live: Boolean(params.location.isLive),
      live_until: params.location.liveUntil ?? null,
    };
  } else if (params.file) {
    const mode = params.fileMode ?? 'chat';
    const val = validateMediaFile(params.file, mode);
    if (!val.valid) throw new Error(val.error ?? 'Unsupported attachment.');
    mediaCat =
      params.fileMode === 'circular_video'
        ? 'circular_video'
        : params.fileMode === 'music'
        ? 'file'
        : params.fileMode === 'voice'
        ? 'voice'
        : val.category;
    postType =
      mediaCat === 'photo'
        ? 'photo'
        : mediaCat === 'video'
        ? 'video'
        : mediaCat === 'circular_video'
        ? 'circular_video'
        : mediaCat === 'voice'
        ? 'voice'
        : mediaCat === 'document'
        ? 'document'
        : 'file';
    const bucket: StorageBucket = mediaCat === 'voice' ? 'voice-notes' : 'chat-media';
    uploaded = await uploadPrivateMedia(bucket, params.authorId, params.file, 'channel');
  }

  const locationFallbackText = params.location
    ? params.location.label?.trim() || `${params.location.lat.toFixed(5)}, ${params.location.lng.toFixed(5)}`
    : '';
  const pollFallbackText = params.poll ? params.poll.question : '';
  const contactFallbackText = params.contact
    ? params.contact.display_name || `@${params.contact.username}`
    : '';

  const { data: postData, error: postErr } = await supabase
    .from('channel_posts')
    .insert({
      channel_id: params.channelId,
      author_id: params.authorId,
      post_type: postType,
      body: trimmed || pollFallbackText || contactFallbackText || locationFallbackText || params.file?.name || '',
      poll_data: pollData,
      comments_enabled: params.commentsEnabled ?? true,
    })
    .select('*')
    .single();

  if (postErr || !postData) {
    if (uploaded && mediaCat) {
      const bucket: StorageBucket = mediaCat === 'voice' ? 'voice-notes' : 'chat-media';
      await deletePrivateMedia(bucket, uploaded.storagePath);
    }
    throw new Error(postErr?.message ?? 'Failed to publish post.');
  }

  if (uploaded && mediaCat) {
    const bucket: StorageBucket = mediaCat === 'voice' ? 'voice-notes' : 'chat-media';
    const { error: attErr } = await supabase.from('message_attachments').insert({
      channel_post_id: postData.id,
      uploader_id: params.authorId,
      storage_bucket: bucket,
      storage_path: uploaded.storagePath,
      media_category: mediaCat,
      mime_type: uploaded.mimeType,
      file_name: uploaded.fileName,
      file_size_bytes: uploaded.fileSizeBytes,
    });
    if (attErr) {
      await supabase.from('channel_posts').delete().eq('id', postData.id);
      await deletePrivateMedia(bucket, uploaded.storagePath);
      throw new Error(attErr.message);
    }
    await putLocalMediaBlob({
      bucket,
      storagePath: uploaded.storagePath,
      mediaCategory: mediaCat,
      mimeType: uploaded.mimeType,
      fileName: uploaded.fileName,
      blob: uploaded.file,
    });
  }

  return postData as ChannelPost;
}

export async function updateChannelPost(
  postId: string,
  patch: Partial<Pick<ChannelPost, 'body' | 'is_pinned' | 'comments_enabled' | 'is_archived'>>,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('channel_posts').update(patch).eq('id', postId);
  if (error) throw new Error(error.message);
}

export async function deleteChannelPost(postId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('channel_posts').delete().eq('id', postId);
  if (error) throw new Error(error.message);
}

export async function voteOnChannelPostPoll(
  postId: string,
  voterId: string,
  selectedOptionIds: string[],
  currentPoll: PollPayload,
): Promise<PollPayload> {
  const effectiveIds = currentPoll.allowsMultipleAnswers
    ? selectedOptionIds
    : selectedOptionIds.slice(0, 1);
  saveLocalPollVote(postId, voterId, effectiveIds);
  const nextPoll = applyVoteToPollPayload(currentPoll, voterId, effectiveIds);
  if (supabase) {
    await supabase
      .from('channel_posts')
      .update({
        poll_data: {
          kind: 'poll',
          poll: nextPoll,
        },
      })
      .eq('id', postId)
      .then(() => null, () => null);
  }
  return nextPoll;
}

export async function enableChannelDiscussions(
  channel: ChannelRecord,
): Promise<DiscussionGroup> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data, error } = await supabase.rpc('enable_channel_discussions', {
    p_channel_id: channel.id,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Unable to enable channel discussions.');
  }

  return data as DiscussionGroup;
}

export async function fetchOrCreateDiscussionThread(
  postId: string,
): Promise<{ thread: DiscussionThread | null; comments: ChatMessage[] }> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data: rpcThread, error: rpcErr } = await supabase.rpc('open_channel_discussion_thread', {
    p_post_id: postId,
  });

  if (rpcErr) {
    throw new Error(rpcErr.message);
  }

  const thread = (rpcThread ?? null) as DiscussionThread | null;
  if (!thread || !thread.id) {
    return { thread: null, comments: [] };
  }

  const { data: comments, error: commentsErr } = await supabase
    .from('messages')
    .select('*')
    .eq('discussion_thread_id', thread.id)
    .eq('deleted_for_all', false)
    .order('created_at', { ascending: true })
    .limit(100);

  if (commentsErr) {
    throw new Error(commentsErr.message);
  }

  return {
    thread,
    comments: (comments ?? []) as ChatMessage[],
  };
}

export async function sendDiscussionComment(
  threadId: string,
  senderId: string,
  body: string,
): Promise<ChatMessage> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const trimmed = body.trim();
  if (!trimmed) throw new Error('Comment cannot be empty.');
  const { data, error } = await supabase
    .from('messages')
    .insert({
      discussion_thread_id: threadId,
      sender_id: senderId,
      type: 'text',
      body: trimmed.slice(0, MAX_MESSAGE_LENGTH),
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(error?.message ?? 'Failed to post comment.');
  return data as ChatMessage;
}

export function subscribeToDiscussionThread(
  threadId: string,
  onMessage: (message: ChatMessage) => void,
): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel: RealtimeChannel = client
    .channel(`discussion-thread:${threadId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `discussion_thread_id=eq.${threadId}`,
      },
      (payload) => payload.new && onMessage(payload.new as ChatMessage),
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `discussion_thread_id=eq.${threadId}`,
      },
      (payload) => payload.new && onMessage(payload.new as ChatMessage),
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export function subscribeToChannelPosts(
  channelId: string,
  onChanged: () => void,
): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel: RealtimeChannel = client
    .channel(`channel-feed:${channelId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'channel_posts', filter: `channel_id=eq.${channelId}` },
      onChanged,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'message_reactions' },
      onChanged,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'channel_members', filter: `channel_id=eq.${channelId}` },
      onChanged,
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
