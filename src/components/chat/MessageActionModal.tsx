import React, { useState } from 'react';
import {
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Edit2,
  Eye,
  Forward,
  MessageCircle,
  Pin,
  PinOff,
  Reply,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AppleEmoji } from './AppleEmoji';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ChatMessage, DirectConversationSummary, Profile } from '../../types/database';
import type { GroupListItem } from '../../lib/communities';

export interface SeenMemberItem {
  userId: string;
  profile?: Profile;
  seenAt?: string | null;
}

interface MessageActionModalProps {
  message: ChatMessage | null;
  isOwn: boolean;
  canDeleteForAll: boolean;
  canPin: boolean;
  isPinned: boolean;
  isGroup?: boolean;
  seenMembers?: SeenMemberItem[];
  onClose: () => void;
  onReply: (msg: ChatMessage) => void;
  onCopy: (msg: ChatMessage) => void;
  onForward: (msg: ChatMessage) => void;
  onTogglePin: (msg: ChatMessage) => void;
  onEdit?: (msg: ChatMessage) => void;
  onDeleteForMe: (msg: ChatMessage) => void;
  onDeleteForAll?: (msg: ChatMessage) => void;
  onQuickReact?: (msg: ChatMessage, emoji: string) => void;
  onSelectMultiple?: (msg: ChatMessage) => void;
  onInspectProfile?: (userId: string, profile?: Profile | null) => void;
}

const QUICK_EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🔥'];

