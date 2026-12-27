import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  Copy,
  Edit2,
  Eye,
  Forward,
  Link2,
  Loader2,
  LogOut,
  MessageSquare,
  Pin,
  Radio,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  createChannelInviteLink,
  deleteChannelPost,
  enableChannelDiscussions,
  fetchChannelDetails,
  fetchChannelPosts,
  fetchOrCreateDiscussionThread,
  publishChannelPost,
  revokeChannelInviteLink,
  sendDiscussionComment,
  sendGroupMessage,
  subscribeToChannelPosts,
  subscribeToDiscussionThread,
  unsubscribeChannel,
  updateChannelInfo,
  updateChannelMemberAdmin,
  updateChannelMemberMuted,
  updateChannelPost,
  voteOnChannelPostPoll,
  type ChannelDetailsBundle,
  type ChannelListItem,
  type GroupListItem,
} from '../../lib/communities';
import {
  hydratePollWithLocalVotes,
  mergeMessagesChronological,
  sendDirectMessage,
  toggleMessageReaction,
} from '../../lib/chat';
import {
  compressImageToDataUrl,
  getChatWallpaper,
  setChatWallpaper,
  uploadCommunityAvatar,
  validateMediaFile,
} from '../../lib/storage';
import { loadExtendedSettingsPrefs } from '../../lib/settingsPrefs';
import {
  appendSavedMessage,
  loadScheduledItems,
  saveScheduledItems,
  type ScheduledChatItem,
} from '../../lib/telegramChat';
import { ChatHeaderMenu } from './ChatHeaderMenu';
import {
  AttachmentTrayPopover,
  HoldVoiceVideoButton,
  type AttachmentKind,
} from './ComposerExtras';
import { EmojiStickerPicker } from './EmojiStickerPicker';
import { ForwardTargetModal } from './MessageActionModal';
import {
  MessageAttachmentsView,
  MessageContactCard,
  MessageLocationCard,
  MessagePollCard,
  MessageReactionsBar,
  extractContactSharePayload,
  extractLocationPayload,
  extractPollPayload,
  type ContactSharePayload,
  type PollPayload,
} from './MessageMediaAndReactions';
import { RichFormattedText } from './RichFormattedText';
import { SharedContentTabs } from './SharedContentTabs';
import {
  InChatSearchBar,
  ScheduleMessageModal,
  ScrollToBottomButton,
} from './TelegramOverlays';
import { UserProfileModal } from '../UserProfileModal';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';
import type {
  AppRole,
  ChannelPost,
  ChatMessage,
  DirectConversationSummary,
  MessageAttachment,
  MessageReaction,
  Profile,
  UserSettings,
} from '../../types/database';

interface ChannelPanelProps {
  channelId: string;
  currentUserId: string;
  appRole: AppRole;
  userSettings?: UserSettings | null;
  forwardConversations?: DirectConversationSummary[];
  forwardGroups?: GroupListItem[];
  onBack?: () => void;
  onUnsubscribed: () => void;
  onChannelUpdated?: () => void;
  onStartChat?: (userId: string) => void;
}

