import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import {
  deletePrivateMedia,
  resolvePrivateMediaUrl,
  uploadPrivateMedia,
  validateMediaFile,
  type StorageBucket,
} from './storage';
import { putLocalMediaBlob } from './localMediaCache';
import type {
  ChatMessage,
  DirectConversationSummary,
  MediaCategory,
  MessageAttachment,
  MessageReaction,
  MessageType,
} from '../types/database';
import type {
  ContactSharePayload,
  PollPayload,
} from '../components/chat/MessageMediaAndReactions';

export const CHAT_PAGE_SIZE = 30;
export const MAX_MESSAGE_LENGTH = 4000;

export interface MessagesPageResult {
  messages: ChatMessage[];
  hasMore: boolean;
}

export function filterVisibleMessagesForUser(
  messages: ChatMessage[],
  currentUserId: string,
): ChatMessage[] {
  return messages.filter(
    (msg) => !msg.deleted_for_all && !(msg.deleted_by_users ?? []).includes(currentUserId),
  );
}

export async function openDirectConversation(targetUserId: string): Promise<string> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  const { data, error } = await supabase.rpc('open_or_create_direct_conversation', {
    p_target_user_id: targetUserId,
  });
  if (error || typeof data !== 'string') {
    throw new Error(error?.message ?? 'Unable to open direct conversation.');
  }
  return data;
}

export async function fetchDirectConversations(): Promise<DirectConversationSummary[]> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { data, error } = await supabase.rpc('get_my_direct_conversations');
  if (error) {
    throw new Error(error.message);
  }

  const rows = (data ?? []) as Array<
    Omit<DirectConversationSummary, 'unread_count'> & { unread_count: number | string }
  >;

  return Promise.all(
    rows.map(async (row) => {
      const avatarUrl = await resolvePrivateMediaUrl('avatars', row.other_avatar_url);
      return {
        ...row,
        unread_count: Number(row.unread_count ?? 0),
        other_avatar_url: avatarUrl,
      };
    }),
  );
}

export async function fetchMessagesPage(
  conversationId: string,
  options?: { beforeCreatedAt?: string; limit?: number },
): Promise<MessagesPageResult> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const pageSize = options?.limit ?? CHAT_PAGE_SIZE;
  let query = supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .eq('deleted_for_all', false)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (options?.beforeCreatedAt) {
    query = query.lt('created_at', options.beforeCreatedAt);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  const rawRows = (data ?? []) as ChatMessage[];
  const hasMore = rawRows.length > pageSize;
  const pageRows = hasMore ? rawRows.slice(0, pageSize) : rawRows;

  return {
    messages: pageRows.reverse(),
    hasMore,
  };
}

export async function sendDirectMessage(
  conversationId: string,
  senderId: string,
  rawBody: string,
  options?: {
    replyToId?: string | null;
    isSilent?: boolean;
  },
): Promise<ChatMessage> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const trimmed = rawBody.trim();
  if (!trimmed) {
    throw new Error('Message cannot be empty.');
  }
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
  }

  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      type: 'text',
      body: trimmed,
      reply_to_id: options?.replyToId ?? null,
      is_silent: Boolean(options?.isSilent),
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to send message.');
  }

  return data as ChatMessage;
}

