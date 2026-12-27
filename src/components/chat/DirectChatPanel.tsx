import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  BellOff,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  Forward,
  Loader2,
  MessageCircle,
  Phone,
  Pin,
  RefreshCw,
  Reply,
  Send,
  Video,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { UserProfileModal } from '../UserProfileModal';
import {
  CHAT_PAGE_SIZE,
  MAX_MESSAGE_LENGTH,
  addUserToContacts,
  archiveDirectConversation,
  blockDirectUser,
  checkIsBlocked,
  checkIsContact,
  deleteMessageForAll,
  deleteMessageForMe,
  editMessageText,
  fetchAttachmentsForMessages,
  fetchMessagesPage,
  fetchReactionsForMessages,
  filterMessagesAfterClear,
  filterVisibleMessagesForUser,
  forwardChatMessage,
  getClearedAtTimestamp,
  getLocalPinnedMessageId,
  hydratePollWithLocalVotes,
  markConversationRead,
  mergeMessagesChronological,
  sendContactShareMessage,
  sendDirectMessage,
  sendLocationMessage,
  sendMediaMessage,
  sendPollMessage,
  setClearedAtTimestamp,
  setConversationMuted,
  setLocalPinnedMessageId,
  subscribeToDirectThread,
  toggleMessageReaction,
  togglePinMessage,
  unblockDirectUser,
  voteOnPollMessage,
} from '../../lib/chat';
import type { GroupListItem } from '../../lib/communities';
import {
  compressImageToDataUrl,
  getChatWallpaper,
  setChatWallpaper,
  validateMediaFile,
} from '../../lib/storage';
import { ChatHeaderMenu } from './ChatHeaderMenu';
import {
  AttachmentTrayPopover,
  HoldVoiceVideoButton,
  type AttachmentKind,
} from './ComposerExtras';
import { TelegramMediaEditorModal } from './TelegramMediaEditorModal';
import { EmojiStickerPicker } from './EmojiStickerPicker';
import { ForwardTargetModal, MessageActionModal } from './MessageActionModal';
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
  getChatDisappearingTimer,
  loadScheduledItems,
  saveScheduledItems,
  setChatDisappearingTimer,
  type DisappearingTimerValue,
  type ScheduledChatItem,
} from '../../lib/telegramChat';
import { useCall } from '../../contexts/CallContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import type {
  ChatMessage,
  DirectConversationSummary,
  MessageAttachment,
  MessageReaction,
  Profile,
  UserSettings,
} from '../../types/database';

interface DirectChatPanelProps {
  conversation: DirectConversationSummary;
  currentUserId: string;
  userSettings?: UserSettings | null;
  showTimestamps?: boolean;
  showReadReceipts?: boolean;
  forwardConversations?: DirectConversationSummary[];
  forwardGroups?: GroupListItem[];
  onBack?: () => void;
  onConversationActivity: () => void;
  onChatDeleted?: () => void;
  onOpenGroup?: (groupId: string) => void;
  onStartChat?: (userId: string) => void;
}

