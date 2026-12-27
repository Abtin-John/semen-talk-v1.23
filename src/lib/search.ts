import { supabase } from './supabase';
import { hydrateProfilesMedia } from './storage';
import type {
  ChannelPost,
  ChannelRecord,
  ChatMessage,
  ContactRecord,
  DirectConversationSummary,
  GroupRecord,
  Profile,
  UnifiedSearchResults,
} from '../types/database';

export function sanitizePostgrestFilterValue(raw: string): string {
  return raw
    .trim()
    .replace(/[\\,()*%"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function runUnifiedSearch(
  rawQuery: string,
  currentUserId: string,
  knownConversations: DirectConversationSummary[],
): Promise<UnifiedSearchResults> {
  const empty: UnifiedSearchResults = {
    users: [],
    contacts: [],
    conversations: [],
    messages: [],
    groups: [],
    channels: [],
    channelPosts: [],
  };

  const trimmed = rawQuery.trim();
  const safeFilter = sanitizePostgrestFilterValue(trimmed);
  if (!supabase || trimmed.length < 2 || safeFilter.length < 2) {
    return empty;
  }

  const qLower = trimmed.toLowerCase();
  const matchedConvs = knownConversations.filter(
    (c) =>
      c.other_username.toLowerCase().includes(qLower) ||
      c.other_display_name.toLowerCase().includes(qLower) ||
      c.last_message_preview.toLowerCase().includes(qLower),
  );

  const [usersRes, contactsRes, msgRes, grpRes, chRes, postRes] = await Promise.all([
    supabase
      .from('visible_profiles')
      .select('*')
      .or(`username.ilike.%${safeFilter}%,display_name.ilike.%${safeFilter}%`)
      .neq('id', currentUserId)
      .limit(8),
    supabase
      .from('contacts')
      .select('owner_id, contact_user_id, is_favorite, nickname, created_at')
      .eq('owner_id', currentUserId),
    supabase
      .from('messages')
      .select('*')
      .eq('deleted_for_all', false)
      .ilike('body', `%${safeFilter}%`)
      .order('created_at', { ascending: false })
      .limit(12),
    supabase
      .from('groups')
      .select('*')
      .eq('is_discussion_group', false)
      .or(`name.ilike.%${safeFilter}%,description.ilike.%${safeFilter}%`)
      .limit(8),
    supabase
      .from('channels')
      .select('*')
      .or(`name.ilike.%${safeFilter}%,handle.ilike.%${safeFilter}%,description.ilike.%${safeFilter}%`)
      .limit(8),
    supabase
      .from('channel_posts')
      .select('*')
      .eq('is_archived', false)
      .ilike('body', `%${safeFilter}%`)
      .order('published_at', { ascending: false })
      .limit(10),
  ]);

  const firstError =
    usersRes.error ||
    contactsRes.error ||
    msgRes.error ||
    grpRes.error ||
    chRes.error ||
    postRes.error;
  if (firstError) {
    throw new Error(firstError.message);
  }

  const users = await hydrateProfilesMedia(((usersRes.data ?? []) as Profile[]));

  let matchedContacts: ContactRecord[] = [];
  const rawContacts = (contactsRes.data ?? []) as ContactRecord[];
  if (rawContacts.length > 0) {
    const contactIds = rawContacts.map((c) => c.contact_user_id);
    const { data: contactProfiles, error: cpErr } = await supabase
      .from('visible_profiles')
      .select('*')
      .in('id', contactIds);
    if (cpErr) throw new Error(cpErr.message);

    const hydratedContacts = await hydrateProfilesMedia((contactProfiles ?? []) as Profile[]);
    const profileMap = new Map(hydratedContacts.map((p) => [p.id, p]));
    matchedContacts = rawContacts
      .map((c) => ({ ...c, profile: profileMap.get(c.contact_user_id) }))
      .filter((c) => {
        const p = c.profile;
        if (!p) return false;
        return (
          p.username.toLowerCase().includes(qLower) ||
          p.display_name.toLowerCase().includes(qLower) ||
          (c.nickname ?? '').toLowerCase().includes(qLower)
        );
      })
      .slice(0, 6);
  }

  return {
    users,
    contacts: matchedContacts,
    conversations: matchedConvs.slice(0, 8),
    messages: (msgRes.data ?? []) as ChatMessage[],
    groups: (grpRes.data ?? []) as GroupRecord[],
    channels: (chRes.data ?? []) as ChannelRecord[],
    channelPosts: (postRes.data ?? []) as ChannelPost[],
  };
}
