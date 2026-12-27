import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpDown,
  Ban,
  ChevronRight,
  Loader2,
  MessageCircle,
  MoreVertical,
  Pencil,
  Phone,
  Search,
  Share2,
  Star,
  Trash2,
  User as UserIcon,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { hydrateProfilesMedia } from '../../lib/storage';
import { openDirectConversation } from '../../lib/chat';
import { sanitizePostgrestFilterValue } from '../../lib/search';
import { UserProfileModal } from '../../components/UserProfileModal';
import { useAuth } from '../../contexts/AuthContext';
import { useCall } from '../../contexts/CallContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';
import type { BlockedUserRecord, ContactRecord, Profile } from '../../types/database';

type SortMode = 'active' | 'name';

const getAvatarGradient = (seed: string) => {
  const palettes = [
    'from-sky-500 to-blue-600',
    'from-violet-500 to-purple-600',
    'from-emerald-500 to-teal-600',
    'from-rose-500 to-pink-600',
    'from-amber-500 to-orange-600',
    'from-indigo-500 to-cyan-600',
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
};

const formatTelegramLastSeen = (
  p: Profile,
  t: ReturnType<typeof useLanguage>['t'],
  lang: string,
): { text: string; isOnline: boolean } => {
  if (p.is_online) {
    return { text: t.contacts.lastSeenOnline, isOnline: true };
  }
  if (!p.last_seen_at) {
    return { text: t.contacts.lastSeenRecently, isOnline: false };
  }
  const diffMs = Date.now() - new Date(p.last_seen_at).getTime();
  if (diffMs < 0 || diffMs < 60_000) {
    return { text: t.contacts.lastSeenJustNow, isOnline: false };
  }
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) {
    return {
      text: t.contacts.lastSeenMinutesAgo.replace('{n}', String(mins)),
      isOnline: false,
    };
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return {
      text: t.contacts.lastSeenHoursAgo.replace('{n}', String(hours)),
      isOnline: false,
    };
  }
  const days = Math.floor(hours / 24);
  if (days === 1) {
    return { text: t.contacts.lastSeenYesterday, isOnline: false };
  }
  try {
    const formatted = new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', {
      month: 'short',
      day: 'numeric',
    }).format(new Date(p.last_seen_at));
    return { text: formatted, isOnline: false };
  } catch {
    return { text: t.contacts.lastSeenRecently, isOnline: false };
  }
};

