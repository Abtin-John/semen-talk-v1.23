import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarDays,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Lock,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { supabaseConfigError } from '../lib/supabase';
import { validateMediaFile } from '../lib/storage';
import { BrandIcon } from '../components/BrandIcon';
import { ThemeLanguageControls } from '../components/ThemeLanguageControls';
import { SEOHead } from '../components/SEOHead';

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

export const AuthPage: React.FC<{ mode: 'login' | 'register' }> = ({ mode }) => {
  const { session, loading, isConfigured, loginWithUsername, registerWithUsername } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [bio, setBio] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (avatarPreview) {
        URL.revokeObjectURL(avatarPreview);
      }
    };
  }, [avatarPreview]);

  if (loading) {
    return <div className="min-h-screen bg-[var(--bg-canvas)]" aria-hidden="true" />;
  }

  if (session) {
    return <Navigate to="/app/chats" replace />;
  }

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setAvatarFile(null);
      setAvatarPreview(null);
      return;
    }

    const validation = validateMediaFile(file, 'image');
    if (!validation.valid) {
      showToast(validation.error ?? t.common.errorGeneric, 'error');
      return;
    }

    setAvatarFile(file);
    const url = URL.createObjectURL(file);
    setAvatarPreview(url);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isConfigured) {
      setErrorMsg(supabaseConfigError ?? t.auth.envWarningBody);
      return;
    }

    const cleanUsername = username.trim();
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setErrorMsg(t.auth.usernameInvalid);
      return;
    }

    if (password.length < 8) {
      setErrorMsg(t.auth.passwordTooShort);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await loginWithUsername(cleanUsername, password);
        showToast(t.common.savedSuccess, 'success');
      } else {
        const res = await registerWithUsername({
          username: cleanUsername,
          password,
          displayName: displayName.trim(),
          birthday,
          bio: bio.trim(),
          avatarFile,
        });
        if (res.avatarUploadWarning) {
          showToast(t.auth.avatarUploadWarning, 'error');
        } else {
          showToast(t.common.savedSuccess, 'success');
        }
      }
      navigate('/app/chats', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : t.common.errorGeneric;
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] canvas-ambient text-[var(--text-primary)] flex flex-col">
      <SEOHead
        title={mode === 'login' ? `${t.auth.signInBtn} — SEMEN` : `${t.auth.registerBtn} — SEMEN`}
        noindex
      />

      <header className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2.5 text-lg font-display font-bold tracking-tight text-[var(--text-primary)]">
          <BrandIcon size={30} className="rounded-lg shadow-sm" />
          <span>{t.brand}</span>
        </div>
        <ThemeLanguageControls compact />
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Desktop Atmospheric Brand Column */}
          <aside className="hidden lg:flex lg:col-span-5 flex-col space-y-6 pe-2">
            <div className="flex items-center gap-3.5">
              <BrandIcon size={52} className="shadow-lg" />
              <div>
                <div className="font-display text-2xl font-bold tracking-tight">{t.brand}</div>
                <div className="text-xs text-[var(--text-muted)]">{t.landing.communityLabel}</div>
              </div>
            </div>

            <div className="space-y-2.5">
              <h2 className="font-display text-2xl font-bold leading-snug tracking-tight">
                {t.landing.heroTitle}
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {t.landing.trustLine}
              </p>
            </div>

            <div className="space-y-3 pt-2">
              {[
                { icon: <Lock className="w-4 h-4" />, label: t.landing.cap1Title },
                { icon: <MessageSquare className="w-4 h-4" />, label: t.landing.cap2Title },
                { icon: <CalendarDays className="w-4 h-4" />, label: t.landing.cap3Title },
              ].map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-3 p-3.5 rounded-2xl glass-panel"
                >
                  <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                    {item.icon}
                  </div>
                  <span className="text-sm font-medium">{item.label}</span>
                </div>
              ))}
            </div>
          </aside>

          {/* Auth Card */}
          <div className="lg:col-span-7 w-full max-w-md mx-auto lg:max-w-none space-y-4">
            {!isConfigured && (
              <div className="glass-panel rounded-2xl p-4 border-amber-500/40 flex items-start gap-3 text-xs sm:text-sm">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">{t.auth.envWarningTitle}</p>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    {supabaseConfigError ?? t.auth.envWarningBody}
                  </p>
                </div>
              </div>
            )}

            <div className="glass-elevated rounded-3xl p-6 sm:p-8 space-y-6">
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <Link
                  to="/login"
                  className={`py-2 rounded-lg text-center text-xs sm:text-sm font-semibold transition-colors ${
                    mode === 'login'
                      ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.auth.signInBtn}
                </Link>
                <Link
                  to="/register"
                  className={`py-2 rounded-lg text-center text-xs sm:text-sm font-semibold transition-colors ${
                    mode === 'register'
                      ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.auth.registerBtn}
                </Link>
              </div>

              <div className="flex items-center gap-4">
                <div className="lg:hidden">
                  <BrandIcon size={46} />
                </div>
                <div>
                  <h1 className="font-display text-xl font-bold">
                    {mode === 'login' ? t.auth.signInTitle : t.auth.registerTitle}
                  </h1>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                    {mode === 'login' ? t.auth.signInSubtitle : t.auth.registerSubtitle}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <div className="flex items-center gap-4">
                    <label className="relative cursor-pointer group">
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={handleAvatarChange}
                        className="sr-only"
                      />
                      <div className="w-16 h-16 rounded-full app-input flex items-center justify-center overflow-hidden">
                        {avatarPreview ? (
                          <img src={avatarPreview} alt={t.auth.avatarLabel} className="w-full h-full object-cover" />
                        ) : (
                          <ImagePlus className="w-5 h-5 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors" />
                        )}
                      </div>
                    </label>
                    <div className="text-xs text-[var(--text-secondary)]">
                      <div className="font-medium text-[var(--text-primary)]">{t.auth.avatarLabel}</div>
                      <div>PNG, JPG, WebP</div>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="semen-username" className="block text-sm font-medium">
                    {t.auth.usernameLabel}
                  </label>
                  <input
                    id="semen-username"
                    type="text"
                    autoComplete="username"
                    dir="ltr"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="username_01"
                    className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm font-mono-num"
                  />
                  {mode === 'register' && (
                    <p className="text-xs text-[var(--text-muted)]">{t.auth.usernameHint}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="semen-password" className="block text-sm font-medium">
                    {t.auth.passwordLabel}
                  </label>
                  <div className="relative">
                    <input
                      id="semen-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      dir="ltr"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[44px] px-3.5 pe-11 rounded-xl app-input text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                      className="absolute inset-y-0 end-0 px-3 flex items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {mode === 'register' && (
                    <p className="text-xs text-[var(--text-muted)]">{t.auth.passwordHint}</p>
                  )}
                </div>

                {mode === 'register' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label htmlFor="semen-display-name" className="block text-xs font-medium">
                          {t.auth.displayNameLabel}
                        </label>
                        <input
                          id="semen-display-name"
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label htmlFor="semen-birthday" className="block text-xs font-medium">
                          {t.auth.birthdayLabel}
                        </label>
                        <input
                          id="semen-birthday"
                          type="date"
                          dir="ltr"
                          value={birthday}
                          onChange={(e) => setBirthday(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm font-mono-num"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="semen-bio" className="block text-xs font-medium">
                        {t.auth.bioLabel}
                      </label>
                      <textarea
                        id="semen-bio"
                        rows={2}
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl app-input text-sm resize-none"
                      />
                    </div>
                  </>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-400"
                  >
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !isConfigured}
                  className="w-full min-h-[46px] rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{mode === 'login' ? t.auth.signInBtn : t.auth.registerBtn}</span>
                </button>
              </form>

              <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col gap-3 text-center">
                <Link
                  to={mode === 'login' ? '/register' : '/login'}
                  className="text-xs sm:text-sm font-medium text-[var(--accent)] hover:underline"
                >
                  {mode === 'login' ? t.auth.switchToRegister : t.auth.switchToSignIn}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
