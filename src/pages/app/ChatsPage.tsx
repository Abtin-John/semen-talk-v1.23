import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Globe,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageCircle,
  Pin,
  PinOff,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  SquarePen,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AppleEmojiText } from '../../components/chat/AppleEmoji';
import { supabase } from '../../lib/supabase';
import { hydrateProfilesMedia, uploadCommunityAvatar, validateMediaFile } from '../../lib/storage';
import {
  archiveDirectConversation,
  blockDirectUser,
  fetchDirectConversations,
  openDirectConversation,
  setClearedAtTimestamp,
  setConversationMuted,
  setDirectConversationArchived,
  subscribeToInboxEvents,
  unblockDirectUser,
} from '../../lib/chat';
import {
  createChannel,
  createGroup,
  fetchDiscoverablePublicChannels,
  fetchDiscoverablePublicGroups,
  fetchMyChannels,
  fetchMyGroups,
  joinPublicGroup,
  leaveGroup,
  redeemChannelInvite,
  redeemGroupInvite,
  setGroupMemberMuted,
  subscribePublicChannel,
  unsubscribeChannel,
  updateChannelInfo,
  updateChannelMemberMuted,
  updateGroupInfo,
  type ChannelListItem,
  type GroupListItem,
} from '../../lib/communities';
import { runUnifiedSearch, sanitizePostgrestFilterValue } from '../../lib/search';
import { DirectChatPanel } from '../../components/chat/DirectChatPanel';
import { GroupChatPanel } from '../../components/chat/GroupChatPanel';
import { ChannelPanel } from '../../components/chat/ChannelPanel';
import { SavedMessagesPanel } from '../../components/chat/TelegramOverlays';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';
import { useSwipeBack } from '../../contexts/SwipeBackContext';
import type {
  ChatDashboardStats,
  CommunityVisibility,
  ContactRecord,
  DirectConversationSummary,
  GroupRecord,
  ChannelRecord,
  Profile,
  UnifiedSearchResults,
} from '../../types/database';

type ChatTab = 'all' | 'private' | 'groups' | 'channels';

type ContextThreadTarget =
  | { kind: 'direct'; id: string; conv: DirectConversationSummary }
  | { kind: 'group'; id: string; group: GroupListItem }
  | { kind: 'channel'; id: string; channel: ChannelListItem };

interface UnifiedThreadRow {
  key: string;
  kind: 'direct' | 'group' | 'channel';
  id: string;
  title: string;
  subtitle: string;
  avatarUrl: string | null;
  timestampIso: string;
  unreadCount: number;
  isMuted: boolean;
  isPinned: boolean;
  isOnline?: boolean;
  isOwnLast?: boolean;
  conv?: DirectConversationSummary;
  group?: GroupListItem;
  channel?: ChannelListItem;
}

