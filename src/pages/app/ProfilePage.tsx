import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AtSign,
  Cake,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Info,
  Loader2,
  Maximize2,
  MoreVertical,
  Plus,
  Settings,
  Share2,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { APP_ACCENT_PRESETS } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';

export const ProfilePage: React.FC = () => {
  const {
    profile,
    profilePhotos,
    updateProfile,
    addProfilePhoto,
    setPrimaryProfilePhoto,
    deleteProfilePhoto,
  } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedUsername, setCopiedUsername] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [birthday, setBirthday] = useState('');
  const [personalStatus, setPersonalStatus] = useState('Available');
  const [themeColor, setThemeColor] = useState('#7B4DFF');

  const quickUploadRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.display_name || '');
    setBio(profile.bio || '');
    setBirthday(profile.birthday || '');
    setPersonalStatus(profile.personal_status || 'Available');
    setThemeColor(profile.profile_theme_color || '#7B4DFF');
  }, [profile]);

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

  const galleryItems = useMemo(() => {
    const items = [...profilePhotos];
    if (profile?.avatar_url && !items.some((i) => i.url === profile.avatar_url)) {
      items.unshift({
        path: profile.avatar_url,
        name: 'primary',
        url: profile.avatar_url,
      });
    }
    return items;
  }, [profilePhotos, profile?.avatar_url]);

  useEffect(() => {
    if (photoIdx >= galleryItems.length && galleryItems.length > 0) {
      setPhotoIdx(0);
    }
  }, [galleryItems.length, photoIdx]);

  if (!profile) return null;

  const displayTitle = profile.display_name || profile.username;
  const accentColor = profile.profile_theme_color || '#7B4DFF';
  const currentHeroItem = galleryItems[photoIdx] ?? galleryItems[0] ?? null;
  const currentHeroUrl = currentHeroItem?.url ?? profile.avatar_url ?? null;
  const isCurrentHeroPrimary = Boolean(
    currentHeroItem &&
      (profile.avatar_url === currentHeroItem.url || profile.avatar_url === currentHeroItem.path),
  );

  const handleAddPhoto = async (e: React.ChangeEvent<HTMLInputElement>, setAsPrimary: boolean) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      await addProfilePhoto(file, setAsPrimary);
      setPhotoIdx(0);
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSetPrimary = async (pathOrUrl: string) => {
    try {
      await setPrimaryProfilePhoto(pathOrUrl);
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleDeletePhoto = async (pathOrUrl: string) => {
    try {
      await deleteProfilePhoto(pathOrUrl);
      setLightboxIdx((prev) => {
        if (prev === null) return null;
        if (galleryItems.length <= 1) return null;
        return Math.max(0, prev - 1);
      });
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleCopyUsername = () => {
    void navigator.clipboard?.writeText(`@${profile.username}`);
    setCopiedUsername(true);
    showToast(t.profile.usernameCopied, 'success');
    window.setTimeout(() => setCopiedUsername(false), 1800);
  };

  const handleShareProfile = () => {
    const shareText = `@${profile.username} · ${window.location.origin}/app/chats`;
    void navigator.clipboard?.writeText(shareText);
    showToast(t.profile.usernameCopied, 'success');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({
        display_name: displayName.trim(),
        bio: bio.trim(),
        birthday: birthday || null,
        personal_status: personalStatus,
        profile_theme_color: themeColor,
      });
      setEditing(false);
      showToast(t.common.savedSuccess, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 lg:grid lg:grid-cols-[400px_1fr] lg:gap-6 lg:space-y-0 lg:items-start">
      <input
        ref={quickUploadRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleAddPhoto(e, true)}
        className="sr-only"
      />

      {/* LEFT COLUMN / MOBILE TOP: Latest Telegram Full-Bleed Story Photo Hero + Quick Action Bar */}
      <div className="rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden shadow-sm">
        {/* Full-Bleed Story Photo Hero */}
        <div
          className="relative w-full h-[320px] sm:h-[360px] overflow-hidden select-none"
          style={{
            backgroundImage: `linear-gradient(155deg, ${accentColor}, #1E1B4B)`,
          }}
        >
          {currentHeroUrl ? (
            <img
              src={currentHeroUrl}
              alt={displayTitle}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover transition-opacity duration-200"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-white/90">
              {displayTitle ? (
                <span className="font-display text-7xl font-bold tracking-tight">
                  {displayTitle.slice(0, 1).toUpperCase()}
                </span>
              ) : (
                <UserIcon className="w-20 h-20 opacity-85" />
              )}
            </div>
          )}

          {/* Left/Right Tap Zones for Multi-Photo Story Carousel */}
          {galleryItems.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous photo"
                onClick={() => setPhotoIdx((idx) => (idx - 1 + galleryItems.length) % galleryItems.length)}
                className="absolute inset-y-16 start-0 w-1/3 z-10 cursor-pointer group flex items-center justify-start ps-2"
              >
                <span className="w-9 h-9 rounded-full bg-black/35 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                </span>
              </button>
              <button
                type="button"
                aria-label="Next photo"
                onClick={() => setPhotoIdx((idx) => (idx + 1) % galleryItems.length)}
                className="absolute inset-y-16 end-0 w-1/3 z-10 cursor-pointer group flex items-center justify-end pe-2"
              >
                <span className="w-9 h-9 rounded-full bg-black/35 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <ChevronRight className="w-4 h-4 rtl:rotate-180" />
                </span>
              </button>
            </>
          )}

          {/* Center Tap to Open Fullscreen Viewer */}
          {currentHeroUrl && (
            <button
              type="button"
              aria-label={t.profile.fullSizeAvatar}
              onClick={() => setLightboxIdx(photoIdx)}
              className="absolute inset-y-16 inset-x-1/3 z-10 cursor-pointer"
            />
          )}

          {/* Top Gradient Scrim + Story Progress Bars + Floating Action Controls */}
          <div className="absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/65 via-black/25 to-transparent pt-3 pb-8 px-3.5">
            {galleryItems.length > 1 && (
              <div className="flex items-center gap-1 mb-3 px-0.5">
                {galleryItems.map((item, idx) => (
                  <button
                    key={item.path + idx}
                    type="button"
                    aria-label={`Photo ${idx + 1}`}
                    onClick={() => setPhotoIdx(idx)}
                    className={`h-[3px] flex-1 rounded-full transition-colors cursor-pointer ${
                      idx === photoIdx ? 'bg-white' : 'bg-white/35 hover:bg-white/60'
                    }`}
                  />
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => quickUploadRef.current?.click()}
                disabled={uploadingPhoto}
                aria-label={t.profile.uploadAvatar}
                title={t.profile.uploadAvatar}
                className="w-11 h-11 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                {uploadingPhoto ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  aria-label={t.profile.editProfile}
                  title={t.profile.editProfile}
                  className="w-11 h-11 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Edit3 className="w-4 h-4" />
                </button>

                <div ref={menuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuOpen((v) => !v)}
                    aria-label={t.profile.title}
                    className="w-11 h-11 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <MoreVertical className="w-5 h-5" />
                  </button>

                  {menuOpen && (
                    <div className="absolute end-0 mt-1.5 w-52 rounded-2xl bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] shadow-2xl py-1.5 z-30">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          quickUploadRef.current?.click();
                        }}
                        className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-[var(--accent)]" />
                        <span>{t.profile.addPhotoBtn}</span>
                      </button>

                      {currentHeroItem && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setLightboxIdx(photoIdx);
                          }}
                          className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Maximize2 className="w-4 h-4 text-[var(--text-secondary)]" />
                          <span>{t.profile.fullSizeAvatar}</span>
                        </button>
                      )}

                      {currentHeroItem && !isCurrentHeroPrimary && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            void handleSetPrimary(currentHeroItem.path);
                          }}
                          className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-[var(--bg-subtle)] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Check className="w-4 h-4 text-emerald-500" />
                          <span>{t.profile.setPrimaryPhoto}</span>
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

                      {currentHeroItem && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            void handleDeletePhoto(currentHeroItem.path);
                          }}
                          className="w-full px-3.5 py-2.5 text-start text-xs font-medium hover:bg-rose-500/10 text-rose-500 flex items-center gap-2.5 cursor-pointer border-t border-[var(--border-hairline)] mt-1 pt-2.5"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>{t.profile.deletePhoto}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Scrim + Name & Online/Status Subtitle */}
          <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-5 pb-4 pt-16 pointer-events-none">
            <h1 className="font-display text-2xl font-bold text-white leading-tight truncate">
              {displayTitle}
            </h1>
            <div className="flex items-center gap-2 text-[13px] font-medium mt-0.5 truncate">
              <span className={profile.is_online ? 'text-sky-300' : 'text-white/80'}>
                {profile.is_online
                  ? t.profile.onlineNow
                  : profile.last_seen_at
                  ? new Date(profile.last_seen_at).toLocaleString(locale)
                  : t.profile.onlineNow}
              </span>
              {profile.personal_status && (
                <>
                  <span aria-hidden="true" className="text-white/45">·</span>
                  <span className="text-white/85 truncate">{profile.personal_status}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Telegram 4-Tile Quick Action Bar */}
        <div className="grid grid-cols-4 gap-2 p-3 bg-[var(--bg-surface)]">
          <button
            type="button"
            disabled={uploadingPhoto}
            onClick={() => quickUploadRef.current?.click()}
            className="min-h-[60px] py-2 px-1.5 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-[var(--accent)] transition-colors cursor-pointer"
          >
            {uploadingPhoto ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
            <span className="truncate max-w-full whitespace-nowrap">{t.profile.addPhotoBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-[60px] py-2 px-1.5 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <Edit3 className="w-5 h-5" />
            <span className="truncate max-w-full whitespace-nowrap">{t.common.edit}</span>
          </button>

          <button
            type="button"
            onClick={handleShareProfile}
            className="min-h-[60px] py-2 px-1.5 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <Share2 className="w-5 h-5" />
            <span className="truncate max-w-full whitespace-nowrap">{t.profile.shareContactBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/app/settings')}
            className="min-h-[60px] py-2 px-1.5 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <Settings className="w-5 h-5" />
            <span className="truncate max-w-full whitespace-nowrap">{t.nav.setting}</span>
          </button>
        </div>
      </div>

      {/* RIGHT COLUMN / MOBILE BOTTOM: Telegram Grouped Info Rows + Profile Photos Gallery */}
      <div className="space-y-5">
        {/* Telegram Grouped Info Card */}
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          <button
            type="button"
            onClick={handleCopyUsername}
            className="w-full px-4 py-3.5 text-start hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 transition-colors cursor-pointer min-h-[58px]"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <AtSign className="w-[18px] h-[18px] text-[var(--accent)] mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium font-mono-num text-[var(--text-primary)] truncate" dir="ltr">
                  @{profile.username}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{t.profile.username}</div>
              </div>
            </div>
            <span className="text-[var(--text-muted)] shrink-0">
              {copiedUsername ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setEditing(true)}
            className="w-full px-4 py-3.5 text-start hover:bg-[var(--bg-subtle)] flex items-start gap-3.5 transition-colors cursor-pointer min-h-[58px]"
          >
            <Info className="w-[18px] h-[18px] text-[var(--text-muted)] mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              {profile.bio ? (
                <p dir="auto" className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                  {profile.bio}
                </p>
              ) : (
                <p className="text-sm text-[var(--text-muted)]">{t.profile.addBioHint}</p>
              )}
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{t.profile.bio}</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setEditing(true)}
            className="w-full px-4 py-3.5 text-start hover:bg-[var(--bg-subtle)] flex items-start gap-3.5 transition-colors cursor-pointer min-h-[58px]"
          >
            <Cake className="w-[18px] h-[18px] text-[var(--text-muted)] mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className={`text-sm font-medium font-mono-num ${profile.birthday ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>
                {profile.birthday ? profile.birthday : t.profile.setBirthdayHint}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{t.profile.birthday}</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setEditing(true)}
            className="w-full px-4 py-3.5 text-start hover:bg-[var(--bg-subtle)] flex items-start gap-3.5 transition-colors cursor-pointer min-h-[58px]"
          >
            <Activity className="w-[18px] h-[18px] text-[var(--text-muted)] mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-[var(--text-primary)]">{profile.personal_status}</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{t.profile.personalStatus}</div>
            </div>
          </button>

          <div className="px-4 py-3.5 flex items-start gap-3.5 min-h-[58px]">
            <Calendar className="w-[18px] h-[18px] text-[var(--text-muted)] mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium font-mono-num tabular-nums text-[var(--text-primary)]">
                {new Date(profile.created_at).toLocaleDateString(locale)}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{t.profile.joined}</div>
            </div>
          </div>
        </section>

        {/* Telegram Multi-Photo Profile Media Grid */}
        <section className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
              {t.profile.photosHeading}
            </h2>
            <label className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[var(--accent-soft)] hover:bg-[var(--accent)] text-[var(--accent)] hover:text-white text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0">
              <Plus className="w-3.5 h-3.5" />
              <span>{t.profile.addPhotoBtn}</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => void handleAddPhoto(e, galleryItems.length === 0)}
                className="sr-only"
              />
            </label>
          </div>

          {galleryItems.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-2">{t.profile.noAdditionalPhotos}</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {galleryItems.map((item, idx) => {
                const isPrimary = profile.avatar_url === item.url || profile.avatar_url === item.path;
                return (
                  <div
                    key={item.path + idx}
                    className="group relative aspect-square rounded-xl overflow-hidden bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIdx(idx)}
                      className="w-full h-full block cursor-pointer"
                    >
                      <img
                        src={item.url}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>

                    {isPrimary && (
                      <span className="absolute top-1.5 start-1.5 px-1.5 py-0.5 rounded-md bg-[var(--accent)] text-white text-[10px] font-semibold inline-flex items-center gap-1 shadow">
                        <Check className="w-2.5 h-2.5" />
                        <span>{t.profile.primaryBadge}</span>
                      </span>
                    )}

                    <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 via-black/35 to-transparent flex items-center justify-between gap-1">
                      {!isPrimary ? (
                        <button
                          type="button"
                          onClick={() => void handleSetPrimary(item.path)}
                          className="px-1.5 py-0.5 rounded-md bg-white/20 hover:bg-white/35 text-white text-[10px] font-medium cursor-pointer backdrop-blur-xs truncate"
                        >
                          {t.profile.setPrimaryPhoto}
                        </button>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeletePhoto(item.path)}
                        aria-label={t.profile.deletePhoto}
                        title={t.profile.deletePhoto}
                        className="p-1.5 rounded-md bg-rose-500/80 hover:bg-rose-600 text-white cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <label className="aspect-square rounded-xl border border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 text-[var(--text-muted)] hover:text-[var(--accent)] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors">
                <Plus className="w-5 h-5" />
                <span className="text-[10px] font-medium">{t.profile.addPhotoBtn}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleAddPhoto(e, false)}
                  className="sr-only"
                />
              </label>
            </div>
          )}
        </section>
      </div>

      {/* Telegram-Style Edit Profile Sheet / Modal */}
      {editing && (
        <div
          onClick={() => setEditing(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSave}
            className="glass-elevated w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto sm:hidden" />

            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold">{t.profile.editProfile}</h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label={t.common.close}
                className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Avatar Quick Change inside Edit Sheet */}
            <div className="flex flex-col items-center gap-2 py-1">
              <label className="relative cursor-pointer group">
                <div className="w-20 h-20 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center text-2xl font-bold overflow-hidden border-2 border-[var(--border-hairline)]">
                  {profile.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={displayTitle}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    displayTitle.slice(0, 1).toUpperCase()
                  )}
                </div>
                <span className="absolute inset-0 rounded-full bg-black/45 text-white flex items-center justify-center opacity-90 group-hover:opacity-100 transition-opacity">
                  {uploadingPhoto ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleAddPhoto(e, true)}
                  className="sr-only"
                />
              </label>
              <span className="text-xs font-medium text-[var(--accent)]">{t.profile.uploadAvatar}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {t.profile.displayName}
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl app-input text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {t.profile.personalStatus}
                </label>
                <select
                  value={personalStatus}
                  onChange={(e) => setPersonalStatus(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-2xl app-input text-sm"
                >
                  {t.profile.statuses.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {t.profile.birthday}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={birthday}
                  onChange={(e) => setBirthday(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl app-input text-sm font-mono-num"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">{t.profile.bio}</label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={t.profile.addBioHint}
                className="w-full px-3.5 py-2.5 rounded-2xl app-input text-sm resize-none"
              />
            </div>

            {/* Telegram Profile Accent Color Picker */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                {t.profile.profileColor}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {APP_ACCENT_PRESETS.map((preset) => {
                  const active = themeColor.toLowerCase() === preset.color.toLowerCase();
                  return (
                    <button
                      key={preset.color}
                      type="button"
                      aria-label={preset.name}
                      onClick={() => setThemeColor(preset.color)}
                      style={{ backgroundColor: preset.color }}
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-white cursor-pointer transition-transform ${
                        active
                          ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--accent)] scale-110'
                          : 'hover:scale-105'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                    </button>
                  );
                })}
                <label className="relative w-8 h-8 rounded-full border-2 border-dashed border-[var(--border-strong)] flex items-center justify-center cursor-pointer overflow-hidden">
                  <input
                    type="color"
                    value={themeColor}
                    onChange={(e) => setThemeColor(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                  <span className="w-4 h-4 rounded-full" style={{ backgroundColor: themeColor }} />
                </label>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[44px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors inline-flex items-center justify-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t.profile.saveProfile}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-[44px] px-5 rounded-full border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-sm font-medium cursor-pointer transition-colors"
              >
                {t.profile.cancel}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-size Profile Picture Gallery Lightbox */}
      {lightboxIdx !== null && galleryItems[lightboxIdx] && (
        <div
          onClick={() => setLightboxIdx(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
        >
          <div className="absolute top-4 inset-x-4 flex items-center justify-between">
            <span className="text-xs font-mono-num text-white/80">
              {lightboxIdx + 1} / {galleryItems.length}
            </span>
            <button
              type="button"
              onClick={() => setLightboxIdx(null)}
              aria-label={t.common.close}
              className="w-11 h-11 rounded-full bg-white/10 text-white hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {galleryItems.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx - 1 + galleryItems.length) % galleryItems.length);
                }}
                className="absolute start-4 p-3 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5 rtl:rotate-180" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx + 1) % galleryItems.length);
                }}
                className="absolute end-4 p-3 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5 rtl:rotate-180" />
              </button>
            </>
          )}

          <img
            src={galleryItems[lightboxIdx].url}
            alt={galleryItems[lightboxIdx].name}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[76vh] rounded-2xl object-contain"
          />

          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-4 flex items-center gap-2.5"
          >
            {profile.avatar_url !== galleryItems[lightboxIdx].url &&
              profile.avatar_url !== galleryItems[lightboxIdx].path && (
                <button
                  type="button"
                  onClick={() => void handleSetPrimary(galleryItems[lightboxIdx].path)}
                  className="min-h-[42px] px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{t.profile.setPrimaryPhoto}</span>
                </button>
              )}
            <button
              type="button"
              onClick={() => void handleDeletePhoto(galleryItems[lightboxIdx].path)}
              className="min-h-[42px] px-4 rounded-full bg-rose-500/80 hover:bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>{t.profile.deletePhoto}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
