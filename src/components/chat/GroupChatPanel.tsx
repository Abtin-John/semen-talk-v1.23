import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  Copy,
  Forward,
  Gauge,
  Link2,
  Loader2,
  LogOut,
  MessageCircle,
  Pin,
  Reply,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { UserProfileModal } from '../UserProfileModal';
import { sanitizePostgrestFilterValue } from '../../lib/search';
import {
  CHAT_PAGE_SIZE,
  MAX_MESSAGE_LENGTH,
  deleteMessageForAll,
  deleteMessageForMe,
  editMessageText,
  fetchAttachmentsForMessages,
  fetchReactionsForMessages,
  filterMessagesAfterClear,
  filterVisibleMessagesForUser,
  forwardChatMessage,
  getClearedAtTimestamp,
  getLocalPinnedMessageId,
  hydratePollWithLocalVotes,
  mergeMessagesChronological,
  sendContactShareMessage,
  sendLocationMessage,
  sendMediaMessage,
  sendPollMessage,
  setClearedAtTimestamp,
  toggleMessageReaction,
  togglePinMessage,
  voteOnPollMessage,
} from '../../lib/chat';
import {
  addGroupMember,
  createGroupInviteLink,
  demoteGroupAdmin,
  fetchGroupDetails,
  fetchGroupMessagesPage,
  leaveGroup,
  promoteGroupAdmin,
  removeGroupMember,
  revokeGroupInviteLink,
  sendGroupMessage,
  setGroupMemberMuted,
  setGroupMemberStatus,
  subscribeToGroupThread,
  updateGroupInfo,
  type GroupDetailsBundle,
  type GroupListItem,
} from '../../lib/communities';
import { supabase } from '../../lib/supabase';
import {
  compressImageToDataUrl,
  getChatWallpaper,
  hydrateProfilesMedia,
  setChatWallpaper,
  uploadCommunityAvatar,
  validateMediaFile,
} from '../../lib/storage';
import { ChatHeaderMenu } from './ChatHeaderMenu';
import {
  AttachmentTrayPopover,
  HoldVoiceVideoButton,
  type AttachmentKind,
} from './ComposerExtras';
import { EmojiStickerPicker } from './EmojiStickerPicker';
import { ForwardTargetModal, MessageActionModal, type SeenMemberItem } from './MessageActionModal';
import {
  MessageAttachmentsView,
  MessageContactCard,
  MessageLocationCard,
  MessagePollCard,
  MessageReactionsBar,
  extractContactSharePayload,
  extractLocationPayload,
  extractPollPayload,
  isPureEmojiMessage,
  type ContactSharePayload,
  type PollPayload,
} from './MessageMediaAndReactions';
import { AppleEmojiText } from './AppleEmoji';
import { RichFormattedText } from './RichFormattedText';
import { SharedContentTabs } from './SharedContentTabs';
import { SwipeableMessageRow } from './SwipeableMessageRow';
import {
  InChatSearchBar,
  MultiSelectActionBar,
  ScheduleMessageModal,
  ScrollToBottomButton,
} from './TelegramOverlays';
import { loadExtendedSettingsPrefs } from '../../lib/settingsPrefs';
import {
  appendSavedMessage,
  formatSlowModeDuration,
  getGroupSlowMode,
  getRemainingSlowModeSeconds,
  getSlowModeLastSentAt,
  loadScheduledItems,
  recordSlowModeSentAt,
  saveScheduledItems,
  setGroupSlowMode,
  type ScheduledChatItem,
  type SlowModeSeconds,
} from '../../lib/telegramChat';
import { useLanguage } from '../../contexts/LanguageContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import type {
  AppRole,
  ChatMessage,
  DirectConversationSummary,
  MessageAttachment,
  MessageReaction,
  Profile,
  UserSettings,
} from '../../types/database';

interface GroupChatPanelProps {
  groupId: string;
  currentUserId: string;
  appRole: AppRole;
  userSettings?: UserSettings | null;
  forwardConversations?: DirectConversationSummary[];
  forwardGroups?: GroupListItem[];
  onBack?: () => void;
  onLeftGroup: () => void;
  onGroupUpdated: () => void;
  onStartChat?: (userId: string) => void;
}

