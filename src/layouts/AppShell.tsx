import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { CalendarHeart, Loader2, Lock, MessageCircle, Settings, Shield, User, Users } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useSwipeBack } from '../contexts/SwipeBackContext';
import { useWebPush } from '../hooks/useWebPush';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { SEOHead } from '../components/SEOHead';
import { CallOverlay } from '../components/chat/CallOverlay';
import { NotificationsDrawer } from '../components/NotificationsDrawer';
import {
  isSessionLocked,
  loadPrivacyPrefs,
  normalizePinDigits,
  setSessionLocked,
  shouldAutoLockOnElapsed,
  updateLastActiveTimestamp,
  verifyPasscode,
} from '../lib/privacy';

const ROUTE_ORDER: Record<string, number> = {
  '/app/chats': 0,
  '/app/party': 1,
  '/app/contacts': 2,
  '/app/settings': 3,
  '/app/profile': 4,
  '/app/admin': 5,
};

const pageTransitionVariants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction * 18,
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: {
      duration: 0.2,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction * -14,
    transition: {
      duration: 0.14,
      ease: [0.4, 0, 1, 1] as const,
    },
  }),
};

const FrozenOutlet: React.FC = () => {
  const outlet = useOutlet();
  const [frozenOutlet] = useState(outlet);
  return <>{frozenOutlet}</>;
};