export const ChannelPanel: React.FC<ChannelPanelProps> = ({
  channelId,
  currentUserId,
  appRole,
  userSettings = null,
  forwardConversations = [],
  forwardGroups = [],
  onBack,
  onUnsubscribed,
  onChannelUpdated,
  onStartChat,
}) => {
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
  const scopeKey = `channel:${channelId}`;
  const extendedPrefs = loadExtendedSettingsPrefs(currentUserId);

  const [details, setDetails] = useState<ChannelDetailsBundle | null>(null);
  const [posts, setPosts] = useState<ChannelPost[]>([]);
  const [attachments, setAttachments] = useState<Map<string, MessageAttachment[]>>(new Map());
  const [reactions, setReactions] = useState<Map<string, MessageReaction[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [showInfo, setShowInfo] = useState(false);
  const [showSubscribersAdmin, setShowSubscribersAdmin] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [newlyArrivedPostIds, setNewlyArrivedPostIds] = useState<Set<string>>(() => new Set());
  const [inspectProfile, setInspectProfile] = useState<{ userId: string; profile?: Profile | null } | null>(null);
  const [customWallpaper, setCustomWallpaper] = useState<string | null>(() => getChatWallpaper(scopeKey));

  // Composer state
  const [postBody, setPostBody] = useState('');
  const [postFile, setPostFile] = useState<File | null>(null);
  const [postFileMode, setPostFileMode] = useState<'auto' | 'voice' | 'circular_video' | 'music'>('auto');
  const [commentsEnabled, setCommentsEnabled] = useState(true);
  const [publishing, setPublishing] = useState(false);

  // Telegram channel features: Search, Silent Broadcast, Scheduled Posts, Edit Post, Forward Post
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editPostDraft, setEditPostDraft] = useState('');
  const [savingPostEdit, setSavingPostEdit] = useState(false);
  const [forwardPost, setForwardPost] = useState<ChannelPost | null>(null);
  const [sendSilent, setSendSilent] = useState(false);
  const [silentPostIds, setSilentPostIds] = useState<Set<string>>(() => new Set());
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduledItems, setScheduledItems] = useState<ScheduledChatItem[]>(() => loadScheduledItems(scopeKey));

  // Discussion thread drawer state
  const [activeCommentPost, setActiveCommentPost] = useState<ChannelPost | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [comments, setComments] = useState<ChatMessage[]>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const postTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [bundle, feed] = await Promise.all([
        fetchChannelDetails(channelId),
        fetchChannelPosts(channelId),
      ]);
      setDetails(bundle);
      setPosts(feed.posts);
      setAttachments(feed.attachments);
      setReactions(feed.reactions);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoading(false);
    }
  }, [channelId, showToast, t.common.errorGeneric]);

  useEffect(() => {
    setShowInfo(false);
    setShowSubscribersAdmin(false);
    setActiveCommentPost(null);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveMatchIdx(0);
    setEditingPostId(null);
    setEditPostDraft('');
    setForwardPost(null);
    setScheduleModalOpen(false);
    setScheduledItems(loadScheduledItems(scopeKey));
    setCustomWallpaper(getChatWallpaper(scopeKey));
    setNewlyArrivedPostIds(new Set());
    void loadAll();
  }, [channelId, scopeKey, loadAll]);

  useEffect(() => {
    const unsubscribe = subscribeToChannelPosts(channelId, () => {
      void fetchChannelPosts(channelId)
        .then((feed) => {
          setPosts(feed.posts);
          setAttachments(feed.attachments);
          setReactions(feed.reactions);
        })
        .catch(() => null);
    });
    return unsubscribe;
  }, [channelId]);

  const myMember = useMemo(
    () => details?.members.find((m) => m.user_id === currentUserId) ?? null,
    [details, currentUserId],
  );
  const isCreator = details?.channel.creator_id === currentUserId;
  const isStaff = appRole === 'owner' || appRole === 'admin';
  const canPost = Boolean(isCreator || isStaff || (myMember?.is_admin && myMember.permissions?.can_post));
  const canEdit = Boolean(isCreator || isStaff || (myMember?.is_admin && myMember.permissions?.can_edit));
  const canDelete = Boolean(isCreator || isStaff || (myMember?.is_admin && myMember.permissions?.can_delete));
  const canManageAdmins = Boolean(isCreator || isStaff || (myMember?.is_admin && myMember.permissions?.can_manage_admins));
  const canManageDiscussions = Boolean(
    isCreator || isStaff || (myMember?.is_admin && myMember.permissions?.can_manage_discussions),
  );

  const handleChannelAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !(isCreator || isStaff || canManageAdmins)) return;
    const check = validateMediaFile(file, 'image');
    if (!check.valid) {
      showToast(check.error ?? t.chats.fileSizeExceeded, 'error');
      return;
    }
    setUploadingAvatar(true);
    try {
      const { storagePath } = await uploadCommunityAvatar(currentUserId, 'channel', channelId, file);
      await updateChannelInfo(channelId, { avatar_url: storagePath });
      showToast(t.common.savedSuccess, 'success');
      await loadAll();
      onChannelUpdated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handlePickPostFile = (file: File, kind: AttachmentKind) => {
    const context = kind === 'photo' ? 'image' : kind === 'video' ? 'video' : kind === 'music' ? 'music' : 'chat';
    const v = validateMediaFile(file, context);
    if (!v.valid) {
      showToast(v.error ?? t.chats.fileSizeExceeded, 'error');
      return;
    }
    setPostFile(file);
    setPostFileMode(kind === 'music' ? 'music' : 'auto');
  };

  const handleSendRecordedPost = async (
    file: File,
    mode: 'voice' | 'circular_video',
    _durationSec: number,
  ) => {
    if (publishing || !canPost) return;
    setPublishing(true);
    try {
      const created = await publishChannelPost({
        channelId,
        authorId: currentUserId,
        body: '',
        commentsEnabled,
        file,
        fileMode: mode,
      });
      setNewlyArrivedPostIds((prev) => new Set(prev).add(created.id));
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleSendLocationPost = async (
    lat: number,
    lng: number,
    label?: string,
    options?: { isLive?: boolean; liveUntil?: string | null },
  ) => {
    if (publishing || !canPost) return;
    setPublishing(true);
    try {
      const created = await publishChannelPost({
        channelId,
        authorId: currentUserId,
        body: label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        commentsEnabled,
        location: {
          lat,
          lng,
          label,
          isLive: options?.isLive,
          liveUntil: options?.liveUntil,
        },
      });
      setNewlyArrivedPostIds((prev) => new Set(prev).add(created.id));
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleSendPollPost = async (poll: PollPayload) => {
    if (publishing || !canPost) return;
    setPublishing(true);
    try {
      const created = await publishChannelPost({
        channelId,
        authorId: currentUserId,
        body: poll.question,
        commentsEnabled,
        poll,
      });
      setNewlyArrivedPostIds((prev) => new Set(prev).add(created.id));
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleSendContactPost = async (contact: ContactSharePayload) => {
    if (publishing || !canPost) return;
    setPublishing(true);
    try {
      const created = await publishChannelPost({
        channelId,
        authorId: currentUserId,
        body: contact.display_name || `@${contact.username}`,
        commentsEnabled,
        contact,
      });
      setNewlyArrivedPostIds((prev) => new Set(prev).add(created.id));
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleVotePollPost = async (post: ChannelPost, selectedOptionIds: string[]) => {
    const rawPoll = extractPollPayload(post.post_type, post.poll_data);
    if (!rawPoll) return;
    const hydrated = hydratePollWithLocalVotes(post.id, rawPoll);
    const nextPoll = await voteOnChannelPostPoll(post.id, currentUserId, selectedOptionIds, hydrated);
    setPosts((curr) =>
      curr.map((p) =>
        p.id === post.id ? { ...p, poll_data: { kind: 'poll', poll: nextPoll } } : p,
      ),
    );
  };

  const publishTextImmediately = useCallback(
    async (text: string, silentFlag = false) => {
      const clean = text.trim();
      if (!clean || !canPost) return;
      const created = await publishChannelPost({
        channelId,
        authorId: currentUserId,
        body: clean,
        commentsEnabled,
      });
      if (silentFlag) {
        setSilentPostIds((prev) => new Set(prev).add(created.id));
      }
      setNewlyArrivedPostIds((prev) => new Set(prev).add(created.id));
      await loadAll();
    },
    [canPost, channelId, commentsEnabled, currentUserId, loadAll],
  );

  // Due scheduled post delivery ticker
  useEffect(() => {
    if (scheduledItems.length === 0 || !canPost) return;
    const tick = async () => {
      const now = Date.now();
      const due = scheduledItems.filter((item) => new Date(item.scheduledFor).getTime() <= now);
      if (due.length === 0) return;
      const remaining = scheduledItems.filter((item) => new Date(item.scheduledFor).getTime() > now);
      setScheduledItems(remaining);
      saveScheduledItems(scopeKey, remaining);
      for (const item of due) {
        await publishTextImmediately(item.body, item.isSilent).catch(() => null);
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 2000);
    return () => window.clearInterval(timer);
  }, [canPost, publishTextImmediately, scheduledItems, scopeKey]);

  const handlePublish = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (publishing || (!postBody.trim() && !postFile)) return;
    const silentUsed = sendSilent;
    setPublishing(true);
    try {
      const created = await publishChannelPost({
        channelId,
        authorId: currentUserId,
        body: postBody,
        commentsEnabled,
        file: postFile,
        fileMode: postFileMode === 'auto' ? undefined : postFileMode,
      });
      if (silentUsed) {
        setSilentPostIds((prev) => new Set(prev).add(created.id));
      }
      setNewlyArrivedPostIds((prev) => new Set(prev).add(created.id));
      setPostBody('');
      setPostFile(null);
      setPostFileMode('auto');
      setSendSilent(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const applyPostFormat = (prefix: string, suffix: string) => {
    const el = postTextareaRef.current;
    if (!el) {
      setPostBody((prev) => `${prev}${prefix}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? postBody.length;
    const end = el.selectionEnd ?? postBody.length;
    const selected = postBody.slice(start, end);
    const wrapped = `${prefix}${selected || 'text'}${suffix}`;
    const next = postBody.slice(0, start) + wrapped + postBody.slice(end);
    setPostBody(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = selected ? start + wrapped.length : start + prefix.length;
      el.setSelectionRange(cursor, selected ? cursor : cursor + 4);
    });
  };

  const handleSavePostEdit = async (post: ChannelPost) => {
    const trimmed = editPostDraft.trim();
    if (!trimmed || savingPostEdit) return;
    setSavingPostEdit(true);
    try {
      await updateChannelPost(post.id, { body: trimmed });
      setEditingPostId(null);
      setEditPostDraft('');
      await loadAll();
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setSavingPostEdit(false);
    }
  };

  const handleForwardPostToTarget = async (target: {
    conversationId?: string;
    groupId?: string;
    label: string;
  }) => {
    if (!forwardPost || !details) return;
    const post = forwardPost;
    setForwardPost(null);
    const channelLabel = details.channel.name;
    const bodyText = `[${channelLabel}]\n${post.body || post.post_type}`.trim();

    try {
      if (target.conversationId) {
        await sendDirectMessage(target.conversationId, currentUserId, bodyText);
      } else if (target.groupId) {
        await sendGroupMessage(target.groupId, currentUserId, bodyText);
      }
      showToast(t.chats.forwardedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleSavePostToSavedMessages = () => {
    if (!forwardPost || !details) return;
    appendSavedMessage(
      currentUserId,
      forwardPost.body || forwardPost.post_type,
      details.channel.name,
    );
    setForwardPost(null);
    showToast(t.chats.savedToSavedMessages, 'success');
  };

  useEffect(() => {
    if (!activeCommentPost || !activeThreadId) return;
    const unsubscribe = subscribeToDiscussionThread(activeThreadId, (incoming) => {
      setComments((curr) => mergeMessagesChronological(curr, [incoming]));
    });
    return unsubscribe;
  }, [activeCommentPost, activeThreadId]);

  const handleOpenComments = async (post: ChannelPost) => {
    if (!details) return;
    setActiveCommentPost(post);
    setLoadingComments(true);
    try {
      let dg = details.discussionGroup;
      if (!dg && canManageDiscussions) {
        dg = await enableChannelDiscussions(details.channel);
        await loadAll();
      }
      if (!dg) {
        setActiveThreadId(null);
        setComments([]);
        return;
      }
      const res = await fetchOrCreateDiscussionThread(post.id);
      setActiveThreadId(res.thread?.id ?? null);
      setComments(res.comments);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoadingComments(false);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThreadId || !commentDraft.trim()) return;
    try {
      const msg = await sendDiscussionComment(activeThreadId, currentUserId, commentDraft);
      setComments((curr) => [...curr, msg]);
      setCommentDraft('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const allChannelAttachments = useMemo(
    () => Array.from(attachments.values()).flat(),
    [attachments],
  );

  const channelTextSources = useMemo(
    () =>
      posts.map((p) => ({
        id: p.id,
        body: p.body,
        created_at: p.published_at || p.created_at,
        type: p.post_type,
        poll_data: p.poll_data,
      })),
    [posts],
  );

  const pinnedPost = useMemo(
    () => posts.find((p) => p.is_pinned) ?? null,
    [posts],
  );

  const searchMatchIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchOpen || !q) return [];
    return posts.filter((p) => p.body && p.body.toLowerCase().includes(q)).map((p) => p.id);
  }, [posts, searchOpen, searchQuery]);

  const activeSearchPostId =
    searchMatchIds.length > 0 ? searchMatchIds[activeMatchIdx % searchMatchIds.length] : null;

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery, searchOpen]);

  useEffect(() => {
    if (!activeSearchPostId) return;
    document.getElementById(`ch-post-${activeSearchPostId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeSearchPostId]);

  const handleToggleMute = () => {
    if (!myMember) return;
    void updateChannelMemberMuted(channelId, currentUserId, !myMember.is_muted)
      .then(loadAll)
      .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
  };

  const handleLeaveChannel = () => {
    void unsubscribeChannel(channelId, currentUserId)
      .then(onUnsubscribed)
      .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
  };

  const handlePickWallpaper = async (file: File) => {
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setChatWallpaper(scopeKey, dataUrl);
      setCustomWallpaper(dataUrl);
      showToast(t.chats.wallpaperUpdated, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleResetWallpaper = () => {
    setChatWallpaper(scopeKey, null);
    setCustomWallpaper(null);
    showToast(t.chats.wallpaperUpdated, 'success');
  };

  const handleShareChannel = () => {
    const activeInv = details?.invites.find((inv) => !inv.is_revoked);
    const shareText = activeInv
      ? `${window.location.origin}/app/chats?invite=${activeInv.token}`
      : details?.channel.handle
      ? `${window.location.origin}/app/chats?tab=channels&ch=${channelId} (@${details.channel.handle})`
      : `${window.location.origin}/app/chats?tab=channels&ch=${channelId}`;
    void navigator.clipboard?.writeText(shareText);
    showToast(t.chats.shareLinkCopied, 'success');
  };

  if (loading && !details) {
    return (
      <div className="h-full p-10 flex items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
        <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
        <span>{t.common.loading}</span>
      </div>
    );
  }

  if (!details) return null;

  const activeInvite = details.invites.find((inv) => !inv.is_revoked) ?? null;

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden relative">
      {/* Telegram Latest Floating Liquid Glass Channel Header: Photo + Name + Subscriber Count + 3-Dot Pill */}
      <header className="sticky top-0 z-20 px-3 py-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/55 to-transparent backdrop-blur-[2px] shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {(onBack || showInfo) && (
            <button
              type="button"
              onClick={() => {
                if (showInfo) setShowInfo(false);
                else onBack?.();
              }}
              aria-label={t.chats.backToChats}
              className="w-10 h-10 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-[18px] h-[18px] rtl:rotate-180" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            className="mx-auto h-11 ps-1.5 pe-4 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm flex items-center gap-2.5 min-w-0 max-w-[calc(100%-3rem)] text-start cursor-pointer group hover:bg-[var(--bg-surface-elevated)] transition-colors"
          >
            <div className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center overflow-hidden shrink-0">
              {details.channel.avatar_url ? (
                <img src={details.channel.avatar_url} alt={details.channel.name} className="w-full h-full object-cover" />
              ) : (
                <Radio className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-[13.5px] font-bold truncate leading-tight group-hover:text-[var(--accent)] transition-colors">
                {details.channel.name}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] font-mono-num truncate mt-0.5 leading-none">
                {details.members.length} {t.chats.channelSubscribersLabel}
              </p>
            </div>
          </button>
        </div>

        <ChatHeaderMenu
          mode="channel"
          isMuted={Boolean(myMember?.is_muted)}
          hasCustomWallpaper={Boolean(customWallpaper)}
          onToggleMute={handleToggleMute}
          onSearchMessages={() => setSearchOpen((v) => !v)}
          onPickWallpaperFile={(file) => void handlePickWallpaper(file)}
          onResetWallpaper={handleResetWallpaper}
          onDeleteOrLeave={handleLeaveChannel}
        />
      </header>

      {!showInfo && searchOpen && (
        <InChatSearchBar
          query={searchQuery}
          onChangeQuery={setSearchQuery}
          matchCount={searchMatchIds.length}
          activeMatchIdx={activeMatchIdx}
          onPrevMatch={() =>
            setActiveMatchIdx((i) => (i <= 0 ? Math.max(0, searchMatchIds.length - 1) : i - 1))
          }
          onNextMatch={() =>
            setActiveMatchIdx((i) => (i >= searchMatchIds.length - 1 ? 0 : i + 1))
          }
          onClose={() => {
            setSearchOpen(false);
            setSearchQuery('');
          }}
        />
      )}

      {!showInfo && pinnedPost && (
        <div className="mx-3 mb-1 px-3.5 py-2 rounded-2xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/88 border border-[var(--border-hairline)] shadow-sm flex items-center justify-between gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => {
              document.getElementById(`ch-post-${pinnedPost.id}`)?.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
              });
            }}
            className="flex items-center gap-2 min-w-0 text-start flex-1 cursor-pointer hover:text-[var(--accent)]"
          >
            <Pin className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="font-semibold text-[var(--accent)] shrink-0">{t.chats.pinnedPostBadge}:</span>
            <span className="truncate text-[var(--text-secondary)]">
              {pinnedPost.body || pinnedPost.post_type}
            </span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                void updateChannelPost(pinnedPost.id, { is_pinned: false })
                  .then(loadAll)
                  .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
              }}
              aria-label={t.chats.unpinPost}
              className="p-1 rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {showInfo ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 max-w-2xl mx-auto w-full">
          {/* Channel Profile Hero: Photo + Name + Subscriber Count */}
          <div className="flex flex-col items-center text-center gap-2.5 pt-2">
            <div className="relative">
              <div className="w-24 h-24 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center overflow-hidden shadow-md border-2 border-[var(--border-hairline)]">
                {details.channel.avatar_url ? (
                  <img src={details.channel.avatar_url} alt={details.channel.name} className="w-full h-full object-cover" />
                ) : (
                  <Radio className="w-10 h-10" />
                )}
              </div>
              {(isCreator || isStaff || canManageAdmins) && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleChannelAvatarUpload}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    title={t.chats.changeChannelAvatar}
                    className="absolute bottom-0 end-0 w-8 h-8 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white flex items-center justify-center shadow-md cursor-pointer"
                  >
                    {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
            </div>
            <div>
              <h3 className="font-display text-xl font-bold">{details.channel.name}</h3>
              <p className="text-xs text-[var(--text-muted)] font-mono-num mt-0.5">
                {details.members.length} {t.chats.channelSubscribersLabel}
              </p>
            </div>
          </div>

          {/* 4-Button Row Below Photo & Above Description: Mute · Discuss · Share · Leave */}
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={handleToggleMute}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1.5 rounded-2xl glass-panel hover:bg-[var(--bg-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              {myMember?.is_muted ? (
                <BellOff className="w-5 h-5 text-amber-500" />
              ) : (
                <Bell className="w-5 h-5 text-[var(--accent)]" />
              )}
              <span>{myMember?.is_muted ? t.chats.actionUnmute : t.chats.actionMute}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const discussable = posts.find((p) => p.comments_enabled) ?? posts[0];
                if (discussable) {
                  setShowInfo(false);
                  void handleOpenComments(discussable);
                } else {
                  setShowInfo(false);
                }
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1.5 rounded-2xl glass-panel hover:bg-[var(--bg-subtle)] text-[11.5px] font-semibold text-[var(--accent)] cursor-pointer transition-colors"
            >
              <MessageSquare className="w-5 h-5" />
              <span>{t.chats.actionDiscuss}</span>
            </button>

            <button
              type="button"
              onClick={handleShareChannel}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1.5 rounded-2xl glass-panel hover:bg-[var(--bg-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <Share2 className="w-5 h-5 text-[var(--accent)]" />
              <span>{t.chats.actionShare}</span>
            </button>

            <button
              type="button"
              onClick={handleLeaveChannel}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-1.5 rounded-2xl glass-panel hover:bg-rose-500/10 text-[11.5px] font-semibold text-rose-500 cursor-pointer transition-colors"
            >
              <LogOut className="w-5 h-5" />
              <span>{t.chats.actionLeave}</span>
            </button>
          </div>

          {/* Description & Invite Link Card */}
          <div className="glass-panel rounded-2xl p-4 space-y-3 text-xs">
            {details.channel.description && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.channelDescLabel}</div>
                <p dir="auto" className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                  {details.channel.description}
                </p>
              </div>
            )}

            <div className={`space-y-2 ${details.channel.description ? 'pt-2.5 border-t border-[var(--border-hairline)]' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>{t.chats.inviteLinksHeading}</span>
                </span>
                {canManageAdmins && (
                  <button
                    type="button"
                    onClick={() => {
                      void createChannelInviteLink(channelId, currentUserId)
                        .then(loadAll)
                        .catch((err) => showToast(err.message, 'error'));
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer"
                  >
                    {t.chats.createInviteLink}
                  </button>
                )}
              </div>

              {activeInvite ? (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-subtle)]">
                  <span className="font-mono-num text-[var(--accent)] truncate" dir="ltr">
                    {activeInvite.token}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(activeInvite.token);
                        showToast(t.chats.copiedToken, 'success');
                      }}
                      className="px-2 py-1 rounded-lg bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-subtle-hover)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{t.chats.copyToken}</span>
                    </button>
                    {canManageAdmins && (
                      <button
                        type="button"
                        onClick={() => {
                          void revokeChannelInviteLink(activeInvite.id)
                            .then(loadAll)
                            .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                        }}
                        className="px-2 py-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        {t.chats.revokeInviteLink}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleShareChannel}
                  className="w-full p-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)] flex items-center justify-between gap-2 text-start cursor-pointer"
                >
                  <span className="font-mono-num text-[var(--accent)] truncate" dir="ltr">
                    {details.channel.handle ? `@${details.channel.handle}` : channelId}
                  </span>
                  <Copy className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                </button>
              )}
            </div>
          </div>

          {/* Channel Shared Tabs: Media · Files · Links · Music · Poll */}
          <div className="glass-panel rounded-2xl p-4">
            <SharedContentTabs
              availableTabs={['media', 'files', 'links', 'music', 'poll']}
              attachments={allChannelAttachments}
              textSources={channelTextSources}
            />
          </div>

          {/* Collapsible Subscribers Admin Management (Admins only) */}
          {canManageAdmins && (
            <div className="glass-panel rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowSubscribersAdmin((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold cursor-pointer hover:bg-[var(--bg-subtle)]"
              >
                <span>
                  {t.chats.groupMembersTitle} ({details.members.length})
                </span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showSubscribersAdmin ? 'rotate-180' : ''}`} />
              </button>
              {showSubscribersAdmin && (
                <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                  {details.members.map((m) => (
                    <div key={m.user_id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setInspectProfile({ userId: m.user_id, profile: m.profile ?? null })}
                        className="flex items-center gap-2 text-start cursor-pointer hover:text-[var(--accent)] hover:underline"
                      >
                        <span className="font-semibold">
                          {m.profile?.display_name || m.profile?.username || m.user_id.slice(0, 8)}
                        </span>
                        {m.is_admin && <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />}
                      </button>
                      {m.user_id !== currentUserId && m.user_id !== details.channel.creator_id && (
                        <button
                          type="button"
                          onClick={() => {
                            void updateChannelMemberAdmin(channelId, m.user_id, !m.is_admin)
                              .then(loadAll)
                              .catch((err) => showToast(err.message, 'error'));
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          {m.is_admin ? t.chats.demoteAdmin : t.chats.promoteAdmin}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            ref={feedContainerRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
              setShowScrollBottom(distFromBottom > 180);
            }}
            style={
              customWallpaper
                ? {
                    backgroundImage: `url(${customWallpaper})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5"
          >
            {posts.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[var(--text-secondary)] gap-2">
                <Radio className="w-8 h-8 text-[var(--accent)]" />
                <p>{t.chats.noMessagesYet}</p>
              </div>
            ) : (
              <div className="max-w-2xl mx-auto space-y-4">
                {posts.map((post) => {
                  const postAtts = attachments.get(post.id) ?? [];
                  const postReacts = reactions.get(post.id) ?? [];
                  const isActiveSearchMatch = post.id === activeSearchPostId;
                  const isSilentPost = silentPostIds.has(post.id);
                  const isEditingThis = editingPostId === post.id;

                  return (
                    <article
                      key={post.id}
                      id={`ch-post-${post.id}`}
                      className={`backdrop-blur-xl bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] rounded-[22px] shadow-sm overflow-hidden transition-all ${
                        isActiveSearchMatch ? 'ring-2 ring-amber-400' : ''
                      }`}
                    >
                      <div className="p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                          <div className="flex items-center gap-2 flex-wrap">
                            {post.is_pinned && (
                              <span className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold">
                                <Pin className="w-3 h-3" />
                                <span>{t.chats.pinnedPostBadge}</span>
                              </span>
                            )}
                            <span className="font-mono-num">
                              {new Date(post.published_at).toLocaleString(locale, {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 font-mono-num text-[11px]"
                              title={t.chats.viewsSuffix}
                            >
                              <Eye className="w-3 h-3" />
                              <span>{post.view_count}</span>
                            </span>
                            {isSilentPost && (
                              <BellOff className="w-3 h-3 text-[var(--text-muted)]" />
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setForwardPost(post)}
                              title={t.chats.forwardMessage}
                              aria-label={t.chats.forwardMessage}
                              className="p-1 rounded-lg hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer transition-colors"
                            >
                              <Forward className="w-3.5 h-3.5" />
                            </button>
                            {canEdit && post.body && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPostId(post.id);
                                  setEditPostDraft(post.body);
                                }}
                                title={t.chats.editPost}
                                aria-label={t.chats.editPost}
                                className="p-1 rounded-lg hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] cursor-pointer transition-colors"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  void updateChannelPost(post.id, { is_pinned: !post.is_pinned })
                                    .then(loadAll)
                                    .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                                }}
                                className="hover:text-[var(--accent)] cursor-pointer"
                              >
                                {post.is_pinned ? t.chats.unpinPost : t.chats.pinPost}
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => {
                                  void deleteChannelPost(post.id)
                                    .then(loadAll)
                                    .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                                }}
                                className="text-rose-500 hover:underline cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <MessageAttachmentsView
                          attachments={postAtts}
                          videoAutoplay={userSettings?.video_autoplay ?? false}
                          voicePlaybackSpeed={Number(userSettings?.voice_playback_speed ?? 1)}
                          userSettings={userSettings}
                        />

                        {isEditingThis ? (
                          <div className="space-y-2">
                            <textarea
                              rows={3}
                              dir="auto"
                              value={editPostDraft}
                              onChange={(e) => setEditPostDraft(e.target.value)}
                              className="app-input w-full p-2.5 rounded-xl text-sm resize-y"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPostId(null);
                                  setEditPostDraft('');
                                }}
                                className="h-8 px-3 rounded-xl border border-[var(--border-hairline)] text-xs font-medium cursor-pointer"
                              >
                                {t.common.cancel}
                              </button>
                              <button
                                type="button"
                                disabled={savingPostEdit || !editPostDraft.trim()}
                                onClick={() => void handleSavePostEdit(post)}
                                className="h-8 px-3 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                              >
                                {savingPostEdit ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                <span>{t.common.save}</span>
                              </button>
                            </div>
                          </div>
                        ) : (() => {
                          const loc = extractLocationPayload(post.post_type, post.poll_data, post.body);
                          if (loc) {
                            return <MessageLocationCard location={loc} />;
                          }
                          const poll = extractPollPayload(post.post_type, post.poll_data);
                          if (poll) {
                            return (
                              <MessagePollCard
                                poll={hydratePollWithLocalVotes(post.id, poll)}
                                currentUserId={currentUserId}
                                onVote={(selectedIds) => void handleVotePollPost(post, selectedIds)}
                              />
                            );
                          }
                          const sharedContact = extractContactSharePayload(post.poll_data);
                          if (sharedContact) {
                            return (
                              <MessageContactCard
                                contact={sharedContact}
                                onInspectContact={(c) =>
                                  setInspectProfile({
                                    userId: c.user_id,
                                    profile: details.profilesMap.get(c.user_id) ?? null,
                                  })
                                }
                              />
                            );
                          }
                          return (
                            post.body && (
                              <p dir="auto" className="text-sm whitespace-pre-wrap leading-relaxed">
                                <RichFormattedText
                                  text={post.body}
                                  isIncomingNew={newlyArrivedPostIds.has(post.id)}
                                  searchHighlight={searchOpen ? searchQuery : ''}
                                />
                              </p>
                            )
                          );
                        })()}

                        <MessageReactionsBar
                          reactions={postReacts}
                          currentUserId={currentUserId}
                          allowInlinePicker
                          onToggleEmoji={(emoji) => {
                            void toggleMessageReaction({
                              channelPostId: post.id,
                              userId: currentUserId,
                              emoji,
                              existingReactions: postReacts,
                            })
                              .then(loadAll)
                              .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                          }}
                        />
                      </div>

                      {post.comments_enabled && (
                        <button
                          type="button"
                          onClick={() => void handleOpenComments(post)}
                          className="w-full px-4 py-2.5 border-t border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]/70 flex items-center justify-between text-xs font-semibold text-[var(--accent)] cursor-pointer transition-colors"
                        >
                          <span className="inline-flex items-center gap-2">
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>{t.chats.openComments}</span>
                          </span>
                          <span className="font-mono-num text-[var(--text-muted)]">→</span>
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <ScrollToBottomButton
            visible={showScrollBottom}
            onClick={() =>
              feedContainerRef.current?.scrollTo({
                top: feedContainerRef.current.scrollHeight,
                behavior: 'smooth',
              })
            }
          />

          {canPost && (
            <form
              onSubmit={(e) => void handlePublish(e)}
              className="px-2.5 sm:px-4 pb-3 pt-1.5 bg-gradient-to-t from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/45 to-transparent space-y-2 shrink-0"
            >
              {postFile && (
                <div className="flex items-center justify-between px-3.5 py-2 rounded-2xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/90 border border-[var(--border-hairline)] shadow-sm text-xs">
                  <span className="truncate">{postFile.name}</span>
                  <button type="button" onClick={() => setPostFile(null)} className="cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex items-end gap-2">
                <div className="flex-1 flex items-end gap-1 rounded-[26px] backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/15 px-1.5 py-1 shadow-sm transition-all">
                  <AttachmentTrayPopover
                    disabled={publishing}
                    onPickFile={handlePickPostFile}
                    onSendLocation={handleSendLocationPost}
                    onSendPoll={handleSendPollPost}
                    onSendContact={handleSendContactPost}
                  />
                  <textarea
                    ref={postTextareaRef}
                    rows={1}
                    dir="auto"
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    onKeyDown={(e) => {
                      if (extendedPrefs.chat.send_by_enter && e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handlePublish();
                      }
                    }}
                    placeholder={t.chats.publishPostPlaceholder}
                    className="flex-1 min-h-[38px] max-h-28 px-2 py-2 bg-transparent text-sm focus:outline-none resize-none"
                  />
                  <EmojiStickerPicker
                    disabled={publishing}
                    onInsertEmoji={(emoji) => setPostBody((prev) => `${prev}${emoji}`)}
                    onSendSticker={(emoji) => void publishTextImmediately(emoji, sendSilent)}
                    onApplyFormat={applyPostFormat}
                  />
                  <button
                    type="button"
                    onClick={() => setScheduleModalOpen(true)}
                    title={t.chats.scheduleMessage}
                    aria-label={t.chats.scheduleMessage}
                    className="relative w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0 transition-colors"
                  >
                    <CalendarClock className="w-[17px] h-[17px]" />
                    {scheduledItems.length > 0 && (
                      <span className="absolute -top-0.5 -end-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent)] text-white text-[9px] font-bold font-mono-num flex items-center justify-center">
                        {scheduledItems.length}
                      </span>
                    )}
                  </button>
                </div>

                {postBody.trim().length > 0 || postFile ? (
                  <button
                    type="submit"
                    disabled={publishing}
                    aria-label={t.chats.publishPostBtn}
                    className="w-11 h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white flex items-center justify-center shadow-md shadow-[var(--accent)]/30 transition-transform active:scale-95 cursor-pointer shrink-0"
                  >
                    {publishing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-[18px] h-[18px] rtl:-scale-x-100" />}
                  </button>
                ) : (
                  <HoldVoiceVideoButton
                    disabled={publishing}
                    onSendRecorded={handleSendRecordedPost}
                    onError={(msg) => showToast(msg, 'error')}
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-3 px-2 flex-wrap">
                <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={commentsEnabled}
                    onChange={(e) => setCommentsEnabled(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t.chats.linkDiscussionGroup}</span>
                </label>

                <button
                  type="button"
                  onClick={() => setSendSilent((v) => !v)}
                  className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                    sendSilent
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {sendSilent ? <BellOff className="w-3 h-3" /> : <Bell className="w-3 h-3" />}
                  <span>{t.chats.sendSilently}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Discussion Comments Modal */}
      {activeCommentPost && (
        <div
          onClick={() => setActiveCommentPost(null)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-elevated w-full max-w-lg rounded-3xl p-5 space-y-4 max-h-[85vh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold">{t.chats.commentsLabel}</h3>
              <button
                type="button"
                onClick={() => setActiveCommentPost(null)}
                className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p dir="auto" className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] p-3 rounded-xl line-clamp-3 border border-[var(--border-hairline)]">
              {activeCommentPost.body}
            </p>
            <div className="flex-1 overflow-y-auto space-y-2.5 min-h-[160px]">
              {loadingComments ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
                </div>
              ) : comments.length === 0 ? (
                <p className="text-xs text-center text-[var(--text-muted)] py-8">{t.chats.noCommentsYet}</p>
              ) : (
                comments.map((c) => {
                  const prof = details.profilesMap.get(c.sender_id);
                  return (
                    <div key={c.id} className="p-3 rounded-xl bg-[var(--bg-subtle)] text-xs space-y-1">
                      <button
                        type="button"
                        onClick={() => setInspectProfile({ userId: c.sender_id, profile: prof ?? null })}
                        className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        {prof?.display_name || prof?.username || c.sender_id.slice(0, 6)}
                      </button>
                      <p dir="auto" className="text-[var(--text-primary)] leading-relaxed">
                        <RichFormattedText text={c.body} />
                      </p>
                    </div>
                  );
                })
              )}
            </div>
            {activeThreadId && (
              <form onSubmit={handleSendComment} className="flex items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <input
                  type="text"
                  dir="auto"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder={t.chats.writeCommentPlaceholder}
                  className="app-input flex-1 min-h-[40px] px-3 rounded-xl text-xs"
                />
                <button
                  type="submit"
                  disabled={!commentDraft.trim()}
                  className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {t.chats.sendMessage}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <ForwardTargetModal
        open={Boolean(forwardPost)}
        conversations={forwardConversations}
        groups={forwardGroups}
        onClose={() => setForwardPost(null)}
        onSelectSavedMessages={handleSavePostToSavedMessages}
        onSelectTarget={(target) => void handleForwardPostToTarget(target)}
      />

      <ScheduleMessageModal
        open={scheduleModalOpen}
        draftPreview={postBody}
        scheduledItems={scheduledItems}
        onClose={() => setScheduleModalOpen(false)}
        onSchedule={(scheduledIso, silentFlag) => {
          const clean = postBody.trim();
          if (!clean) return;
          const nextItem: ScheduledChatItem = {
            id: `sched-${Date.now()}`,
            scopeKey,
            body: clean,
            scheduledFor: scheduledIso,
            isSilent: silentFlag,
            commentsEnabled,
            createdAt: new Date().toISOString(),
          };
          const next = [...scheduledItems, nextItem];
          setScheduledItems(next);
          saveScheduledItems(scopeKey, next);
          setPostBody('');
          setScheduleModalOpen(false);
          showToast(t.common.savedSuccess, 'success');
        }}
        onSendScheduledNow={(item) => {
          const next = scheduledItems.filter((it) => it.id !== item.id);
          setScheduledItems(next);
          saveScheduledItems(scopeKey, next);
          setScheduleModalOpen(false);
          void publishTextImmediately(item.body, item.isSilent);
        }}
        onDeleteScheduled={(id) => {
          const next = scheduledItems.filter((it) => it.id !== id);
          setScheduledItems(next);
          saveScheduledItems(scopeKey, next);
        }}
      />

      <UserProfileModal
        open={Boolean(inspectProfile)}
        onClose={() => setInspectProfile(null)}
        userId={inspectProfile?.userId}
        initialProfile={inspectProfile?.profile}
        onStartChat={onStartChat}
      />
    </div>
  );
};