export async function sendMediaMessage(params: {
  target: { conversationId?: string; groupId?: string; discussionThreadId?: string };
  senderId: string;
  file: File;
  caption?: string;
  replyToId?: string | null;
  forceVoice?: boolean;
  forceCircularVideo?: boolean;
  forceMusic?: boolean;
  durationSeconds?: number | null;
  qualityLabel?: string | null;
}): Promise<{ message: ChatMessage; attachment: MessageAttachment }> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const mode = params.forceVoice
    ? 'voice'
    : params.forceCircularVideo
    ? 'circular_video'
    : params.forceMusic
    ? 'music'
    : 'chat';

  const validation = validateMediaFile(params.file, mode);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Unsupported file.');
  }

  const category: MediaCategory = params.forceVoice
    ? 'voice'
    : params.forceCircularVideo
    ? 'circular_video'
    : params.forceMusic
    ? 'file'
    : validation.category;
  const bucket: StorageBucket = category === 'voice' ? 'voice-notes' : 'chat-media';
  const msgType: MessageType =
    category === 'photo'
      ? 'photo'
      : category === 'video'
      ? 'video'
      : category === 'circular_video'
      ? 'circular_video'
      : category === 'voice'
      ? 'voice'
      : category === 'document'
      ? 'document'
      : 'file';

  const uploaded = await uploadPrivateMedia(bucket, params.senderId, params.file, category);
  const bodyText = (params.caption || '').trim() || params.file.name || `[${msgType}]`;

  const { data: msgData, error: msgError } = await supabase
    .from('messages')
    .insert({
      conversation_id: params.target.conversationId ?? null,
      group_id: params.target.groupId ?? null,
      discussion_thread_id: params.target.discussionThreadId ?? null,
      sender_id: params.senderId,
      type: msgType,
      body: bodyText.slice(0, MAX_MESSAGE_LENGTH),
      reply_to_id: params.replyToId ?? null,
    })
    .select('*')
    .single();

  if (msgError || !msgData) {
    await deletePrivateMedia(bucket, uploaded.storagePath);
    throw new Error(msgError?.message ?? 'Failed to send media message.');
  }

  const { data: attData, error: attError } = await supabase
    .from('message_attachments')
    .insert({
      message_id: msgData.id,
      uploader_id: params.senderId,
      storage_bucket: bucket,
      storage_path: uploaded.storagePath,
      media_category: category,
      mime_type: uploaded.mimeType,
      file_name: uploaded.fileName,
      file_size_bytes: uploaded.fileSizeBytes,
      duration_seconds: params.durationSeconds ?? null,
      quality_label: params.qualityLabel ?? null,
    })
    .select('*')
    .single();

  if (attError || !attData) {
    await supabase.from('messages').update({ deleted_for_all: true }).eq('id', msgData.id);
    await deletePrivateMedia(bucket, uploaded.storagePath);
    throw new Error(attError?.message ?? 'Failed to register attachment.');
  }

  const [signedUrl] = await Promise.all([
    resolvePrivateMediaUrl(bucket, uploaded.storagePath),
    putLocalMediaBlob({
      bucket,
      storagePath: uploaded.storagePath,
      mediaCategory: category,
      mimeType: uploaded.mimeType,
      fileName: uploaded.fileName,
      blob: uploaded.file,
    }),
  ]);
  return {
    message: msgData as ChatMessage,
    attachment: { ...(attData as MessageAttachment), signed_url: signedUrl },
  };
}

export async function sendLocationMessage(params: {
  target: { conversationId?: string; groupId?: string; discussionThreadId?: string };
  senderId: string;
  lat: number;
  lng: number;
  label?: string;
  isLive?: boolean;
  liveUntil?: string | null;
  replyToId?: string | null;
  isSilent?: boolean;
}): Promise<ChatMessage> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  const cleanLabel = params.label?.trim() || `${params.lat.toFixed(5)}, ${params.lng.toFixed(5)}`;
  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: params.target.conversationId ?? null,
      group_id: params.target.groupId ?? null,
      discussion_thread_id: params.target.discussionThreadId ?? null,
      sender_id: params.senderId,
      type: 'location',
      body: cleanLabel.slice(0, MAX_MESSAGE_LENGTH),
      metadata: {
        lat: params.lat,
        lng: params.lng,
        label: params.label?.trim() || null,
        is_live: Boolean(params.isLive),
        live_until: params.liveUntil ?? null,
      },
      reply_to_id: params.replyToId ?? null,
      is_silent: Boolean(params.isSilent),
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to send location.');
  }
  return data as ChatMessage;
}

export async function sendPollMessage(params: {
  target: { conversationId?: string; groupId?: string; discussionThreadId?: string };
  senderId: string;
  poll: PollPayload;
  replyToId?: string | null;
  isSilent?: boolean;
}): Promise<ChatMessage> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  const cleanQuestion = params.poll.question.trim().slice(0, MAX_MESSAGE_LENGTH);
  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: params.target.conversationId ?? null,
      group_id: params.target.groupId ?? null,
      discussion_thread_id: params.target.discussionThreadId ?? null,
      sender_id: params.senderId,
      type: 'poll',
      body: cleanQuestion,
      metadata: {
        kind: 'poll',
        poll: params.poll,
      },
      reply_to_id: params.replyToId ?? null,
      is_silent: Boolean(params.isSilent),
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to send poll.');
  }
  return data as ChatMessage;
}

