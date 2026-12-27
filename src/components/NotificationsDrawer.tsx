import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Loader2, X } from 'lucide-react';
import { useNotifications } from '../contexts/NotificationContext';
import { useLanguage } from '../contexts/LanguageContext';
import type { NotificationRecord } from '../types/database';

export const NotificationsDrawer: React.FC = () => {
  const { items, loading, drawerOpen, closeDrawer, markRead, markAllRead } = useNotifications();
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';

  if (!drawerOpen) return null;

  const categoryLabel = (category: NotificationRecord['category']) => {
    switch (category) {
      case 'private_message':
        return t.notifications.catPrivate;
      case 'group_message':
        return t.notifications.catGroup;
      case 'channel_post':
        return t.notifications.catChannel;
      case 'mention':
        return t.notifications.catMention;
      case 'reply':
        return t.notifications.catReply;
      case 'message_request':
        return t.notifications.catRequest;
      case 'party_invitation':
      case 'party_change':
        return t.notifications.catParty;
      case 'birthday':
        return t.notifications.catBirthday;
      case 'announcement':
        return t.notifications.catAnnouncement;
      default:
        return '';
    }
  };

  const handleOpenNotification = async (n: NotificationRecord) => {
    if (!n.is_read) {
      await markRead(n.id);
    }
    if (n.link_path) {
      closeDrawer();
      navigate(n.link_path);
    }
  };

  return (
    <div
      onClick={closeDrawer}
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md glass-elevated h-full flex flex-col border-y-0 border-e-0"
      >
        <header className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Bell className="w-4 h-4" />
            </div>
            <h2 className="font-display text-base font-bold">{t.notifications.title}</h2>
          </div>
          <div className="flex items-center gap-2">
            {items.some((n) => !n.is_read) && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{t.notifications.markAllRead}</span>
              </button>
            )}
            <button
              type="button"
              onClick={closeDrawer}
              aria-label={t.common.close}
              className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
            </div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="w-11 h-11 mx-auto rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <p className="text-sm text-[var(--text-secondary)]">{t.notifications.empty}</p>
            </div>
          ) : (
            items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => void handleOpenNotification(n)}
                className={`w-full px-5 py-3.5 text-start space-y-1 transition-colors cursor-pointer ${
                  n.is_read ? 'hover:bg-[var(--bg-subtle)]' : 'bg-[var(--accent-soft)]/50 hover:bg-[var(--accent-soft)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {!n.is_read && <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />}
                    <span className="text-[11px] font-semibold text-[var(--accent)] shrink-0">
                      {categoryLabel(n.category)}
                    </span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">{n.title}</span>
                  </div>
                  <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                    {new Date(n.created_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                {n.body && <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">{n.body}</p>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