export const GroupChatPanel: React.FC<GroupChatPanelProps> = ({
  groupId,
  currentUserId,
  appRole,
  userSettings = null,
  forwardConversations = [],
  forwardGroups = [],
  onBack,
  onLeftGroup,
  onGroupUpdated,
  onStartChat,
}) => {
  const { t, lang } = useLanguage();
  const { accentColor } = useTheme();
  const { showToast } = useToast();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
  const scopeKey = `group:${groupId}`;

  const [details, setDetails] = useState<GroupDetailsBundle | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [attachmentsMap, setAttachmentsMap] = useState<Map<string, MessageAttachment[]>>(new Map());
  const [reactionsMap, setReactionsMap] = useState<Map<string, MessageReaction[]>>(new Map());
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [editText, setEditText] = useState('');
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [showAdminSettings, setShowAdminSettings] = useState(false);
  const [newlyArrivedIds, setNewlyArrivedIds] = useState<Set<string>>(() => new Set());
  const [inspectProfile, setInspectProfile] = useState<{ userId: string; profile?: Profile | null } | null>(null);
  const [customWallpaper, setCustomWallpaper] = useState<string | null>(() => getChatWallpaper(scopeKey));
  const [clearedAt, setClearedAt] = useState<string | null>(() => getClearedAtTimestamp(currentUserId, scopeKey));
  const [localPinnedId, setLocalPinnedId] = useState<string | null>(() => getLocalPinnedMessageId(scopeKey));

  // Admin management states
  const [infoName, setInfoName] = useState('');
  const [infoDesc, setInfoDesc] = useState('');
  const [infoRules, setInfoRules] = useState('');
  const [infoAllowMembers, setInfoAllowMembers] = useState(true);
  const [infoAllowMedia, setInfoAllowMedia] = useState(true);
  const [infoAllowFiles, setInfoAllowFiles] = useState(true);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberSearchResults, setMemberSearchResults] = useState<Profile[]>([]);

  // Latest Telegram Group upgrades
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [threadFilter, setThreadFilter] = useState<'all' | 'pinned' | 'media' | 'polls'>('all');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchForwardMsgs, setBatchForwardMsgs] = useState<ChatMessage[]>([]);
  const [slowModeSeconds, setSlowModeSeconds] = useState<SlowModeSeconds>(() =>
    getGroupSlowMode(groupId),
  );
  const [slowRemaining, setSlowRemaining] = useState(0);
  const [scheduledItems, setScheduledItems] = useState<ScheduledChatItem[]>(() =>
    loadScheduledItems(scopeKey),
  );
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);

  const extendedPrefs = useMemo(() => loadExtendedSettingsPrefs(currentUserId), [currentUserId]);

  const streamContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const sendMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;

  const hydrateAux = useCallback(async (msgs: ChatMessage[]) => {
    const ids = msgs.map((m) => m.id);
    if (ids.length === 0) return;
    const [att, react] = await Promise.all([
      fetchAttachmentsForMessages(ids),
      fetchReactionsForMessages(ids),
    ]);
    setAttachmentsMap(att);
    setReactionsMap(react);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [bundle, page] = await Promise.all([
        fetchGroupDetails(groupId),
        fetchGroupMessagesPage(groupId, { limit: CHAT_PAGE_SIZE }),
      ]);
      setDetails(bundle);
      setInfoName(bundle.group.name);
      setInfoDesc(bundle.group.description);
      setInfoRules(bundle.group.rules ?? '');
      setInfoAllowMembers(bundle.group.allow_member_messages);
      setInfoAllowMedia(bundle.group.allow_media_sharing);
      setInfoAllowFiles(bundle.group.allow_file_sharing);
      setMessages(page.messages);
      setHasMore(page.hasMore);
      await hydrateAux(page.messages);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoading(false);
    }
  }, [groupId, hydrateAux, showToast, t.common.errorGeneric]);

  useEffect(() => {
    setShowInfo(false);
    setShowAdminSettings(false);
    setReplyingTo(null);
    setEditingMsg(null);
    setActionMsg(null);
    setForwardMsg(null);
    setCustomWallpaper(getChatWallpaper(scopeKey));
    setClearedAt(getClearedAtTimestamp(currentUserId, scopeKey));
    setLocalPinnedId(getLocalPinnedMessageId(scopeKey));
    setNewlyArrivedIds(new Set());
    setSearchOpen(false);
    setSearchQuery('');
    setThreadFilter('all');
    setSelectMode(false);
    setSelectedIds(new Set());
    setSlowModeSeconds(getGroupSlowMode(groupId));
    setScheduledItems(loadScheduledItems(scopeKey));
    void loadAll();
  }, [groupId, currentUserId, scopeKey, loadAll]);

  useEffect(() => {
    const unsubscribe = subscribeToGroupThread(groupId, {
      onMessageInsert: (incoming) => {
        setNewlyArrivedIds((prev) => new Set(prev).add(incoming.id));
        setMessages((prev) => {
          const next = mergeMessagesChronological(prev, [incoming]);
          void hydrateAux(next);
          return next;
        });
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        onGroupUpdated();
      },
      onMessageUpdate: (updated) => {
        setMessages((prev) => mergeMessagesChronological(prev, [updated]));
      },
      onMembersOrAuxChanged: () => {
        void fetchGroupDetails(groupId).then(setDetails).catch(() => null);
        void hydrateAux(messagesRef.current);
      },
    });
    return unsubscribe;
  }, [groupId, hydrateAux, onGroupUpdated]);

  useEffect(() => {
    const safeQuery = sanitizePostgrestFilterValue(memberQuery);
    if (!showInfo || safeQuery.length < 2) {
      setMemberSearchResults([]);
      return;
    }
    if (!supabase) return;
    const timer = window.setTimeout(async () => {
      const { data } = await supabase!
        .from('visible_profiles')
        .select('*')
        .or(`username.ilike.%${safeQuery}%,display_name.ilike.%${safeQuery}%`)
        .limit(8);
      const hydrated = await hydrateProfilesMedia((data ?? []) as Profile[]);
      setMemberSearchResults(hydrated);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [memberQuery, showInfo]);

  const myMember = useMemo(
    () => details?.members.find((m) => m.user_id === currentUserId) ?? null,
    [details, currentUserId],
  );
  const myAdmin = useMemo(
    () => details?.admins.find((a) => a.user_id === currentUserId) ?? null,
    [details, currentUserId],
  );

  const isCreator = details?.group.creator_id === currentUserId;
  const isStaff = appRole === 'owner' || appRole === 'admin';
  const canManageMembers = Boolean(isCreator || isStaff || myAdmin?.is_primary_manager || myAdmin?.can_manage_members);
  const canManageMessages = Boolean(isCreator || isStaff || myAdmin?.is_primary_manager || myAdmin?.can_manage_messages);
  const canManageInfo = Boolean(isCreator || isStaff || myAdmin?.is_primary_manager || myAdmin?.can_manage_info);
  const canManageLinks = Boolean(isCreator || isStaff || myAdmin?.is_primary_manager || myAdmin?.can_manage_links);
  const canPromoteAdmins = Boolean(isCreator || appRole === 'owner' || myAdmin?.is_primary_manager || myAdmin?.can_promote_admins);
  const isBanned = myMember?.status === 'banned';
  const canSend =
    !isBanned &&
    Boolean(details?.group.allow_member_messages || myAdmin || isCreator || isStaff);

  const handleLoadOlder = async () => {
    if (loadingOlder || !hasMore || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const older = await fetchGroupMessagesPage(groupId, {
        beforeCreatedAt: messages[0].created_at,
        limit: CHAT_PAGE_SIZE,
      });
      setMessages((prev) => {
        const next = mergeMessagesChronological(older.messages, prev);
        void hydrateAux(next);
        return next;
      });
      setHasMore(older.hasMore);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  // Slow mode countdown timer for non-admin members
  useEffect(() => {
    if (!slowModeSeconds || canManageMessages) {
      setSlowRemaining(0);
      return;
    }
    const updateCountdown = () => {
      const last = getSlowModeLastSentAt(groupId, currentUserId);
      setSlowRemaining(getRemainingSlowModeSeconds(slowModeSeconds, last));
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [slowModeSeconds, canManageMessages, groupId, currentUserId]);

  const sendGroupBody = useCallback(
    async (rawText: string, options?: { isSilent?: boolean; replyToId?: string | null }) => {
      if (!rawText.trim() || sending || !canSend) return;
      if (slowModeSeconds > 0 && !canManageMessages) {
        const rem = getRemainingSlowModeSeconds(slowModeSeconds, getSlowModeLastSentAt(groupId, currentUserId));
        if (rem > 0) {
          setSlowRemaining(rem);
          showToast(`${t.chats.slowModeWaitPrefix} ${rem}${t.chats.slowModeSecondsSuffix}`, 'info');
          throw new Error('Slow mode active');
        }
      }
      const replyId = options?.replyToId ?? replyingTo?.id ?? null;
      const isSilent = Boolean(options?.isSilent);
      setReplyingTo(null);
      setSending(true);
      try {
        const msg = await sendGroupMessage(groupId, currentUserId, rawText.trim(), {
          replyToId: replyId,
          isSilent,
        });
        recordSlowModeSentAt(groupId, currentUserId);
        if (slowModeSeconds > 0 && !canManageMessages) setSlowRemaining(slowModeSeconds);
        setNewlyArrivedIds((curr) => new Set(curr).add(msg.id));
        setMessages((curr) => mergeMessagesChronological(curr, [msg]));
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        onGroupUpdated();
      } catch (err) {
        showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
        throw err;
      } finally {
        setSending(false);
      }
    },
    [
      canManageMessages,
      canSend,
      currentUserId,
      groupId,
      onGroupUpdated,
      replyingTo?.id,
      sending,
      showToast,
      slowModeSeconds,
      t.chats.slowModeSecondsSuffix,
      t.chats.slowModeWaitPrefix,
      t.common.errorGeneric,
    ],
  );

  const handleSend = async (e?: React.FormEvent, isSilent = false) => {
    if (e) e.preventDefault();
    if (!draft.trim() || sending || !canSend) return;
    const prev = draft;
    setDraft('');
    setSendMenuOpen(false);
    try {
      await sendGroupBody(prev, { isSilent });
    } catch {
      setDraft(prev);
    }
  };

  useEffect(() => {
    if (!sendMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (sendMenuRef.current && !sendMenuRef.current.contains(e.target as Node)) {
        setSendMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [sendMenuOpen]);

  useEffect(() => {
    if (scheduledItems.length === 0) return;
    const tick = () => {
      const now = Date.now();
      const due = scheduledItems.filter((item) => new Date(item.scheduledFor).getTime() <= now);
      if (due.length === 0) return;
      const remaining = scheduledItems.filter((item) => new Date(item.scheduledFor).getTime() > now);
      saveScheduledItems(scopeKey, remaining);
      setScheduledItems(remaining);
      due.forEach((item) => {
        void sendGroupBody(item.body, { isSilent: item.isSilent }).catch(() => null);
      });
    };
    tick();
    const timer = window.setInterval(tick, 8000);
    return () => window.clearInterval(timer);
  }, [scheduledItems, scopeKey, sendGroupBody]);

  const handlePickAttachment = async (file: File, kind: AttachmentKind) => {
    if (!canSend || !details) return;
    const context = kind === 'photo' ? 'image' : kind === 'video' ? 'video' : kind === 'music' ? 'music' : 'chat';
    const val = validateMediaFile(file, context);
    if (!val.valid) {
      showToast(val.error ?? t.chats.fileSizeExceeded, 'error');
      return;
    }

    if ((val.category === 'photo' || val.category === 'video') && !details.group.allow_media_sharing && !canManageMessages) {
      showToast('Media sharing is disabled in this group.', 'error');
      return;
    }
    if ((val.category === 'document' || val.category === 'file') && !details.group.allow_file_sharing && !canManageMessages) {
      showToast('File sharing is disabled in this group.', 'error');
      return;
    }

    setUploading(true);
    try {
      const { message, attachment } = await sendMediaMessage({
        target: { groupId },
        senderId: currentUserId,
        file,
        caption: draft.trim(),
        replyToId: replyingTo?.id ?? null,
        forceMusic: kind === 'music',
      });
      setDraft('');
      setReplyingTo(null);
      setMessages((curr) => mergeMessagesChronological(curr, [message]));
      setAttachmentsMap((prev) => new Map(prev).set(message.id, [attachment]));
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      onGroupUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSendRecorded = async (
    file: File,
    mode: 'voice' | 'circular_video',
    durationSec: number,
  ) => {
    if (!canSend || !details) return;
    setUploading(true);
    try {
      const { message, attachment } = await sendMediaMessage({
        target: { groupId },
        senderId: currentUserId,
        file,
        caption: '',
        replyToId: replyingTo?.id ?? null,
        forceVoice: mode === 'voice',
        forceCircularVideo: mode === 'circular_video',
        durationSeconds: durationSec,
      });
      setReplyingTo(null);
      setMessages((curr) => mergeMessagesChronological(curr, [message]));
      setAttachmentsMap((prev) => new Map(prev).set(message.id, [attachment]));
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      onGroupUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSendLocation = async (
    lat: number,
    lng: number,
    label?: string,
    options?: { isLive?: boolean; liveUntil?: string | null },
  ) => {
    if (!canSend) return;
    try {
      const created = await sendLocationMessage({
        target: { groupId },
        senderId: currentUserId,
        lat,
        lng,
        label,
        isLive: options?.isLive,
        liveUntil: options?.liveUntil,
        replyToId: replyingTo?.id ?? null,
      });
      setReplyingTo(null);
      setMessages((curr) => mergeMessagesChronological(curr, [created]));
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      onGroupUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleSendPoll = async (poll: PollPayload) => {
    if (!canSend) return;
    try {
      const created = await sendPollMessage({
        target: { groupId },
        senderId: currentUserId,
        poll,
        replyToId: replyingTo?.id ?? null,
      });
      setReplyingTo(null);
      setMessages((curr) => mergeMessagesChronological(curr, [created]));
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      onGroupUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleSendContact = async (contact: ContactSharePayload) => {
    if (!canSend) return;
    try {
      const created = await sendContactShareMessage({
        target: { groupId },
        senderId: currentUserId,
        contact,
        replyToId: replyingTo?.id ?? null,
      });
      setReplyingTo(null);
      setMessages((curr) => mergeMessagesChronological(curr, [created]));
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      onGroupUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleVotePoll = async (msg: ChatMessage, selectedOptionIds: string[]) => {
    const rawPoll = extractPollPayload(msg.type, msg.metadata);
    if (!rawPoll) return;
    const hydrated = hydratePollWithLocalVotes(msg.id, rawPoll);
    const nextPoll = await voteOnPollMessage(
      msg.id,
      currentUserId,
      selectedOptionIds,
      msg.metadata,
      hydrated,
    );
    setMessages((curr) =>
      curr.map((m) =>
        m.id === msg.id
          ? { ...m, metadata: { ...(m.metadata ?? {}), kind: 'poll', poll: nextPoll } }
          : m,
      ),
    );
  };

  const handleGroupAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canManageInfo) return;
    const check = validateMediaFile(file, 'image');
    if (!check.valid) {
      showToast(check.error ?? t.chats.fileSizeExceeded, 'error');
      return;
    }
    setUploadingAvatar(true);
    try {
      const { storagePath } = await uploadCommunityAvatar(currentUserId, 'group', groupId, file);
      await updateGroupInfo(groupId, { avatar_url: storagePath });
      showToast(t.common.savedSuccess, 'success');
      await loadAll();
      onGroupUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveGroupInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateGroupInfo(groupId, {
        name: infoName.trim(),
        description: infoDesc.trim(),
        rules: infoRules.trim() || null,
        allow_member_messages: infoAllowMembers,
        allow_media_sharing: infoAllowMedia,
        allow_file_sharing: infoAllowFiles,
      });
      showToast(t.common.savedSuccess, 'success');
      await loadAll();
      onGroupUpdated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleToggleMute = () => {
    void setGroupMemberMuted(groupId, currentUserId, !myMember?.is_muted)
      .then(loadAll)
      .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
  };

  const handleLeaveGroupAction = () => {
    void leaveGroup(groupId, currentUserId)
      .then(onLeftGroup)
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

  const handleClearHistory = async () => {
    const nowIso = new Date().toISOString();
    setClearedAtTimestamp(currentUserId, scopeKey, nowIso);
    setClearedAt(nowIso);
    const ownMsgs = messages.filter((m) => m.sender_id === currentUserId);
    await Promise.all(ownMsgs.map((m) => deleteMessageForMe(m, currentUserId).catch(() => null)));
    showToast(t.chats.clearHistoryDone, 'success');
  };

  const handleDeleteAndLeave = () => {
    setClearedAtTimestamp(currentUserId, scopeKey, new Date().toISOString());
    handleLeaveGroupAction();
  };

  const handleTogglePin = async (msg: ChatMessage) => {
    const currentlyPinned = msg.id === localPinnedId || msg.is_pinned;
    const nextPin = !currentlyPinned;
    setLocalPinnedId(nextPin ? msg.id : null);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id ? { ...m, is_pinned: nextPin } : m.is_pinned ? { ...m, is_pinned: false } : m,
      ),
    );
    await togglePinMessage(msg.id, nextPin, scopeKey).catch(() => null);
  };

  const handleToggleReaction = (msg: ChatMessage, emoji: string) => {
    const reacts = reactionsMap.get(msg.id) ?? [];
    void toggleMessageReaction({
      messageId: msg.id,
      userId: currentUserId,
      emoji,
      existingReactions: reacts,
    })
      .then(() => hydrateAux(messagesRef.current))
      .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
  };

  const handleForwardSelect = async (target: { conversationId?: string; groupId?: string; label: string }) => {
    const queue = batchForwardMsgs.length > 0 ? batchForwardMsgs : forwardMsg ? [forwardMsg] : [];
    if (queue.length === 0) return;
    setForwardMsg(null);
    setBatchForwardMsgs([]);
    setSelectMode(false);
    setSelectedIds(new Set());

    for (const source of queue) {
      const sourceAtts = attachmentsMap.get(source.id) ?? [];
      try {
        const created = await forwardChatMessage({
          target,
          senderId: currentUserId,
          sourceMessage: source,
          sourceAttachments: sourceAtts,
        });
        if (target.groupId === groupId) {
          setMessages((curr) => mergeMessagesChronological(curr, [created]));
          if (sourceAtts.length > 0) {
            void hydrateAux([...messagesRef.current, created]);
          }
          bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
      }
    }
    onGroupUpdated();
    showToast(t.chats.forwardedSuccess, 'success');
  };

  const handleSaveToSavedMessages = () => {
    const queue = batchForwardMsgs.length > 0 ? batchForwardMsgs : forwardMsg ? [forwardMsg] : [];
    if (queue.length === 0) return;
    queue.forEach((m) => {
      if (m.body) {
        appendSavedMessage(currentUserId, m.body, details?.group.name);
      }
    });
    setForwardMsg(null);
    setBatchForwardMsgs([]);
    setSelectMode(false);
    setSelectedIds(new Set());
    showToast(t.chats.savedToSavedMessages, 'success');
  };

  const visibleMessages = useMemo(
    () => filterMessagesAfterClear(filterVisibleMessagesForUser(messages, currentUserId), clearedAt),
    [messages, currentUserId, clearedAt],
  );
  const filteredThreadMessages = useMemo(() => {
    if (threadFilter === 'all') return visibleMessages;
    if (threadFilter === 'pinned') {
      return visibleMessages.filter((m) => m.id === localPinnedId || m.is_pinned);
    }
    if (threadFilter === 'media') {
      return visibleMessages.filter(
        (m) =>
          (attachmentsMap.get(m.id)?.length ?? 0) > 0 ||
          m.type === 'photo' ||
          m.type === 'video' ||
          m.type === 'voice' ||
          m.type === 'circular_video',
      );
    }
    if (threadFilter === 'polls') {
      return visibleMessages.filter((m) => Boolean(extractPollPayload(m.type, m.metadata)));
    }
    return visibleMessages;
  }, [attachmentsMap, localPinnedId, threadFilter, visibleMessages]);

  const messageById = useMemo(
    () => new Map(visibleMessages.map((m) => [m.id, m])),
    [visibleMessages],
  );
  const pinnedMsg = useMemo(() => {
    if (localPinnedId) {
      const byLocal = visibleMessages.find((m) => m.id === localPinnedId);
      if (byLocal) return byLocal;
    }
    return [...visibleMessages].reverse().find((m) => m.is_pinned) ?? null;
  }, [localPinnedId, visibleMessages]);

  const allGroupAttachments = useMemo(
    () => Array.from(attachmentsMap.values()).flat(),
    [attachmentsMap],
  );

  const searchMatchIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchOpen || !q) return [];
    return filteredThreadMessages
      .filter((m) => m.body && m.body.toLowerCase().includes(q))
      .map((m) => m.id);
  }, [filteredThreadMessages, searchOpen, searchQuery]);

  useEffect(() => {
    setActiveMatchIdx(searchMatchIds.length > 0 ? searchMatchIds.length - 1 : 0);
  }, [searchMatchIds.length, searchQuery]);

  useEffect(() => {
    if (!searchOpen || searchMatchIds.length === 0) return;
    const targetId = searchMatchIds[activeMatchIdx];
    if (targetId) {
      document.getElementById(`grp-msg-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [searchOpen, searchMatchIds, activeMatchIdx]);

  const applyFormatToken = (prefix: string, suffix: string) => {
    const ta = composerInputRef.current;
    if (!ta) {
      setDraft((prev) => `${prev}${prefix}text${suffix}`);
      return;
    }
    const start = ta.selectionStart ?? draft.length;
    const end = ta.selectionEnd ?? draft.length;
    const selected = draft.slice(start, end) || 'text';
    const next = `${draft.slice(0, start)}${prefix}${selected}${suffix}${draft.slice(end)}`;
    setDraft(next);
    window.setTimeout(() => ta.focus(), 10);
  };

  const formatDayLabel = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch {
      return iso.slice(0, 10);
    }
  };

  const seenMembersForActionMsg = useMemo<SeenMemberItem[]>(() => {
    if (!actionMsg || !details) return [];
    const msgMs = new Date(actionMsg.created_at).getTime();
    return details.members
      .filter((m) => m.status === 'active' && m.user_id !== actionMsg.sender_id)
      .filter((m) => {
        if (m.user_id === currentUserId) return true;
        if (m.profile?.is_online) return true;
        if (m.profile?.last_seen_at && new Date(m.profile.last_seen_at).getTime() >= msgMs) return true;
        return false;
      })
      .map((m) => ({
        userId: m.user_id,
        profile: m.profile,
        seenAt: m.profile?.is_online ? actionMsg.created_at : m.profile?.last_seen_at ?? actionMsg.created_at,
      }));
  }, [actionMsg, details, currentUserId]);

  if (loading && !details) {
    return (
      <div className="h-full p-10 flex items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
        <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
        <span>{t.common.loading}</span>
      </div>
    );
  }

  if (!details) return null;

  const ownBubbleColor =
    userSettings?.bubble_color && userSettings.bubble_color !== '#7B4DFF'
      ? userSettings.bubble_color
      : accentColor;
  const textSizeClass =
    userSettings?.font_size === 'sm'
      ? 'text-xs'
      : userSettings?.font_size === 'lg'
      ? 'text-base'
      : 'text-sm';
  const wallpaperClass =
    userSettings?.chat_wallpaper === 'ambient'
      ? 'chat-wallpaper-ambient'
      : userSettings?.chat_wallpaper === 'grid'
      ? 'chat-wallpaper-grid'
      : userSettings?.chat_wallpaper === 'midnight'
      ? 'chat-wallpaper-midnight'
      : '';

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden relative">
      {/* Telegram Latest Floating Liquid Glass Group Header: Photo + Name ONLY + 3-Dot Pill */}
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
            <div className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold overflow-hidden shrink-0">
              {details.group.avatar_url ? (
                <img src={details.group.avatar_url} alt={details.group.name} className="w-full h-full object-cover" />
              ) : (
                <Users className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-[13.5px] font-bold truncate leading-tight group-hover:text-[var(--accent)] transition-colors">
                {details.group.name}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] font-mono-num truncate mt-0.5 leading-none flex items-center gap-1.5">
                <span>
                  {details.members.filter((m) => m.status === 'active').length} {t.chats.groupMembersCount}
                </span>
                {slowModeSeconds > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-[var(--accent)]">
                    · <Gauge className="w-3 h-3" /> {formatSlowModeDuration(slowModeSeconds, lang)}
                  </span>
                )}
              </p>
            </div>
          </button>
        </div>

        <ChatHeaderMenu
          mode="group"
          isMuted={Boolean(myMember?.is_muted)}
          hasCustomWallpaper={Boolean(customWallpaper)}
          slowModeSeconds={slowModeSeconds}
          onToggleMute={handleToggleMute}
          onSearchMessages={() => setSearchOpen((v) => !v)}
          onChangeSlowMode={
            canManageMessages
              ? (sec) => {
                  setSlowModeSeconds(sec);
                  setGroupSlowMode(groupId, sec);
                  showToast(t.common.savedSuccess, 'success');
                }
              : undefined
          }
          onPickWallpaperFile={(file) => void handlePickWallpaper(file)}
          onResetWallpaper={handleResetWallpaper}
          onClearHistory={() => void handleClearHistory()}
          onDeleteOrLeave={handleDeleteAndLeave}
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

      {showInfo ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 max-w-2xl mx-auto w-full">
          {/* Group Profile Hero: Photo + Name */}
          <div className="flex flex-col items-center text-center gap-3 pt-2">
            <div className="relative">
              <div className="w-24 h-24 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold overflow-hidden shadow-md border-2 border-[var(--border-hairline)]">
                {details.group.avatar_url ? (
                  <img src={details.group.avatar_url} alt={details.group.name} className="w-full h-full object-cover" />
                ) : (
                  <Users className="w-10 h-10" />
                )}
              </div>
              {canManageInfo && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleGroupAvatarUpload}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    title={t.chats.changeGroupAvatar}
                    className="absolute bottom-0 end-0 w-8 h-8 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white flex items-center justify-center shadow-md cursor-pointer"
                  >
                    {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
            </div>
            <h3 className="font-display text-xl font-bold">{details.group.name}</h3>
          </div>

          {/* 3-Button Row Directly Below Photo: Message · Mute · Leave */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setShowInfo(false)}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl glass-panel hover:bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--accent)] cursor-pointer transition-colors"
            >
              <MessageCircle className="w-5 h-5" />
              <span>{t.chats.actionMessage}</span>
            </button>
            <button
              type="button"
              onClick={handleToggleMute}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl glass-panel hover:bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer transition-colors"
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
              disabled={isBanned}
              onClick={handleLeaveGroupAction}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl glass-panel hover:bg-rose-500/10 text-xs font-semibold text-rose-500 cursor-pointer transition-colors disabled:opacity-40"
            >
              <LogOut className="w-5 h-5" />
              <span>{t.chats.actionLeave}</span>
            </button>
          </div>

          {(details.group.description || details.group.rules) && (
            <div className="glass-panel rounded-2xl p-4 space-y-2 text-xs">
              {details.group.description && (
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{details.group.description}</p>
              )}
              {details.group.rules && (
                <div className="pt-2 border-t border-[var(--border-hairline)]">
                  <div className="font-semibold text-[var(--text-primary)] mb-1">{t.chats.groupRulesLabel}</div>
                  <p className="text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">{details.group.rules}</p>
                </div>
              )}
            </div>
          )}

          {/* Members List + Admin Add/Remove/Promote */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wide flex items-center gap-2">
                <Users className="w-4 h-4 text-[var(--accent)]" />
                <span>
                  {t.chats.groupMembersTitle} ({details.members.filter((m) => m.status === 'active').length})
                </span>
              </h4>
            </div>

            {canManageMembers && (
              <div className="space-y-2 pb-2 border-b border-[var(--border-hairline)]">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <input
                    type="search"
                    value={memberQuery}
                    onChange={(e) => setMemberQuery(e.target.value)}
                    placeholder={t.chats.addMemberByUsername}
                    className="app-input flex-1 min-h-[38px] px-3 rounded-xl text-xs"
                  />
                </div>
                {memberSearchResults.length > 0 && (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {memberSearchResults.map((u) => (
                      <div key={u.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setInspectProfile({ userId: u.id, profile: u })}
                          className="text-start hover:text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          {u.display_name || u.username} (@{u.username})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void addGroupMember(groupId, u.id)
                              .then(() => {
                                setMemberQuery('');
                                return loadAll();
                              })
                              .catch((err) => showToast(err.message, 'error'));
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white cursor-pointer"
                        >
                          {t.chats.addMemberBtn}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="divide-y divide-[var(--border-hairline)]">
              {details.members.map((m) => {
                const p = m.profile;
                const isTargetCreator = details.group.creator_id === m.user_id;
                const isTargetAdmin = Boolean(m.admin);
                return (
                  <div key={m.user_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setInspectProfile({ userId: m.user_id, profile: p ?? null })}
                      className="flex items-center gap-2.5 min-w-0 text-start cursor-pointer group"
                    >
                      <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold overflow-hidden shrink-0">
                        {p?.avatar_url ? (
                          <img src={p.avatar_url} alt={p.username} className="w-full h-full object-cover" />
                        ) : (
                          (p?.display_name || p?.username || '?').slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold truncate flex items-center gap-1.5 group-hover:text-[var(--accent)] transition-colors">
                          <span>{p?.display_name || p?.username || m.user_id.slice(0, 8)}</span>
                          {(isTargetCreator || isTargetAdmin) && (
                            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                          )}
                          {m.status === 'banned' && <Ban className="w-3.5 h-3.5 text-rose-500" />}
                        </div>
                        {p?.username && (
                          <div className="text-[var(--text-muted)] font-mono-num" dir="ltr">
                            @{p.username}
                          </div>
                        )}
                      </div>
                    </button>

                    {m.user_id !== currentUserId && !isTargetCreator && (
                      <div className="flex items-center gap-1.5">
                        {canPromoteAdmins && m.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => {
                              void (isTargetAdmin
                                ? demoteGroupAdmin(groupId, m.user_id)
                                : promoteGroupAdmin(groupId, m.user_id)
                              )
                                .then(loadAll)
                                .catch((err) => showToast(err.message, 'error'));
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                          >
                            {isTargetAdmin ? t.chats.demoteAdmin : t.chats.promoteAdmin}
                          </button>
                        )}
                        {canManageMembers && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const nextSt = m.status === 'banned' ? 'active' : 'banned';
                                void setGroupMemberStatus(groupId, m.user_id, nextSt)
                                  .then(loadAll)
                                  .catch((err) => showToast(err.message, 'error'));
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] text-amber-600 dark:text-amber-400 cursor-pointer"
                            >
                              {m.status === 'banned' ? t.chats.unbanMember : t.chats.banMember}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void removeGroupMember(groupId, m.user_id)
                                  .then(loadAll)
                                  .catch((err) => showToast(err.message, 'error'));
                              }}
                              className="px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] text-rose-500 cursor-pointer"
                            >
                              {t.chats.removeMember}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Collapsible Admin Info & Invite Links */}
          {(canManageInfo || canManageLinks) && (
            <div className="glass-panel rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdminSettings((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold cursor-pointer hover:bg-[var(--bg-subtle)]"
              >
                <span>{t.common.edit} & {t.chats.inviteLinksHeading}</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showAdminSettings ? 'rotate-180' : ''}`} />
              </button>
              {showAdminSettings && (
                <div className="p-4 pt-2 space-y-4 border-t border-[var(--border-hairline)]">
                  {canManageInfo && (
                    <form onSubmit={handleSaveGroupInfo} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={infoName}
                          onChange={(e) => setInfoName(e.target.value)}
                          placeholder={t.chats.groupNameLabel}
                          className="app-input min-h-[40px] px-3 rounded-xl text-sm"
                        />
                        <input
                          type="text"
                          value={infoDesc}
                          onChange={(e) => setInfoDesc(e.target.value)}
                          placeholder={t.chats.groupDescLabel}
                          className="app-input min-h-[40px] px-3 rounded-xl text-sm"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={infoRules}
                        onChange={(e) => setInfoRules(e.target.value)}
                        placeholder={t.chats.groupRulesLabel}
                        className="app-input w-full px-3 py-2 rounded-xl text-sm resize-none"
                      />
                      <div className="flex flex-wrap gap-4 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={infoAllowMembers}
                            onChange={(e) => setInfoAllowMembers(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>{t.chats.groupAllowMembersMsg}</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={infoAllowMedia}
                            onChange={(e) => setInfoAllowMedia(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>{t.chats.groupAllowMedia}</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={infoAllowFiles}
                            onChange={(e) => setInfoAllowFiles(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>{t.chats.groupAllowFiles}</span>
                        </label>
                      </div>
                      <button
                        type="submit"
                        className="min-h-[38px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer"
                      >
                        {t.common.save}
                      </button>
                    </form>
                  )}

                  {canManageLinks && (
                    <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold flex items-center gap-2">
                          <Link2 className="w-4 h-4 text-[var(--accent)]" />
                          <span>{t.chats.inviteLinksHeading}</span>
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            void createGroupInviteLink(groupId, currentUserId)
                              .then(loadAll)
                              .catch((err) => showToast(err.message, 'error'));
                          }}
                          className="min-h-[34px] px-3 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                        >
                          {t.chats.createInviteLink}
                        </button>
                      </div>
                      {details.invites.length > 0 && (
                        <div className="divide-y divide-[var(--border-hairline)] text-xs">
                          {details.invites.map((inv) => (
                            <div key={inv.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono-num truncate max-w-[220px]" dir="ltr">
                                {inv.token}
                              </span>
                              <div className="flex items-center gap-2">
                                {!inv.is_revoked && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void navigator.clipboard?.writeText(inv.token);
                                        showToast(t.chats.copiedToken, 'success');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)] cursor-pointer"
                                    >
                                      <Copy className="w-3 h-3" />
                                      <span>{t.chats.copyToken}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void revokeGroupInviteLink(inv.id)
                                          .then(loadAll)
                                          .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                                      }}
                                      className="px-2.5 py-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                    >
                                      {t.chats.revokeInviteLink}
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Shared Media / Files / Links / Music / Voice Tabs */}
          <div className="glass-panel rounded-2xl p-4">
            <SharedContentTabs
              availableTabs={['media', 'files', 'links', 'music', 'voice']}
              attachments={allGroupAttachments}
              textSources={visibleMessages}
            />
          </div>
        </div>
      ) : (
        <>
          {/* Telegram Group Quick Filter Chips (All / Pinned / Media / Polls) */}
          <div className="px-3 pb-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            {(
              [
                { id: 'all', label: t.chats.filterAllMessages },
                { id: 'pinned', label: t.chats.filterPinned },
                { id: 'media', label: t.chats.filterMedia },
                { id: 'polls', label: t.chats.filterPolls },
              ] as const
            ).map((chip) => {
              const active = threadFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setThreadFilter(chip.id)}
                  className={`h-7 px-3 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'backdrop-blur-xl bg-[var(--bg-surface-elevated)]/80 border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Floating Glass Pinned Message Banner */}
          {pinnedMsg && (
            <div className="mx-3 mb-1 px-3.5 py-2 rounded-2xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/88 border border-[var(--border-hairline)] shadow-sm flex items-center justify-between gap-2 text-xs shrink-0">
              <button
                type="button"
                onClick={() => {
                  document.getElementById(`grp-msg-${pinnedMsg.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className="flex items-center gap-2 min-w-0 text-start flex-1 cursor-pointer hover:text-[var(--accent)]"
              >
                <Pin className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span className="font-semibold text-[var(--accent)] shrink-0">{t.chats.pinnedMessageBanner}:</span>
                <span className="truncate text-[var(--text-secondary)]">
                  <AppleEmojiText text={pinnedMsg.body || pinnedMsg.type} />
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleTogglePin(pinnedMsg)}
                aria-label={t.chats.unpinMessage}
                className="p-1 rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Message Stream */}
          <div
            ref={streamContainerRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
              setShowScrollBottom(dist > 180);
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
            className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-5 py-4 space-y-2.5 ${
              customWallpaper ? '' : wallpaperClass
            }`}
          >
            {hasMore && threadFilter === 'all' && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleLoadOlder}
                  disabled={loadingOlder}
                  className="h-8 px-3.5 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-xs font-medium cursor-pointer"
                >
                  {loadingOlder ? t.chats.loadingOlder : t.chats.loadOlder}
                </button>
              </div>
            )}

            {filteredThreadMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-xs text-[var(--text-secondary)]">
                <Users className="w-8 h-8 text-[var(--accent)]" />
                <p>{t.chats.noMessagesYet}</p>
              </div>
            ) : (
              filteredThreadMessages.map((msg, idx) => {
                const isOwn = msg.sender_id === currentUserId;
                const prevMsg = idx > 0 ? filteredThreadMessages[idx - 1] : null;
                const dayKey = new Date(msg.created_at).toDateString();
                const prevDayKey = prevMsg ? new Date(prevMsg.created_at).toDateString() : null;
                const showDateDivider = dayKey !== prevDayKey;
                const senderProf = details.profilesMap.get(msg.sender_id);
                const senderLabel = senderProf?.display_name || senderProf?.username || msg.sender_id.slice(0, 6);
                const atts = attachmentsMap.get(msg.id) ?? [];
                const reacts = reactionsMap.get(msg.id) ?? [];
                const repliedMsg = msg.reply_to_id ? messageById.get(msg.reply_to_id) : undefined;
                const isForwarded = Boolean(
                  msg.forwarded_from_id || (msg.metadata as { forwarded?: boolean } | null)?.forwarded,
                );
                const isPinnedMsg = msg.id === localPinnedId || msg.is_pinned;
                const isSelectedForMulti = selectedIds.has(msg.id);
                const isActiveSearchMatch =
                  searchOpen &&
                  searchMatchIds.length > 0 &&
                  searchMatchIds[activeMatchIdx] === msg.id;

                return (
                  <React.Fragment key={msg.id}>
                    {showDateDivider && (
                      <div className="flex justify-center my-3">
                        <span className="px-3 py-1 rounded-full backdrop-blur-xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-xs text-[11px] font-medium text-[var(--text-secondary)]">
                          {formatDayLabel(msg.created_at)}
                        </span>
                      </div>
                    )}
                    <SwipeableMessageRow
                      onReply={() => setReplyingTo(msg)}
                      onTap={() => {
                        if (selectMode) {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(msg.id)) next.delete(msg.id);
                            else next.add(msg.id);
                            return next;
                          });
                          return;
                        }
                        setActionMsg(msg);
                      }}
                    >
                    <div
                      id={`grp-msg-${msg.id}`}
                      className={`group flex flex-col ${isOwn ? 'items-end' : 'items-start'} ${
                        isActiveSearchMatch ? 'ring-2 ring-amber-400/70 rounded-2xl p-0.5' : ''
                      }`}
                    >
                      {!isOwn && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectProfile({ userId: msg.sender_id, profile: senderProf ?? null });
                          }}
                          className="text-[11px] font-semibold text-[var(--accent)] mb-1 px-1 hover:underline cursor-pointer"
                        >
                          {senderLabel}
                        </button>
                      )}
                      <div className={`flex items-center gap-2 max-w-full ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
                        {selectMode && (
                          <span
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                              isSelectedForMulti
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                                : 'border-[var(--text-muted)] bg-[var(--bg-surface-elevated)]'
                            }`}
                          >
                            {isSelectedForMulti && <Check className="w-3 h-3" />}
                          </span>
                        )}
                        {(() => {
                          const loc = extractLocationPayload(msg.type, msg.metadata, msg.body);
                          const poll = extractPollPayload(msg.type, msg.metadata);
                          const sharedContact = extractContactSharePayload(msg.metadata);
                          const isMediaOnly =
                            msg.type === 'photo' ||
                            msg.type === 'video' ||
                            msg.type === 'circular_video' ||
                            (atts.length > 0 && atts.every((a) => a.media_category === 'photo' || a.media_category === 'video' || a.media_category === 'circular_video'));
                          const isBubblelessEmoji =
                            extendedPrefs.chat.big_emoji &&
                            msg.type === 'text' &&
                            atts.length === 0 &&
                            !loc &&
                            !poll &&
                            !sharedContact &&
                            editingMsg?.id !== msg.id &&
                            isPureEmojiMessage(msg.body);
                          const isBubbleless = isMediaOnly || isBubblelessEmoji || Boolean(loc);

                          return (
                            <div
                              style={{
                                ...(isOwn && !isBubbleless ? { backgroundColor: ownBubbleColor } : undefined),
                                borderRadius: isBubbleless ? '16px' : `${extendedPrefs.chat.message_corner_radius}px`,
                              }}
                              className={`max-w-[84%] sm:max-w-[70%] ${
                                isBubbleless
                                  ? 'p-0 bg-transparent shadow-none border-0 cursor-pointer flex flex-col'
                                  : `px-3.5 py-2 ${textSizeClass} cursor-pointer ${
                                      isOwn
                                        ? 'text-white shadow-sm shadow-[var(--accent)]/20'
                                        : 'backdrop-blur-md bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] text-[var(--text-primary)] shadow-xs'
                                    }`
                              } ${isBubbleless && isOwn ? 'items-end' : isBubbleless ? 'items-start' : ''}`}
                            >
                              {isForwarded && (
                                <div
                                  className={`mb-1 flex items-center gap-1 text-[10px] font-semibold ${
                                    isBubbleless
                                      ? 'px-2.5 py-1 rounded-full backdrop-blur-md bg-[var(--bg-surface-elevated)]/88 border border-[var(--border-hairline)] text-[var(--accent)] shadow-xs'
                                      : isOwn
                                      ? 'text-white/80'
                                      : 'text-[var(--accent)]'
                                  }`}
                                >
                                  <Forward className="w-3 h-3" />
                                  <span>{t.chats.forwardedTag}</span>
                                </div>
                              )}

                              {repliedMsg && (
                                <div
                                  className={`mb-1.5 px-2.5 py-1 rounded-lg border-s-2 text-[11px] truncate max-w-full ${
                                    isBubbleless
                                      ? 'backdrop-blur-md bg-[var(--bg-surface-elevated)]/90 border-[var(--accent)] text-[var(--text-secondary)] shadow-xs'
                                      : isOwn
                                      ? 'bg-black/15 border-white/70 text-white/90'
                                      : 'bg-[var(--bg-subtle)] border-[var(--accent)] text-[var(--text-secondary)]'
                                  }`}
                                >
                                  <AppleEmojiText text={repliedMsg.body} />
                                </div>
                              )}

                              <div onClick={(e) => e.stopPropagation()}>
                                <MessageAttachmentsView
                                  attachments={atts}
                                  isOwn={isOwn}
                                  videoAutoplay={userSettings?.video_autoplay ?? false}
                                  voicePlaybackSpeed={Number(userSettings?.voice_playback_speed ?? 1)}
                                  userSettings={userSettings}
                                />
                              </div>

                              {(() => {
                                if (loc) {
                                  return <MessageLocationCard location={loc} isOwn={isOwn} />;
                                }
                                if (poll) {
                                  return (
                                    <MessagePollCard
                                      poll={hydratePollWithLocalVotes(msg.id, poll)}
                                      currentUserId={currentUserId}
                                      isOwn={isOwn}
                                      onVote={(selectedIds) => void handleVotePoll(msg, selectedIds)}
                                    />
                                  );
                                }
                                if (sharedContact) {
                                  return (
                                    <MessageContactCard
                                      contact={sharedContact}
                                      isOwn={isOwn}
                                      onInspectContact={(c) =>
                                        setInspectProfile({
                                          userId: c.user_id,
                                          profile: details.profilesMap.get(c.user_id) ?? null,
                                        })
                                      }
                                    />
                                  );
                                }
                                return editingMsg?.id === msg.id ? (
                                  <form
                                    onClick={(e) => e.stopPropagation()}
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      void editMessageText(msg.id, editText)
                                        .then((u) => {
                                          setMessages((curr) => mergeMessagesChronological(curr, [u]));
                                          setEditingMsg(null);
                                        })
                                        .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                                    }}
                                    className="space-y-1.5 min-w-[200px]"
                                  >
                                    <input
                                      type="text"
                                      dir="auto"
                                      value={editText}
                                      onChange={(e) => setEditText(e.target.value)}
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-black/25 text-white text-xs focus:outline-none"
                                      autoFocus
                                    />
                                    <div className="flex justify-end gap-1.5 text-[11px]">
                                      <button type="button" onClick={() => setEditingMsg(null)} className="px-2 py-1 rounded bg-black/20">
                                        {t.common.cancel}
                                      </button>
                                      <button type="submit" className="px-2 py-1 rounded bg-white text-[var(--accent)] font-semibold">
                                        {t.chats.saveEdit}
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  (msg.type === 'text' || atts.length === 0 || !msg.body.startsWith('[')) && (
                                    <p dir="auto" className={isBubblelessEmoji ? 'leading-none' : 'whitespace-pre-wrap break-words leading-relaxed'}>
                                      <RichFormattedText
                                        text={msg.body}
                                        isOwn={isOwn}
                                        isIncomingNew={newlyArrivedIds.has(msg.id)}
                                        searchHighlight={searchOpen ? searchQuery : ''}
                                        bigEmoji={extendedPrefs.chat.big_emoji}
                                      />
                                    </p>
                                  )
                                );
                              })()}

                              <div onClick={(e) => e.stopPropagation()}>
                                <MessageReactionsBar
                                  reactions={reacts}
                                  currentUserId={currentUserId}
                                  isOwn={isOwn && !isBubbleless}
                                  onToggleEmoji={(emoji) => handleToggleReaction(msg, emoji)}
                                />
                              </div>

                              <div
                                className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-mono-num ${
                                  isBubbleless
                                    ? 'w-fit px-2 py-0.5 rounded-full bg-black/35 backdrop-blur-md text-white shadow-xs'
                                    : isOwn
                                    ? 'text-white/75'
                                    : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {msg.is_silent && <BellOff className="w-3 h-3" />}
                                {isPinnedMsg && <Pin className="w-3 h-3" />}
                                {msg.is_edited && <span>{t.chats.editedTag}</span>}
                                <span>{new Date(msg.created_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </SwipeableMessageRow>
                  </React.Fragment>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          <ScrollToBottomButton
            visible={showScrollBottom}
            onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })}
          />

          {selectMode ? (
            <MultiSelectActionBar
              count={selectedIds.size}
              onCopySelected={() => {
                const text = visibleMessages
                  .filter((m) => selectedIds.has(m.id) && m.body)
                  .map((m) => m.body)
                  .join('\n');
                if (text) {
                  void navigator.clipboard?.writeText(text);
                  showToast(t.chats.copiedMessage, 'success');
                }
                setSelectMode(false);
                setSelectedIds(new Set());
              }}
              onForwardSelected={() => {
                const picked = visibleMessages.filter((m) => selectedIds.has(m.id));
                if (picked.length > 0) setBatchForwardMsgs(picked);
              }}
              onDeleteSelected={() => {
                const picked = visibleMessages.filter((m) => selectedIds.has(m.id));
                picked.forEach((m) => {
                  void deleteMessageForMe(m, currentUserId).then((u) =>
                    setMessages((curr) => mergeMessagesChronological(curr, [u])),
                  );
                });
                setSelectMode(false);
                setSelectedIds(new Set());
              }}
              onCancel={() => {
                setSelectMode(false);
                setSelectedIds(new Set());
              }}
            />
          ) : (
          /* Telegram Latest Liquid Glass Morphing Composer */
          <footer className="px-2.5 sm:px-4 pb-3 pt-1.5 bg-gradient-to-t from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/45 to-transparent space-y-2 shrink-0">
            {replyingTo && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/90 border border-[var(--border-hairline)] shadow-sm text-xs">
                <span className="truncate flex items-center gap-2">
                  <Reply className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <strong className="text-[var(--accent)]">{t.chats.replyingTo}: </strong>
                  <AppleEmojiText text={replyingTo.body} />
                </span>
                <button type="button" onClick={() => setReplyingTo(null)} className="p-1 rounded-full cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {slowRemaining > 0 && (
              <div className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/25 text-amber-600 dark:text-amber-300 text-[11px] font-mono-num text-center">
                {t.chats.slowModeWaitPrefix} {slowRemaining}{t.chats.slowModeSecondsSuffix}
              </div>
            )}

            {isBanned ? (
              <div className="py-2.5 px-4 rounded-full backdrop-blur-2xl bg-rose-500/15 border border-rose-500/20 text-center text-xs text-rose-500 font-medium">
                {t.chats.groupBannedNotice}
              </div>
            ) : !canSend ? (
              <div className="py-2.5 px-4 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] text-center text-xs text-[var(--text-muted)]">
                {t.chats.groupReadOnlyNotice}
              </div>
            ) : (
              <form onSubmit={handleSend} className="flex items-end gap-2">
                <div className="flex-1 flex items-end gap-1 rounded-[26px] backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/15 px-1.5 py-1 shadow-sm transition-all">
                  <AttachmentTrayPopover
                    disabled={uploading}
                    allowMedia={Boolean(details.group.allow_media_sharing || canManageMessages)}
                    allowFiles={Boolean(details.group.allow_file_sharing || canManageMessages)}
                    onPickFile={(f, k) => void handlePickAttachment(f, k)}
                    onSendLocation={handleSendLocation}
                    onSendPoll={handleSendPoll}
                    onSendContact={handleSendContact}
                  />
                  <textarea
                    ref={composerInputRef}
                    rows={1}
                    dir="auto"
                    maxLength={MAX_MESSAGE_LENGTH}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (extendedPrefs.chat.send_by_enter && e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend(e);
                      }
                    }}
                    placeholder={uploading ? t.chats.uploadingMedia : t.chats.typeMessagePlaceholder}
                    className="flex-1 min-h-[38px] max-h-32 px-2 py-2 bg-transparent text-sm focus:outline-none resize-none"
                  />

                  {scheduledItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setScheduleModalOpen(true)}
                      title={t.chats.scheduledMessagesTitle}
                      className="h-8 px-2 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-mono-num font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <CalendarClock className="w-3.5 h-3.5" />
                      <span>{scheduledItems.length}</span>
                    </button>
                  )}

                  <EmojiStickerPicker
                    disabled={uploading}
                    onInsertEmoji={(emoji) => setDraft((prev) => `${prev}${emoji}`)}
                    onSendSticker={(emoji) => void sendGroupBody(emoji)}
                    onApplyFormat={applyFormatToken}
                  />
                </div>

                {draft.trim().length > 0 ? (
                  <div ref={sendMenuRef} className="relative flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSendMenuOpen((v) => !v)}
                      aria-label={t.chats.scheduleMessage}
                      title={t.chats.scheduleMessage}
                      className="w-9 h-9 rounded-full bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--accent)] flex items-center justify-center shadow-xs cursor-pointer"
                    >
                      <CalendarClock className="w-4 h-4" />
                    </button>
                    <button
                      type="submit"
                      disabled={sending || slowRemaining > 0}
                      aria-label={sending ? t.chats.sending : t.chats.sendMessage}
                      className="w-11 h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white flex items-center justify-center shadow-md shadow-[var(--accent)]/30 transition-transform active:scale-95 cursor-pointer shrink-0"
                    >
                      {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-[18px] h-[18px] rtl:-scale-x-100" />}
                    </button>
                    {sendMenuOpen && (
                      <div className="absolute bottom-full mb-2 end-0 w-48 glass-elevated rounded-2xl border border-[var(--border-hairline)] shadow-xl py-1 z-30 text-xs">
                        <button
                          type="button"
                          onClick={() => void handleSend(undefined, true)}
                          className="w-full px-3.5 py-2.5 flex items-center gap-2 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                        >
                          <BellOff className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <span>{t.chats.sendSilently}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSendMenuOpen(false);
                            setScheduleModalOpen(true);
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center gap-2 hover:bg-[var(--bg-subtle)] text-start cursor-pointer"
                        >
                          <CalendarClock className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <span>{t.chats.scheduleMessage}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <HoldVoiceVideoButton
                    disabled={uploading}
                    onSendRecorded={handleSendRecorded}
                    onError={(msg) => showToast(msg, 'error')}
                  />
                )}
              </form>
            )}
          </footer>
          )}
        </>
      )}

      <MessageActionModal
        message={actionMsg}
        isOwn={actionMsg ? actionMsg.sender_id === currentUserId : false}
        canDeleteForAll={Boolean(actionMsg && (actionMsg.sender_id === currentUserId || canManageMessages))}
        canPin={true}
        isPinned={Boolean(actionMsg && (actionMsg.id === localPinnedId || actionMsg.is_pinned))}
        isGroup={true}
        seenMembers={seenMembersForActionMsg}
        onClose={() => setActionMsg(null)}
        onReply={(m) => setReplyingTo(m)}
        onCopy={(m) => {
          if (m.body) {
            void navigator.clipboard?.writeText(m.body);
            showToast(t.chats.copiedMessage, 'success');
          }
        }}
        onForward={(m) => setForwardMsg(m)}
        onTogglePin={(m) => void handleTogglePin(m)}
        onEdit={(m) => {
          setEditingMsg(m);
          setEditText(m.body);
        }}
        onDeleteForMe={(m) => {
          void deleteMessageForMe(m, currentUserId)
            .then((u) => setMessages((curr) => mergeMessagesChronological(curr, [u])))
            .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
        }}
        onDeleteForAll={(m) => {
          void deleteMessageForAll(m.id)
            .then(() => setMessages((curr) => curr.filter((x) => x.id !== m.id)))
            .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
        }}
        onQuickReact={(m, emoji) => handleToggleReaction(m, emoji)}
        onSelectMultiple={(m) => {
          setSelectMode(true);
          setSelectedIds(new Set([m.id]));
        }}
        onInspectProfile={(uid, prof) => setInspectProfile({ userId: uid, profile: prof })}
      />

      <ForwardTargetModal
        open={Boolean(forwardMsg) || batchForwardMsgs.length > 0}
        conversations={forwardConversations}
        groups={forwardGroups}
        onClose={() => {
          setForwardMsg(null);
          setBatchForwardMsgs([]);
        }}
        onSelectSavedMessages={handleSaveToSavedMessages}
        onSelectTarget={(target) => void handleForwardSelect(target)}
      />

      <ScheduleMessageModal
        open={scheduleModalOpen}
        draftPreview={draft}
        scheduledItems={scheduledItems}
        onClose={() => setScheduleModalOpen(false)}
        onSchedule={(scheduledFor, isSilent) => {
          const clean = draft.trim();
          if (!clean) return;
          const nextItem: ScheduledChatItem = {
            id: `sch-${Date.now()}`,
            scopeKey,
            body: clean,
            scheduledFor,
            isSilent,
            createdAt: new Date().toISOString(),
          };
          const nextList = [...scheduledItems, nextItem];
          saveScheduledItems(scopeKey, nextList);
          setScheduledItems(nextList);
          setDraft('');
          setScheduleModalOpen(false);
          showToast(t.chats.scheduleBadgeLabel, 'success');
        }}
        onSendScheduledNow={(item) => {
          const remaining = scheduledItems.filter((s) => s.id !== item.id);
          saveScheduledItems(scopeKey, remaining);
          setScheduledItems(remaining);
          void sendGroupBody(item.body, { isSilent: item.isSilent });
          if (remaining.length === 0) setScheduleModalOpen(false);
        }}
        onDeleteScheduled={(id) => {
          const remaining = scheduledItems.filter((s) => s.id !== id);
          saveScheduledItems(scopeKey, remaining);
          setScheduledItems(remaining);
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