export const AppShell: React.FC = () => {
  const { session, profile, settings, role, loading, logout } = useAuth();
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const { canSwipeBack, triggerSwipeBack } = useSwipeBack();
  useWebPush();

  const routeNavRef = useRef<{ path: string; dir: number }>({
    path: location.pathname,
    dir: 1,
  });
  if (routeNavRef.current.path !== location.pathname) {
    const prevIdx = ROUTE_ORDER[routeNavRef.current.path] ?? 0;
    const nextIdx = ROUTE_ORDER[location.pathname] ?? 0;
    routeNavRef.current = {
      path: location.pathname,
      dir: nextIdx >= prevIdx ? 1 : -1,
    };
  }
  const transitionDirection = lang === 'fa' ? -routeNavRef.current.dir : routeNavRef.current.dir;

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isUpdating, setIsUpdating] = useState<boolean>(true);
  const [isComposeOpen, setIsComposeOpen] = useState<boolean>(false);
  const [appLocked, setAppLocked] = useState<boolean>(false);
  const [unlockPin, setUnlockPin] = useState<string>('');
  const [unlockError, setUnlockError] = useState<boolean>(false);

  // Sync Passcode Lock state & auto-lock inactivity checks
  useEffect(() => {
    const uid = profile?.id ?? null;
    if (!uid || !settings?.app_lock_enabled) {
      setAppLocked(false);
      return;
    }
    const prefs = loadPrivacyPrefs(uid);
    if (!prefs.passcode_hash) {
      setAppLocked(false);
      return;
    }
    if (isSessionLocked(uid) || shouldAutoLockOnElapsed(uid, prefs.passcode_timeout_minutes)) {
      setSessionLocked(uid, true);
      setAppLocked(true);
    } else {
      updateLastActiveTimestamp(uid);
      setAppLocked(false);
    }
  }, [profile?.id, settings?.app_lock_enabled]);

  useEffect(() => {
    const uid = profile?.id ?? null;
    const onLockEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string; locked?: boolean }>).detail;
      if (!uid || (detail?.userId && detail.userId !== uid)) return;
      if (typeof detail?.locked === 'boolean') {
        setAppLocked(detail.locked);
        setUnlockPin('');
        setUnlockError(false);
      }
    };
    let lastPing = 0;
    const onActivity = () => {
      if (!uid || !settings?.app_lock_enabled || appLocked) return;
      const now = Date.now();
      if (now - lastPing > 10000) {
        lastPing = now;
        updateLastActiveTimestamp(uid);
      }
    };
    window.addEventListener('semen:app-lock', onLockEvent);
    window.addEventListener('pointerdown', onActivity);
    window.addEventListener('keydown', onActivity);
    return () => {
      window.removeEventListener('semen:app-lock', onLockEvent);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, [appLocked, profile?.id, settings?.app_lock_enabled]);

  const handleUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const uid = profile?.id ?? null;
    const prefs = loadPrivacyPrefs(uid);
    if (verifyPasscode(unlockPin, prefs.passcode_hash)) {
      setSessionLocked(uid, false);
      setAppLocked(false);
      setUnlockPin('');
      setUnlockError(false);
    } else {
      setUnlockError(true);
    }
  };

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setIsUpdating(true);
    };
    const onOffline = () => setIsOnline(false);
    const onSyncEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ syncing?: boolean }>).detail;
      if (typeof detail?.syncing === 'boolean') {
        setIsUpdating(detail.syncing);
      }
    };
    const onComposeEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === 'boolean') {
        setIsComposeOpen(detail.open);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('semen:sync-status', onSyncEvent);
    window.addEventListener('semen:compose-state', onComposeEvent);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('semen:sync-status', onSyncEvent);
      window.removeEventListener('semen:compose-state', onComposeEvent);
    };
  }, []);

  useEffect(() => {
    if (!isUpdating) return;
    const timer = window.setTimeout(() => setIsUpdating(false), 1100);
    return () => window.clearTimeout(timer);
  }, [isUpdating]);

  useEffect(() => {
    if (!location.pathname.startsWith('/app/chats')) {
      setIsComposeOpen(false);
    }
  }, [location.pathname]);

  // Navigate directly to the target route when a user taps a native OS/device notification
  useEffect(() => {
    const onWindowNav = (ev: Event) => {
      const detail = (ev as CustomEvent<{ path?: string }>).detail;
      if (detail?.path && detail.path.startsWith('/')) {
        navigate(detail.path);
      }
    };
    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; path?: string } | null;
      if (data?.type === 'semen:navigate-notification' && typeof data.path === 'string' && data.path.startsWith('/')) {
        navigate(data.path);
      }
    };
    window.addEventListener('semen:navigate-notification', onWindowNav);
    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    return () => {
      window.removeEventListener('semen:navigate-notification', onWindowNav);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [navigate]);

  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!canSwipeBack || e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      target?.closest('.leaflet-container, input, textarea, select, [data-no-swipe-back]')
    ) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!canSwipeBack || !touchStartRef.current) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStartRef.current.x;
    const deltaY = touch.clientY - touchStartRef.current.y;
    const duration = Date.now() - touchStartRef.current.time;
    const isRtl = lang === 'fa';

    // Horizontal swipe threshold: |deltaX| > 72px, clearly horizontal, fast gesture (< 480ms)
    const isHorizontalSwipe = Math.abs(deltaX) > 72 && Math.abs(deltaX) > Math.abs(deltaY) * 1.65;
    const isCorrectDirection = !isRtl ? deltaX > 0 : deltaX < 0;

    if (isHorizontalSwipe && isCorrectDirection && duration < 480) {
      if (triggerSwipeBack()) {
        touchStartRef.current = null;
        return;
      }
      const isChats = location.pathname.startsWith('/app/chats');
      const searchParams = new URLSearchParams(location.search);
      const hasThread = Boolean(searchParams.get('c') || searchParams.get('g') || searchParams.get('ch'));
      if (isChats && hasThread) {
        navigate('/app/chats', { replace: true });
      } else {
        navigate(-1);
      }
    }
    touchStartRef.current = null;
  };



  if (loading) {
    return <div className="min-h-screen bg-[var(--bg-canvas)]" aria-hidden="true" />;
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  // Exact required navigation order: 1. Chats, 2. Semen Party, 3. Contact, 4. Setting, 5. Profile
  const navItems = [
    { to: '/app/chats', label: t.nav.chats, icon: MessageCircle },
    { to: '/app/party', label: t.nav.semenParty, icon: CalendarHeart },
    { to: '/app/contacts', label: t.nav.contact, icon: Users },
    { to: '/app/settings', label: t.nav.setting, icon: Settings },
    { to: '/app/profile', label: t.nav.profile, icon: User },
  ];

  const isStaff = role === 'owner' || role === 'admin';
  const searchParams = new URLSearchParams(location.search);
  const isChatsWorkspace = location.pathname.startsWith('/app/chats');
  const hasActiveThread =
    isChatsWorkspace &&
    Boolean(searchParams.get('c') || searchParams.get('g') || searchParams.get('ch'));

  const headerStatusLabel = !isOnline
    ? t.controls.appStatusConnecting
    : isUpdating
    ? t.controls.appStatusUpdating
    : t.brand;
  const showHeaderSpinner = !isOnline || isUpdating;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={`${
        isChatsWorkspace ? 'h-dvh overflow-hidden' : 'min-h-screen'
      } bg-[var(--bg-canvas)] canvas-ambient text-[var(--text-primary)] flex flex-col lg:flex-row`}
    >
      <SEOHead title="SEMEN App" noindex />

      {/* Desktop Leading Navigation Rail (hidden inside an active chat/group/channel thread) */}
      {!hasActiveThread && (
        <aside className="hidden lg:flex lg:w-[248px] lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/85 border-e border-[var(--border-hairline)] z-30 p-3.5 justify-between">
          <div className="space-y-5">
            {isChatsWorkspace && !isComposeOpen && (
              <div dir="ltr" className="flex items-center justify-start px-2 pt-1.5">
                <Link to="/app/chats" className="inline-flex items-center gap-2 min-w-0">
                  {showHeaderSpinner && (
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
                  )}
                  <span className="font-display text-base font-bold tracking-tight whitespace-nowrap truncate">
                    {headerStatusLabel}
                  </span>
                </Link>
              </div>
            )}

            <nav aria-label="Primary navigation" className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-[13.5px] font-medium transition-all duration-150 min-h-[42px] ${
                        isActive
                          ? 'bg-[var(--accent)] text-white shadow-sm shadow-[var(--accent)]/25'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`
                    }
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}

              {isStaff && (
                <div className="pt-2 mt-2 border-t border-[var(--border-hairline)]">
                  <NavLink
                    to="/app/admin"
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-[13.5px] font-medium transition-all duration-150 min-h-[42px] ${
                        isActive
                          ? 'bg-[var(--accent)] text-white shadow-sm shadow-[var(--accent)]/25'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`
                    }
                  >
                    <Shield className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">{t.nav.admin}</span>
                  </NavLink>
                </div>
              )}
            </nav>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
            <PWAInstallButton compact className="w-full" />
            {profile && (
              <Link
                to="/app/profile"
                className="flex items-center gap-2.5 p-2 rounded-2xl hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <div className="relative w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center font-semibold text-sm overflow-hidden shrink-0">
                  {profile.avatar_url ? (
                    <img src={profile.avatar_url} alt={profile.username} className="w-full h-full object-cover" />
                  ) : (
                    (profile.display_name || profile.username).slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold truncate text-[var(--text-primary)]">
                    {profile.display_name || profile.username}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-mono-num truncate" dir="ltr">
                    @{profile.username}
                  </div>
                </div>
              </Link>
            )}
          </div>
        </aside>
      )}

      {/* Mobile Telegram Minimal Top Status Bar (only in Chats when no thread or compose panel is open) */}
      {isChatsWorkspace && !hasActiveThread && !isComposeOpen && (
        <header
          dir="ltr"
          className="lg:hidden sticky top-0 z-30 backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/80 border-b border-[var(--border-hairline)] h-12 px-4 flex items-center justify-start shrink-0"
        >
          <div className="inline-flex items-center gap-2 min-w-0">
            {showHeaderSpinner && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
            )}
            <span className="font-display font-bold text-[15px] tracking-tight truncate">
              {headerStatusLabel}
            </span>
          </div>
        </header>
      )}

      {/* Main Workspace */}
      <main
        className={`flex-1 min-h-0 flex flex-col overflow-x-hidden ${
          hasActiveThread ? '' : 'lg:ps-[248px]'
        } ${
          isChatsWorkspace
            ? `h-full overflow-hidden ${hasActiveThread ? '' : 'pb-20 lg:pb-0'}`
            : 'pb-24 lg:pb-10'
        }`}
      >
        <AnimatePresence mode="wait" initial={false} custom={transitionDirection}>
          <motion.div
            key={location.pathname}
            custom={transitionDirection}
            variants={pageTransitionVariants}
            initial="enter"
            animate="center"
            exit="exit"
            className={
              isChatsWorkspace
                ? `flex-1 h-full min-h-0 flex flex-col overflow-hidden ${hasActiveThread ? 'lg:p-2' : 'lg:p-3'}`
                : 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 w-full flex-1 flex flex-col'
            }
          >
            <FrozenOutlet />
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Mobile Latest Telegram Liquid Glass Floating Dock (hidden inside active threads) */}
      {!hasActiveThread && (
        <nav
          aria-label="Mobile bottom navigation"
          className="lg:hidden fixed bottom-3 inset-x-3 z-40 rounded-[28px] backdrop-blur-2xl bg-[var(--bg-surface-elevated)]/82 border border-[var(--border-hairline)] shadow-[0_8px_32px_rgba(0,0,0,0.14)] px-1.5 py-1.5 grid grid-cols-5 items-center"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center min-h-[46px] rounded-[22px] px-1 py-1 transition-all duration-150 ${
                    isActive
                      ? 'text-[var(--accent)] bg-[var(--accent-soft)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                <Icon className="w-[19px] h-[19px] shrink-0" />
                <span className="text-[10px] font-semibold mt-0.5 truncate max-w-full leading-tight">
                  {item.label}
                </span>
              </NavLink>
            );
          })}
        </nav>
      )}

      {/* Telegram Passcode Lock Overlay */}
      {appLocked && (
        <div className="fixed inset-0 z-[100] backdrop-blur-2xl bg-[var(--bg-canvas)]/96 flex items-center justify-center p-4">
          <form
            onSubmit={handleUnlockSubmit}
            className="w-full max-w-sm rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl p-6 space-y-5 text-center"
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                {t.settings.passcodeScreenTitle}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">{t.settings.passcodeScreenHint}</p>
            </div>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={6}
              value={unlockPin}
              onChange={(e) => {
                setUnlockPin(normalizePinDigits(e.target.value));
                setUnlockError(false);
              }}
              placeholder="••••"
              dir="ltr"
              className="w-full min-h-[48px] px-4 rounded-2xl app-input text-center text-lg font-mono-num tracking-[0.4em]"
            />
            {unlockError && (
              <p className="text-xs text-rose-500 font-medium">{t.settings.passcodeWrongError}</p>
            )}
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold cursor-pointer transition-colors"
            >
              {t.settings.passcodeUnlockBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionLocked(profile?.id ?? null, false);
                setAppLocked(false);
                void logout();
              }}
              className="text-xs text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer"
            >
              {t.settings.passcodeForgotLogout}
            </button>
          </form>
        </div>
      )}
      {/* Global Notifications Inbox Drawer */}
      <NotificationsDrawer />

      {/* Global 1-to-1 WebRTC Voice & Video Call Overlay */}
      <CallOverlay />
    </div>
  );
};