export const ChatsPage: React.FC = () => {
  const { profile, settings, role } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';

  const urlTab = searchParams.get('tab');
  const requestedConversationId = searchParams.get('c');
  const requestedGroupId = searchParams.get('g');
  const requestedChannelId = searchParams.get('ch');

  const initialTab: ChatTab =
    urlTab === 'all'
      ? 'all'
      : urlTab === 'private'
      ? 'private'
      : urlTab === 'groups'
      ? 'groups'
      : urlTab === 'channels'
      ? 'channels'
      : requestedConversationId
      ? 'private'
      : requestedGroupId
      ? 'groups'
      : requestedChannelId
      ? 'channels'
      : 'all';

  const [activeTab, setActiveTab] = useState<ChatTab>(initialTab);
  const [showSavedMessages, setShowSavedMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [unifiedResults, setUnifiedResults] = useState<UnifiedSearchResults | null>(null);

  // Pin / Archive & Long-press Context Sheet State
  const [pinnedKeys, setPinnedKeys] = useState<string[]>([]);
  const [archivedKeys, setArchivedKeys] = useState<string[]>([]);
  const [archivedHidden, setArchivedHidden] = useState(false);
  const [showArchivedDrawer, setShowArchivedDrawer] = useState(false);
  const [archiveContextOpen, setArchiveContextOpen] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [contextTarget, setContextTarget] = useState<ContextThreadTarget | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const chatListScrollRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const wheelPullTimerRef = useRef<number | null>(null);
  const archiveBarDragStartYRef = useRef<number | null>(null);
  const archiveBarLongPressRef = useRef<number | null>(null);
  const suppressArchiveClickRef = useRef(false);

  // Private DMs
  const [conversations, setConversations] = useState<DirectConversationSummary[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [openingUserId, setOpeningUserId] = useState<string | null>(null);

  // Groups
  const [myGroups, setMyGroups] = useState<GroupListItem[]>([]);
  const [publicGroups, setPublicGroups] = useState<GroupRecord[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [groupInviteToken, setGroupInviteToken] = useState('');
  const [contactsForGroup, setContactsForGroup] = useState<ContactRecord[]>([]);
  const [showNewChatPanel, setShowNewChatPanel] = useState(false);
  const [newChatQuery, setNewChatQuery] = useState('');
  const [newChatGlobalUsers, setNewChatGlobalUsers] = useState<Profile[]>([]);
  const [newChatSearching, setNewChatSearching] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupVis, setNewGroupVis] = useState<CommunityVisibility>('private');
  const [newGroupAllowMembers, setNewGroupAllowMembers] = useState(true);
  const [newGroupAllowMedia, setNewGroupAllowMedia] = useState(true);
  const [newGroupAllowFiles, setNewGroupAllowFiles] = useState(true);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [groupMemberSearch, setGroupMemberSearch] = useState('');
  const [newGroupAvatarFile, setNewGroupAvatarFile] = useState<File | null>(null);
  const [newGroupAvatarPreview, setNewGroupAvatarPreview] = useState<string | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Channels
  const [myChannels, setMyChannels] = useState<ChannelListItem[]>([]);
  const [publicChannels, setPublicChannels] = useState<ChannelRecord[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [showCreateChannelModal, setShowCreateChannelModal] = useState(false);
  const [channelInviteToken, setChannelInviteToken] = useState('');
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelHandle, setNewChannelHandle] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [newChannelVis, setNewChannelVis] = useState<CommunityVisibility>('private');
  const [newChannelAvatarFile, setNewChannelAvatarFile] = useState<File | null>(null);
  const [newChannelAvatarPreview, setNewChannelAvatarPreview] = useState<string | null>(null);
  const [creatingChannel, setCreatingChannel] = useState(false);

  useEffect(() => {
    if (!newGroupAvatarFile) {
      setNewGroupAvatarPreview(null);
      return;
    }
    const url = URL.createObjectURL(newGroupAvatarFile);
    setNewGroupAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [newGroupAvatarFile]);

  useEffect(() => {
    if (!newChannelAvatarFile) {
      setNewChannelAvatarPreview(null);
      return;
    }
    const url = URL.createObjectURL(newChannelAvatarFile);
    setNewChannelAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [newChannelAvatarFile]);

  const [baseStats, setBaseStats] = useState<Omit<ChatDashboardStats, 'unreadMessages'>>({
    onlineContacts: 0,
    upcomingParties: 0,
    messageRequests: 0,
    recentNotifications: 0,
  });

  const refreshTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!profile) return;
    try {
      const rawPinned = window.localStorage.getItem(`semen.pinned_threads.${profile.id}`);
      const rawArchived = window.localStorage.getItem(`semen.archived_threads.${profile.id}`);
      const rawArchiveHidden = window.localStorage.getItem(`semen.archive_hidden.${profile.id}`);
      setPinnedKeys(rawPinned ? (JSON.parse(rawPinned) as string[]) : []);
      setArchivedKeys(rawArchived ? (JSON.parse(rawArchived) as string[]) : []);
      setArchivedHidden(rawArchiveHidden === '1');
    } catch {
      setPinnedKeys([]);
      setArchivedKeys([]);
      setArchivedHidden(false);
    }
  }, [profile]);

  const persistPinnedKeys = useCallback(
    (next: string[]) => {
      setPinnedKeys(next);
      if (!profile) return;
      try {
        window.localStorage.setItem(`semen.pinned_threads.${profile.id}`, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    },
    [profile],
  );

  const persistArchivedKeys = useCallback(
    (next: string[]) => {
      setArchivedKeys(next);
      if (!profile) return;
      try {
        window.localStorage.setItem(`semen.archived_threads.${profile.id}`, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    },
    [profile],
  );

  const persistArchivedHidden = useCallback(
    (nextHidden: boolean) => {
      setArchivedHidden(nextHidden);
      if (!profile) return;
      try {
        window.localStorage.setItem(`semen.archive_hidden.${profile.id}`, nextHidden ? '1' : '0');
      } catch {
        // ignore storage errors
      }
    },
    [profile],
  );

  const hideArchiveBar = useCallback(() => {
    setShowArchivedDrawer(false);
    setArchiveContextOpen(false);
    persistArchivedHidden(true);
    showToast(t.chats.archiveHiddenHint, 'info');
  }, [persistArchivedHidden, showToast, t.chats.archiveHiddenHint]);

  useEffect(() => {
    return () => {
      if (wheelPullTimerRef.current !== null) window.clearTimeout(wheelPullTimerRef.current);
      if (archiveBarLongPressRef.current !== null) window.clearTimeout(archiveBarLongPressRef.current);
    };
  }, []);

  useEffect(() => {
    if (urlTab === 'all' || urlTab === 'groups' || urlTab === 'channels' || urlTab === 'private') {
      setActiveTab(urlTab);
    }
  }, [urlTab]);

  const setTabAndUrl = (tab: ChatTab) => {
    setShowSavedMessages(false);
    setActiveTab(tab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', tab);
        next.delete('c');
        next.delete('g');
        next.delete('ch');
        return next;
      },
      { replace: true },
    );
  };

  const loadConversations = useCallback(async () => {
    if (!supabase || !profile) {
      setLoadingConversations(false);
      return;
    }
    try {
      const list = await fetchDirectConversations();
      setConversations(list);
      setConversationsError(null);
    } catch (err) {
      setConversationsError(err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setLoadingConversations(false);
    }
  }, [profile, t.common.errorGeneric]);

  const loadGroups = useCallback(async () => {
    if (!supabase || !profile) return;
    setLoadingGroups(true);
    try {
      const mine = await fetchMyGroups(profile.id);
      setMyGroups(mine);
      const pub = await fetchDiscoverablePublicGroups(new Set(mine.map((g) => g.id)));
      setPublicGroups(pub);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoadingGroups(false);
    }
  }, [profile, showToast, t.common.errorGeneric]);

  const loadChannels = useCallback(async () => {
    if (!supabase || !profile) return;
    setLoadingChannels(true);
    try {
      const mine = await fetchMyChannels(profile.id);
      setMyChannels(mine);
      const pub = await fetchDiscoverablePublicChannels(new Set(mine.map((c) => c.id)));
      setPublicChannels(pub);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoadingChannels(false);
    }
  }, [profile, showToast, t.common.errorGeneric]);

  const scheduleConversationRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void loadConversations();
    }, 150);
  }, [loadConversations]);

  useEffect(() => {
    if (!profile) return;
    setLoadingConversations(true);
    window.dispatchEvent(new CustomEvent('semen:sync-status', { detail: { syncing: true } }));
    void Promise.all([loadConversations(), loadGroups(), loadChannels()]).finally(() => {
      window.dispatchEvent(new CustomEvent('semen:sync-status', { detail: { syncing: false } }));
    });
  }, [profile, loadConversations, loadGroups, loadChannels]);

  useEffect(() => {
    if (!profile) return;
    const unsubscribe = subscribeToInboxEvents(profile.id, scheduleConversationRefresh);
    return () => {
      unsubscribe();
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, [profile, scheduleConversationRefresh]);

  useEffect(() => {
    if (!profile || !supabase) return;

    const fetchDashboard = async () => {
      const client = supabase;
      if (!client || !profile) return;
      const [contactsRes, partiesRes, requestsRes, notifRes] = await Promise.all([
        client
          .from('contacts')
          .select('owner_id, contact_user_id, is_favorite, nickname, created_at')
          .eq('owner_id', profile.id),
        client
          .from('party_proposals')
          .select('id', { count: 'exact', head: true })
          .gte('party_date', new Date().toISOString().slice(0, 10))
          .in('status', ['proposed', 'approved']),
        client
          .from('message_requests')
          .select('id', { count: 'exact', head: true })
          .eq('recipient_id', profile.id)
          .eq('status', 'pending'),
        client
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', profile.id)
          .eq('is_read', false),
      ]);

      const rawContacts = (contactsRes.data ?? []) as Array<{
        owner_id: string;
        contact_user_id: string;
        is_favorite: boolean;
        nickname: string | null;
        created_at: string;
      }>;
      const contactIds = rawContacts.map((row) => row.contact_user_id);
      let onlineCount = 0;
      if (contactIds.length > 0) {
        const { data: visibleContacts } = await client
          .from('visible_profiles')
          .select('*')
          .in('id', contactIds);
        const hydrated = await hydrateProfilesMedia((visibleContacts ?? []) as Profile[]);
        onlineCount = hydrated.filter((p) => Boolean(p.is_online)).length;
        const profMap = new Map(hydrated.map((p) => [p.id, p]));
        setContactsForGroup(
          rawContacts.map((row) => ({
            owner_id: row.owner_id,
            contact_user_id: row.contact_user_id,
            is_favorite: Boolean(row.is_favorite),
            nickname: row.nickname ?? null,
            created_at: row.created_at ?? '',
            profile: profMap.get(row.contact_user_id),
          })),
        );
      } else {
        setContactsForGroup([]);
      }

      setBaseStats({
        onlineContacts: onlineCount,
        upcomingParties: partiesRes.count ?? 0,
        messageRequests: requestsRes.count ?? 0,
        recentNotifications: notifRes.count ?? 0,
      });
    };

    void fetchDashboard();
  }, [profile]);

  useEffect(() => {
    if (!profile) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setUnifiedResults(null);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await runUnifiedSearch(trimmed, profile.id, conversations);
        setUnifiedResults(res);
      } catch (err) {
        showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
      } finally {
        setSearching(false);
      }
    }, 260);

    return () => window.clearTimeout(timer);
  }, [searchQuery, profile, conversations, showToast, t.common.errorGeneric]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('semen:compose-state', { detail: { open: showNewChatPanel } }),
    );
    return () => {
      window.dispatchEvent(new CustomEvent('semen:compose-state', { detail: { open: false } }));
    };
  }, [showNewChatPanel]);

  useEffect(() => {
    if (!showNewChatPanel || !profile) {
      setNewChatGlobalUsers([]);
      setNewChatSearching(false);
      return;
    }
    const clean = sanitizePostgrestFilterValue(newChatQuery.replace(/^@/, ''));
    if (clean.length < 2) {
      setNewChatGlobalUsers([]);
      setNewChatSearching(false);
      return;
    }
    if (!supabase) return;
    setNewChatSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await supabase!
          .from('visible_profiles')
          .select('*')
          .or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`)
          .neq('id', profile.id)
          .limit(12);
        const hydrated = await hydrateProfilesMedia((data ?? []) as Profile[]);
        setNewChatGlobalUsers(hydrated);
      } finally {
        setNewChatSearching(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [showNewChatPanel, newChatQuery, profile]);

  const selectConversation = useCallback(
    (conversationId: string | null) => {
      if (conversationId) setShowSavedMessages(false);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (activeTab !== 'all') next.set('tab', 'private');
          next.delete('g');
          next.delete('ch');
          if (conversationId) next.set('c', conversationId);
          else next.delete('c');
          return next;
        },
        { replace: true },
      );
    },
    [activeTab, setSearchParams],
  );

  const selectGroup = useCallback(
    (groupId: string | null) => {
      if (groupId) setShowSavedMessages(false);
      if (activeTab !== 'all') setActiveTab('groups');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', activeTab === 'all' ? 'all' : 'groups');
          next.delete('c');
          next.delete('ch');
          if (groupId) next.set('g', groupId);
          else next.delete('g');
          return next;
        },
        { replace: true },
      );
    },
    [activeTab, setSearchParams],
  );

  const selectChannel = useCallback(
    (channelId: string | null) => {
      if (channelId) setShowSavedMessages(false);
      if (activeTab !== 'all') setActiveTab('channels');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', activeTab === 'all' ? 'all' : 'channels');
          next.delete('c');
          next.delete('g');
          if (channelId) next.set('ch', channelId);
          else next.delete('ch');
          return next;
        },
        { replace: true },
      );
    },
    [activeTab, setSearchParams],
  );

  const openSavedMessages = useCallback(() => {
    setShowSavedMessages(true);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('c');
        next.delete('g');
        next.delete('ch');
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  const handleOpenChatWithUser = async (targetUserId: string) => {
    if (openingUserId) return;
    setOpeningUserId(targetUserId);
    try {
      const conversationId = await openDirectConversation(targetUserId);
      if (activeTab !== 'all') setActiveTab('private');
      setSearchQuery('');
      setShowNewChatPanel(false);
      setNewChatQuery('');
      await loadConversations();
      selectConversation(conversationId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setOpeningUserId(null);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || creatingGroup) return;
    if (newGroupAvatarFile) {
      const check = validateMediaFile(newGroupAvatarFile, 'image');
      if (!check.valid) {
        showToast(check.error ?? t.chats.fileSizeExceeded, 'error');
        return;
      }
    }
    if (!profile) return;
    setCreatingGroup(true);
    try {
      const id = await createGroup({
        name: newGroupName.trim(),
        description: newGroupDesc.trim(),
        visibility: newGroupVis,
        allowMemberMessages: newGroupAllowMembers,
        allowMediaSharing: newGroupAllowMedia,
        allowFileSharing: newGroupAllowFiles,
        memberIds: selectedMemberIds,
      });
      if (newGroupAvatarFile) {
        const { storagePath } = await uploadCommunityAvatar(profile.id, 'group', id, newGroupAvatarFile);
        await updateGroupInfo(id, { avatar_url: storagePath });
      }
      setShowCreateGroupModal(false);
      setShowNewChatPanel(false);
      setNewChatQuery('');
      setNewGroupName('');
      setNewGroupDesc('');
      setSelectedMemberIds([]);
      setNewGroupAvatarFile(null);
      await loadGroups();
      selectGroup(id);
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChannelName.trim() || creatingChannel) return;
    if (newChannelAvatarFile) {
      const check = validateMediaFile(newChannelAvatarFile, 'image');
      if (!check.valid) {
        showToast(check.error ?? t.chats.fileSizeExceeded, 'error');
        return;
      }
    }
    if (!profile) return;
    setCreatingChannel(true);
    try {
      const id = await createChannel({
        name: newChannelName.trim(),
        handle: newChannelHandle.trim() || undefined,
        description: newChannelDesc.trim(),
        visibility: newChannelVis,
      });
      if (newChannelAvatarFile) {
        const { storagePath } = await uploadCommunityAvatar(profile.id, 'channel', id, newChannelAvatarFile);
        await updateChannelInfo(id, { avatar_url: storagePath });
      }
      setShowCreateChannelModal(false);
      setShowNewChatPanel(false);
      setNewChatQuery('');
      setNewChannelName('');
      setNewChannelHandle('');
      setNewChannelDesc('');
      setNewChannelAvatarFile(null);
      await loadChannels();
      selectChannel(id);
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setCreatingChannel(false);
    }
  };

  const pinnedSet = useMemo(() => new Set(pinnedKeys), [pinnedKeys]);
  const archivedSet = useMemo(() => new Set(archivedKeys), [archivedKeys]);

  const isThreadArchived = useCallback(
    (kind: 'direct' | 'group' | 'channel', id: string, dbArchived = false) =>
      dbArchived || archivedSet.has(`${kind}:${id}`),
    [archivedSet],
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.conversation_id === requestedConversationId) ?? null,
    [conversations, requestedConversationId],
  );

  const activeConversations = useMemo(
    () => conversations.filter((c) => !isThreadArchived('direct', c.conversation_id, c.my_is_archived)),
    [conversations, isThreadArchived],
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = q
      ? activeConversations.filter(
          (c) =>
            c.other_username.toLowerCase().includes(q) ||
            c.other_display_name.toLowerCase().includes(q) ||
            c.last_message_preview.toLowerCase().includes(q),
        )
      : activeConversations;
    return [...base].sort((a, b) => {
      const pa = pinnedSet.has(`direct:${a.conversation_id}`) ? 1 : 0;
      const pb = pinnedSet.has(`direct:${b.conversation_id}`) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return new Date(b.last_message_at || b.created_at).getTime() - new Date(a.last_message_at || a.created_at).getTime();
    });
  }, [activeConversations, pinnedSet, searchQuery]);

  const activeGroupsList = useMemo(() => {
    const visible = myGroups.filter((g) => !isThreadArchived('group', g.id));
    return [...visible].sort((a, b) => {
      const pa = pinnedSet.has(`group:${a.id}`) ? 1 : 0;
      const pb = pinnedSet.has(`group:${b.id}`) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return new Date(b.last_message_at || b.created_at).getTime() - new Date(a.last_message_at || a.created_at).getTime();
    });
  }, [isThreadArchived, myGroups, pinnedSet]);

  const activeChannelsList = useMemo(() => {
    const visible = myChannels.filter((c) => !isThreadArchived('channel', c.id));
    return [...visible].sort((a, b) => {
      const pa = pinnedSet.has(`channel:${a.id}`) ? 1 : 0;
      const pb = pinnedSet.has(`channel:${b.id}`) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime();
    });
  }, [isThreadArchived, myChannels, pinnedSet]);

  const allUnifiedThreads = useMemo<UnifiedThreadRow[]>(() => {
    const rows: UnifiedThreadRow[] = [];
    for (const c of activeConversations) {
      const key = `direct:${c.conversation_id}`;
      const isOwnLast = c.last_message_sender_id === profile?.id && Boolean(c.last_message_preview);
      rows.push({
        key,
        kind: 'direct',
        id: c.conversation_id,
        title: c.other_display_name || c.other_username,
        subtitle: c.last_message_preview
          ? `${isOwnLast ? `${t.chats.youPrefix}: ` : ''}${c.last_message_preview}`
          : `@${c.other_username}`,
        avatarUrl: c.other_avatar_url,
        timestampIso: c.last_message_at || c.created_at,
        unreadCount: c.unread_count || 0,
        isMuted: c.my_is_muted,
        isPinned: pinnedSet.has(key),
        isOnline: c.other_is_online && !c.is_blocked,
        isOwnLast,
        conv: c,
      });
    }
    for (const g of activeGroupsList) {
      const key = `group:${g.id}`;
      rows.push({
        key,
        kind: 'group',
        id: g.id,
        title: g.name,
        subtitle: g.last_message_preview || g.description || g.visibility,
        avatarUrl: g.avatar_url,
        timestampIso: g.last_message_at || g.created_at,
        unreadCount: 0,
        isMuted: g.isMuted,
        isPinned: pinnedSet.has(key),
        group: g,
      });
    }
    for (const ch of activeChannelsList) {
      const key = `channel:${ch.id}`;
      rows.push({
        key,
        kind: 'channel',
        id: ch.id,
        title: ch.name,
        subtitle: ch.description || (ch.handle ? `@${ch.handle}` : ch.visibility),
        avatarUrl: ch.avatar_url,
        timestampIso: ch.updated_at || ch.created_at,
        unreadCount: 0,
        isMuted: ch.isMuted,
        isPinned: pinnedSet.has(key),
        channel: ch,
      });
    }
    return rows.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.timestampIso).getTime() - new Date(a.timestampIso).getTime();
    });
  }, [activeChannelsList, activeConversations, activeGroupsList, pinnedSet, profile?.id, t.chats.youPrefix]);

  const archivedUnifiedThreads = useMemo<UnifiedThreadRow[]>(() => {
    const rows: UnifiedThreadRow[] = [];
    for (const c of conversations) {
      if (!isThreadArchived('direct', c.conversation_id, c.my_is_archived)) continue;
      rows.push({
        key: `direct:${c.conversation_id}`,
        kind: 'direct',
        id: c.conversation_id,
        title: c.other_display_name || c.other_username,
        subtitle: c.last_message_preview || `@${c.other_username}`,
        avatarUrl: c.other_avatar_url,
        timestampIso: c.last_message_at || c.created_at,
        unreadCount: c.unread_count || 0,
        isMuted: c.my_is_muted,
        isPinned: false,
        conv: c,
      });
    }
    for (const g of myGroups) {
      if (!isThreadArchived('group', g.id)) continue;
      rows.push({
        key: `group:${g.id}`,
        kind: 'group',
        id: g.id,
        title: g.name,
        subtitle: g.last_message_preview || g.description || '',
        avatarUrl: g.avatar_url,
        timestampIso: g.last_message_at || g.created_at,
        unreadCount: 0,
        isMuted: g.isMuted,
        isPinned: false,
        group: g,
      });
    }
    for (const ch of myChannels) {
      if (!isThreadArchived('channel', ch.id)) continue;
      rows.push({
        key: `channel:${ch.id}`,
        kind: 'channel',
        id: ch.id,
        title: ch.name,
        subtitle: ch.description || (ch.handle ? `@${ch.handle}` : ''),
        avatarUrl: ch.avatar_url,
        timestampIso: ch.updated_at || ch.created_at,
        unreadCount: 0,
        isMuted: ch.isMuted,
        isPinned: false,
        channel: ch,
      });
    }
    return rows;
  }, [conversations, isThreadArchived, myChannels, myGroups]);

  const tabArchivedThreads = useMemo(() => {
    if (activeTab === 'all') return archivedUnifiedThreads;
    if (activeTab === 'private') return archivedUnifiedThreads.filter((r) => r.kind === 'direct');
    if (activeTab === 'groups') return archivedUnifiedThreads.filter((r) => r.kind === 'group');
    return archivedUnifiedThreads.filter((r) => r.kind === 'channel');
  }, [activeTab, archivedUnifiedThreads]);

  const totalUnreadMessages = useMemo(
    () => activeConversations.reduce((sum, c) => sum + (c.unread_count || 0), 0),
    [activeConversations],
  );

  const formatListTimestamp = (iso: string | null) => {
    if (!iso) return '';
    try {
      const date = new Date(iso);
      const now = new Date();
      if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
      }
      return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };

  // Long-press & right-click context handlers
  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const makeRowPressProps = (target: ContextThreadTarget, onOpen: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      suppressNextClickRef.current = false;
      longPressOriginRef.current = { x: e.clientX, y: e.clientY };
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
        suppressNextClickRef.current = true;
        longPressTimerRef.current = null;
        setContextTarget(target);
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const origin = longPressOriginRef.current;
      if (!origin) return;
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
        cancelLongPress();
      }
    },
    onPointerUp: cancelLongPress,
    onPointerCancel: cancelLongPress,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      cancelLongPress();
      setContextTarget(target);
    },
    onClick: () => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      onOpen();
    },
  });

  const handleContextTogglePin = () => {
    if (!contextTarget) return;
    const key = `${contextTarget.kind}:${contextTarget.id}`;
    const alreadyPinned = pinnedSet.has(key);
    const next = alreadyPinned ? pinnedKeys.filter((k) => k !== key) : [key, ...pinnedKeys];
    persistPinnedKeys(next);
    showToast(alreadyPinned ? t.chats.chatUnpinnedSuccess : t.chats.chatPinnedSuccess, 'success');
    setContextTarget(null);
  };

  const handleContextToggleArchive = async () => {
    if (!contextTarget || !profile) return;
    const key = `${contextTarget.kind}:${contextTarget.id}`;
    const currentlyArchived =
      contextTarget.kind === 'direct'
        ? isThreadArchived('direct', contextTarget.id, contextTarget.conv.my_is_archived)
        : isThreadArchived(contextTarget.kind, contextTarget.id);
    const nextArchived = !currentlyArchived;

    const nextKeys = nextArchived
      ? Array.from(new Set([key, ...archivedKeys]))
      : archivedKeys.filter((k) => k !== key);
    persistArchivedKeys(nextKeys);

    if (contextTarget.kind === 'direct') {
      setConversations((prev) =>
        prev.map((c) =>
          c.conversation_id === contextTarget.id ? { ...c, my_is_archived: nextArchived } : c,
        ),
      );
      await setDirectConversationArchived(contextTarget.id, profile.id, nextArchived).catch(() => null);
      if (nextArchived && requestedConversationId === contextTarget.id) {
        selectConversation(null);
      }
    } else if (contextTarget.kind === 'group' && nextArchived && requestedGroupId === contextTarget.id) {
      selectGroup(null);
    } else if (contextTarget.kind === 'channel' && nextArchived && requestedChannelId === contextTarget.id) {
      selectChannel(null);
    }

    showToast(nextArchived ? t.chats.chatArchivedSuccess : t.chats.chatUnarchivedSuccess, 'success');
    setContextTarget(null);
  };

  const handleContextToggleMute = async () => {
    if (!contextTarget || !profile) return;
    const target = contextTarget;
    setContextTarget(null);
    try {
      if (target.kind === 'direct') {
        const next = !target.conv.my_is_muted;
        setConversations((prev) =>
          prev.map((c) => (c.conversation_id === target.id ? { ...c, my_is_muted: next } : c)),
        );
        await setConversationMuted(target.id, profile.id, next);
      } else if (target.kind === 'group') {
        const next = !target.group.isMuted;
        setMyGroups((prev) => prev.map((g) => (g.id === target.id ? { ...g, isMuted: next } : g)));
        await setGroupMemberMuted(target.id, profile.id, next);
      } else {
        const next = !target.channel.isMuted;
        setMyChannels((prev) => prev.map((c) => (c.id === target.id ? { ...c, isMuted: next } : c)));
        await updateChannelMemberMuted(target.id, profile.id, next);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleContextToggleBlock = async () => {
    if (!contextTarget || contextTarget.kind !== 'direct' || !profile) return;
    const conv = contextTarget.conv;
    const nextBlocked = !conv.is_blocked;
    setContextTarget(null);
    setConversations((prev) =>
      prev.map((c) => (c.conversation_id === conv.conversation_id ? { ...c, is_blocked: nextBlocked } : c)),
    );
    try {
      if (nextBlocked) {
        await blockDirectUser(profile.id, conv.other_user_id);
        showToast(t.profile.blockedSuccess, 'success');
      } else {
        await unblockDirectUser(profile.id, conv.other_user_id);
        showToast(t.profile.unblockedSuccess, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleContextLeaveOrDelete = async (clearHistory = false) => {
    if (!contextTarget || !profile) return;
    const target = contextTarget;
    setContextTarget(null);
    try {
      if (target.kind === 'direct') {
        await archiveDirectConversation(target.id, profile.id);
        setConversations((prev) => prev.filter((c) => c.conversation_id !== target.id));
        if (requestedConversationId === target.id) selectConversation(null);
      } else if (target.kind === 'group') {
        if (clearHistory) {
          setClearedAtTimestamp(profile.id, `group:${target.id}`, new Date().toISOString());
        }
        await leaveGroup(target.id, profile.id);
        setMyGroups((prev) => prev.filter((g) => g.id !== target.id));
        if (requestedGroupId === target.id) selectGroup(null);
      } else {
        await unsubscribeChannel(target.id, profile.id);
        setMyChannels((prev) => prev.filter((c) => c.id !== target.id));
        if (requestedChannelId === target.id) selectChannel(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const tabs: { id: ChatTab; label: string; badge?: number }[] = [
    { id: 'all', label: t.chats.tabAllChats, badge: totalUnreadMessages > 0 ? totalUnreadMessages : undefined },
    { id: 'private', label: t.chats.tabPrivate, badge: totalUnreadMessages > 0 ? totalUnreadMessages : undefined },
    { id: 'groups', label: t.chats.tabGroups },
    { id: 'channels', label: t.chats.tabChannels },
  ];

  const isUnauthorizedRequestedThread =
    !loadingConversations &&
    !conversationsError &&
    Boolean(requestedConversationId) &&
    !activeConversation;

  const hasAnyUnifiedMatches = Boolean(
    unifiedResults &&
      (unifiedResults.users.length ||
        unifiedResults.contacts.length ||
        unifiedResults.conversations.length ||
        unifiedResults.messages.length ||
        unifiedResults.groups.length ||
        unifiedResults.channels.length ||
        unifiedResults.channelPosts.length),
  );

  const hasActiveMobileThread = Boolean(
    showSavedMessages || requestedConversationId || requestedGroupId || requestedChannelId,
  );

  const { setCanSwipeBack } = useSwipeBack();
  const hasBackBtn = hasActiveMobileThread || showNewChatPanel;
  useEffect(() => {
    setCanSwipeBack(hasBackBtn, () => {
      if (showNewChatPanel) {
        setShowNewChatPanel(false);
      } else if (showSavedMessages) {
        setShowSavedMessages(false);
      } else {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete('c');
            next.delete('g');
            next.delete('ch');
            return next;
          },
          { replace: true },
        );
      }
    });
    return () => setCanSwipeBack(false);
  }, [hasBackBtn, setCanSwipeBack, setSearchParams, showNewChatPanel, showSavedMessages]);

  const isSearchMode = searchQuery.trim().length >= 2;
  const pendingRequestsHint = baseStats.messageRequests;

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col lg:rounded-3xl lg:glass-elevated overflow-hidden">
      {/* Split-Pane Messenger Container */}
      <div className="flex-1 h-full min-h-0 grid grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[348px_1fr] xl:grid-cols-[376px_1fr] overflow-hidden">
        {/* LEFT PANE — Telegram Inbox & Communities Sidebar */}
        <aside
          aria-label={t.chats.conversationsHeading}
          className={`flex flex-col h-full min-h-0 overflow-hidden border-e border-[var(--border-hairline)] bg-[var(--bg-surface)] ${
            hasActiveMobileThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {showNewChatPanel ? (
            /* TELEGRAM NEW MESSAGE COMPOSE VIEW */
            <div className="flex flex-col h-full min-h-0">
              <div className="px-3.5 pt-3 pb-3 border-b border-[var(--border-hairline)] space-y-2.5 shrink-0">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewChatPanel(false);
                      setNewChatQuery('');
                    }}
                    aria-label={t.chats.backToChats}
                    className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
                  </button>
                  <h2 className="font-display text-base font-bold text-[var(--text-primary)] truncate">
                    {t.chats.newMessageTitle}
                  </h2>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    type="search"
                    value={newChatQuery}
                    onChange={(e) => setNewChatQuery(e.target.value)}
                    placeholder={t.chats.newMessageSearchPlaceholder}
                    autoFocus
                    className="w-full h-10 ps-10 pe-8 rounded-full bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--accent)] focus:bg-[var(--bg-surface-elevated)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors"
                  />
                  {newChatQuery && (
                    <button
                      type="button"
                      onClick={() => setNewChatQuery('')}
                      aria-label={t.common.close}
                      className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto">
                {/* Telegram Quick Create Actions: New Group & New Channel */}
                {!newChatQuery.trim() && (
                  <div className="border-b border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={() => setShowCreateGroupModal(true)}
                      className="w-full px-4 py-3 flex items-center gap-3 text-start hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer min-h-[56px]"
                    >
                      <div className="w-10 h-10 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                        <Users className="w-[18px] h-[18px]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                          {t.chats.newGroupAction}
                        </div>
                        <div className="text-[12px] text-[var(--text-muted)] truncate">
                          {t.chats.newGroupSubtitle}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowCreateChannelModal(true)}
                      className="w-full px-4 py-3 flex items-center gap-3 text-start hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer min-h-[56px]"
                    >
                      <div className="w-10 h-10 rounded-full bg-violet-500 text-white flex items-center justify-center shrink-0">
                        <Megaphone className="w-[18px] h-[18px]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                          {t.chats.newChannelAction}
                        </div>
                        <div className="text-[12px] text-[var(--text-muted)] truncate">
                          {t.chats.newChannelSubtitle}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
                    </button>
                  </div>
                )}

                {/* Contacts List for Starting New Chats */}
                {(() => {
                  const cleanQ = newChatQuery.trim().replace(/^@/, '').toLowerCase();
                  const filteredComposeContacts = [...contactsForGroup]
                    .filter((c) => {
                      const cp = c.profile;
                      if (!cp) return false;
                      if (!cleanQ) return true;
                      return (
                        (c.nickname ?? '').toLowerCase().includes(cleanQ) ||
                        cp.display_name.toLowerCase().includes(cleanQ) ||
                        cp.username.toLowerCase().includes(cleanQ)
                      );
                    })
                    .sort((a, b) => {
                      const aOn = a.profile?.is_online ? 1 : 0;
                      const bOn = b.profile?.is_online ? 1 : 0;
                      if (aOn !== bOn) return bOn - aOn;
                      const na = (a.nickname || a.profile?.display_name || a.profile?.username || '').toLowerCase();
                      const nb = (b.nickname || b.profile?.display_name || b.profile?.username || '').toLowerCase();
                      return na.localeCompare(nb, lang === 'fa' ? 'fa' : 'en');
                    });

                  const contactIdSet = new Set(filteredComposeContacts.map((c) => c.contact_user_id));
                  const externalUsers =
                    cleanQ.length >= 2
                      ? newChatGlobalUsers.filter((u) => !contactIdSet.has(u.id))
                      : [];

                  return (
                    <div className="pb-4">
                      <div className="px-4 py-2 bg-[var(--bg-subtle)]/60 text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        {t.chats.newMessageContactsHeading}
                      </div>

                      {filteredComposeContacts.length === 0 ? (
                        <div className="px-5 py-6 text-center text-xs text-[var(--text-secondary)]">
                          {t.chats.noContactsForNewChat}
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--border-hairline)]">
                          {filteredComposeContacts.map((c) => {
                            const cp = c.profile!;
                            const label = c.nickname?.trim() || cp.display_name || cp.username;
                            return (
                              <button
                                key={`compose-contact-${c.contact_user_id}`}
                                type="button"
                                disabled={openingUserId === cp.id}
                                onClick={() => void handleOpenChatWithUser(cp.id)}
                                className="w-full px-3.5 py-2.5 flex items-center gap-3 text-start hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer min-h-[60px] disabled:opacity-60"
                              >
                                <div className="relative w-11 h-11 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold shrink-0">
                                  <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center">
                                    {cp.avatar_url ? (
                                      <img
                                        src={cp.avatar_url}
                                        alt={label}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      label.slice(0, 1).toUpperCase()
                                    )}
                                  </div>
                                  {cp.is_online && (
                                    <span className="absolute bottom-0 end-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-surface)]" />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                                    {label}
                                  </div>
                                  <div className="text-xs truncate flex items-center gap-1.5">
                                    <span
                                      className={
                                        cp.is_online
                                          ? 'text-sky-500 dark:text-sky-400 font-medium'
                                          : 'text-[var(--text-muted)]'
                                      }
                                    >
                                      {cp.is_online
                                        ? t.contacts.lastSeenOnline
                                        : t.contacts.lastSeenRecently}
                                    </span>
                                    <span className="text-[var(--text-muted)]/60" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="text-[var(--text-muted)] font-mono-num truncate" dir="ltr">
                                      @{cp.username}
                                    </span>
                                  </div>
                                </div>
                                {openingUserId === cp.id && (
                                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {cleanQ.length >= 2 && (
                        <>
                          <div className="px-4 py-2 bg-[var(--bg-subtle)]/60 flex items-center justify-between text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            <span>{t.chats.newMessageGlobalHeading}</span>
                            {newChatSearching && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                            )}
                          </div>
                          {externalUsers.length === 0 && !newChatSearching ? (
                            <div className="px-5 py-4 text-center text-xs text-[var(--text-muted)]">
                              {t.chats.noSearchMatches}
                            </div>
                          ) : (
                            <div className="divide-y divide-[var(--border-hairline)]">
                              {externalUsers.map((u) => {
                                const label = u.display_name || u.username;
                                return (
                                  <button
                                    key={`compose-global-${u.id}`}
                                    type="button"
                                    disabled={openingUserId === u.id}
                                    onClick={() => void handleOpenChatWithUser(u.id)}
                                    className="w-full px-3.5 py-2.5 flex items-center gap-3 text-start hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer min-h-[58px] disabled:opacity-60"
                                  >
                                    <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold overflow-hidden shrink-0">
                                      {u.avatar_url ? (
                                        <img
                                          src={u.avatar_url}
                                          alt={label}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        label.slice(0, 1).toUpperCase()
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                                        {label}
                                      </div>
                                      <div className="text-xs text-sky-500 dark:text-sky-400 font-mono-num truncate" dir="ltr">
                                        @{u.username}
                                      </div>
                                    </div>
                                    {openingUserId === u.id && (
                                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          ) : (
            <>
              {/* Telegram Sidebar Header: Pill Search + Compose Pencil + Underline Tabs */}
              <div className="px-3.5 pt-3 pb-0 border-b border-[var(--border-hairline)] space-y-2.5 shrink-0">
                {/* Telegram Pill Search Input + Compose Button */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.chats.searchPlaceholder}
                      className="w-full h-10 ps-10 pe-8 rounded-full bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--accent)] focus:bg-[var(--bg-surface-elevated)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-colors"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label={t.common.close}
                        className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={openSavedMessages}
                    aria-label={t.chats.savedMessagesTitle}
                    title={t.chats.savedMessagesTitle}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                      showSavedMessages
                        ? 'bg-[var(--accent)] text-white shadow-sm'
                        : 'bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[var(--accent)]'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowNewChatPanel(true)}
                    aria-label={t.chats.newMessageTitle}
                    title={t.chats.newMessageTitle}
                    className="relative w-10 h-10 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <SquarePen className="w-4 h-4" />
                    {pendingRequestsHint > 0 && (
                      <span className="absolute -top-0.5 -end-0.5 w-2.5 h-2.5 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg-surface)]" />
                    )}
                  </button>
                </div>

                {/* Telegram Underline Tab Bar */}
                <div
                  role="tablist"
                  aria-label={t.chats.title}
                  className="grid grid-cols-4"
                >
                  {tabs.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTabAndUrl(tab.id)}
                        className={`relative pb-2.5 pt-1 px-2 text-xs font-semibold transition-colors whitespace-nowrap truncate cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                          active
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span className="truncate">{tab.label}</span>
                        {tab.badge !== undefined && (
                          <span
                            className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono-num font-bold inline-flex items-center justify-center ${
                              active
                                ? 'bg-[var(--accent)] text-white'
                                : 'bg-[var(--bg-subtle-hover)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {tab.badge > 99 ? '99+' : tab.badge}
                          </span>
                        )}
                        {active && (
                          <span className="absolute bottom-0 inset-x-4 h-[3px] rounded-t-full bg-[var(--accent)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable List Body (supports Telegram pull-down to reveal hidden Archive) */}
              <div
                ref={chatListScrollRef}
                onTouchStart={(e) => {
                  if (isSearchMode || tabArchivedThreads.length === 0 || !archivedHidden) return;
                  if ((chatListScrollRef.current?.scrollTop ?? 0) <= 2 && e.touches.length === 1) {
                    pullStartYRef.current = e.touches[0].clientY;
                  }
                }}
                onTouchMove={(e) => {
                  if (pullStartYRef.current === null) return;
                  if (isSearchMode || tabArchivedThreads.length === 0 || !archivedHidden) {
                    pullStartYRef.current = null;
                    setPullDistance(0);
                    return;
                  }
                  const dy = e.touches[0].clientY - pullStartYRef.current;
                  if ((chatListScrollRef.current?.scrollTop ?? 0) <= 2 && dy > 0) {
                    setPullDistance(Math.min(76, Math.round(dy * 0.55)));
                  } else if (dy <= 0) {
                    setPullDistance(0);
                  }
                }}
                onTouchEnd={() => {
                  if (pullStartYRef.current === null) return;
                  if (pullDistance >= 46 && archivedHidden && tabArchivedThreads.length > 0) {
                    persistArchivedHidden(false);
                  }
                  pullStartYRef.current = null;
                  setPullDistance(0);
                }}
                onMouseDown={(e) => {
                  if (e.button !== 0 || isSearchMode || tabArchivedThreads.length === 0 || !archivedHidden) return;
                  if ((chatListScrollRef.current?.scrollTop ?? 0) <= 2) {
                    pullStartYRef.current = e.clientY;
                  }
                }}
                onMouseMove={(e) => {
                  if (pullStartYRef.current === null) return;
                  if ((e.buttons & 1) !== 1) {
                    pullStartYRef.current = null;
                    setPullDistance(0);
                    return;
                  }
                  const dy = e.clientY - pullStartYRef.current;
                  if ((chatListScrollRef.current?.scrollTop ?? 0) <= 2 && dy > 6) {
                    setPullDistance(Math.min(76, Math.round(dy * 0.55)));
                  } else if (dy <= 0) {
                    setPullDistance(0);
                  }
                }}
                onMouseUp={() => {
                  if (pullStartYRef.current === null) return;
                  if (pullDistance > 8) {
                    suppressNextClickRef.current = true;
                  }
                  if (pullDistance >= 46 && archivedHidden && tabArchivedThreads.length > 0) {
                    persistArchivedHidden(false);
                  }
                  pullStartYRef.current = null;
                  setPullDistance(0);
                }}
                onMouseLeave={() => {
                  if (pullStartYRef.current !== null) {
                    pullStartYRef.current = null;
                    setPullDistance(0);
                  }
                }}
                onWheel={(e) => {
                  if (isSearchMode || tabArchivedThreads.length === 0 || !archivedHidden) return;
                  const top = chatListScrollRef.current?.scrollTop ?? 0;
                  if (top <= 0 && e.deltaY < -3) {
                    const delta = Math.max(8, Math.round(-e.deltaY * 0.35));
                    setPullDistance((prev) => {
                      const next = Math.min(76, prev + delta);
                      if (next >= 46) {
                        persistArchivedHidden(false);
                        return 0;
                      }
                      return next;
                    });
                    if (wheelPullTimerRef.current !== null) window.clearTimeout(wheelPullTimerRef.current);
                    wheelPullTimerRef.current = window.setTimeout(() => setPullDistance(0), 380);
                  }
                }}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
              >
                {/* Telegram Pull-Down Elastic Reveal Banner (shown while Archive is hidden & user pulls down) */}
                {!isSearchMode && tabArchivedThreads.length > 0 && archivedHidden && (
                  <div
                    style={{ height: `${pullDistance}px` }}
                    className={`overflow-hidden flex items-center justify-center bg-[var(--bg-subtle)]/75 border-b border-[var(--border-hairline)] select-none ${
                      pullDistance === 0 ? 'transition-[height,opacity] duration-200 opacity-0 border-b-0' : 'opacity-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-full backdrop-blur-md bg-[var(--bg-surface-elevated)]/90 border border-[var(--border-hairline)] shadow-xs text-xs font-semibold text-[var(--accent)]">
                      <Archive
                        className={`w-4 h-4 transition-transform duration-150 ${
                          pullDistance >= 46 ? 'scale-110' : 'scale-95 opacity-80'
                        }`}
                      />
                      <span>
                        {pullDistance >= 46 ? t.chats.releaseToRevealArchive : t.chats.pullToRevealArchive}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[10px] font-mono-num">
                        {tabArchivedThreads.length}
                      </span>
                    </div>
                  </div>
                )}

                {/* Unified Telegram Hideable Archived Chats Bar (works across All / Private / Groups / Channels) */}
                {!isSearchMode && tabArchivedThreads.length > 0 && !archivedHidden && (
                  <div className="bg-[var(--bg-subtle)]/45 border-b border-[var(--border-hairline)]">
                    <div
                      onPointerDown={(e) => {
                        if ((e.target as HTMLElement).closest('button[data-hide-archive="1"]')) return;
                        suppressArchiveClickRef.current = false;
                        archiveBarDragStartYRef.current = e.clientY;
                        if (archiveBarLongPressRef.current !== null) {
                          window.clearTimeout(archiveBarLongPressRef.current);
                        }
                        archiveBarLongPressRef.current = window.setTimeout(() => {
                          suppressArchiveClickRef.current = true;
                          archiveBarDragStartYRef.current = null;
                          setArchiveContextOpen(true);
                        }, 450);
                      }}
                      onPointerMove={(e) => {
                        if (archiveBarDragStartYRef.current === null) return;
                        const dy = e.clientY - archiveBarDragStartYRef.current;
                        if (Math.abs(dy) > 8 && archiveBarLongPressRef.current !== null) {
                          window.clearTimeout(archiveBarLongPressRef.current);
                          archiveBarLongPressRef.current = null;
                        }
                        if (dy <= -24) {
                          suppressArchiveClickRef.current = true;
                          archiveBarDragStartYRef.current = null;
                          hideArchiveBar();
                        }
                      }}
                      onPointerUp={() => {
                        archiveBarDragStartYRef.current = null;
                        if (archiveBarLongPressRef.current !== null) {
                          window.clearTimeout(archiveBarLongPressRef.current);
                          archiveBarLongPressRef.current = null;
                        }
                      }}
                      onPointerCancel={() => {
                        archiveBarDragStartYRef.current = null;
                        if (archiveBarLongPressRef.current !== null) {
                          window.clearTimeout(archiveBarLongPressRef.current);
                          archiveBarLongPressRef.current = null;
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setArchiveContextOpen(true);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition-colors select-none"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (suppressArchiveClickRef.current) {
                            suppressArchiveClickRef.current = false;
                            return;
                          }
                          setShowArchivedDrawer((v) => !v);
                        }}
                        className="flex-1 min-w-0 flex items-center justify-between gap-2 cursor-pointer text-start"
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                            <Archive className="w-4 h-4" />
                          </span>
                          <span className="truncate">{t.chats.archivedChatsLabel}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono-num text-[var(--text-muted)] shrink-0">
                          <span>{tabArchivedThreads.length}</span>
                          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showArchivedDrawer ? 'rotate-180' : ''}`} />
                        </span>
                      </button>

                      <button
                        type="button"
                        data-hide-archive="1"
                        onClick={(e) => {
                          e.stopPropagation();
                          hideArchiveBar();
                        }}
                        title={t.chats.hideArchive}
                        aria-label={t.chats.hideArchive}
                        className="w-7 h-7 rounded-full hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {showArchivedDrawer && (
                      <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                        {tabArchivedThreads.map((row) => {
                          const target: ContextThreadTarget =
                            row.kind === 'direct'
                              ? { kind: 'direct', id: row.id, conv: row.conv! }
                              : row.kind === 'group'
                              ? { kind: 'group', id: row.id, group: row.group! }
                              : { kind: 'channel', id: row.id, channel: row.channel! };
                          const openFn = () =>
                            row.kind === 'direct'
                              ? selectConversation(row.id)
                              : row.kind === 'group'
                              ? selectGroup(row.id)
                              : selectChannel(row.id);
                          return (
                            <button
                              key={`arch-${row.key}`}
                              type="button"
                              {...makeRowPressProps(target, openFn)}
                              className="w-full px-3.5 py-2.5 flex items-center gap-3 text-start hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer opacity-90"
                            >
                              <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold overflow-hidden shrink-0">
                                {row.avatarUrl ? (
                                  <img src={row.avatarUrl} alt={row.title} className="w-full h-full object-cover" />
                                ) : row.kind === 'group' ? (
                                  <Users className="w-4 h-4" />
                                ) : row.kind === 'channel' ? (
                                  <Radio className="w-4 h-4" />
                                ) : (
                                  row.title.slice(0, 1).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-[13px] font-semibold truncate">
                                  <AppleEmojiText text={row.title} />
                                </div>
                                <div className="text-[11.5px] text-[var(--text-muted)] truncate">
                                  <AppleEmojiText text={row.subtitle} />
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

            {isSearchMode ? (
              <div className="p-3 space-y-4">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchSectionTitle}</span>
                  {searching && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />}
                </div>

                {!searching && unifiedResults && !hasAnyUnifiedMatches ? (
                  <p className="text-xs text-[var(--text-secondary)] px-1 py-4 text-center">{t.chats.noSearchMatches}</p>
                ) : (
                  unifiedResults && (
                    <div className="space-y-4 text-xs">
                      {unifiedResults.contacts.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchContacts}</div>
                          {unifiedResults.contacts.map((c) => {
                            const cp = c.profile;
                            if (!cp) return null;
                            return (
                              <div key={c.contact_user_id} className="p-2 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
                                <span className="truncate font-medium">
                                  <AppleEmojiText text={c.nickname || cp.display_name || cp.username} />{' '}
                                  <span className="font-mono-num text-[var(--text-muted)]">@{cp.username}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleOpenChatWithUser(cp.id)}
                                  className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white cursor-pointer shrink-0 font-medium"
                                >
                                  {t.contacts.messageUser}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {unifiedResults.conversations.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchConversations}</div>
                          {unifiedResults.conversations.map((conv) => (
                            <button
                              key={conv.conversation_id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                selectConversation(conv.conversation_id);
                              }}
                              className="w-full text-start p-2 rounded-xl hover:bg-[var(--bg-subtle)] cursor-pointer flex items-center justify-between gap-2"
                            >
                              <span className="truncate font-medium">
                                <AppleEmojiText text={conv.other_display_name || conv.other_username} />
                              </span>
                              <span className="text-[var(--text-muted)] truncate max-w-[45%]">
                                <AppleEmojiText text={conv.last_message_preview} />
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {unifiedResults.users.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchUsers}</div>
                          {unifiedResults.users.map((u) => (
                            <div key={u.id} className="p-2 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
                              <span className="truncate font-medium">
                                {u.display_name || u.username} <span className="font-mono-num text-[var(--text-muted)]">@{u.username}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleOpenChatWithUser(u.id)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white cursor-pointer shrink-0 font-medium"
                              >
                                {t.contacts.messageUser}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {unifiedResults.groups.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchGroups}</div>
                          {unifiedResults.groups.map((g) => (
                            <div key={g.id} className="p-2 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
                              <span className="truncate font-medium">{g.name}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const joined = myGroups.some((mg) => mg.id === g.id);
                                  if (joined) {
                                    setSearchQuery('');
                                    selectGroup(g.id);
                                  } else if (profile) {
                                    void joinPublicGroup(g.id, profile.id)
                                      .then(() => loadGroups())
                                      .then(() => {
                                        setSearchQuery('');
                                        selectGroup(g.id);
                                      })
                                      .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white cursor-pointer shrink-0 font-medium"
                              >
                                {t.chats.jumpToThread}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {unifiedResults.channels.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchChannels}</div>
                          {unifiedResults.channels.map((ch) => (
                            <div key={ch.id} className="p-2 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
                              <span className="truncate font-medium">
                                {ch.name} {ch.handle ? `@${ch.handle}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const sub = myChannels.some((mc) => mc.id === ch.id);
                                  if (sub) {
                                    setSearchQuery('');
                                    selectChannel(ch.id);
                                  } else if (profile) {
                                    void subscribePublicChannel(ch.id, profile.id)
                                      .then(() => loadChannels())
                                      .then(() => {
                                        setSearchQuery('');
                                        selectChannel(ch.id);
                                      })
                                      .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white cursor-pointer shrink-0 font-medium"
                              >
                                {t.chats.jumpToThread}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {unifiedResults.messages.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchMessages}</div>
                          {unifiedResults.messages.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                if (m.conversation_id) selectConversation(m.conversation_id);
                                else if (m.group_id) selectGroup(m.group_id);
                              }}
                              className="w-full text-start p-2 rounded-xl hover:bg-[var(--bg-subtle)] cursor-pointer truncate block text-[var(--text-secondary)]"
                            >
                              <AppleEmojiText text={m.body} />
                            </button>
                          ))}
                        </div>
                      )}

                      {unifiedResults.channelPosts.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.searchPosts}</div>
                          {unifiedResults.channelPosts.map((cp) => (
                            <button
                              key={cp.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                selectChannel(cp.channel_id);
                              }}
                              className="w-full text-start p-2 rounded-xl hover:bg-[var(--bg-subtle)] cursor-pointer truncate block text-[var(--text-secondary)]"
                            >
                              <AppleEmojiText text={cp.body} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
            ) : activeTab === 'all' ? (
              <div className="divide-y divide-[var(--border-hairline)]">

                {loadingConversations && allUnifiedThreads.length === 0 ? (
                  <div className="p-8 flex items-center justify-center gap-2.5 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                    <span>{t.common.loading}</span>
                  </div>
                ) : allUnifiedThreads.length === 0 ? (
                  <div className="p-6 text-center space-y-3">
                    <div className="w-11 h-11 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                      <MessageCircle className="w-5 h-5" />
                    </div>
                    <h2 className="font-display text-sm font-bold">{t.chats.emptyPrivateTitle}</h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{t.chats.emptyPrivateDesc}</p>
                  </div>
                ) : (
                  allUnifiedThreads.map((row) => {
                    const isSelected =
                      (row.kind === 'direct' && row.id === requestedConversationId) ||
                      (row.kind === 'group' && row.id === requestedGroupId) ||
                      (row.kind === 'channel' && row.id === requestedChannelId);
                    const timestamp = formatListTimestamp(row.timestampIso);
                    const target: ContextThreadTarget =
                      row.kind === 'direct'
                        ? { kind: 'direct', id: row.id, conv: row.conv! }
                        : row.kind === 'group'
                        ? { kind: 'group', id: row.id, group: row.group! }
                        : { kind: 'channel', id: row.id, channel: row.channel! };
                    const openFn = () =>
                      row.kind === 'direct'
                        ? selectConversation(row.id)
                        : row.kind === 'group'
                        ? selectGroup(row.id)
                        : selectChannel(row.id);

                    return (
                      <button
                        key={row.key}
                        type="button"
                        {...makeRowPressProps(target, openFn)}
                        className={`w-full px-3.5 py-3 flex items-center gap-3 text-start transition-colors cursor-pointer select-none ${
                          isSelected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="relative w-12 h-12 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold text-base overflow-hidden shrink-0">
                          {row.avatarUrl ? (
                            <img src={row.avatarUrl} alt={row.title} className="w-full h-full object-cover" />
                          ) : row.kind === 'group' ? (
                            <Users className="w-5 h-5" />
                          ) : row.kind === 'channel' ? (
                            <Radio className="w-5 h-5" />
                          ) : (
                            row.title.slice(0, 1).toUpperCase()
                          )}
                          {row.isOnline && (
                            <span className="absolute bottom-0.5 end-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-surface)]" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[14px] font-semibold truncate text-[var(--text-primary)] inline-flex items-center gap-1.5 min-w-0">
                              {row.kind === 'group' && (
                                <Users className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                              )}
                              {row.kind === 'channel' && (
                                <Radio className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                              )}
                              <span className="truncate">
                                <AppleEmojiText text={row.title} />
                              </span>
                              {row.isMuted && (
                                <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                              )}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {row.isPinned && <Pin className="w-3 h-3 text-[var(--accent)]" />}
                              {row.isOwnLast && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                              {timestamp && (
                                <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                                  {timestamp}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <p dir="auto" className="text-[12.5px] text-[var(--text-secondary)] truncate">
                              <AppleEmojiText text={row.subtitle} />
                            </p>
                            {row.unreadCount > 0 && (
                              <span
                                className={`min-w-[20px] h-5 px-1.5 rounded-full text-white text-[10.5px] font-mono-num font-bold inline-flex items-center justify-center shrink-0 ${
                                  row.isMuted ? 'bg-[var(--text-muted)]' : 'bg-[var(--accent)]'
                                }`}
                              >
                                {row.unreadCount > 99 ? '99+' : row.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            ) : activeTab === 'private' ? (
              loadingConversations ? (
                <div className="p-8 flex items-center justify-center gap-2.5 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                  <span>{t.common.loading}</span>
                </div>
              ) : conversationsError ? (
                <div className="p-6 text-center space-y-3">
                  <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
                  <p className="text-xs text-[var(--text-secondary)]">{conversationsError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setLoadingConversations(true);
                      void loadConversations();
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t.chats.retry}</span>
                  </button>
                </div>
              ) : activeConversations.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <div className="w-11 h-11 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display text-sm font-bold">{t.chats.emptyPrivateTitle}</h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{t.chats.emptyPrivateDesc}</p>
                  </div>
                  <Link
                    to="/app/contacts"
                    className="inline-flex items-center justify-center min-h-[38px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors"
                  >
                    {t.chats.goToContacts}
                  </Link>
                </div>
              ) : filteredConversations.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--text-secondary)]">
                  {t.chats.noMatchingChats}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {filteredConversations.map((conv) => {
                    const isSelected = conv.conversation_id === requestedConversationId;
                    const displayName = conv.other_display_name || conv.other_username;
                    const isOwnLast = conv.last_message_sender_id === profile?.id && Boolean(conv.last_message_preview);
                    const timestamp = formatListTimestamp(conv.last_message_at || conv.created_at);
                    const isPinned = pinnedSet.has(`direct:${conv.conversation_id}`);

                    return (
                      <button
                        key={conv.conversation_id}
                        type="button"
                        {...makeRowPressProps(
                          { kind: 'direct', id: conv.conversation_id, conv },
                          () => selectConversation(conv.conversation_id),
                        )}
                        className={`w-full px-3.5 py-3 flex items-center gap-3 text-start transition-colors cursor-pointer select-none ${
                          isSelected
                            ? 'bg-[var(--accent-soft)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="relative w-12 h-12 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold text-base overflow-hidden shrink-0">
                          {conv.other_avatar_url ? (
                            <img src={conv.other_avatar_url} alt={conv.other_username} className="w-full h-full object-cover" />
                          ) : (
                            displayName.slice(0, 1).toUpperCase()
                          )}
                          {conv.other_is_online && !conv.is_blocked && (
                            <span className="absolute bottom-0.5 end-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-surface)]" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[14px] font-semibold truncate text-[var(--text-primary)] inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">
                                <AppleEmojiText text={displayName} />
                              </span>
                              {conv.my_is_muted && (
                                <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                              )}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {isPinned && <Pin className="w-3 h-3 text-[var(--accent)]" />}
                              {isOwnLast && (
                                <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                              )}
                              {timestamp && (
                                <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                                  {timestamp}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <p dir="auto" className="text-[12.5px] text-[var(--text-secondary)] truncate">
                              <AppleEmojiText
                                text={
                                  conv.last_message_preview
                                    ? `${isOwnLast ? `${t.chats.youPrefix}: ` : ''}${conv.last_message_preview}`
                                    : `@${conv.other_username}`
                                }
                              />
                            </p>
                            {conv.unread_count > 0 && (
                              <span
                                className={`min-w-[20px] h-5 px-1.5 rounded-full text-white text-[10.5px] font-mono-num font-bold inline-flex items-center justify-center shrink-0 ${
                                  conv.my_is_muted ? 'bg-[var(--text-muted)]' : 'bg-[var(--accent)]'
                                }`}
                              >
                                {conv.unread_count > 99 ? '99+' : conv.unread_count}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )
            ) : activeTab === 'groups' ? (
              <div className="p-3 space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!groupInviteToken.trim()) return;
                    void redeemGroupInvite(groupInviteToken)
                      .then(async (gid) => {
                        setGroupInviteToken('');
                        await loadGroups();
                        selectGroup(gid);
                        showToast(t.common.savedSuccess, 'success');
                      })
                      .catch((err) => showToast(err.message, 'error'));
                  }}
                  className="flex items-center gap-1.5"
                >
                  <div className="relative flex-1">
                    <Link2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-2.5" />
                    <input
                      type="text"
                      dir="ltr"
                      value={groupInviteToken}
                      onChange={(e) => setGroupInviteToken(e.target.value)}
                      placeholder={t.chats.joinByInvitePlaceholder}
                      className="app-input w-full h-9 ps-8 pe-2.5 rounded-xl text-xs font-mono-num"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-9 px-3 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer shrink-0"
                  >
                    {t.chats.joinByInviteBtn}
                  </button>
                </form>

                {loadingGroups ? (
                  <div className="py-6 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
                  </div>
                ) : activeGroupsList.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)] py-3 px-1">{t.chats.emptyGroupsDesc}</p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] -mx-3">
                    {activeGroupsList.map((g) => {
                      const isPinned = pinnedSet.has(`group:${g.id}`);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          {...makeRowPressProps(
                            { kind: 'group', id: g.id, group: g },
                            () => selectGroup(g.id),
                          )}
                          className={`w-full px-3.5 py-3 flex items-center gap-3 text-start transition-colors cursor-pointer select-none ${
                            requestedGroupId === g.id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <div className="w-12 h-12 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold overflow-hidden shrink-0">
                            {g.avatar_url ? (
                              <img src={g.avatar_url} alt={g.name} className="w-full h-full object-cover" />
                            ) : (
                              <Users className="w-5 h-5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[14px] font-semibold truncate text-[var(--text-primary)] inline-flex items-center gap-1.5 min-w-0">
                                <span className="truncate">
                                  <AppleEmojiText text={g.name} />
                                </span>
                                {g.isMuted && <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {isPinned && <Pin className="w-3 h-3 text-[var(--accent)]" />}
                                {g.last_message_at && (
                                  <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                                    {formatListTimestamp(g.last_message_at)}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-[12.5px] text-[var(--text-secondary)] truncate">
                              <AppleEmojiText text={g.last_message_preview || g.description || g.visibility} />
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {publicGroups.length > 0 && profile && (
                  <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
                    <div className="text-[11px] font-semibold text-[var(--text-muted)] px-1">
                      {t.chats.discoverPublicGroups}
                    </div>
                    <div className="space-y-1">
                      {publicGroups.map((pg) => (
                        <div key={pg.id} className="p-2.5 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{pg.name}</div>
                            {pg.description && <div className="text-[var(--text-muted)] truncate">{pg.description}</div>}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void joinPublicGroup(pg.id, profile.id)
                                .then(() => loadGroups())
                                .then(() => selectGroup(pg.id))
                                .catch((err) => showToast(err.message, 'error'))
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium shrink-0 cursor-pointer"
                          >
                            {t.chats.joinGroupBtn}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!channelInviteToken.trim()) return;
                    void redeemChannelInvite(channelInviteToken)
                      .then(async (cid) => {
                        setChannelInviteToken('');
                        await loadChannels();
                        selectChannel(cid);
                        showToast(t.common.savedSuccess, 'success');
                      })
                      .catch((err) => showToast(err.message, 'error'));
                  }}
                  className="flex items-center gap-1.5"
                >
                  <div className="relative flex-1">
                    <Link2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-2.5" />
                    <input
                      type="text"
                      dir="ltr"
                      value={channelInviteToken}
                      onChange={(e) => setChannelInviteToken(e.target.value)}
                      placeholder={t.chats.joinByInvitePlaceholder}
                      className="app-input w-full h-9 ps-8 pe-2.5 rounded-xl text-xs font-mono-num"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-9 px-3 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium cursor-pointer shrink-0"
                  >
                    {t.chats.joinByInviteBtn}
                  </button>
                </form>

                {loadingChannels ? (
                  <div className="py-6 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
                  </div>
                ) : activeChannelsList.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)] py-3 px-1">{t.chats.emptyChannelsDesc}</p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] -mx-3">
                    {activeChannelsList.map((ch) => {
                      const isPinned = pinnedSet.has(`channel:${ch.id}`);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          {...makeRowPressProps(
                            { kind: 'channel', id: ch.id, channel: ch },
                            () => selectChannel(ch.id),
                          )}
                          className={`w-full px-3.5 py-3 flex items-center gap-3 text-start transition-colors cursor-pointer select-none ${
                            requestedChannelId === ch.id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <div className="w-12 h-12 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center overflow-hidden shrink-0">
                            {ch.avatar_url ? (
                              <img src={ch.avatar_url} alt={ch.name} className="w-full h-full object-cover" />
                            ) : (
                              <Radio className="w-5 h-5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[14px] font-semibold truncate text-[var(--text-primary)] inline-flex items-center gap-1.5 min-w-0">
                                <span className="truncate">
                                  <AppleEmojiText text={ch.name} />
                                </span>
                                {ch.isMuted && <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />}
                              </span>
                              {isPinned && <Pin className="w-3 h-3 text-[var(--accent)] shrink-0" />}
                            </div>
                            <div className="text-[12.5px] text-[var(--text-secondary)] truncate">
                              <AppleEmojiText text={ch.description || (ch.handle ? `@${ch.handle}` : ch.visibility)} />
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {publicChannels.length > 0 && profile && (
                  <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
                    <div className="text-[11px] font-semibold text-[var(--text-muted)] px-1">
                      {t.chats.discoverPublicChannels}
                    </div>
                    <div className="space-y-1">
                      {publicChannels.map((pc) => (
                        <div key={pc.id} className="p-2.5 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{pc.name}</div>
                            {pc.handle && <div className="font-mono-num text-[var(--text-muted)]">@{pc.handle}</div>}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void subscribePublicChannel(pc.id, profile.id)
                                .then(() => loadChannels())
                                .then(() => selectChannel(pc.id))
                                .catch((err) => showToast(err.message, 'error'))
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium shrink-0 cursor-pointer"
                          >
                            {t.chats.subscribeChannel}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
              </div>
            </>
          )}
        </aside>

        {/* RIGHT PANE — Active Thread Workspace */}
        <section
          className={`h-full min-h-0 overflow-hidden flex flex-col bg-[var(--bg-canvas)]/40 ${
            hasActiveMobileThread ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {requestedConversationId ? (
            activeConversation && profile ? (
              <DirectChatPanel
                conversation={activeConversation}
                currentUserId={profile.id}
                userSettings={settings}
                showTimestamps={settings?.show_timestamps ?? true}
                showReadReceipts={settings?.show_read_receipts ?? true}
                forwardConversations={conversations}
                forwardGroups={myGroups}
                onBack={() => selectConversation(null)}
                onConversationActivity={scheduleConversationRefresh}
                onOpenGroup={(gid) => selectGroup(gid)}
                onStartChat={(uid) => void handleOpenChatWithUser(uid)}
                onChatDeleted={() => {
                  const deletedId = activeConversation.conversation_id;
                  setConversations((prev) => prev.filter((c) => c.conversation_id !== deletedId));
                  selectConversation(null);
                }}
              />
            ) : isUnauthorizedRequestedThread ? (
              <div className="h-full p-8 text-center space-y-4 flex flex-col items-center justify-center">
                <AlertCircle className="w-10 h-10 text-rose-500" />
                <p className="text-sm text-[var(--text-secondary)] max-w-sm">{t.chats.unauthorizedOrMissing}</p>
                <button
                  type="button"
                  onClick={() => selectConversation(null)}
                  className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                >
                  {t.chats.backToChats}
                </button>
              </div>
            ) : (
              <div className="h-full p-8 text-center flex flex-col items-center justify-center">
                <div className="px-5 py-2.5 rounded-full backdrop-blur-xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm text-xs font-medium text-[var(--text-secondary)]">
                  {t.chats.selectConversationTitle}
                </div>
              </div>
            )
          ) : requestedGroupId && profile ? (
            <GroupChatPanel
              groupId={requestedGroupId}
              currentUserId={profile.id}
              appRole={role}
              userSettings={settings}
              forwardConversations={conversations}
              forwardGroups={myGroups}
              onBack={() => selectGroup(null)}
              onStartChat={(uid) => void handleOpenChatWithUser(uid)}
              onLeftGroup={() => {
                selectGroup(null);
                void loadGroups();
              }}
              onGroupUpdated={() => {
                void loadGroups();
              }}
            />
          ) : requestedChannelId && profile ? (
            <ChannelPanel
              channelId={requestedChannelId}
              currentUserId={profile.id}
              appRole={role}
              userSettings={settings}
              forwardConversations={conversations}
              forwardGroups={myGroups}
              onBack={() => selectChannel(null)}
              onStartChat={(uid) => void handleOpenChatWithUser(uid)}
              onUnsubscribed={() => {
                selectChannel(null);
                void loadChannels();
              }}
              onChannelUpdated={() => {
                void loadChannels();
              }}
            />
          ) : showSavedMessages && profile ? (
            <SavedMessagesPanel
              userId={profile.id}
              onBack={() => setShowSavedMessages(false)}
            />
          ) : (
            <div className="h-full p-8 text-center flex flex-col items-center justify-center">
              <div className="px-5 py-2.5 rounded-full backdrop-blur-xl bg-[var(--bg-surface-elevated)]/85 border border-[var(--border-hairline)] shadow-sm text-xs font-medium text-[var(--text-secondary)]">
                {activeTab === 'groups'
                  ? t.chats.emptyGroupsDesc
                  : activeTab === 'channels'
                  ? t.chats.emptyChannelsDesc
                  : t.chats.selectConversationTitle}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Create Group Modal — Latest Telegram Style */}
      {showCreateGroupModal && (
        <div
          onClick={() => setShowCreateGroupModal(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateGroup}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
          >
            {/* Top Telegram Navigation Bar */}
            <div className="px-4 py-3 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateGroupModal(false)}
                className="min-h-[38px] px-2.5 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              >
                {t.common.cancel}
              </button>
              <div className="text-center min-w-0">
                <h3 className="font-display text-sm sm:text-base font-bold truncate">{t.chats.groupCreateTitle}</h3>
                {selectedMemberIds.length > 0 && (
                  <p className="text-[11px] text-[var(--accent)] font-medium">
                    {selectedMemberIds.length} {t.chats.groupMemberCountSuffix}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={creatingGroup || !newGroupName.trim()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
              >
                {creatingGroup ? t.common.loading : t.chats.createBtn}
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* Circular Camera Avatar + Name & Description Card */}
              <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="flex items-center gap-3.5">
                  <label className="relative w-16 h-16 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/25 flex items-center justify-center shrink-0 overflow-hidden cursor-pointer group hover:bg-[var(--accent)]/20 transition-colors">
                    {newGroupAvatarPreview ? (
                      <img src={newGroupAvatarPreview} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-6 h-6" />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setNewGroupAvatarFile(e.target.files?.[0] ?? null)}
                      className="sr-only"
                    />
                  </label>
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      required
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder={t.chats.groupNameLabel}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-transparent border-b border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm font-semibold"
                    />
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  placeholder={t.chats.groupDescLabel}
                  className="app-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
                />
              </div>

              {/* Group Visibility Type */}
              <div className="space-y-1.5">
                <div className="px-2 text-xs font-semibold text-[var(--accent)]">{t.chats.groupVisibilityHeading}</div>
                <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                  {([
                    {
                      value: 'private' as CommunityVisibility,
                      title: t.chats.visibilityPrivate,
                      desc: t.chats.visibilityPrivateDesc,
                      icon: <Lock className="w-4 h-4 text-[var(--accent)]" />,
                    },
                    {
                      value: 'public' as CommunityVisibility,
                      title: t.chats.visibilityPublic,
                      desc: t.chats.visibilityPublicDesc,
                      icon: <Globe className="w-4 h-4 text-emerald-500" />,
                    },
                  ]).map((opt) => {
                    const selected = newGroupVis === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewGroupVis(opt.value)}
                        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-start hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center shrink-0">
                            {opt.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold">{opt.title}</div>
                            <div className="text-[11px] text-[var(--text-muted)] leading-snug">{opt.desc}</div>
                          </div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-strong)]'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group Permissions — Telegram Switches */}
              <div className="space-y-1.5">
                <div className="px-2 text-xs font-semibold text-[var(--accent)]">{t.chats.groupPermissionsHeading}</div>
                <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                  {([
                    { label: t.chats.groupAllowMembersMsg, checked: newGroupAllowMembers, set: setNewGroupAllowMembers },
                    { label: t.chats.groupAllowMedia, checked: newGroupAllowMedia, set: setNewGroupAllowMedia },
                    { label: t.chats.groupAllowFiles, checked: newGroupAllowFiles, set: setNewGroupAllowFiles },
                  ]).map((perm, idx) => (
                    <label
                      key={idx}
                      className="px-4 py-3 flex items-center justify-between gap-3 text-sm cursor-pointer hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      <span className="font-medium text-xs sm:text-sm">{perm.label}</span>
                      <span className="relative inline-flex shrink-0 items-center">
                        <input
                          type="checkbox"
                          checked={perm.checked}
                          onChange={(e) => perm.set(e.target.checked)}
                          className="sr-only peer"
                        />
                        <span className="w-10 h-6 rounded-full bg-[var(--bg-subtle-hover)] border border-[var(--border-hairline)] peer-checked:bg-[var(--accent)] transition-colors" />
                        <span className="absolute start-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-transform peer-checked:translate-x-4 rtl:peer-checked:-translate-x-4" />
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Add Members Picker */}
              {contactsForGroup.length > 0 && (
                <div className="space-y-1.5">
                  <div className="px-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--accent)]">{t.chats.selectInitialMembers}</span>
                    <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
                      {selectedMemberIds.length}/{contactsForGroup.length}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-hidden">
                    <div className="p-2.5 border-b border-[var(--border-hairline)]">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute start-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={groupMemberSearch}
                          onChange={(e) => setGroupMemberSearch(e.target.value)}
                          placeholder={t.chats.newMessageSearchPlaceholder}
                          className="w-full min-h-[36px] ps-8 pe-3 rounded-xl bg-[var(--bg-subtle)] text-xs focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                      {contactsForGroup
                        .filter((c) => {
                          if (!c.profile) return false;
                          const q = groupMemberSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            (c.profile.display_name || '').toLowerCase().includes(q) ||
                            c.profile.username.toLowerCase().includes(q)
                          );
                        })
                        .map((c) => {
                          if (!c.profile) return null;
                          const checked = selectedMemberIds.includes(c.contact_user_id);
                          const label = c.profile.display_name || c.profile.username;
                          return (
                            <button
                              key={c.contact_user_id}
                              type="button"
                              onClick={() =>
                                setSelectedMemberIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== c.contact_user_id)
                                    : [...prev, c.contact_user_id],
                                )
                              }
                              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] cursor-pointer text-start transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold text-xs overflow-hidden shrink-0">
                                  {c.profile.avatar_url ? (
                                    <img src={c.profile.avatar_url} alt={label} className="w-full h-full object-cover" />
                                  ) : (
                                    label.slice(0, 1).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-semibold truncate">{label}</div>
                                  <div className="text-[11px] text-[var(--text-muted)] truncate">@{c.profile.username}</div>
                                </div>
                              </div>
                              <span
                                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                                  checked
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                    : 'border-[var(--border-strong)]'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" />}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Create Channel Modal — Latest Telegram Style */}
      {showCreateChannelModal && (
        <div
          onClick={() => setShowCreateChannelModal(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateChannel}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
          >
            <div className="px-4 py-3 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateChannelModal(false)}
                className="min-h-[38px] px-2.5 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              >
                {t.common.cancel}
              </button>
              <h3 className="font-display text-sm sm:text-base font-bold truncate">{t.chats.channelCreateTitle}</h3>
              <button
                type="submit"
                disabled={creatingChannel || !newChannelName.trim()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
              >
                {creatingChannel ? t.common.loading : t.chats.createBtn}
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* Channel Avatar Circle + Title & Bio */}
              <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="flex items-center gap-3.5">
                  <label className="relative w-16 h-16 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/25 flex items-center justify-center shrink-0 overflow-hidden cursor-pointer hover:bg-[var(--accent)]/20 transition-colors">
                    {newChannelAvatarPreview ? (
                      <img src={newChannelAvatarPreview} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-6 h-6" />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setNewChannelAvatarFile(e.target.files?.[0] ?? null)}
                      className="sr-only"
                    />
                  </label>
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      required
                      value={newChannelName}
                      onChange={(e) => setNewChannelName(e.target.value)}
                      placeholder={t.chats.channelNameLabel}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-transparent border-b border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm font-semibold"
                    />
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={newChannelDesc}
                  onChange={(e) => setNewChannelDesc(e.target.value)}
                  placeholder={t.chats.channelDescLabel}
                  className="app-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
                />
              </div>

              {/* Channel Type Radio Section */}
              <div className="space-y-1.5">
                <div className="px-2 text-xs font-semibold text-[var(--accent)]">{t.chats.channelTypeHeading}</div>
                <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                  {([
                    {
                      value: 'public' as CommunityVisibility,
                      title: t.chats.visibilityPublic,
                      desc: t.chats.visibilityPublicDesc,
                      icon: <Globe className="w-4 h-4 text-emerald-500" />,
                    },
                    {
                      value: 'private' as CommunityVisibility,
                      title: t.chats.visibilityPrivate,
                      desc: t.chats.visibilityPrivateDesc,
                      icon: <Lock className="w-4 h-4 text-[var(--accent)]" />,
                    },
                  ]).map((opt) => {
                    const selected = newChannelVis === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewChannelVis(opt.value)}
                        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-start hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center shrink-0">
                            {opt.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold">{opt.title}</div>
                            <div className="text-[11px] text-[var(--text-muted)] leading-snug">{opt.desc}</div>
                          </div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-strong)]'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Channel Permanent Link / Handle */}
              <div className="space-y-1.5">
                <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 px-3 min-h-[42px] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus-within:border-[var(--accent)]" dir="ltr">
                    <span className="text-xs font-mono-num text-[var(--text-muted)] shrink-0">@</span>
                    <input
                      type="text"
                      value={newChannelHandle}
                      onChange={(e) => setNewChannelHandle(e.target.value.replace(/^@+/, ''))}
                      placeholder="semen_channel"
                      className="w-full bg-transparent text-sm font-mono-num focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] px-1">{t.chats.channelPublicLinkHint}</p>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Telegram Long-Press Liquid Glass Thread Action Sheet */}
      {contextTarget && (() => {
        const key = `${contextTarget.kind}:${contextTarget.id}`;
        const isPinned = pinnedSet.has(key);
        const isArchived =
          contextTarget.kind === 'direct'
            ? isThreadArchived('direct', contextTarget.id, contextTarget.conv.my_is_archived)
            : isThreadArchived(contextTarget.kind, contextTarget.id);
        const isMuted =
          contextTarget.kind === 'direct'
            ? contextTarget.conv.my_is_muted
            : contextTarget.kind === 'group'
            ? contextTarget.group.isMuted
            : contextTarget.channel.isMuted;
        const title =
          contextTarget.kind === 'direct'
            ? contextTarget.conv.other_display_name || contextTarget.conv.other_username
            : contextTarget.kind === 'group'
            ? contextTarget.group.name
            : contextTarget.channel.name;

        return (
          <div
            onClick={() => setContextTarget(null)}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-xs rounded-t-3xl sm:rounded-3xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/95 border border-[var(--border-hairline)] shadow-2xl p-2 space-y-1"
            >
              <div className="px-3.5 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <span className="font-display text-sm font-bold truncate">{title}</span>
                <button
                  type="button"
                  onClick={() => setContextTarget(null)}
                  aria-label={t.common.close}
                  className="p-1 rounded-full hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleContextTogglePin}
                className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-sm font-medium cursor-pointer text-start transition-colors"
              >
                {isPinned ? (
                  <PinOff className="w-4 h-4 text-[var(--accent)]" />
                ) : (
                  <Pin className="w-4 h-4 text-[var(--accent)]" />
                )}
                <span>{isPinned ? t.chats.unpinChat : t.chats.pinChat}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleContextToggleArchive()}
                className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-sm font-medium cursor-pointer text-start transition-colors"
              >
                {isArchived ? (
                  <ArchiveRestore className="w-4 h-4 text-sky-500" />
                ) : (
                  <Archive className="w-4 h-4 text-sky-500" />
                )}
                <span>{isArchived ? t.chats.unarchiveChat : t.chats.archiveChat}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleContextToggleMute()}
                className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-sm font-medium cursor-pointer text-start transition-colors"
              >
                {isMuted ? (
                  <Bell className="w-4 h-4 text-emerald-500" />
                ) : (
                  <BellOff className="w-4 h-4 text-amber-500" />
                )}
                <span>{isMuted ? t.chats.actionUnmute : t.chats.actionMute}</span>
              </button>

              {contextTarget.kind === 'direct' && (
                <button
                  type="button"
                  onClick={() => void handleContextToggleBlock()}
                  className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-sm font-medium cursor-pointer text-start transition-colors"
                >
                  {contextTarget.conv.is_blocked ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Ban className="w-4 h-4 text-amber-500" />
                  )}
                  <span>{contextTarget.conv.is_blocked ? t.chats.unblockUser : t.chats.blockUser}</span>
                </button>
              )}

              {(contextTarget.kind === 'group' || contextTarget.kind === 'channel') && (
                <button
                  type="button"
                  onClick={() => void handleContextLeaveOrDelete(false)}
                  className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-rose-500/10 flex items-center gap-3 text-sm font-medium text-rose-500 cursor-pointer text-start transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>
                    {contextTarget.kind === 'group'
                      ? t.chats.leaveGroupAction
                      : t.chats.leaveChannelAction}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleContextLeaveOrDelete(true)}
                className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-rose-500/10 flex items-center gap-3 text-sm font-medium text-rose-500 cursor-pointer text-start transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {contextTarget.kind === 'direct'
                    ? t.chats.deleteChat
                    : contextTarget.kind === 'group'
                    ? t.chats.deleteAndLeaveGroup
                    : t.chats.deleteAndLeaveChannel}
                </span>
              </button>
            </div>
          </div>
        );
      })()}
      {/* Telegram Archive Bar Long-Press / Right-Click Context Sheet */}
      {archiveContextOpen && (
        <div
          onClick={() => setArchiveContextOpen(false)}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xs rounded-t-3xl sm:rounded-3xl backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/95 border border-[var(--border-hairline)] shadow-2xl p-2 space-y-1"
          >
            <div className="px-3.5 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold truncate">{t.chats.archivedChatsLabel}</span>
              <button
                type="button"
                onClick={() => setArchiveContextOpen(false)}
                aria-label={t.common.close}
                className="p-1 rounded-full hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={hideArchiveBar}
              className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-sm font-medium cursor-pointer text-start transition-colors"
            >
              <EyeOff className="w-4 h-4 text-[var(--accent)]" />
              <span>{t.chats.hideArchive}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
