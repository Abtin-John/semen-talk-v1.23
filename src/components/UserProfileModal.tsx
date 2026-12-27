import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AtSign,
  Ban,
  Bell,
  BellOff,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Flag,
  Info,
  Loader2,
  Maximize2,
  MessageCircle,
  MoreVertical,
  Share2,
  Trash2,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { fetchCommonGroupsForUsers, fetchConversationSharedAssets } from '../lib/chat';
import { hydrateProfileMedia, listProfileGallery, type ProfilePhotoItem } from '../lib/storage';
import { supabase } from '../lib/supabase';
import type { ChatMessage, MessageAttachment, Profile } from '../types/database';
import { ReportModal } from './ReportModal';
import { SharedContentTabs, type SharedGroupSummary } from './chat/SharedContentTabs';

interface UserProfileModalProps {
  open: boolean;
  onClose: () => void;
  userId?: string | null;
  initialProfile?: Profile | null;
  conversationId?: string | null;
  localMessages?: ChatMessage[];
  localAttachments?: MessageAttachment[];
  isMuted?: boolean;
  onToggleMute?: () => void;
  isContact?: boolean;
  onAddContact?: () => void | Promise<void>;
  isBlocked?: boolean;
  onToggleBlock?: () => void | Promise<void>;
  onClearHistory?: () => void | Promise<void>;
  onDeleteChat?: () => void | Promise<void>;
  onStartChat?: (userId: string) => void;
  onOpenGroup?: (groupId: string) => void;
  footerActions?: React.ReactNode;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  open,
  onClose,
  userId,
  initialProfile = null,
  conversationId = null,
  localMessages = [],
  localAttachments = [],
  isMuted = false,
  onToggleMute,
  isContact = true,
  onAddContact,
  isBlocked = false,
  onToggleBlock,
  onClearHistory,
  onDeleteChat,
  onStartChat,
  onOpenGroup,
  footerActions,
}) => {
  const { profile: myProfile, profilePhotos: myPhotos } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();

  const targetId = userId ?? initialProfile?.id ?? null;
  const isOwnProfile = Boolean(targetId && myProfile?.id === targetId);

  const [resolvedProfile, setResolvedProfile] = useState<Profile | null>(initialProfile);
  const [gallery, setGallery] = useState<ProfilePhotoItem[]>([]);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedUsername, setCopiedUsername] = useState(false);
  const [sharedAttachments, setSharedAttachments] = useState<MessageAttachment[]>([]);
  const [sharedMessages, setSharedMessages] = useState<ChatMessage[]>([]);
  const [commonGroups, setCommonGroups] = useState<SharedGroupSummary[]>([]);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const localMessagesRef = useRef(localMessages);
  const localAttachmentsRef = useRef(localAttachments);
  localMessagesRef.current = localMessages;
  localAttachmentsRef.current = localAttachments;

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  useEffect(() => {
    if (!open || !targetId) return;
    let active = true;
    setPhotoIdx(0);
    setMenuOpen(false);
    setCopiedUsername(false);
    setResolvedProfile(initialProfile);

    if (isOwnProfile && myProfile) {
      setResolvedProfile(myProfile);
      setGallery(myPhotos);
      return;
    }

    if (!supabase) return;
    setLoading(true);
    const sharedPromises: Promise<void>[] = [];
    if (conversationId && myProfile) {
      sharedPromises.push(
        fetchConversationSharedAssets(conversationId).then((res) => {
          if (!active) return;
          const mergedAtts = [...localAttachmentsRef.current];
          const seen = new Set(mergedAtts.map((a) => a.id));
          for (const a of res.attachments) {
            if (!seen.has(a.id)) mergedAtts.push(a);
          }
          setSharedAttachments(mergedAtts);
          setSharedMessages(res.messages.length > 0 ? res.messages : localMessagesRef.current);
        }),
        fetchCommonGroupsForUsers(myProfile.id, targetId).then((grps) => {
          if (active) setCommonGroups(grps);
        }),
      );
    }

    void Promise.all([
      supabase.from('visible_profiles').select('*').eq('id', targetId).maybeSingle(),
      listProfileGallery(targetId),
      ...sharedPromises,
    ])
      .then(async ([profRes, items]) => {
        if (!active) return;
        if (profRes.data) {
          const hydrated = await hydrateProfileMedia(profRes.data as Profile);
          if (active) setResolvedProfile(hydrated);
        }
        if (active) setGallery(items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, targetId, initialProfile, isOwnProfile, myProfile, myPhotos, conversationId]);

  const allPhotos = useMemo(() => {
    const items = [...gallery];
    const mainUrl = resolvedProfile?.avatar_url;
    if (mainUrl && !items.some((i) => i.url === mainUrl)) {
      items.unshift({ path: mainUrl, name: 'primary', url: mainUrl });
    }
    return items;
  }, [gallery, resolvedProfile?.avatar_url]);

  const currentPhoto = allPhotos[photoIdx]?.url ?? resolvedProfile?.avatar_url ?? null;

  if (!open || !targetId) return null;

  const displayName = resolvedProfile?.display_name || resolvedProfile?.username || 'User';
  const accentColor = resolvedProfile?.profile_theme_color || '#7B4DFF';
  const statusText = resolvedProfile?.is_online
    ? t.profile.onlineNow
    : resolvedProfile?.last_seen_at
    ? `${t.chats.lastSeenPrefix}: ${new Date(resolvedProfile.last_seen_at).toLocaleString()}`
    : lang === 'fa'
    ? 'آخرین بازدید اخیراً'
    : 'last seen recently';

  const handleCopyUsername = () => {
    if (!resolvedProfile?.username) return;
    void navigator.clipboard?.writeText(`@${resolvedProfile.username}`);
    setCopiedUsername(true);
    showToast(t.profile.usernameCopied, 'success');
    window.setTimeout(() => setCopiedUsername(false), 1800);
  };

  const handleShareProfile = () => {
    const handle = resolvedProfile?.username ? `@${resolvedProfile.username}` : displayName;
    const shareText = `${handle} · ${window.location.origin}/app/chats`;
    void navigator.clipboard?.writeText(shareText);
    showToast(t.profile.usernameCopied, 'success');
  };

  const handlePrimaryMessage = () => {
    if (onStartChat) {
      onClose();
      onStartChat(targetId);
    } else {
      onClose();
    }
  };

  // Build dynamic working Telegram quick-action tiles
  const quickActions: Array<{
    key: string;
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
    tone?: 'accent' | 'amber' | 'rose' | 'default';
  }> = [];

  if (!isOwnProfile) {
    if (conversationId || onStartChat) {
      quickActions.push({
        key: 'message',
        label: t.chats.actionMessage,
        icon: <MessageCircle className="w-5 h-5" />,
        onClick: handlePrimaryMessage,
        tone: 'accent',
      });
    }
    if (onToggleMute) {
      quickActions.push({
        key: 'mute',
        label: isMuted ? t.chats.actionUnmute : t.chats.actionMute,
        icon: isMuted ? <BellOff className="w-5 h-5" /> : <Bell className="w-5 h-5" />,
        onClick: onToggleMute,
        tone: isMuted ? 'amber' : 'default',
      });
    }
    if (!isContact && onAddContact) {
      quickActions.push({
        key: 'add',
        label: t.profile.addContactShort,
        icon: <UserPlus className="w-5 h-5" />,
        onClick: () => void onAddContact(),
        tone: 'accent',
      });
    } else {
      quickActions.push({
        key: 'share',
        label: t.profile.shareContactBtn,
        icon: <Share2 className="w-5 h-5" />,
        onClick: handleShareProfile,
        tone: 'default',
      });
    }
    if (onToggleBlock) {
      quickActions.push({
        key: 'block',
        label: isBlocked ? t.profile.unblockUserBtn : t.profile.blockUserBtn,
        icon: <Ban className="w-5 h-5" />,
        onClick: () => void onToggleBlock(),
        tone: isBlocked ? 'rose' : 'default',
      });
    } else if (myProfile) {
      quickActions.push({
        key: 'report',
        label: t.report.reportBtn,
        icon: <Flag className="w-5 h-5" />,
        onClick: () => setShowReport(true),
        tone: 'default',
      });
    }
  }

  const gridColsClass =
    quickActions.length === 4
      ? 'grid-cols-4'
      : quickActions.length === 3
      ? 'grid-cols-3'
      : quickActions.length === 2
      ? 'grid-cols-2'
      : 'grid-cols-1';

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-[430px] sm:rounded-[28px] bg-[var(--bg-surface)] text-[var(--text-primary)] border-0 sm:border sm:border-[var(--border-hairline)] shadow-2xl overflow-y-auto flex flex-col"
        >
          {/* Full-Bleed Telegram Latest Profile Photo Hero */}
          <div
            className="relative w-full h-[310px] sm:h-[320px] shrink-0 overflow-hidden select-none"
            style={{
              backgroundImage: `linear-gradient(155deg, ${accentColor}, #312E81)`,
            }}
          >
            {currentPhoto ? (
              <img
                src={currentPhoto}
                alt={displayName}
                className="w-full h-full object-cover transition-opacity duration-200"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-white/90">
                {displayName ? (
                  <span className="font-display text-6xl font-bold tracking-tight">
                    {displayName.slice(0, 1).toUpperCase()}
                  </span>
                ) : (
                  <UserIcon className="w-20 h-20 opacity-85" />
                )}
              </div>
            )}

            {/* Left/Right Tap Zones for Multi-Photo Story Carousel */}
            {allPhotos.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() => setPhotoIdx((idx) => (idx - 1 + allPhotos.length) % allPhotos.length)}
                  className="absolute inset-y-16 start-0 w-1/3 z-10 cursor-pointer group flex items-center justify-start ps-2"
                >
                  <span className="w-8 h-8 rounded-full bg-black/35 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() => setPhotoIdx((idx) => (idx + 1) % allPhotos.length)}
                  className="absolute inset-y-16 end-0 w-1/3 z-10 cursor-pointer group flex items-center justify-end pe-2"
                >
                  <span className="w-8 h-8 rounded-full bg-black/35 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <ChevronRight className="w-4 h-4 rtl:rotate-180" />
                  </span>
                </button>
              </>
            )}

            {/* Center Tap to Expand Fullscreen Photo */}
            {currentPhoto && (
              <button
                type="button"
                aria-label={t.profile.fullSizeAvatar}
                onClick={() => setLightboxOpen(true)}
                className="absolute inset-y-16 inset-x-1/3 z-10 cursor-pointer"
              />
            )}

            {/* Top Gradient Scrim + Story Photo Indicators + Top Bar */}
            <div className="absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/65 via-black/25 to-transparent pt-2.5 pb-6 px-3">
              {allPhotos.length > 1 && (
                <div className="flex items-center gap-1 mb-2.5 px-1">
                  {allPhotos.map((item, idx) => (
                    <button
                      key={item.path + idx}
                      type="button"
                      aria-label={`Photo ${idx + 1}`}
                      onClick={() => setPhotoIdx(idx)}
                      className={`h-[3px] flex-1 rounded-full transition-colors cursor-pointer ${
                        idx === photoIdx ? 'bg-white' : 'bg-white/35 hover:bg-white/55'
                      }`}
                    />
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t.common.close}
                  className="w-11 h-11 rounded-full bg-black/30 hover:bg-black/50 backdrop-blur-md text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
                </button>

                <div className="flex items-center gap-1.5">
                  {loading && (
                    <span className="w-9 h-9 rounded-full bg-black/30 backdrop-blur-md text-white flex items-center justify-center">
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </span>
                  )}

                  {currentPhoto && (
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label={t.profile.fullSizeAvatar}
                      className="w-11 h-11 rounded-full bg-black/30 hover:bg-black/50 backdrop-blur-md text-white flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  )}

                  {!isOwnProfile && (
                    <div ref={menuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setMenuOpen((v) => !v)}
                        aria-label={t.chats.moreOptions}
                        className="w-11 h-11 rounded-full bg-black/30 hover:bg-black/50 backdrop-blur-md text-white flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <MoreVertical className="w-5 h-5" />
                      </button>

                      {menuOpen && (
                        <div className="absolute end-0 mt-1.5 w-52 rounded-2xl bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] shadow-2xl py-1.5 z-30">
                          {!isContact && onAddContact && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                void onAddContact();
                              }}
                              className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer"
                            >
                              <UserPlus className="w-4 h-4 text-[var(--accent)]" />
                              <span>{t.contacts.addContact}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              handleShareProfile();
                            }}
                            className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer"
                          >
                            <Share2 className="w-4 h-4 text-[var(--text-secondary)]" />
                            <span>{t.profile.shareContactBtn}</span>
                          </button>

                          {onToggleBlock && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                void onToggleBlock();
                              }}
                              className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer"
                            >
                              <Ban className={`w-4 h-4 ${isBlocked ? 'text-emerald-500' : 'text-amber-500'}`} />
                              <span>{isBlocked ? t.profile.unblockUserBtn : t.profile.blockUserBtn}</span>
                            </button>
                          )}

                          {myProfile && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                setShowReport(true);
                              }}
                              className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer"
                            >
                              <Flag className="w-4 h-4 text-[var(--text-secondary)]" />
                              <span>{t.report.reportBtn}</span>
                            </button>
                          )}

                          {onClearHistory && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                void onClearHistory();
                              }}
                              className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer border-t border-[var(--border-hairline)] mt-1 pt-2.5"
                            >
                              <Trash2 className="w-4 h-4 text-rose-500" />
                              <span className="text-rose-500">{t.chats.clearHistory}</span>
                            </button>
                          )}

                          {onDeleteChat && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                onClose();
                                void onDeleteChat();
                              }}
                              className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-rose-500/10 flex items-center gap-2.5 cursor-pointer text-rose-500"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>{t.chats.deleteChat}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Scrim + Name & Online/Last Seen Subtitle */}
            <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-5 pb-4 pt-14 pointer-events-none">
              <h3 className="font-display text-[22px] font-bold text-white leading-tight truncate">
                {displayName}
              </h3>
              <p
                className={`text-[13px] font-medium mt-0.5 truncate ${
                  resolvedProfile?.is_online ? 'text-sky-300' : 'text-white/80'
                }`}
              >
                {statusText}
              </p>
            </div>
          </div>

          {/* Telegram 4-Tile Quick Action Bar */}
          {quickActions.length > 0 && (
            <div className={`grid ${gridColsClass} gap-2 px-4 py-3 shrink-0`}>
              {quickActions.map((act) => (
                <button
                  key={act.key}
                  type="button"
                  onClick={act.onClick}
                  className={`min-h-[60px] py-2.5 px-1.5 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    act.tone === 'accent'
                      ? 'text-[var(--accent)]'
                      : act.tone === 'amber'
                      ? 'text-amber-500'
                      : act.tone === 'rose'
                      ? 'text-rose-500'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  {act.icon}
                  <span className="truncate max-w-full">{act.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Scrollable Body: Telegram Grouped Info Rows + Shared Content Tabs */}
          <div className="px-4 pb-6 space-y-4">
            {/* Grouped Info Card */}
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {resolvedProfile?.username && (
                <button
                  type="button"
                  onClick={handleCopyUsername}
                  className="w-full px-4 py-3 text-start hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <AtSign className="w-4 h-4 text-[var(--accent)] mt-1 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium font-mono-num text-[var(--text-primary)] truncate" dir="ltr">
                        @{resolvedProfile.username}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {t.profile.username}
                      </div>
                    </div>
                  </div>
                  <span className="text-[var(--text-muted)] shrink-0">
                    {copiedUsername ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </span>
                </button>
              )}

              {resolvedProfile?.bio && (
                <div className="px-4 py-3 flex items-start gap-3.5">
                  <Info className="w-4 h-4 text-[var(--text-muted)] mt-1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                      {resolvedProfile.bio}
                    </p>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {t.profile.bio}
                    </div>
                  </div>
                </div>
              )}

              {resolvedProfile?.personal_status && (
                <div className="px-4 py-3 flex items-start gap-3.5">
                  <MessageCircle className="w-4 h-4 text-[var(--accent)] mt-1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--accent)]" dir="auto">
                      {resolvedProfile.personal_status}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {t.profile.personalStatus}
                    </div>
                  </div>
                </div>
              )}

              {resolvedProfile?.birthday && (
                <div className="px-4 py-3 flex items-start gap-3.5">
                  <Calendar className="w-4 h-4 text-[var(--text-muted)] mt-1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-mono-num font-medium text-[var(--text-primary)]">
                      {resolvedProfile.birthday}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {t.profile.birthday}
                    </div>
                  </div>
                </div>
              )}

              {onToggleMute && !isOwnProfile && (
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="w-full px-4 py-3 text-start hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {isMuted ? (
                      <BellOff className="w-4 h-4 text-amber-500 shrink-0" />
                    ) : (
                      <Bell className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)]">
                        {t.profile.notificationsLabel}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {isMuted ? t.profile.notificationsMuted : t.profile.notificationsOn}
                      </div>
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                      !isMuted ? 'bg-[var(--accent)] justify-end' : 'bg-[var(--bg-subtle-hover)] justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
                  </span>
                </button>
              )}

              {resolvedProfile?.created_at && (
                <div className="px-4 py-3 flex items-start gap-3.5">
                  <Clock className="w-4 h-4 text-[var(--text-muted)] mt-1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-mono-num font-medium text-[var(--text-primary)]">
                      {new Date(resolvedProfile.created_at).toLocaleDateString()}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {t.profile.joined}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {footerActions}

            {/* Shared Media, Files, Voice & Mutual Groups (Telegram Underline Tabs) */}
            {conversationId && !isOwnProfile && (
              <SharedContentTabs
                availableTabs={['media', 'files', 'voice', 'groups']}
                attachments={sharedAttachments}
                textSources={sharedMessages}
                commonGroups={commonGroups}
                onOpenGroup={(gid) => {
                  onClose();
                  onOpenGroup?.(gid);
                }}
              />
            )}
          </div>
        </div>
      </div>

      {lightboxOpen && currentPhoto && (
        <div
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label={t.common.close}
            className="absolute top-4 end-4 w-11 h-11 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          {allPhotos.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIdx((idx) => (idx - 1 + allPhotos.length) % allPhotos.length);
                }}
                className="absolute start-4 w-11 h-11 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5 rtl:rotate-180" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIdx((idx) => (idx + 1) % allPhotos.length);
                }}
                className="absolute end-4 w-11 h-11 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5 rtl:rotate-180" />
              </button>
            </>
          )}
          <img
            src={currentPhoto}
            alt={displayName}
            className="max-w-full max-h-[86vh] rounded-2xl object-contain"
          />
        </div>
      )}

      {showReport && myProfile && (
        <ReportModal
          open={showReport}
          reporterId={myProfile.id}
          targetType="user"
          targetId={targetId}
          targetLabel={resolvedProfile?.username ? `@${resolvedProfile.username}` : displayName}
          onClose={() => setShowReport(false)}
        />
      )}
    </>
  );
};