export const MessageActionModal: React.FC<MessageActionModalProps> = ({
  message,
  isOwn,
  canDeleteForAll,
  canPin,
  isPinned,
  isGroup = false,
  seenMembers = [],
  onClose,
  onReply,
  onCopy,
  onForward,
  onTogglePin,
  onEdit,
  onDeleteForMe,
  onDeleteForAll,
  onQuickReact,
  onSelectMultiple,
  onInspectProfile,
}) => {
  const { t } = useLanguage();
  const [showSeenList, setShowSeenList] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  if (!message) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs space-y-2 animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Quick Emoji Reactions Strip */}
        {onQuickReact && (
          <div className="glass-elevated rounded-full px-3 py-1.5 flex items-center justify-between gap-1 shadow-lg">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onQuickReact(message, emoji);
                  onClose();
                }}
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] hover:scale-115 transition-transform flex items-center justify-center cursor-pointer"
              >
                <AppleEmoji emoji={emoji} sizeClass="w-6 h-6" />
              </button>
            ))}
          </div>
        )}

        {/* Main Telegram-style Action Sheet */}
        <div className="glass-elevated rounded-2xl overflow-hidden shadow-xl border border-[var(--border-hairline)]">
          {showSeenList ? (
            <div className="p-3 space-y-2.5 max-h-72 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Eye className="w-4 h-4 text-[var(--accent)]" />
                  <span>
                    {t.chats.seenByTitle} ({seenMembers.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSeenList(false)}
                  className="p-1 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {seenMembers.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-4">{t.chats.noSeenYet}</p>
              ) : (
                <div className="space-y-1">
                  {seenMembers.map((sm) => {
                    const name = sm.profile?.display_name || sm.profile?.username || sm.userId.slice(0, 8);
                    return (
                      <button
                        key={sm.userId}
                        type="button"
                        onClick={() => {
                          onClose();
                          onInspectProfile?.(sm.userId, sm.profile ?? null);
                        }}
                        className="w-full p-2 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2.5 text-start cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold text-xs overflow-hidden shrink-0">
                            {sm.profile?.avatar_url ? (
                              <img src={sm.profile.avatar_url} alt={name} className="w-full h-full object-cover" />
                            ) : (
                              name.slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{name}</div>
                            {sm.seenAt && (
                              <div className="text-[10px] text-[var(--text-muted)] font-mono-num">
                                {new Date(sm.seenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </div>
                            )}
                          </div>
                        </div>
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : showDeleteConfirm ? (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold px-1 pb-1">
                <span>{t.chats.deleteBtn}</span>
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="p-1 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onDeleteForMe(message);
                  onClose();
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)] text-xs font-medium text-start cursor-pointer"
              >
                {t.chats.deleteForMe}
              </button>
              {canDeleteForAll && onDeleteForAll && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteForAll(message);
                    onClose();
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-500 text-xs font-semibold text-start cursor-pointer"
                >
                  {t.chats.deleteForEveryone}
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] text-[13px]">
              <button
                type="button"
                onClick={() => {
                  onReply(message);
                  onClose();
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <span>{t.chats.replyTo}</span>
                <Reply className="w-4 h-4 text-[var(--text-secondary)]" />
              </button>

              {message.body && (
                <button
                  type="button"
                  onClick={() => {
                    onCopy(message);
                    onClose();
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <span>{t.chats.copyMessage}</span>
                  <Copy className="w-4 h-4 text-[var(--text-secondary)]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onForward(message);
                  onClose();
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <span>{t.chats.forwardMessage}</span>
                <Forward className="w-4 h-4 text-[var(--text-secondary)]" />
              </button>

              {canPin && (
                <button
                  type="button"
                  onClick={() => {
                    onTogglePin(message);
                    onClose();
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <span>{isPinned ? t.chats.unpinMessage : t.chats.pinMessage}</span>
                  {isPinned ? (
                    <PinOff className="w-4 h-4 text-[var(--text-secondary)]" />
                  ) : (
                    <Pin className="w-4 h-4 text-[var(--text-secondary)]" />
                  )}
                </button>
              )}

              {isOwn && message.type === 'text' && onEdit && (
                <button
                  type="button"
                  onClick={() => {
                    onEdit(message);
                    onClose();
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <span>{t.chats.editMessage}</span>
                  <Edit2 className="w-4 h-4 text-[var(--text-secondary)]" />
                </button>
              )}

              {isGroup && (
                <button
                  type="button"
                  onClick={() => setShowSeenList(true)}
                  className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <span>
                    {t.chats.seenByTitle} ({seenMembers.length})
                  </span>
                  <Eye className="w-4 h-4 text-[var(--accent)]" />
                </button>
              )}

              {onSelectMultiple && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectMultiple(message);
                    onClose();
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <span>{t.chats.selectMessages}</span>
                  <CheckCircle2 className="w-4 h-4 text-[var(--text-secondary)]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (canDeleteForAll) {
                    setShowDeleteConfirm(true);
                  } else {
                    onDeleteForMe(message);
                    onClose();
                  }
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer font-medium"
              >
                <span>{t.chats.deleteBtn}</span>
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ForwardTargetModalProps {
  open: boolean;
  conversations: DirectConversationSummary[];
  groups: GroupListItem[];
  onClose: () => void;
  onSelectSavedMessages?: () => void;
  onSelectTarget: (target: { conversationId?: string; groupId?: string; label: string }) => void;
}

export const ForwardTargetModal: React.FC<ForwardTargetModalProps> = ({
  open,
  conversations,
  groups,
  onClose,
  onSelectSavedMessages,
  onSelectTarget,
}) => {
  const { t } = useLanguage();
  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-elevated w-full max-w-sm rounded-3xl p-4 space-y-3 max-h-[80vh] flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <h3 className="font-display text-sm font-bold">{t.chats.forwardTitle}</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-3">
          {onSelectSavedMessages && (
            <button
              type="button"
              onClick={onSelectSavedMessages}
              className="w-full p-2.5 rounded-xl bg-[var(--accent-soft)] hover:bg-[var(--accent)]/15 flex items-center gap-3 text-start cursor-pointer transition-colors"
            >
              <div className="w-9 h-9 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                <Bookmark className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--accent)] truncate">
                  {t.chats.savedMessagesTitle}
                </div>
                <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                  {t.chats.savedMessagesSubtitle}
                </div>
              </div>
            </button>
          )}
          {conversations.length > 0 && (
            <div className="space-y-1">
              <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.tabPrivate}</div>
              {conversations.map((c) => {
                const name = c.other_display_name || c.other_username;
                return (
                  <button
                    key={c.conversation_id}
                    type="button"
                    onClick={() => onSelectTarget({ conversationId: c.conversation_id, label: name })}
                    className="w-full p-2.5 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-start cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold text-xs overflow-hidden shrink-0">
                      {c.other_avatar_url ? (
                        <img src={c.other_avatar_url} alt={name} className="w-full h-full object-cover" />
                      ) : (
                        <MessageCircle className="w-4 h-4" />
                      )}
                    </div>
                    <span className="text-xs font-semibold truncate">{name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {groups.length > 0 && (
            <div className="space-y-1">
              <div className="px-1 text-[11px] font-semibold text-[var(--text-muted)]">{t.chats.tabGroups}</div>
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onSelectTarget({ groupId: g.id, label: g.name })}
                  className="w-full p-2.5 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-start cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold text-xs overflow-hidden shrink-0">
                    {g.avatar_url ? (
                      <img src={g.avatar_url} alt={g.name} className="w-full h-full object-cover" />
                    ) : (
                      <Users className="w-4 h-4" />
                    )}
                  </div>
                  <span className="text-xs font-semibold truncate">{g.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