export async function sendContactShareMessage(params: {
  target: { conversationId?: string; groupId?: string; discussionThreadId?: string };
  senderId: string;
  contact: ContactSharePayload;
  replyToId?: string | null;
  isSilent?: boolean;
}): Promise<ChatMessage> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  const cleanLabel = (params.contact.display_name || `@${params.contact.username}`).slice(
    0,
    MAX_MESSAGE_LENGTH,
  );
  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: params.target.conversationId ?? null,
      group_id: params.target.groupId ?? null,
      discussion_thread_id: params.target.discussionThreadId ?? null,
      sender_id: params.senderId,
      type: 'text',
      body: cleanLabel,
      metadata: {
        kind: 'contact',
        contact: params.contact,
      },
      reply_to_id: params.replyToId ?? null,
      is_silent: Boolean(params.isSilent),
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to share contact.');
  }
  return data as ChatMessage;
}

const POLL_VOTES_PREFIX = 'semen.poll_votes.';

export function applyVoteToPollPayload(
  poll: PollPayload,
  voterId: string,
  selectedOptionIds: string[],
): PollPayload {
  const allowedSet = new Set(
    poll.allowsMultipleAnswers ? selectedOptionIds : selectedOptionIds.slice(0, 1),
  );
  return {
    ...poll,
    options: poll.options.map((opt) => {
      const filtered = opt.voterIds.filter((id) => id !== voterId);
      if (allowedSet.has(opt.id)) {
        filtered.push(voterId);
      }
      return {
        ...opt,
        voterIds: Array.from(new Set(filtered)),
      };
    }),
  };
}