export const DirectChatPanel: React.FC<DirectChatPanelProps> = ({
  conversation,
  currentUserId,
  userSettings = null,
  showTimestamps = true,
  showReadReceipts = true,
  forwardConversations = [],
  forwardGroups = [],
  onBack,
  onConversationActivity,
  onChatDeleted,
  onOpenGroup,
  onStartChat,
}) => {
  const { t, lang } = useLanguage();
  const { accentColor } = useTheme();
  const { showToast } = useToast();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
  const scopeKey = `conv:${conversation.conversation_id}`;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [attachmentsMap, setAttachmentsMap] = useState<Map<string, MessageAttachment[]>>(new Map());
  const [reactionsMap, setReactionsMap] = useState<Map<string, MessageReaction[]>>(new Map());
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [editText, setEditText] = useState('');
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [isMuted, setIsMuted] = useState(conversation.my_is_muted);
  const [otherLastReadAt, setOtherLastReadAt] = useState<string | null>(conversation.other_last_read_at);
  const [otherTyping, setOtherTyping] = useState(false);
  const [showOtherProfile, setShowOtherProfile] = useState(false);
  const [inspectSharedContact, setInspectSharedContact] = useState<ContactSharePayload | null>(null);
  const [newlyArrivedIds, setNewlyArrivedIds] = useState<Set<string>>(() => new Set());
  const [customWallpaper, setCustomWallpaper] = useState<string | null>(() => getChatWallpaper(scopeKey));
  const [clearedAt, setClearedAt] = useState<string | null>(() => getClearedAtTimestamp(currentUserId, scopeKey));
  const [localPinnedId, setLocalPinnedId] = useState<string | null>(() => getLocalPinnedMessageId(scopeKey));
  const [isContact, setIsContact] = useState<boolean>(true);
  const [isBlockedState, setIsBlockedState] = useState<boolean>(conversation.is_blocked);

  // Latest Telegram direct-chat upgrades
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchForwardMsgs, setBatchForwardMsgs] = useState<ChatMessage[]>([]);
  const [disappearingTimer, setDisappearingTimer] = useState<DisappearingTimerValue>(() =>
    getChatDisappearingTimer(scopeKey),
  );
  const [scheduledItems, setScheduledItems] = useState<ScheduledChatItem[]>(() =>
    loadScheduledItems(scopeKey),
  );
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const { callState: activeCallState, startCall } = useCall();
  const [pendingMediaAttachment, setPendingMediaAttachment] = useState<{
    file: File;
    kind: AttachmentKind;
  } | null>(null);

  const extendedPrefs = useMemo(() => loadExtendedSettingsPrefs(currentUserId), [currentUserId]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const sendMenuRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollActionRef = useRef<'bottom' | 'preserve' | 'none'>('bottom');
  const prevScrollHeightRef = useRef<number>(0);
  const hasSubscribedOnceRef = useRef<boolean>(false);
  const typingChannelRef = useRef<ReturnType<NonNullable<typeof import('../../lib/supabase').supabase>['channel']> | null>(null);
  const lastTypingBroadcastRef = useRef<number>(0);
  const otherTypingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setOtherLastReadAt(conversation.other_last_read_at);
    setIsMuted(conversation.my_is_muted);
    setIsBlockedState(conversation.is_blocked);
    setCustomWallpaper(getChatWallpaper(scopeKey));
    setClearedAt(getClearedAtTimestamp(currentUserId, scopeKey));
    setLocalPinnedId(getLocalPinnedMessageId(scopeKey));
    setDisappearingTimer(getChatDisappearingTimer(scopeKey));
    setScheduledItems(loadScheduledItems(scopeKey));
    setSearchOpen(false);
    setSearchQuery('');
    setSelectMode(false);
    setSelectedIds(new Set());
  }, [conversation.conversation_id, conversation.other_last_read_at, conversation.my_is_muted, conversation.is_blocked, currentUserId, scopeKey]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      checkIsContact(currentUserId, conversation.other_user_id),
      checkIsBlocked(currentUserId, conversation.other_user_id),
    ])
      .then(([exists, blocked]) => {
        if (!active) return;
        setIsContact(exists);
        setIsBlockedState(blocked || conversation.is_blocked);
      })
      .catch(() => {
        if (active) setIsContact(false);
      });
    return () => {
      active = false;
    };
  }, [currentUserId, conversation.other_user_id, conversation.is_blocked]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    bottomAnchorRef.current?.scrollIntoView({ behavior, block: 'end' });
  }, []);

  const hydrateAuxData = useCallback(async (msgs: ChatMessage[]) => {
    const ids = msgs.map((m) => m.id);
    if (ids.length === 0) return;
    const [att, react] = await Promise.all([
      fetchAttachmentsForMessages(ids),
      fetchReactionsForMessages(ids),
    ]);
    setAttachmentsMap(att);
    setReactionsMap(react);
  }, []);

  const loadInitialMessages = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    pendingScrollActionRef.current = 'bottom';
    try {
      const page = await fetchMessagesPage(conversation.conversation_id, {
        limit: CHAT_PAGE_SIZE,
      });
      setMessages(page.messages);
      setHasMore(page.hasMore);
      await Promise.all([
        hydrateAuxData(page.messages),
        markConversationRead(conversation.conversation_id).catch(() => null),
      ]);
      onConversationActivity();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.chats.unauthorizedOrMissing);
    } finally {
      setLoading(false);
    }
  }, [conversation.conversation_id, hydrateAuxData, onConversationActivity, t.chats.unauthorizedOrMissing]);

  useEffect(() => {
    setDraft('');
    setSendError(null);
    setReplyingTo(null);
    setEditingMsg(null);
    setActionMsg(null);
    setForwardMsg(null);
    setNewlyArrivedIds(new Set());
    hasSubscribedOnceRef.current = false;
    void loadInitialMessages();
  }, [conversation.conversation_id, loadInitialMessages]);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    if (pendingScrollActionRef.current === 'bottom') {
      scrollToBottom('auto');
      pendingScrollActionRef.current = 'none';
    } else if (pendingScrollActionRef.current === 'preserve') {
      const delta = container.scrollHeight - prevScrollHeightRef.current;
      container.scrollTop = Math.max(0, delta);
      pendingScrollActionRef.current = 'none';
    }
  }, [messages, scrollToBottom]);

  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;

  useEffect(() => {
    const unsubscribe = subscribeToDirectThread(conversation.conversation_id, {
      onMessageInsert: (incoming) => {
        const container = scrollContainerRef.current;
        const nearBottom = container
          ? container.scrollHeight - container.scrollTop - container.clientHeight < 120
          : true;

        if (incoming.sender_id === currentUserId || nearBottom) {
          pendingScrollActionRef.current = 'bottom';
        }

        setNewlyArrivedIds((prev) => new Set(prev).add(incoming.id));
        setMessages((prev) => {
          const next = mergeMessagesChronological(prev, [incoming]);
          void hydrateAuxData(next);
          return next;
        });

        if (incoming.sender_id !== currentUserId) {
          void markConversationRead(conversation.conversation_id)
            .then(() => onConversationActivity())
            .catch(() => null);
        } else {
          onConversationActivity();
        }
      },
      onMessageUpdate: (updated) => {
        setMessages((prev) => mergeMessagesChronological(prev, [updated]));
        onConversationActivity();
      },
      onParticipantReadUpdate: (userId, lastReadAt) => {
        if (userId === conversation.other_user_id && lastReadAt) {
          setOtherLastReadAt(lastReadAt);
        }
      },
      onAuxChanged: () => {
        void hydrateAuxData(messagesRef.current);
      },
      onStatusChange: (status) => {
        if (status === 'SUBSCRIBED') {
          if (hasSubscribedOnceRef.current) {
            void fetchMessagesPage(conversation.conversation_id, { limit: CHAT_PAGE_SIZE })
              .then((latest) => {
                setMessages((prev) => {
                  const next = mergeMessagesChronological(prev, latest.messages);
                  void hydrateAuxData(next);
                  return next;
                });
                return markConversationRead(conversation.conversation_id).catch(() => null);
              })
              .then(() => onConversationActivity())
              .catch(() => null);
          }
          hasSubscribedOnceRef.current = true;
        }
      },
    });

    return unsubscribe;
  }, [conversation.conversation_id, conversation.other_user_id, currentUserId, hydrateAuxData, onConversationActivity]);

  const typingIndicatorsEnabled = userSettings?.show_typing_indicators ?? true;

  useEffect(() => {
    setOtherTyping(false);
    if (!supabase || conversation.is_blocked || !typingIndicatorsEnabled) {
      typingChannelRef.current = null;
      return;
    }
    const client = supabase;
    const ch = client
      .channel(`dm-typing:${conversation.conversation_id}`)
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const p = payload as { userId?: string; typing?: boolean } | null;
        if (!p || p.userId !== conversation.other_user_id) return;
        if (otherTypingTimerRef.current !== null) {
          window.clearTimeout(otherTypingTimerRef.current);
          otherTypingTimerRef.current = null;
        }
        if (p.typing) {
          setOtherTyping(true);
          otherTypingTimerRef.current = window.setTimeout(() => {
            setOtherTyping(false);
            otherTypingTimerRef.current = null;
          }, 3200);
        } else {
          setOtherTyping(false);
        }
      })
      .subscribe();
    typingChannelRef.current = ch;

    return () => {
      typingChannelRef.current = null;
      if (otherTypingTimerRef.current !== null) {
        window.clearTimeout(otherTypingTimerRef.current);
        otherTypingTimerRef.current = null;
      }
      void client.removeChannel(ch);
    };
  }, [conversation.conversation_id, conversation.other_user_id, conversation.is_blocked, typingIndicatorsEnabled]);

  const emitTypingStatus = useCallback(
    (typing: boolean) => {
      if (!typingIndicatorsEnabled || !typingChannelRef.current) return;
      const now = Date.now();
      if (typing && now - lastTypingBroadcastRef.current < 1600) return;
      lastTypingBroadcastRef.current = typing ? now : 0;
      void typingChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: { userId: currentUserId, typing },
      });
    },
    [currentUserId, typingIndicatorsEnabled],
  );

  const handleLoadOlder = async () => {
    if (loadingOlder || !hasMore || messages.length === 0) return;
    const oldest = messages[0];
    const container = scrollContainerRef.current;
    prevScrollHeightRef.current = container ? container.scrollHeight : 0;
    pendingScrollActionRef.current = 'preserve';

    setLoadingOlder(true);
    try {
      const olderPage = await fetchMessagesPage(conversation.conversation_id, {
        beforeCreatedAt: oldest.created_at,
        limit: CHAT_PAGE_SIZE,
      });
      setMessages((prev) => {
        const next = mergeMessagesChronological(olderPage.messages, prev);
        void hydrateAuxData(next);
        return next;
      });
      setHasMore(olderPage.hasMore);
    } catch (err) {
      pendingScrollActionRef.current = 'none';
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const sendDirectBody = useCallback(
    async (rawText: string, options?: { isSilent?: boolean; replyToId?: string | null }) => {
      if (sending || conversation.is_blocked) return;
      const trimmed = rawText.trim();
      if (!trimmed) {
        setSendError(t.chats.emptyMessageWarning);
        return;
      }

      const replyId = options?.replyToId ?? replyingTo?.id ?? null;
      const isSilent = Boolean(options?.isSilent);
      setReplyingTo(null);

      setSending(true);
      setSendError(null);

      try {
        emitTypingStatus(false);
        const created = await sendDirectMessage(conversation.conversation_id, currentUserId, trimmed, {
          replyToId: replyId,
          isSilent,
        });
        pendingScrollActionRef.current = 'bottom';
        setNewlyArrivedIds((prev) => new Set(prev).add(created.id));
        setMessages((prev) => mergeMessagesChronological(prev, [created]));
        onConversationActivity();
      } catch (err) {
        const msg = err instanceof Error ? err.message : t.common.errorGeneric;
        setSendError(msg);
        showToast(msg, 'error');
        throw err;
      } finally {
        setSending(false);
      }
    },
    [
      conversation.conversation_id,
      conversation.is_blocked,
      currentUserId,
      emitTypingStatus,
      onConversationActivity,
      replyingTo?.id,
      sending,
      showToast,
      t.chats.emptyMessageWarning,
      t.common.errorGeneric,
    ],
  );

  const handleSend = async (e?: React.FormEvent, isSilent = false) => {
    if (e) e.preventDefault();
    if (sending || conversation.is_blocked) return;

    const trimmed = draft.trim();
    if (!trimmed) {
      setSendError(t.chats.emptyMessageWarning);
      return;
    }

    const previousDraft = draft;
    setDraft('');
    setSendMenuOpen(false);
    try {
      await sendDirectBody(trimmed, { isSilent });
    } catch {
      setDraft(previousDraft);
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

  // Process due scheduled messages cleanly every 8 seconds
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
        void sendDirectBody(item.body, { isSilent: item.isSilent }).catch(() => null);
      });
    };
    tick();
    const timer = window.setInterval(tick, 8000);
    return () => window.clearInterval(timer);
  }, [scheduledItems, scopeKey, sendDirectBody]);

  const handlePickAttachment = (file: File, kind: AttachmentKind) => {
    if (conversation.is_blocked) return;
    const context = kind === 'photo' ? 'image' : kind === 'video' ? 'video' : kind === 'music' ? 'music' : 'chat';
    const validation = validateMediaFile(file, context);
    if (!validation.valid) {
      showToast(validation.error ?? t.chats.fileSizeExceeded, 'error');
      return;
    }
    setPendingMediaAttachment({ file, kind });
  };

  const handleConfirmSendMedia = async (
    fileToUpload: File,
    options: {
      caption: string;
      sendAsFile: boolean;
      quality: string;
    },
  ) => {
    if (!pendingMediaAttachment || conversation.is_blocked) return;
    const { kind } = pendingMediaAttachment;
    setPendingMediaAttachment(null);

    const context = kind === 'photo' ? 'image' : kind === 'video' ? 'video' : kind === 'music' ? 'music' : 'chat';
    const validation = validateMediaFile(fileToUpload, context);
    if (!validation.valid) {
      showToast(validation.error ?? t.chats.fileSizeExceeded, 'error');
      return;
    }

    setUploadingMedia(true);
    try {
      const { message, attachment } = await sendMediaMessage({
        target: { conversationId: conversation.conversation_id },
        senderId: currentUserId,
        file: fileToUpload,
        caption: options.caption.trim(),
        replyToId: replyingTo?.id ?? null,
        forceMusic: kind === 'music',
        qualityLabel: options.quality,
      });
      setReplyingTo(null);
      pendingScrollActionRef.current = 'bottom';
      setMessages((prev) => mergeMessagesChronological(prev, [message]));
      setAttachmentsMap((prev) => new Map(prev).set(message.id, [attachment]));
      onConversationActivity();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSendRecorded = async (
    file: File,
    mode: 'voice' | 'circular_video',
    durationSec: number,
  ) => {
    if (conversation.is_blocked) return;
    setUploadingMedia(true);
    try {
      const { message, attachment } = await sendMediaMessage({
        target: { conversationId: conversation.conversation_id },
        senderId: currentUserId,
        file,
        caption: '',
        replyToId: replyingTo?.id ?? null,
        forceVoice: mode === 'voice',
        forceCircularVideo: mode === 'circular_video',
        durationSeconds: durationSec,
      });
      setReplyingTo(null);
      pendingScrollActionRef.current = 'bottom';
      setMessages((prev) => mergeMessagesChronological(prev, [message]));
      setAttachmentsMap((prev) => new Map(prev).set(message.id, [attachment]));
      onConversationActivity();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSendLocation = async (
    lat: number,
    lng: number,
    label?: string,
    options?: { isLive?: boolean; liveUntil?: string | null },
  ) => {
    if (conversation.is_blocked) return;
    try {
      const created = await sendLocationMessage({
        target: { conversationId: conversation.conversation_id },
        senderId: currentUserId,
        lat,
        lng,
        label,
        isLive: options?.isLive,
        liveUntil: options?.liveUntil,
        replyToId: replyingTo?.id ?? null,
      });
      setReplyingTo(null);
      pendingScrollActionRef.current = 'bottom';
      setMessages((prev) => mergeMessagesChronological(prev, [created]));
      onConversationActivity();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleSendPoll = async (poll: PollPayload) => {
    if (conversation.is_blocked || isBlockedState) return;
    try {
      const created = await sendPollMessage({
        target: { conversationId: conversation.conversation_id },
        senderId: currentUserId,
        poll,
        replyToId: replyingTo?.id ?? null,
      });
      setReplyingTo(null);
      pendingScrollActionRef.current = 'bottom';
      setMessages((prev) => mergeMessagesChronological(prev, [created]));
      onConversationActivity();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleSendContact = async (contact: ContactSharePayload) => {
    if (conversation.is_blocked || isBlockedState) return;
    try {
      const created = await sendContactShareMessage({
        target: { conversationId: conversation.conversation_id },
        senderId: currentUserId,
        contact,
        replyToId: replyingTo?.id ?? null,
      });
      setReplyingTo(null);
      pendingScrollActionRef.current = 'bottom';
      setMessages((prev) => mergeMessagesChronological(prev, [created]));
      onConversationActivity();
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
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? { ...m, metadata: { ...(m.metadata ?? {}), kind: 'poll', poll: nextPoll } }
          : m,
      ),
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMsg) return;
    try {
      const updated = await editMessageText(editingMsg.id, editText);
      setMessages((prev) => mergeMessagesChronological(prev, [updated]));
      setEditingMsg(null);
      setEditText('');
      onConversationActivity();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleDeleteForMe = async (msg: ChatMessage) => {
    try {
      const updated = await deleteMessageForMe(msg, currentUserId);
      setMessages((prev) => mergeMessagesChronological(prev, [updated]));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleDeleteForAll = async (msgId: string) => {
    try {
      await deleteMessageForAll(msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      onConversationActivity();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleToggleMute = async () => {
    const next = !isMuted;
    setIsMuted(next);
    try {
      await setConversationMuted(conversation.conversation_id, currentUserId, next);
      onConversationActivity();
    } catch (err) {
      setIsMuted(!next);
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleAddContact = async () => {
    try {
      await addUserToContacts(currentUserId, conversation.other_user_id);
      setIsContact(true);
      showToast(t.chats.addedToContacts, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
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
    const ownIds = messages.filter((m) => m.sender_id === currentUserId);
    await Promise.all(ownIds.map((m) => deleteMessageForMe(m, currentUserId).catch(() => null)));
    onConversationActivity();
    showToast(t.chats.clearHistoryDone, 'success');
  };

  const handleDeleteChat = async () => {
    try {
      await archiveDirectConversation(conversation.conversation_id, currentUserId);
      onConversationActivity();
      onChatDeleted?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleToggleBlock = async () => {
    const next = !isBlockedState;
    setIsBlockedState(next);
    try {
      if (next) {
        await blockDirectUser(currentUserId, conversation.other_user_id);
        showToast(t.profile.blockedSuccess, 'success');
      } else {
        await unblockDirectUser(currentUserId, conversation.other_user_id);
        showToast(t.profile.unblockedSuccess, 'success');
      }
      onConversationActivity();
    } catch (err) {
      setIsBlockedState(!next);
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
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
      .then(() => hydrateAuxData(messagesRef.current))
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
        if (target.conversationId === conversation.conversation_id) {
          pendingScrollActionRef.current = 'bottom';
          setMessages((prev) => mergeMessagesChronological(prev, [created]));
          if (sourceAtts.length > 0) {
            void hydrateAuxData([...messagesRef.current, created]);
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
      }
    }
    onConversationActivity();
    showToast(t.chats.forwardedSuccess, 'success');
  };

  const handleSaveToSavedMessages = () => {
    const queue = batchForwardMsgs.length > 0 ? batchForwardMsgs : forwardMsg ? [forwardMsg] : [];
    if (queue.length === 0) return;
    queue.forEach((m) => {
      if (m.body) {
        appendSavedMessage(currentUserId, m.body, conversation.other_display_name || conversation.other_username);
      }
    });
    setForwardMsg(null);
    setBatchForwardMsgs([]);
    setSelectMode(false);
    setSelectedIds(new Set());
    showToast(t.chats.savedToSavedMessages, 'success');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const enterSends = extendedPrefs.chat.send_by_enter;
    if (enterSends && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const visibleMessages = useMemo(
    () => filterMessagesAfterClear(filterVisibleMessagesForUser(messages, currentUserId), clearedAt),
    [messages, currentUserId, clearedAt],
  );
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

  const allLocalAttachments = useMemo(
    () => Array.from(attachmentsMap.values()).flat(),
    [attachmentsMap],
  );

  // In-chat search match calculation
  const searchMatchIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchOpen || !q) return [];
    return visibleMessages
      .filter((m) => m.body && m.body.toLowerCase().includes(q))
      .map((m) => m.id);
  }, [searchOpen, searchQuery, visibleMessages]);

  useEffect(() => {
    setActiveMatchIdx(searchMatchIds.length > 0 ? searchMatchIds.length - 1 : 0);
  }, [searchMatchIds.length, searchQuery]);

  useEffect(() => {
    if (!searchOpen || searchMatchIds.length === 0) return;
    const targetId = searchMatchIds[activeMatchIdx];
    if (targetId) {
      document.getElementById(`msg-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

  const disappearingLabel =
    disappearingTimer === '24h'
      ? t.chats.disappearing24h
      : disappearingTimer === '7d'
      ? t.chats.disappearing7d
      : disappearingTimer === '1m'
      ? t.chats.disappearing1m
      : '';

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const formatDayLabel = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch {
      return iso.slice(0, 10);
    }
  };

  const isMessageRead = (msg: ChatMessage) => {
    if (!showReadReceipts || !otherLastReadAt) return false;
    return new Date(msg.created_at).getTime() <= new Date(otherLastReadAt).getTime();
  };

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

  const otherName = conversation.other_display_name || conversation.other_username;

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden relative">
      {/* Telegram Latest Floating Liquid Glass Header */}
      <header className="sticky top-0 z-20 px-3 py-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-[var(--bg-canvas)]/90 via-[var(--bg-canvas)]/55 to-transparent backdrop-blur-[2px] shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={t.chats.backToChats}
              className="w-10 h-10 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-[18px] h-[18px] rtl:rotate-180" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowOtherProfile(true)}
            className="mx-auto h-11 ps-1.5 pe-4 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm flex items-center gap-2.5 min-w-0 max-w-[calc(100%-3rem)] text-start cursor-pointer group hover:bg-[var(--bg-surface-elevated)] transition-colors"
          >
            <div className="relative w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-semibold text-xs overflow-hidden shrink-0">
              {conversation.other_avatar_url ? (
                <img
                  src={conversation.other_avatar_url}
                  alt={otherName}
                  className="w-full h-full object-cover"
                />
              ) : (
                otherName.slice(0, 1).toUpperCase()
              )}
              {conversation.other_is_online && !conversation.is_blocked && !isBlockedState && (
                <span
                  aria-label={t.profile.onlineNow}
                  className="absolute bottom-0 end-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-surface-elevated)]"
                />
              )}
            </div>

            <div className="min-w-0">
              <h2 className="font-display text-[13.5px] font-bold truncate leading-tight group-hover:text-[var(--accent)] transition-colors">
                {otherName}
              </h2>
              {!conversation.is_blocked && !isBlockedState && (
                <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 truncate mt-0.5 leading-none">
                  <span className={`truncate ${otherTyping ? 'text-[var(--accent)] font-semibold' : conversation.other_is_online ? 'text-sky-500 dark:text-sky-400 font-medium' : ''}`}>
                    {otherTyping
                      ? t.chats.typingIndicator
                      : conversation.other_is_online
                      ? t.profile.onlineNow
                      : conversation.other_last_seen_at
                      ? `${t.chats.lastSeenPrefix}: ${formatTime(conversation.other_last_seen_at)}`
                      : conversation.other_personal_status || '—'}
                  </span>
                </div>
              )}
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!conversation.is_blocked && !isBlockedState && (
            <>
              <button
                type="button"
                disabled={activeCallState !== 'idle'}
                onClick={() =>
                  void startCall({
                    conversationId: conversation.conversation_id,
                    callType: 'audio',
                    isBlocked: conversation.is_blocked || isBlockedState,
                    peer: {
                      userId: conversation.other_user_id,
                      username: conversation.other_username,
                      displayName: otherName,
                      avatarUrl: conversation.other_avatar_url,
                    },
                  })
                }
                aria-label={t.chats.audioCall}
                title={t.chats.audioCall}
                className="flex w-9 h-9 sm:w-10 sm:h-10 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm items-center justify-center text-[var(--text-primary)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)] disabled:opacity-45 transition-colors cursor-pointer"
              >
                <Phone className="w-[16px] h-[16px] sm:w-[17px] sm:h-[17px]" />
              </button>
              <button
                type="button"
                disabled={activeCallState !== 'idle'}
                onClick={() =>
                  void startCall({
                    conversationId: conversation.conversation_id,
                    callType: 'video',
                    isBlocked: conversation.is_blocked || isBlockedState,
                    peer: {
                      userId: conversation.other_user_id,
                      username: conversation.other_username,
                      displayName: otherName,
                      avatarUrl: conversation.other_avatar_url,
                    },
                  })
                }
                aria-label={t.chats.videoCall}
                title={t.chats.videoCall}
                className="hidden sm:flex w-10 h-10 rounded-full backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm items-center justify-center text-[var(--text-primary)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)] disabled:opacity-45 transition-colors cursor-pointer"
              >
                <Video className="w-[17px] h-[17px]" />
              </button>
            </>
          )}
          <ChatHeaderMenu
            mode="direct"
            isMuted={isMuted}
            showAddContact={!isContact}
            hasCustomWallpaper={Boolean(customWallpaper)}
            disappearingTimer={disappearingTimer}
            onToggleMute={handleToggleMute}
            onAddContact={handleAddContact}
            onSearchMessages={() => setSearchOpen((v) => !v)}
            onAudioCall={() =>
              void startCall({
                conversationId: conversation.conversation_id,
                callType: 'audio',
                isBlocked: conversation.is_blocked || isBlockedState,
                peer: {
                  userId: conversation.other_user_id,
                  username: conversation.other_username,
                  displayName: otherName,
                  avatarUrl: conversation.other_avatar_url,
                },
              })
            }
            onVideoCall={() =>
              void startCall({
                conversationId: conversation.conversation_id,
                callType: 'video',
                isBlocked: conversation.is_blocked || isBlockedState,
                peer: {
                  userId: conversation.other_user_id,
                  username: conversation.other_username,
                  displayName: otherName,
                  avatarUrl: conversation.other_avatar_url,
                },
              })
            }
            onChangeDisappearingTimer={(val) => {
              setDisappearingTimer(val);
              setChatDisappearingTimer(scopeKey, val);
              showToast(t.common.savedSuccess, 'success');
            }}
            onPickWallpaperFile={(file) => void handlePickWallpaper(file)}
            onResetWallpaper={handleResetWallpaper}
            onClearHistory={() => void handleClearHistory()}
            onDeleteOrLeave={() => void handleDeleteChat()}
          />
        </div>
      </header>

      {searchOpen && (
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

      {disappearingTimer !== 'off' && (
        <div className="mx-3 mb-1 px-3 py-1 rounded-full bg-[var(--accent-soft)]/70 border border-[var(--accent)]/20 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--accent)] shrink-0">
          <Clock className="w-3.5 h-3.5" />
          <span>{t.chats.disappearingBannerPrefix}: {disappearingLabel}</span>
        </div>
      )}

      {/* Floating Glass Pinned Message Banner */}
      {pinnedMsg && (
        <div className="mx-3 mb-1 px-3.5 py-2 rounded-2xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/88 border border-[var(--border-hairline)] shadow-sm flex items-center justify-between gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => {
              document.getElementById(`msg-${pinnedMsg.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
        ref={scrollContainerRef}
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
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-5 py-4 space-y-2 ${
          customWallpaper ? '' : wallpaperClass
        }`}
      >
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
            <span>{t.chats.loadingMessages}</span>
          </div>
        ) : errorMsg ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 max-w-sm mx-auto">
            <AlertCircle className="w-8 h-8 text-rose-500" />
            <p className="text-sm text-[var(--text-secondary)]">{errorMsg}</p>
            <button
              type="button"
              onClick={loadInitialMessages}
              className="inline-flex items-center gap-2 min-h-[38px] px-4 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.chats.retry}</span>
            </button>
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2.5 max-w-sm mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <MessageCircle className="w-6 h-6" />
            </div>
            <h3 className="font-display text-base font-bold">{t.chats.noMessagesYet}</h3>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">{t.chats.sayHelloDesc}</p>
          </div>
        ) : (
          <>
            {hasMore && (
              <div className="flex justify-center pb-2">
                <button
                  type="button"
                  onClick={handleLoadOlder}
                  disabled={loadingOlder}
                  className="inline-flex items-center gap-2 h-8 px-3.5 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer disabled:opacity-60 shadow-xs"
                >
                  {loadingOlder && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{loadingOlder ? t.chats.loadingOlder : t.chats.loadOlder}</span>
                </button>
              </div>
            )}

            {visibleMessages.map((msg, idx) => {
              const isOwn = msg.sender_id === currentUserId;
              const prevMsg = idx > 0 ? visibleMessages[idx - 1] : null;
              const dayKey = new Date(msg.created_at).toDateString();
              const prevDayKey = prevMsg ? new Date(prevMsg.created_at).toDateString() : null;
              const showDateDivider = dayKey !== prevDayKey;
              const read = isOwn && isMessageRead(msg);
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
                          id={`msg-${msg.id}`}
                          className={`group flex items-center gap-2 ${
                            isOwn ? 'justify-end' : 'justify-start'
                          } ${isActiveSearchMatch ? 'ring-2 ring-amber-400/70 rounded-2xl p-0.5' : ''}`}
                        >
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
                                    : `px-3.5 py-2 ${textSizeClass} transition-shadow cursor-pointer ${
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
                                ? 'bg-black/15 border-white/75 text-white/90'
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
                                onInspectContact={(c) => setInspectSharedContact(c)}
                              />
                            );
                          }
                          return editingMsg?.id === msg.id ? (
                            <form onSubmit={handleSaveEdit} onClick={(e) => e.stopPropagation()} className="space-y-2 min-w-[200px]">
                              <input
                                type="text"
                                dir="auto"
                                value={editText}
                                onChange={(e) => setEditText(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-black/25 text-white text-xs focus:outline-none"
                                autoFocus
                              />
                              <div className="flex items-center justify-end gap-1.5 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => setEditingMsg(null)}
                                  className="px-2 py-1 rounded bg-black/20 cursor-pointer"
                                >
                                  {t.common.cancel}
                                </button>
                                <button
                                  type="submit"
                                  className="px-2 py-1 rounded bg-white text-[var(--accent)] font-semibold cursor-pointer"
                                >
                                  {t.chats.saveEdit}
                                </button>
                              </div>
                            </form>
                          ) : (
                            (msg.type === 'text' || atts.length === 0 || (msg.body && !msg.body.startsWith('['))) && (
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

                        {(showTimestamps || isOwn || msg.is_edited || isPinnedMsg || msg.is_silent) && (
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
                            {showTimestamps && <span>{formatTime(msg.created_at)}</span>}
                            {isOwn && (
                              <span aria-label={read ? t.chats.readLabel : t.chats.sentLabel}>
                                {read ? <CheckCheck className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )})()}
                  </div>
                </SwipeableMessageRow>
                </React.Fragment>
              );
            })}
          </>
        )}
        <div ref={bottomAnchorRef} />
      </div>

      <ScrollToBottomButton
        visible={showScrollBottom}
        onClick={() => scrollToBottom('smooth')}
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
            picked.forEach((m) => void handleDeleteForMe(m));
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
            <div className="flex items-center gap-2 truncate text-[var(--text-secondary)]">
              <Reply className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span className="font-semibold text-[var(--accent)] shrink-0">{t.chats.replyingTo}:</span>
              <span className="truncate">
                <AppleEmojiText text={replyingTo.body} />
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {conversation.is_blocked || isBlockedState ? (
          <div className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-full backdrop-blur-2xl bg-rose-500/15 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-medium">
            <Ban className="w-4 h-4 shrink-0" />
            <span>{t.chats.blockedNotice}</span>
          </div>
        ) : (
          <form onSubmit={handleSend} className="space-y-1.5">
            {sendError && (
              <p role="alert" className="text-xs text-rose-500 px-2">
                {sendError}
              </p>
            )}
            <div className="flex items-end gap-2">
              <div className="flex-1 flex items-end gap-1 rounded-[26px] backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/92 border border-[var(--border-hairline)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/15 px-1.5 py-1 shadow-sm transition-all">
                <AttachmentTrayPopover
                  disabled={uploadingMedia}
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
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft(val);
                    if (sendError) setSendError(null);
                    emitTypingStatus(val.trim().length > 0);
                  }}
                  onBlur={() => emitTypingStatus(false)}
                  onKeyDown={handleKeyDown}
                  placeholder={uploadingMedia ? t.chats.uploadingMedia : t.chats.typeMessagePlaceholder}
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
                  disabled={uploadingMedia}
                  onInsertEmoji={(emoji) => setDraft((prev) => `${prev}${emoji}`)}
                  onSendSticker={(emoji) => void sendDirectBody(emoji)}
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
                    disabled={sending}
                    aria-label={sending ? t.chats.sending : t.chats.sendMessage}
                    className="w-11 h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white flex items-center justify-center shadow-md shadow-[var(--accent)]/30 transition-transform active:scale-95 cursor-pointer shrink-0"
                  >
                    {sending ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-[18px] h-[18px] rtl:-scale-x-100" />
                    )}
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
                  disabled={uploadingMedia}
                  onSendRecorded={handleSendRecorded}
                  onError={(msg) => showToast(msg, 'error')}
                />
              )}
            </div>
          </form>
        )}
      </footer>
      )}

      <MessageActionModal
        message={actionMsg}
        isOwn={actionMsg ? actionMsg.sender_id === currentUserId : false}
        canDeleteForAll={Boolean(actionMsg && actionMsg.sender_id === currentUserId)}
        canPin={true}
        isPinned={Boolean(actionMsg && (actionMsg.id === localPinnedId || actionMsg.is_pinned))}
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
        onDeleteForMe={(m) => void handleDeleteForMe(m)}
        onDeleteForAll={(m) => void handleDeleteForAll(m.id)}
        onQuickReact={(m, emoji) => handleToggleReaction(m, emoji)}
        onSelectMultiple={(m) => {
          setSelectMode(true);
          setSelectedIds(new Set([m.id]));
        }}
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
          void sendDirectBody(item.body, { isSilent: item.isSilent });
          if (remaining.length === 0) setScheduleModalOpen(false);
        }}
        onDeleteScheduled={(id) => {
          const remaining = scheduledItems.filter((s) => s.id !== id);
          saveScheduledItems(scopeKey, remaining);
          setScheduledItems(remaining);
        }}
      />

      <UserProfileModal
        open={showOtherProfile}
        onClose={() => setShowOtherProfile(false)}
        userId={conversation.other_user_id}
        conversationId={conversation.conversation_id}
        localMessages={visibleMessages}
        localAttachments={allLocalAttachments}
        isMuted={isMuted}
        onToggleMute={handleToggleMute}
        isContact={isContact}
        onAddContact={handleAddContact}
        isBlocked={isBlockedState}
        onToggleBlock={handleToggleBlock}
        onClearHistory={handleClearHistory}
        onDeleteChat={handleDeleteChat}
        onOpenGroup={onOpenGroup}
        initialProfile={
          {
            id: conversation.other_user_id,
            username: conversation.other_username,
            display_name: conversation.other_display_name,
            bio: '',
            avatar_url: conversation.other_avatar_url,
            cover_url: null,
            birthday: null,
            personal_status: conversation.other_personal_status,
            profile_theme_color: accentColor,
            is_online: conversation.other_is_online,
            last_seen_at: conversation.other_last_seen_at,
            created_at: conversation.created_at,
            updated_at: conversation.created_at,
          } satisfies Profile
        }
      />

      <UserProfileModal
        open={Boolean(inspectSharedContact)}
        onClose={() => setInspectSharedContact(null)}
        userId={inspectSharedContact?.user_id}
        onStartChat={onStartChat}
        initialProfile={
          inspectSharedContact
            ? ({
                id: inspectSharedContact.user_id,
                username: inspectSharedContact.username,
                display_name: inspectSharedContact.display_name,
                bio: '',
                avatar_url: inspectSharedContact.avatar_url,
                cover_url: null,
                birthday: null,
                personal_status: inspectSharedContact.personal_status ?? '',
                profile_theme_color: accentColor,
                is_online: false,
                last_seen_at: null,
                created_at: '',
                updated_at: '',
              } satisfies Profile)
            : null
        }
      />

      <TelegramMediaEditorModal
        file={pendingMediaAttachment?.file ?? null}
        kind={pendingMediaAttachment?.kind ?? null}
        onClose={() => setPendingMediaAttachment(null)}
        onSend={(fileToUpload, options) => void handleConfirmSendMedia(fileToUpload, options)}
      />
    </div>
  );
};