export const ContactsPage: React.FC = () => {
  const { profile } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [sortBy, setSortBy] = useState<SortMode>('active');
  const [query, setQuery] = useState('');
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserRecord[]>([]);
  const [directoryResults, setDirectoryResults] = useState<Profile[]>([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);
  const { callState, startCall } = useCall();
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null);
  const [openingChatFor, setOpeningChatFor] = useState<string | null>(null);
  const [startingCallFor, setStartingCallFor] = useState<{
    userId: string;
    type: 'audio' | 'video';
  } | null>(null);

  // Action sheet (long-press / context menu / ...)
  const [actionSheetContact, setActionSheetContact] = useState<ContactRecord | null>(null);

  // Add Contact Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [addResults, setAddResults] = useState<Profile[]>([]);
  const [addSearchLoading, setAddSearchLoading] = useState(false);
  const [addSelectedUser, setAddSelectedUser] = useState<Profile | null>(null);
  const [addNickname, setAddNickname] = useState('');
  const [addingSubmitting, setAddingSubmitting] = useState(false);

  // Edit Contact Nickname Modal
  const [editingContact, setEditingContact] = useState<ContactRecord | null>(null);
  const [editNicknameInput, setEditNicknameInput] = useState('');
  const [savingNickname, setSavingNickname] = useState(false);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  const loadData = useCallback(async () => {
    if (!supabase || !profile) return;
    const [cRes, blockedRpcRes] = await Promise.all([
      supabase
        .from('contacts')
        .select('owner_id, contact_user_id, is_favorite, nickname, created_at')
        .eq('owner_id', profile.id),
      supabase.rpc('get_my_blocked_users'),
    ]);

    const contactRows = (cRes.data ?? []) as ContactRecord[];
    const contactUserIds = contactRows.map((c) => c.contact_user_id);

    let profileMap = new Map<string, Profile>();
    if (contactUserIds.length > 0) {
      const { data: visibleRows } = await supabase
        .from('visible_profiles')
        .select('*')
        .in('id', contactUserIds);
      const hydratedRows = await hydrateProfilesMedia((visibleRows ?? []) as Profile[]);
      profileMap = new Map(hydratedRows.map((p) => [p.id, p]));
    }

    setContacts(
      contactRows.map((row) => ({
        ...row,
        profile: profileMap.get(row.contact_user_id),
      })),
    );

    if (!blockedRpcRes.error && blockedRpcRes.data) {
      setBlockedUsers(blockedRpcRes.data as BlockedUserRecord[]);
    } else {
      const { data: bRows } = await supabase
        .from('blocks')
        .select('blocked_id, reason, created_at')
        .eq('blocker_id', profile.id);
      setBlockedUsers(
        ((bRows ?? []) as Array<{ blocked_id: string; reason: string | null; created_at: string }>).map(
          (b) => ({
            blocked_id: b.blocked_id,
            username: b.blocked_id.slice(0, 8),
            display_name: '',
            reason: b.reason,
            created_at: b.created_at,
          }),
        ),
      );
    }
  }, [profile]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Global search from main bar
  useEffect(() => {
    const clean = sanitizePostgrestFilterValue(query.replace(/^@/, ''));
    if (clean.length < 2) {
      setDirectoryResults([]);
      setSearchingDirectory(false);
      return;
    }

    if (!supabase || !profile) return;
    setSearchingDirectory(true);
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await supabase!
          .from('visible_profiles')
          .select('*')
          .or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`)
          .neq('id', profile.id)
          .limit(12);
        const hydrated = await hydrateProfilesMedia((data ?? []) as Profile[]);
        setDirectoryResults(hydrated);
      } finally {
        setSearchingDirectory(false);
      }
    }, 240);

    return () => window.clearTimeout(timer);
  }, [query, profile]);

  // Live search inside Add Contact Modal
  useEffect(() => {
    if (!addModalOpen) return;
    const clean = sanitizePostgrestFilterValue(addQuery.replace(/^@/, ''));
    if (clean.length < 2) {
      setAddResults([]);
      setAddSearchLoading(false);
      return;
    }

    if (!supabase || !profile) return;
    setAddSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await supabase!
          .from('visible_profiles')
          .select('*')
          .or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`)
          .neq('id', profile.id)
          .limit(10);
        const hydrated = await hydrateProfilesMedia((data ?? []) as Profile[]);
        setAddResults(hydrated);
      } finally {
        setAddSearchLoading(false);
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [addModalOpen, addQuery, profile]);

  const contactIds = useMemo(() => new Set(contacts.map((c) => c.contact_user_id)), [contacts]);
  const blockedIds = useMemo(() => new Set(blockedUsers.map((b) => b.blocked_id)), [blockedUsers]);

  const getContactDisplayName = useCallback((c: ContactRecord) => {
    const custom = c.nickname?.trim();
    if (custom) return custom;
    return c.profile?.display_name || c.profile?.username || c.contact_user_id;
  }, []);

  const addContact = async (targetId: string, customNickname?: string | null) => {
    const cleanNick = customNickname?.trim() ? customNickname.trim() : null;
    if (!supabase || !profile) return false;
    const { error } = await supabase.from('contacts').insert({
      owner_id: profile.id,
      contact_user_id: targetId,
      nickname: cleanNick,
    });
    if (error) {
      showToast(error.message, 'error');
      return false;
    }
    showToast(t.common.savedSuccess, 'success');
    await loadData();
    return true;
  };

  const removeContact = async (targetId: string) => {
    if (!supabase || !profile) return;
    const { error } = await supabase
      .from('contacts')
      .delete()
      .eq('owner_id', profile.id)
      .eq('contact_user_id', targetId);
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    setActionSheetContact(null);
    showToast(t.common.savedSuccess, 'success');
    await loadData();
  };

  const saveContactNickname = async (contact: ContactRecord, nextNickname: string) => {
    const clean = nextNickname.trim() ? nextNickname.trim() : null;
    setSavingNickname(true);
    try {
      if (!supabase || !profile) return;
      const { error } = await supabase
        .from('contacts')
        .update({ nickname: clean })
        .eq('owner_id', profile.id)
        .eq('contact_user_id', contact.contact_user_id);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      setEditingContact(null);
      showToast(t.common.savedSuccess, 'success');
      await loadData();
    } finally {
      setSavingNickname(false);
    }
  };

  const toggleFavorite = async (c: ContactRecord) => {
    if (!supabase || !profile) return;
    const { error } = await supabase
      .from('contacts')
      .update({ is_favorite: !c.is_favorite })
      .eq('owner_id', profile.id)
      .eq('contact_user_id', c.contact_user_id);
    if (error) showToast(error.message, 'error');
    else {
      setActionSheetContact(null);
      await loadData();
    }
  };

  const blockUser = async (targetId: string) => {
    if (!supabase || !profile) return;
    await supabase.from('contacts').delete().eq('owner_id', profile.id).eq('contact_user_id', targetId);
    const { error } = await supabase.from('blocks').insert({
      blocker_id: profile.id,
      blocked_id: targetId,
    });
    if (error) showToast(error.message, 'error');
    else {
      showToast(t.common.savedSuccess, 'success');
      setSelectedProfile(null);
      setActionSheetContact(null);
      await loadData();
    }
  };

  const unblockUser = async (targetId: string) => {
    if (!supabase || !profile) return;
    const { error } = await supabase
      .from('blocks')
      .delete()
      .eq('blocker_id', profile.id)
      .eq('blocked_id', targetId);
    if (error) showToast(error.message, 'error');
    else {
      showToast(t.common.savedSuccess, 'success');
      await loadData();
    }
  };

  const handleStartChat = async (targetId: string) => {
    if (openingChatFor) return;
    setOpeningChatFor(targetId);
    try {
      const conversationId = await openDirectConversation(targetId);
      setSelectedProfile(null);
      setActionSheetContact(null);
      navigate(`/app/chats?c=${encodeURIComponent(conversationId)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setOpeningChatFor(null);
    }
  };

  const handleStartCall = async (targetProfile: Profile, callType: 'audio' | 'video') => {
    if (startingCallFor || callState !== 'idle' || blockedIds.has(targetProfile.id)) return;
    const displayName = targetProfile.display_name || targetProfile.username;
    setStartingCallFor({ userId: targetProfile.id, type: callType });
    try {
      const conversationId = await openDirectConversation(targetProfile.id);
      await startCall({
        conversationId,
        callType,
        isBlocked: false,
        peer: {
          userId: targetProfile.id,
          username: targetProfile.username,
          displayName,
          avatarUrl: targetProfile.avatar_url,
        },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setStartingCallFor(null);
    }
  };

  const handleInviteFriends = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/app/contacts`
        : '';
    const handleText = profile?.username ? `@${profile.username}` : '';
    const text = [t.contacts.inviteFriendsSubtitle, handleText, shareUrl].filter(Boolean).join(' · ');
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        showToast(t.contacts.inviteCopied, 'success');
      }
    } catch {
      showToast(t.common.errorGeneric, 'error');
    }
  };

  const handleShareContact = async (c: ContactRecord) => {
    const p = c.profile;
    if (!p) return;
    const name = getContactDisplayName(c);
    const snippet = `${name} (@${p.username})`;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(snippet);
        showToast(t.contacts.contactSharedCopied, 'success');
      }
    } catch {
      showToast(t.common.errorGeneric, 'error');
    }
    setActionSheetContact(null);
  };

  const startLongPress = (c: ContactRecord, e: React.PointerEvent) => {
    if (e.button === 2) return;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      setActionSheetContact(c);
    }, 450);
  };

  const moveLongPress = (e: React.PointerEvent) => {
    if (!longPressOriginRef.current || !longPressTimerRef.current) return;
    const dx = Math.abs(e.clientX - longPressOriginRef.current.x);
    const dy = Math.abs(e.clientY - longPressOriginRef.current.y);
    if (dx > 10 || dy > 10) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
      longPressOriginRef.current = null;
    }
  };

  const endLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const onlineContacts = useMemo(
    () => contacts.filter((c) => Boolean(c.profile?.is_online)),
    [contacts],
  );
  const favoriteContacts = useMemo(
    () => contacts.filter((c) => c.is_favorite && Boolean(c.profile)),
    [contacts],
  );

  const totalContactsCount = useMemo(
    () => contacts.filter((c) => Boolean(c.profile)).length,
    [contacts],
  );

  const filteredContacts = useMemo(() => {
    const cleanQuery = query.trim().replace(/^@/, '').toLowerCase();

    let list = contacts.filter((c) => {
      const p = c.profile;
      if (!p) return false;
      if (cleanQuery) {
        const nick = (c.nickname ?? '').toLowerCase();
        const disp = (p.display_name ?? '').toLowerCase();
        const user = p.username.toLowerCase();
        if (!nick.includes(cleanQuery) && !disp.includes(cleanQuery) && !user.includes(cleanQuery)) {
          return false;
        }
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'name') {
        const na = getContactDisplayName(a).toLowerCase();
        const nb = getContactDisplayName(b).toLowerCase();
        return na.localeCompare(nb, lang === 'fa' ? 'fa' : 'en');
      }
      const aOn = a.profile?.is_online ? 1 : 0;
      const bOn = b.profile?.is_online ? 1 : 0;
      if (aOn !== bOn) return bOn - aOn;
      return (
        new Date(b.profile?.last_seen_at ?? 0).getTime() -
        new Date(a.profile?.last_seen_at ?? 0).getTime()
      );
    });

    return list;
  }, [contacts, sortBy, query, getContactDisplayName, lang]);

  // Alphabetical groupings when sorting by Name
  const groupedByLetter = useMemo(() => {
    if (sortBy !== 'name') return null;
    const groups = new Map<string, ContactRecord[]>();
    for (const c of filteredContacts) {
      const name = getContactDisplayName(c).trim();
      const first = name.charAt(0).toUpperCase();
      const key = /[\p{L}\p{N}]/u.test(first) ? first : '#';
      const arr = groups.get(key) ?? [];
      arr.push(c);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [filteredContacts, sortBy, getContactDisplayName]);

  // Global search results excluding people already shown in filtered local contacts
  const externalDirectoryResults = useMemo(() => {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) return [];
    const localMatchIds = new Set(filteredContacts.map((c) => c.contact_user_id));
    return directoryResults.filter((u) => !localMatchIds.has(u.id));
  }, [directoryResults, filteredContacts, query]);

  const sortLabel = sortBy === 'active' ? t.contacts.sortActive : t.contacts.sortName;

  const quickStripContacts = useMemo(() => {
    const seen = new Set<string>();
    const combined: ContactRecord[] = [];
    for (const c of [...favoriteContacts, ...onlineContacts]) {
      if (!seen.has(c.contact_user_id) && c.profile) {
        seen.add(c.contact_user_id);
        combined.push(c);
      }
    }
    return combined.slice(0, 12);
  }, [favoriteContacts, onlineContacts]);

  const renderContactRow = (c: ContactRecord) => {
    const p = c.profile!;
    const displayName = getContactDisplayName(c);
    const lastSeen = formatTelegramLastSeen(p, t, lang);

    return (
      <div
        key={c.contact_user_id}
        onPointerDown={(e) => startLongPress(c, e)}
        onPointerMove={moveLongPress}
        onPointerUp={endLongPress}
        onPointerCancel={endLongPress}
        onContextMenu={(e) => {
          e.preventDefault();
          setActionSheetContact(c);
        }}
        className="group flex items-center gap-3 px-3.5 sm:px-4 py-2.5 min-h-[64px] hover:bg-[var(--bg-subtle)]/75 transition-colors select-none"
      >
        {/* Avatar -> View Telegram Profile */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedProfile(p);
          }}
          aria-label={t.contacts.viewProfile}
          className="relative w-12 h-12 rounded-full shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <div
            className={`w-full h-full rounded-full overflow-hidden flex items-center justify-center font-semibold text-white bg-gradient-to-br ${getAvatarGradient(p.id)}`}
          >
            {p.avatar_url ? (
              <img
                src={p.avatar_url}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              displayName.slice(0, 1).toUpperCase()
            )}
          </div>
          {p.is_online && (
            <span className="absolute bottom-0 end-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-surface-elevated)]" />
          )}
        </button>

        {/* Main Info -> Display Name + Last Seen only (Tap opens Chat directly like Telegram) */}
        <button
          type="button"
          onClick={() => {
            if (suppressNextClickRef.current) {
              suppressNextClickRef.current = false;
              return;
            }
            void handleStartChat(p.id);
          }}
          className="flex-1 min-w-0 text-start cursor-pointer py-1"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
              {displayName}
            </span>
            {c.is_favorite && (
              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
            )}
          </div>
          <div className="text-[13px] truncate">
            <span
              className={
                lastSeen.isOnline
                  ? 'text-sky-500 dark:text-sky-400 font-medium'
                  : 'text-[var(--text-muted)]'
              }
            >
              {lastSeen.text}
            </span>
          </div>
        </button>

        {/* Quick Actions: Chat + Audio/Video Call + Action Sheet Menu */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {!blockedIds.has(p.id) && (
            <>
              <button
                type="button"
                disabled={openingChatFor === p.id}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleStartChat(p.id);
                }}
                aria-label={t.contacts.messageUser}
                title={t.contacts.messageUser}
                className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer disabled:opacity-50"
              >
                {openingChatFor === p.id ? (
                  <Loader2 className="w-[18px] h-[18px] animate-spin" />
                ) : (
                  <MessageCircle className="w-[18px] h-[18px]" />
                )}
              </button>
              <button
                type="button"
                disabled={callState !== 'idle' || startingCallFor?.userId === p.id}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleStartCall(p, 'audio');
                }}
                aria-label={t.chats.audioCall}
                title={t.chats.audioCall}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer disabled:opacity-50"
              >
                {startingCallFor?.userId === p.id && startingCallFor.type === 'audio' ? (
                  <Loader2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] animate-spin" />
                ) : (
                  <Phone className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />
                )}
              </button>
              <button
                type="button"
                disabled={callState !== 'idle' || startingCallFor?.userId === p.id}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleStartCall(p, 'video');
                }}
                aria-label={t.chats.videoCall}
                title={t.chats.videoCall}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer disabled:opacity-50"
              >
                {startingCallFor?.userId === p.id && startingCallFor.type === 'video' ? (
                  <Loader2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] animate-spin" />
                ) : (
                  <Video className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />
                )}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActionSheetContact(c);
            }}
            aria-label={t.contacts.editContactTitle}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
          >
            <MoreVertical className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>
    );
  };

  const renderQuickActionsCard = () => (
    <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
      <button
        type="button"
        onClick={() => {
          setAddQuery('');
          setAddSelectedUser(null);
          setAddNickname('');
          setAddModalOpen(true);
        }}
        className="w-full flex items-center gap-3.5 px-4 py-3 text-start hover:bg-[var(--bg-subtle)]/70 transition-colors cursor-pointer min-h-[54px]"
      >
        <div className="w-9 h-9 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
          <UserPlus className="w-[18px] h-[18px]" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[14.5px] font-semibold text-[var(--accent)]">
            {t.contacts.addContact}
          </div>
          <div className="text-xs text-[var(--text-muted)] truncate">
            {t.contacts.addContactModalHint}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
      </button>

      <button
        type="button"
        onClick={() => void handleInviteFriends()}
        className="w-full flex items-center gap-3.5 px-4 py-3 text-start hover:bg-[var(--bg-subtle)]/70 transition-colors cursor-pointer min-h-[54px]"
      >
        <div className="w-9 h-9 rounded-xl bg-sky-500 text-white flex items-center justify-center shrink-0">
          <Share2 className="w-[18px] h-[18px]" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[14.5px] font-semibold text-[var(--text-primary)]">
            {t.contacts.inviteFriends}
          </div>
          <div className="text-xs text-[var(--text-muted)] truncate">
            {t.contacts.inviteFriendsSubtitle}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
      </button>
    </div>
  );

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 space-y-3.5 pb-28 min-w-0 overflow-x-hidden">
      {/* Telegram Contacts Top Header */}
      <header className="flex items-center justify-between gap-3 pt-1 w-full min-w-0">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)] truncate">
            {t.contacts.title}
          </h1>
        </div>

        <div className="flex items-center shrink-0">
          {/* Instant Toggle Sort Button: Last Seen <-> Name */}
          <button
            type="button"
            onClick={() => setSortBy((prev) => (prev === 'active' ? 'name' : 'active'))}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="truncate">{sortLabel}</span>
          </button>
        </div>
      </header>

      {/* Main Split Grid on Desktop, Stacked on Mobile */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_290px] lg:gap-5 items-start space-y-3.5 lg:space-y-0 w-full min-w-0">
        {/* Primary Column: Search & Contacts List */}
        <div className="space-y-3.5 min-w-0 w-full">
          {/* Telegram Pill Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.contacts.searchPlaceholder}
              className="w-full min-h-[44px] ps-11 pe-10 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t.common.close}
                className="absolute top-1/2 -translate-y-1/2 end-2.5 w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Mobile Quick Actions (below search when not searching) */}
          {!query.trim() && (
            <div className="lg:hidden">{renderQuickActionsCard()}</div>
          )}

          {/* Horizontal Quick Favorites / Online Strip */}
          {!query.trim() && quickStripContacts.length > 0 && (
            <div className="flex items-center gap-3 overflow-x-auto pb-1 no-scrollbar">
              {quickStripContacts.map((c) => {
                const p = c.profile!;
                const label = getContactDisplayName(c);
                return (
                  <button
                    key={`strip-${c.contact_user_id}`}
                    type="button"
                    onClick={() => void handleStartChat(p.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setActionSheetContact(c);
                    }}
                    className="flex flex-col items-center gap-1.5 w-[64px] shrink-0 group cursor-pointer"
                  >
                    <div className="relative w-13 h-13 rounded-full p-[2px] ring-2 ring-[var(--accent)]/40 group-hover:ring-[var(--accent)] transition-all">
                      <div
                        className={`w-full h-full rounded-full overflow-hidden flex items-center justify-center font-semibold text-white text-sm bg-gradient-to-br ${getAvatarGradient(p.id)}`}
                      >
                        {p.avatar_url ? (
                          <img
                            src={p.avatar_url}
                            alt={label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          label.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      {p.is_online && (
                        <span className="absolute bottom-0 end-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-canvas)]" />
                      )}
                    </div>
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate max-w-full">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-4">
              {/* Saved Contacts List */}
              {filteredContacts.length === 0 ? (
                query.trim().length < 2 && (
                  <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-8 sm:p-10 text-center space-y-3">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                      <Users className="w-6 h-6" />
                    </div>
                    <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                      {!query.trim() ? t.contacts.emptyContacts : t.contacts.emptyFilter}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setAddQuery('');
                        setAddSelectedUser(null);
                        setAddNickname('');
                        setAddModalOpen(true);
                      }}
                      className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{t.contacts.addContact}</span>
                    </button>
                  </div>
                )
              ) : groupedByLetter ? (
                <div className="space-y-3">
                  {groupedByLetter.map(([letter, items]) => (
                    <section key={letter} className="space-y-1">
                      <div className="px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                        {letter}
                      </div>
                      <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                        {items.map(renderContactRow)}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {query.trim().length >= 2 && (
                    <div className="px-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {t.contacts.localMatchesTitle}
                    </div>
                  )}
                  <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                    {filteredContacts.map(renderContactRow)}
                  </div>
                </div>
              )}

              {/* Global Search (Directory Results) when typing >= 2 chars */}
              {query.trim().length >= 2 && (
                <section className="space-y-1.5">
                  <div className="px-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>{t.contacts.searchDirectoryTitle}</span>
                    {searchingDirectory && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />}
                  </div>
                  {externalDirectoryResults.length === 0 && filteredContacts.length === 0 && !searchingDirectory ? (
                    <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-6 text-center text-sm text-[var(--text-secondary)]">
                      {t.contacts.emptySearch}
                    </div>
                  ) : (
                    externalDirectoryResults.length > 0 && (
                      <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                        {externalDirectoryResults.map((u) => {
                          const isAdded = contactIds.has(u.id);
                          const isBlocked = blockedIds.has(u.id);
                          const displayName = u.display_name || u.username;
                          return (
                            <div
                              key={u.id}
                              className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-3 min-h-[62px] hover:bg-[var(--bg-subtle)]/70 transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedProfile(u)}
                                className="flex items-center gap-3 text-start min-w-0 flex-1 cursor-pointer"
                              >
                                <div
                                  className={`w-11 h-11 rounded-full overflow-hidden flex items-center justify-center font-semibold text-white bg-gradient-to-br ${getAvatarGradient(u.id)} shrink-0`}
                                >
                                  {u.avatar_url ? (
                                    <img
                                      src={u.avatar_url}
                                      alt={displayName}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    displayName.slice(0, 1).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[14.5px] font-semibold text-[var(--text-primary)] truncate">
                                    {displayName}
                                  </div>
                                  <div className="text-xs text-sky-500 dark:text-sky-400 font-mono-num truncate" dir="ltr">
                                    @{u.username}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {!isBlocked && (
                                  <button
                                    type="button"
                                    disabled={openingChatFor === u.id}
                                    onClick={() => void handleStartChat(u.id)}
                                    aria-label={t.contacts.messageUser}
                                    className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                                  >
                                    {openingChatFor === u.id ? (
                                      <Loader2 className="w-[18px] h-[18px] animate-spin" />
                                    ) : (
                                      <MessageCircle className="w-[18px] h-[18px]" />
                                    )}
                                  </button>
                                )}
                                {!isBlocked && !isAdded && (
                                  <button
                                    type="button"
                                    onClick={() => void addContact(u.id, null)}
                                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
                                  >
                                    <UserPlus className="w-3.5 h-3.5" />
                                    <span>{t.contacts.addContact}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                </section>
              )}
            </div>
        </div>

        {/* Desktop Right Rail: Telegram Quick Actions + Online/Favorites Overview */}
        <aside className="hidden lg:flex flex-col gap-4 sticky top-4">
          {renderQuickActionsCard()}

          {/* Online Now Summary Card */}
          <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t.contacts.onlineSummaryTitle}
              </h2>
              <span className="text-xs font-semibold text-sky-500 dark:text-sky-400 tabular-nums">
                {onlineContacts.length}
              </span>
            </div>
            {onlineContacts.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">{t.contacts.emptyFilter}</p>
            ) : (
              <div className="space-y-1.5">
                {onlineContacts.slice(0, 5).map((c) => {
                  const p = c.profile!;
                  const label = getContactDisplayName(c);
                  return (
                    <button
                      key={`aside-on-${c.contact_user_id}`}
                      type="button"
                      onClick={() => void handleStartChat(p.id)}
                      className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer"
                    >
                      <div className="relative w-9 h-9 rounded-full shrink-0">
                        <div
                          className={`w-full h-full rounded-full overflow-hidden flex items-center justify-center text-white text-xs font-semibold bg-gradient-to-br ${getAvatarGradient(p.id)}`}
                        >
                          {p.avatar_url ? (
                            <img
                              src={p.avatar_url}
                              alt={label}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            label.slice(0, 1).toUpperCase()
                          )}
                        </div>
                        <span className="absolute bottom-0 end-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-surface-elevated)]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {label}
                        </div>
                        <div className="text-[11px] text-sky-500 dark:text-sky-400">
                          {t.contacts.lastSeenOnline}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Favorites Summary Card */}
          {favoriteContacts.length > 0 && (
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t.contacts.favoritesSummaryTitle}
                </h2>
                <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
              </div>
              <div className="space-y-1.5">
                {favoriteContacts.slice(0, 5).map((c) => {
                  const p = c.profile!;
                  const label = getContactDisplayName(c);
                  const favLastSeen = formatTelegramLastSeen(p, t, lang);
                  return (
                    <button
                      key={`aside-fav-${c.contact_user_id}`}
                      type="button"
                      onClick={() => void handleStartChat(p.id)}
                      className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-[var(--bg-subtle)] transition-colors text-start cursor-pointer"
                    >
                      <div
                        className={`w-8 h-8 rounded-full overflow-hidden flex items-center justify-center text-white text-xs font-semibold bg-gradient-to-br ${getAvatarGradient(p.id)} shrink-0`}
                      >
                        {p.avatar_url ? (
                          <img
                            src={p.avatar_url}
                            alt={label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          label.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {label}
                        </div>
                        <div
                          className={`text-[11px] truncate ${
                            favLastSeen.isOnline
                              ? 'text-sky-500 dark:text-sky-400 font-medium'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {favLastSeen.text}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Telegram Long-Press / More Menu Liquid Glass Action Sheet */}
      {actionSheetContact && actionSheetContact.profile && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setActionSheetContact(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
          >
            {/* Header Summary */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-[var(--border-hairline)]">
              <div
                className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center font-semibold text-white bg-gradient-to-br ${getAvatarGradient(actionSheetContact.profile.id)} shrink-0`}
              >
                {actionSheetContact.profile.avatar_url ? (
                  <img
                    src={actionSheetContact.profile.avatar_url}
                    alt={getContactDisplayName(actionSheetContact)}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  getContactDisplayName(actionSheetContact).slice(0, 1).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-[var(--text-primary)] truncate">
                  {getContactDisplayName(actionSheetContact)}
                </div>
                <div className="text-xs text-[var(--text-muted)] font-mono-num truncate" dir="ltr">
                  @{actionSheetContact.profile.username}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActionSheetContact(null)}
                aria-label={t.common.close}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Telegram Action Rows */}
            <div className="divide-y divide-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => void handleStartChat(actionSheetContact.contact_user_id)}
                className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span>{t.contacts.messageUser}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const prof = actionSheetContact.profile!;
                  setActionSheetContact(null);
                  setSelectedProfile(prof);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <UserIcon className="w-4 h-4 text-sky-500 shrink-0" />
                <span>{t.contacts.viewProfile}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionSheetContact;
                  setActionSheetContact(null);
                  setEditingContact(target);
                  setEditNicknameInput(target.nickname ?? '');
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{t.contacts.editContactTitle}</span>
              </button>

              <button
                type="button"
                onClick={() => void toggleFavorite(actionSheetContact)}
                className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <Star
                  className={`w-4 h-4 shrink-0 ${
                    actionSheetContact.is_favorite
                      ? 'text-amber-500 fill-amber-500'
                      : 'text-amber-500'
                  }`}
                />
                <span>
                  {actionSheetContact.is_favorite
                    ? t.contacts.unfavorite
                    : t.contacts.favorite}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleShareContact(actionSheetContact)}
                className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-indigo-500 shrink-0" />
                <span>{t.contacts.shareContact}</span>
              </button>

              <button
                type="button"
                onClick={() => void blockUser(actionSheetContact.contact_user_id)}
                className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors cursor-pointer"
              >
                <Ban className="w-4 h-4 shrink-0" />
                <span>{t.contacts.block}</span>
              </button>

              <button
                type="button"
                onClick={() => void removeContact(actionSheetContact.contact_user_id)}
                className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>{t.contacts.removeContact}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Telegram New Contact Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setAddModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {t.contacts.addContactModalTitle}
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label={t.common.close}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {!addSelectedUser ? (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      {t.contacts.usernameSearchLabel}
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                      <input
                        type="search"
                        value={addQuery}
                        onChange={(e) => setAddQuery(e.target.value)}
                        placeholder="@username"
                        autoFocus
                        className="w-full min-h-[44px] ps-10 pe-4 rounded-xl app-input text-sm"
                      />
                    </div>
                  </div>

                  <div className="max-h-60 overflow-y-auto rounded-2xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
                    {addSearchLoading ? (
                      <div className="p-6 flex justify-center">
                        <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
                      </div>
                    ) : addQuery.trim().replace(/^@/, '').length < 2 ? (
                      <div className="p-5 text-center text-xs text-[var(--text-muted)]">
                        {t.contacts.addContactModalHint}
                      </div>
                    ) : addResults.length === 0 ? (
                      <div className="p-5 text-center text-xs text-[var(--text-secondary)]">
                        {t.contacts.emptySearch}
                      </div>
                    ) : (
                      addResults.map((u) => {
                        const already = contactIds.has(u.id);
                        const label = u.display_name || u.username;
                        return (
                          <button
                            key={`modal-add-${u.id}`}
                            type="button"
                            disabled={already}
                            onClick={() => {
                              setAddSelectedUser(u);
                              setAddNickname('');
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-start hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-10 h-10 rounded-full overflow-hidden flex items-center justify-center font-semibold text-white text-sm bg-gradient-to-br ${getAvatarGradient(u.id)} shrink-0`}
                              >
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
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                                  {label}
                                </div>
                                <div className="text-xs text-[var(--text-muted)] font-mono-num truncate" dir="ltr">
                                  @{u.username}
                                </div>
                              </div>
                            </div>
                            {already ? (
                              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                                {t.contacts.addedBadge}
                              </span>
                            ) : (
                              <ChevronRight className="w-4 h-4 text-[var(--text-muted)] rtl:rotate-180 shrink-0" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                    <div
                      className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center font-semibold text-white bg-gradient-to-br ${getAvatarGradient(addSelectedUser.id)} shrink-0`}
                    >
                      {addSelectedUser.avatar_url ? (
                        <img
                          src={addSelectedUser.avatar_url}
                          alt={addSelectedUser.username}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        (addSelectedUser.display_name || addSelectedUser.username)
                          .slice(0, 1)
                          .toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {addSelectedUser.display_name || addSelectedUser.username}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono-num" dir="ltr">
                        @{addSelectedUser.username}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddSelectedUser(null)}
                      className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {t.contacts.cancelBtn}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      {t.contacts.nicknameLabel}
                    </label>
                    <input
                      type="text"
                      value={addNickname}
                      onChange={(e) => setAddNickname(e.target.value)}
                      placeholder={t.contacts.nicknamePlaceholder}
                      className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">{t.contacts.nicknameHint}</p>
                  </div>

                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setAddModalOpen(false)}
                      className="flex-1 min-h-[44px] rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-sm font-medium cursor-pointer"
                    >
                      {t.contacts.cancelBtn}
                    </button>
                    <button
                      type="button"
                      disabled={addingSubmitting}
                      onClick={async () => {
                        setAddingSubmitting(true);
                        try {
                          const ok = await addContact(addSelectedUser.id, addNickname);
                          if (ok) setAddModalOpen(false);
                        } finally {
                          setAddingSubmitting(false);
                        }
                      }}
                      className="flex-1 min-h-[44px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {addingSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{t.contacts.addContact}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Telegram Edit Contact Nickname Modal */}
      {editingContact && editingContact.profile && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setEditingContact(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {t.contacts.editContactTitle}
              </h2>
              <button
                type="button"
                onClick={() => setEditingContact(null)}
                aria-label={t.common.close}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div
                  className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center font-semibold text-white bg-gradient-to-br ${getAvatarGradient(editingContact.profile.id)} shrink-0`}
                >
                  {editingContact.profile.avatar_url ? (
                    <img
                      src={editingContact.profile.avatar_url}
                      alt={editingContact.profile.username}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (editingContact.profile.display_name || editingContact.profile.username)
                      .slice(0, 1)
                      .toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                    {editingContact.profile.display_name || editingContact.profile.username}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] font-mono-num" dir="ltr">
                    @{editingContact.profile.username}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    {t.contacts.nicknameLabel}
                  </label>
                  {editNicknameInput && (
                    <button
                      type="button"
                      onClick={() => setEditNicknameInput('')}
                      className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {t.contacts.clearNickname}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={editNicknameInput}
                  onChange={(e) => setEditNicknameInput(e.target.value)}
                  placeholder={t.contacts.nicknamePlaceholder}
                  autoFocus
                  className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                />
                <p className="text-[11px] text-[var(--text-muted)]">{t.contacts.nicknameHint}</p>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingContact(null)}
                  className="flex-1 min-h-[44px] rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-sm font-medium cursor-pointer"
                >
                  {t.contacts.cancelBtn}
                </button>
                <button
                  type="button"
                  disabled={savingNickname}
                  onClick={() => void saveContactNickname(editingContact, editNicknameInput)}
                  className="flex-1 min-h-[44px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {savingNickname && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t.contacts.saveContactBtn}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full Telegram User Profile Modal */}
      <UserProfileModal
        open={Boolean(selectedProfile)}
        onClose={() => setSelectedProfile(null)}
        userId={selectedProfile?.id}
        initialProfile={selectedProfile}
        isContact={selectedProfile ? contactIds.has(selectedProfile.id) : false}
        onAddContact={
          selectedProfile && !contactIds.has(selectedProfile.id) && !blockedIds.has(selectedProfile.id)
            ? async () => {
                await addContact(selectedProfile.id, null);
              }
            : undefined
        }
        isBlocked={selectedProfile ? blockedIds.has(selectedProfile.id) : false}
        onToggleBlock={
          selectedProfile
            ? async () => {
                if (blockedIds.has(selectedProfile.id)) {
                  await unblockUser(selectedProfile.id);
                } else {
                  await blockUser(selectedProfile.id);
                }
              }
            : undefined
        }
        onStartChat={
          selectedProfile && !blockedIds.has(selectedProfile.id)
            ? (uid) => void handleStartChat(uid)
            : undefined
        }
        onOpenGroup={(gid) => {
          setSelectedProfile(null);
          navigate(`/app/chats?c=${encodeURIComponent(gid)}`);
        }}
      />
    </div>
  );
};