export function getLocalPollVotes(itemId: string): Record<string, string[]> {
  try {
    const raw = window.localStorage.getItem(`${POLL_VOTES_PREFIX}${itemId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function saveLocalPollVote(itemId: string, userId: string, optionIds: string[]): void {
  try {
    const current = getLocalPollVotes(itemId);
    current[userId] = optionIds;
    window.localStorage.setItem(`${POLL_VOTES_PREFIX}${itemId}`, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export function hydratePollWithLocalVotes(itemId: string, poll: PollPayload): PollPayload {
  const localVotes = getLocalPollVotes(itemId);
  const entries = Object.entries(localVotes);
  if (entries.length === 0) return poll;
  let nextPoll = poll;
  for (const [uid, optIds] of entries) {
    if (Array.isArray(optIds)) {
      nextPoll = applyVoteToPollPayload(nextPoll, uid, optIds);
    }
  }
  return nextPoll;
}

export async function voteOnPollMessage(
  messageId: string,
  voterId: string,
  selectedOptionIds: string[],
  currentMetadata: Record<string, unknown> | null | undefined,
  currentPoll: PollPayload,
): Promise<PollPayload> {
  const effectiveIds = currentPoll.allowsMultipleAnswers
    ? selectedOptionIds
    : selectedOptionIds.slice(0, 1);
  saveLocalPollVote(messageId, voterId, effectiveIds);
  const nextPoll = applyVoteToPollPayload(currentPoll, voterId, effectiveIds);
  if (supabase) {
    await supabase
      .from('messages')
      .update({
        metadata: {
          ...(currentMetadata ?? {}),
          kind: 'poll',
          poll: nextPoll,
        },
      })
      .eq('id', messageId)
      .then(() => null, () => null);
  }
  return nextPoll;
}

export async function fetchAttachmentsForMessages(
  messageIds: string[],
): Promise<Map<string, MessageAttachment[]>> {
  const result = new Map<string, MessageAttachment[]>();
  if (!supabase || messageIds.length === 0) return result;

  const { data, error } = await supabase
    .from('message_attachments')
    .select('*')
    .in('message_id', messageIds);

  if (error || !data) return result;

  const hydrated = await Promise.all(
    (data as MessageAttachment[]).map(async (att) => {
      const bucket = (att.storage_bucket || 'chat-media') as StorageBucket;
      const signedUrl = await resolvePrivateMediaUrl(bucket, att.storage_path, {
        createdAt: att.created_at,
        isExpired: att.is_expired,
      });
      return { ...att, signed_url: signedUrl };
    }),
  );

  for (const att of hydrated) {
    if (!att.message_id) continue;
    const list = result.get(att.message_id) ?? [];
    list.push(att);
    result.set(att.message_id, list);
  }

  return result;
}

export async function fetchReactionsForMessages(
  messageIds: string[],
): Promise<Map<string, MessageReaction[]>> {
  const result = new Map<string, MessageReaction[]>();
  if (!supabase || messageIds.length === 0) return result;

  const { data, error } = await supabase
    .from('message_reactions')
    .select('*')
    .in('message_id', messageIds);

  if (error || !data) return result;

  for (const row of data as MessageReaction[]) {
    if (!row.message_id) continue;
    const list = result.get(row.message_id) ?? [];
    list.push(row);
    result.set(row.message_id, list);
  }
  return result;
}

export async function toggleMessageReaction(params: {
  messageId?: string;
  channelPostId?: string;
  userId: string;
  emoji: string;
  existingReactions: MessageReaction[];
}): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const existing = params.existingReactions.find(
    (r) => r.user_id === params.userId && r.emoji === params.emoji,
  );

  if (existing) {
    const { error } = await supabase
      .from('message_reactions')
      .delete()
      .eq('id', existing.id)
      .eq('user_id', params.userId);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await supabase.from('message_reactions').insert({
    message_id: params.messageId ?? null,
    channel_post_id: params.channelPostId ?? null,
    user_id: params.userId,
    emoji: params.emoji,
  });
  if (error) throw new Error(error.message);
}

export async function editMessageText(messageId: string, newBody: string): Promise<ChatMessage> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const trimmed = newBody.trim();
  if (!trimmed) throw new Error('Message cannot be empty.');
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
  }

  const { data, error } = await supabase
    .from('messages')
    .update({
      body: trimmed,
      is_edited: true,
      edited_at: new Date().toISOString(),
    })
    .eq('id', messageId)
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message ?? 'Unable to edit message.');
  return data as ChatMessage;
}

export async function deleteMessageForAll(messageId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('messages')
    .update({ deleted_for_all: true })
    .eq('id', messageId);
  if (error) throw new Error(error.message);
}

export async function deleteMessageForMe(
  message: ChatMessage,
  userId: string,
): Promise<ChatMessage> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const current = Array.isArray(message.deleted_by_users) ? message.deleted_by_users : [];
  if (current.includes(userId)) return message;
  const next = [...current, userId];

  const { data, error } = await supabase
    .from('messages')
    .update({ deleted_by_users: next })
    .eq('id', message.id)
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message ?? 'Unable to delete message.');
  return data as ChatMessage;
}

export async function setConversationMuted(
  conversationId: string,
  userId: string,
  muted: boolean,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('conversation_participants')
    .update({ is_muted: muted })
    .eq('conversation_id', conversationId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function markConversationRead(conversationId: string): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('mark_conversation_read', {
    p_conversation_id: conversationId,
  });
  if (error) {
    throw new Error(error.message);
  }
  return typeof data === 'string' ? data : null;
}

export function mergeMessagesChronological(
  existing: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const msg of existing) {
    byId.set(msg.id, msg);
  }
  for (const msg of incoming) {
    if (msg.deleted_for_all) {
      byId.delete(msg.id);
    } else {
      byId.set(msg.id, msg);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const timeDiff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });
}

export interface DirectThreadRealtimeHandlers {
  onMessageInsert: (message: ChatMessage) => void;
  onMessageUpdate: (message: ChatMessage) => void;
  onParticipantReadUpdate: (userId: string, lastReadAt: string | null) => void;
  onAuxChanged?: () => void;
  onStatusChange?: (status: string) => void;
}

export function subscribeToDirectThread(
  conversationId: string,
  handlers: DirectThreadRealtimeHandlers,
): () => void {
  if (!supabase) return () => {};
  const client = supabase;

  const channel: RealtimeChannel = client
    .channel(`direct-thread:${conversationId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        if (payload.new) {
          handlers.onMessageInsert(payload.new as ChatMessage);
        }
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        if (payload.new) {
          handlers.onMessageUpdate(payload.new as ChatMessage);
        }
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'conversation_participants',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        const row = payload.new as { user_id?: string; last_read_at?: string | null } | null;
        if (row?.user_id) {
          handlers.onParticipantReadUpdate(row.user_id, row.last_read_at ?? null);
        }
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'message_reactions',
      },
      () => {
        handlers.onAuxChanged?.();
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'message_attachments',
      },
      () => {
        handlers.onAuxChanged?.();
      },
    )
    .subscribe((status) => {
      handlers.onStatusChange?.(status);
    });

  return () => {
    void client.removeChannel(channel);
  };
}

export function subscribeToInboxEvents(
  userId: string,
  onInboxChanged: () => void,
): () => void {
  if (!supabase) return () => {};
  const client = supabase;

  const channel: RealtimeChannel = client
    .channel(`user-inbox:${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
      },
      () => {
        onInboxChanged();
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'conversations',
      },
      () => {
        onInboxChanged();
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'conversation_participants',
        filter: `user_id=eq.${userId}`,
      },
      () => {
        onInboxChanged();
      },
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

const CLEARED_AT_PREFIX = 'semen.cleared_at.';
const LOCAL_PIN_PREFIX = 'semen.pinned_msg.';

export function getClearedAtTimestamp(userId: string, scopeKey: string): string | null {
  try {
    return window.localStorage.getItem(`${CLEARED_AT_PREFIX}${userId}.${scopeKey}`);
  } catch {
    return null;
  }
}

export function setClearedAtTimestamp(userId: string, scopeKey: string, iso: string | null): void {
  try {
    if (iso) window.localStorage.setItem(`${CLEARED_AT_PREFIX}${userId}.${scopeKey}`, iso);
    else window.localStorage.removeItem(`${CLEARED_AT_PREFIX}${userId}.${scopeKey}`);
  } catch {
    // ignore storage errors
  }
}

export function filterMessagesAfterClear(
  messages: ChatMessage[],
  clearedAtIso: string | null,
): ChatMessage[] {
  if (!clearedAtIso) return messages;
  const threshold = new Date(clearedAtIso).getTime();
  if (!Number.isFinite(threshold)) return messages;
  return messages.filter((m) => new Date(m.created_at).getTime() > threshold);
}

export function getLocalPinnedMessageId(scopeKey: string): string | null {
  try {
    return window.localStorage.getItem(`${LOCAL_PIN_PREFIX}${scopeKey}`);
  } catch {
    return null;
  }
}

export function setLocalPinnedMessageId(scopeKey: string, msgId: string | null): void {
  try {
    if (msgId) window.localStorage.setItem(`${LOCAL_PIN_PREFIX}${scopeKey}`, msgId);
    else window.localStorage.removeItem(`${LOCAL_PIN_PREFIX}${scopeKey}`);
  } catch {
    // ignore
  }
}

export async function togglePinMessage(
  messageId: string,
  pinned: boolean,
  scopeKey: string,
): Promise<boolean> {
  setLocalPinnedMessageId(scopeKey, pinned ? messageId : null);
  if (!supabase) return true;
  const { error } = await supabase
    .from('messages')
    .update({ is_pinned: pinned })
    .eq('id', messageId);
  // Gracefully succeed with local fallback if peer message is blocked by sender-only RLS
  if (error) return false;
  return true;
}

export async function forwardChatMessage(params: {
  target: { conversationId?: string; groupId?: string };
  senderId: string;
  sourceMessage: ChatMessage;
  sourceAttachments?: MessageAttachment[];
}): Promise<ChatMessage> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { target, senderId, sourceMessage, sourceAttachments = [] } = params;

  const { data: msgData, error: msgError } = await supabase
    .from('messages')
    .insert({
      conversation_id: target.conversationId ?? null,
      group_id: target.groupId ?? null,
      sender_id: senderId,
      type: sourceMessage.type,
      body: sourceMessage.body,
      forwarded_from_id: sourceMessage.id,
      metadata: {
        ...(sourceMessage.metadata ?? {}),
        forwarded: true,
      },
    })
    .select('*')
    .single();

  if (msgError || !msgData) {
    throw new Error(msgError?.message ?? 'Failed to forward message.');
  }

  if (sourceAttachments.length > 0) {
    for (const att of sourceAttachments) {
      await supabase.from('message_attachments').insert({
        message_id: msgData.id,
        uploader_id: senderId,
        storage_bucket: att.storage_bucket,
        storage_path: att.storage_path,
        media_category: att.media_category,
        mime_type: att.mime_type,
        file_name: att.file_name,
        file_size_bytes: att.file_size_bytes,
        duration_seconds: att.duration_seconds,
        quality_label: att.quality_label,
      });
    }
  }

  return msgData as ChatMessage;
}

export async function archiveDirectConversation(conversationId: string, userId: string): Promise<void> {
  setClearedAtTimestamp(userId, `conv:${conversationId}`, new Date().toISOString());
  if (!supabase) return;
  const { error } = await supabase
    .from('conversation_participants')
    .update({ is_archived: true })
    .eq('conversation_id', conversationId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function setDirectConversationArchived(
  conversationId: string,
  userId: string,
  archived: boolean,
): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('conversation_participants')
    .update({ is_archived: archived })
    .eq('conversation_id', conversationId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function checkIsContact(ownerId: string, targetUserId: string): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase
    .from('contacts')
    .select('contact_user_id')
    .eq('owner_id', ownerId)
    .eq('contact_user_id', targetUserId)
    .maybeSingle();
  return Boolean(data);
}

export async function addUserToContacts(ownerId: string, targetUserId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('contacts').upsert(
    { owner_id: ownerId, contact_user_id: targetUserId },
    { onConflict: 'owner_id,contact_user_id' },
  );
  if (error) throw new Error(error.message);
}

export async function fetchConversationSharedAssets(conversationId: string): Promise<{
  messages: ChatMessage[];
  attachments: MessageAttachment[];
}> {
  if (!supabase) return { messages: [], attachments: [] };
  const { data: msgRows } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .eq('deleted_for_all', false)
    .order('created_at', { ascending: false })
    .limit(200);
  const messages = (msgRows ?? []) as ChatMessage[];
  const ids = messages.map((m) => m.id);
  if (ids.length === 0) return { messages, attachments: [] };
  const attMap = await fetchAttachmentsForMessages(ids);
  const attachments: MessageAttachment[] = [];
  for (const list of attMap.values()) {
    attachments.push(...list);
  }
  return { messages, attachments };
}

export async function fetchCommonGroupsForUsers(
  currentUserId: string,
  otherUserId: string,
): Promise<Array<{ id: string; name: string; avatar_url: string | null }>> {
  if (!supabase) return [];
  const [mineRes, theirsRes] = await Promise.all([
    supabase.from('group_members').select('group_id').eq('user_id', currentUserId).eq('status', 'active'),
    supabase.from('group_members').select('group_id').eq('user_id', otherUserId).eq('status', 'active'),
  ]);
  const myIds = new Set((mineRes.data ?? []).map((r) => r.group_id as string));
  const commonIds = (theirsRes.data ?? [])
    .map((r) => r.group_id as string)
    .filter((id) => myIds.has(id));
  if (commonIds.length === 0) return [];
  const { data: groups } = await supabase
    .from('groups')
    .select('id, name, avatar_url, is_discussion_group')
    .in('id', commonIds)
    .eq('is_discussion_group', false);
  const { resolvePrivateMediaUrl } = await import('./storage');
  return Promise.all(
    ((groups ?? []) as Array<{ id: string; name: string; avatar_url: string | null }>).map(async (g) => ({
      id: g.id,
      name: g.name,
      avatar_url: await resolvePrivateMediaUrl('avatars', g.avatar_url),
    })),
  );
}

export async function checkIsBlocked(blockerId: string, targetUserId: string): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase
    .from('blocks')
    .select('blocked_id')
    .eq('blocker_id', blockerId)
    .eq('blocked_id', targetUserId)
    .maybeSingle();
  return Boolean(data);
}

export async function blockDirectUser(blockerId: string, targetUserId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('blocks').upsert(
    { blocker_id: blockerId, blocked_id: targetUserId },
    { onConflict: 'blocker_id,blocked_id' },
  );
  if (error) throw new Error(error.message);
}

export async function unblockDirectUser(blockerId: string, targetUserId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('blocks')
    .delete()
    .eq('blocker_id', blockerId)
    .eq('blocked_id', targetUserId);
  if (error) throw new Error(error.message);
}


