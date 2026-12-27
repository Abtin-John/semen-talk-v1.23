import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ExternalLink,
  FileText,
  Film,
  Link2,
  Mic,
  Music,
  Play,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import type { MessageAttachment } from '../../types/database';

export type SharedTabKey = 'media' | 'files' | 'voice' | 'links' | 'music' | 'poll' | 'groups';

export interface SharedTextSource {
  id: string;
  body: string;
  created_at: string;
  type?: string;
  poll_data?: Record<string, unknown> | null;
}

export interface SharedGroupSummary {
  id: string;
  name: string;
  avatar_url: string | null;
}

interface SharedContentTabsProps {
  availableTabs: SharedTabKey[];
  attachments: MessageAttachment[];
  textSources?: SharedTextSource[];
  commonGroups?: SharedGroupSummary[];
  onOpenGroup?: (groupId: string) => void;
}

const URL_REGEX = /https?:\/\/[^\s<>"']+/gi;

export const SharedContentTabs: React.FC<SharedContentTabsProps> = ({
  availableTabs,
  attachments,
  textSources = [],
  commonGroups = [],
  onOpenGroup,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<SharedTabKey>(availableTabs[0] ?? 'media');
  const [previewMedia, setPreviewMedia] = useState<MessageAttachment | null>(null);

  const mediaItems = useMemo(
    () =>
      attachments.filter(
        (a) =>
          a.media_category === 'photo' ||
          a.media_category === 'video' ||
          a.media_category === 'circular_video' ||
          a.mime_type.startsWith('image/') ||
          a.mime_type.startsWith('video/'),
      ),
    [attachments],
  );

  const musicItems = useMemo(
    () =>
      attachments.filter(
        (a) =>
          a.media_category !== 'voice' &&
          (a.mime_type.startsWith('audio/') ||
            /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(a.file_name || '')),
      ),
    [attachments],
  );

  const voiceItems = useMemo(
    () => attachments.filter((a) => a.media_category === 'voice'),
    [attachments],
  );

  const fileItems = useMemo(
    () =>
      attachments.filter((a) => {
        const isImgOrVid =
          a.media_category === 'photo' ||
          a.media_category === 'video' ||
          a.media_category === 'circular_video' ||
          a.mime_type.startsWith('image/') ||
          a.mime_type.startsWith('video/');
        const isVoice = a.media_category === 'voice';
        const isMusic =
          !isVoice &&
          (a.mime_type.startsWith('audio/') ||
            /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(a.file_name || ''));
        return !isImgOrVid && !isVoice && !isMusic;
      }),
    [attachments],
  );

  const linkItems = useMemo(() => {
    const found: Array<{ id: string; url: string; snippet: string; date: string }> = [];
    for (const src of textSources) {
      const matches = src.body.match(URL_REGEX);
      if (matches) {
        for (const url of matches) {
          found.push({
            id: `${src.id}-${url}`,
            url,
            snippet: src.body.slice(0, 90),
            date: src.created_at,
          });
        }
      }
    }
    return found;
  }, [textSources]);

  const pollItems = useMemo(
    () =>
      textSources.filter(
        (src) =>
          src.type === 'poll' ||
          (src.poll_data && (src.poll_data as { kind?: string }).kind === 'poll'),
      ),
    [textSources],
  );

  const tabLabel = (key: SharedTabKey) => {
    switch (key) {
      case 'media':
        return t.chats.tabMedia;
      case 'files':
        return t.chats.tabFiles;
      case 'voice':
        return t.chats.tabVoice;
      case 'links':
        return t.chats.tabLinks;
      case 'music':
        return t.chats.tabMusic;
      case 'poll':
        return t.chats.tabPoll;
      case 'groups':
        return t.chats.tabGroups;
    }
  };

  const tabCount = (key: SharedTabKey) => {
    switch (key) {
      case 'media':
        return mediaItems.length;
      case 'files':
        return fileItems.length;
      case 'voice':
        return voiceItems.length;
      case 'links':
        return linkItems.length;
      case 'music':
        return musicItems.length;
      case 'poll':
        return pollItems.length;
      case 'groups':
        return commonGroups.length;
    }
  };

  return (
    <div className="space-y-3">
      {/* Latest Telegram Underline Tab Strip */}
      <div className="sticky top-0 z-10 bg-[var(--bg-surface)] flex items-center overflow-x-auto border-b border-[var(--border-hairline)]">
        {availableTabs.map((tab) => {
          const selected = activeTab === tab;
          const count = tabCount(tab);
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`relative flex-1 min-w-fit px-3.5 py-3 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                selected
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{tabLabel(tab)}</span>
              {count > 0 && (
                <span className="text-[10.5px] font-mono-num opacity-70">{count}</span>
              )}
              {selected && (
                <span className="absolute bottom-0 inset-x-3 h-[3px] rounded-t-full bg-[var(--accent)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="min-h-[120px]">
        {activeTab === 'media' && (
          mediaItems.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">{t.chats.sharedEmpty}</p>
          ) : (
            <div className="grid grid-cols-3 gap-1">
              {mediaItems.map((att) => {
                const isVideo =
                  att.media_category === 'video' ||
                  att.media_category === 'circular_video' ||
                  att.mime_type.startsWith('video/');
                return (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => att.signed_url && setPreviewMedia(att)}
                    className="relative aspect-square rounded-lg overflow-hidden bg-[var(--bg-subtle)] group block cursor-pointer"
                  >
                    {att.signed_url ? (
                      isVideo ? (
                        <video src={att.signed_url} muted playsInline className="w-full h-full object-cover" />
                      ) : (
                        <img
                          src={att.signed_url}
                          alt={att.file_name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      )
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
                        <Film className="w-5 h-5" />
                      </div>
                    )}
                    {isVideo && (
                      <span className="absolute bottom-1.5 end-1.5 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[9px] font-mono-num inline-flex items-center gap-1">
                        <Play className="w-2.5 h-2.5 fill-current" />
                        <span>VIDEO</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )
        )}

        {activeTab === 'files' && (
          fileItems.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">{t.chats.sharedEmpty}</p>
          ) : (
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {fileItems.map((att) => (
                <a
                  key={att.id}
                  href={att.signed_url ?? '#'}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-3 hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 text-xs transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold truncate text-[var(--text-primary)]">{att.file_name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono-num mt-0.5">
                        {Math.max(1, Math.round(att.file_size_bytes / 1024))} KB · {new Date(att.created_at).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </a>
              ))}
            </div>
          )
        )}

        {activeTab === 'voice' && (
          voiceItems.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">{t.chats.sharedEmpty}</p>
          ) : (
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {voiceItems.map((att) => (
                <div key={att.id} className="px-3.5 py-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-2 font-semibold truncate text-[var(--text-primary)]">
                      <span className="w-7 h-7 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                        <Mic className="w-3.5 h-3.5" />
                      </span>
                      <span className="truncate">{att.file_name}</span>
                    </span>
                    <span className="text-[10.5px] font-mono-num text-[var(--text-muted)] shrink-0">
                      {new Date(att.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  {att.signed_url && (
                    <audio controls src={att.signed_url} className="w-full h-8" />
                  )}
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'music' && (
          musicItems.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">{t.chats.sharedEmpty}</p>
          ) : (
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {musicItems.map((att) => (
                <div key={att.id} className="px-3.5 py-3 space-y-2 text-xs">
                  <div className="flex items-center gap-2.5 font-semibold truncate">
                    <span className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                      <Music className="w-4 h-4" />
                    </span>
                    <span className="truncate">{att.file_name}</span>
                  </div>
                  {att.signed_url && (
                    <audio controls src={att.signed_url} className="w-full h-8" />
                  )}
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'links' && (
          linkItems.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">{t.chats.sharedEmpty}</p>
          ) : (
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {linkItems.map((lnk) => (
                <a
                  key={lnk.id}
                  href={lnk.url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-3 hover:bg-[var(--bg-subtle)] flex items-start gap-3 text-xs transition-colors"
                >
                  <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[var(--accent)] truncate" dir="ltr">
                      {lnk.url}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">{lnk.snippet}</div>
                  </div>
                </a>
              ))}
            </div>
          )
        )}

        {activeTab === 'poll' && (
          pollItems.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">{t.chats.sharedEmpty}</p>
          ) : (
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {pollItems.map((p) => (
                <div key={p.id} className="px-3.5 py-3 flex items-start gap-3 text-xs">
                  <BarChart3 className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="font-medium">{p.body}</p>
                    <div className="text-[10.5px] text-[var(--text-muted)] font-mono-num mt-1">
                      {new Date(p.created_at).toLocaleDateString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'groups' && (
          commonGroups.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-8">{t.chats.sharedEmpty}</p>
          ) : (
            <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
              {commonGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onOpenGroup?.(g.id)}
                  className="w-full px-3.5 py-3 hover:bg-[var(--bg-subtle)] flex items-center gap-3 text-xs text-start cursor-pointer transition-colors"
                >
                  <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-bold overflow-hidden shrink-0">
                    {g.avatar_url ? (
                      <img src={g.avatar_url} alt={g.name} className="w-full h-full object-cover" />
                    ) : (
                      <Users className="w-4 h-4" />
                    )}
                  </div>
                  <span className="font-semibold text-[13px] truncate text-[var(--text-primary)]">{g.name}</span>
                </button>
              ))}
            </div>
          )
        )}
      </div>

      {/* Inline Media Preview Lightbox */}
      {previewMedia && previewMedia.signed_url && (
        <div
          onClick={() => setPreviewMedia(null)}
          className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewMedia(null)}
            aria-label={t.common.close}
            className="absolute top-4 end-4 w-11 h-11 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div onClick={(e) => e.stopPropagation()} className="max-w-full max-h-[86vh] flex items-center justify-center">
            {previewMedia.media_category === 'video' ||
            previewMedia.media_category === 'circular_video' ||
            previewMedia.mime_type.startsWith('video/') ? (
              <video
                src={previewMedia.signed_url}
                controls
                autoPlay
                playsInline
                className="max-w-full max-h-[84vh] rounded-2xl"
              />
            ) : (
              <img
                src={previewMedia.signed_url}
                alt={previewMedia.file_name}
                className="max-w-full max-h-[84vh] rounded-2xl object-contain"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
