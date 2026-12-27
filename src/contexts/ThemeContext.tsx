import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import type { ThemeMode } from '../types/database';

export const DEFAULT_ACCENT_COLOR = '#7B4DFF';

export const APP_ACCENT_PRESETS = [
  { name: 'Violet', color: '#7B4DFF' },
  { name: 'Telegram Sky', color: '#2AABEE' },
  { name: 'Ocean Blue', color: '#2563EB' },
  { name: 'Emerald', color: '#10B981' },
  { name: 'Rose', color: '#F43F5E' },
  { name: 'Amber', color: '#F59E0B' },
  { name: 'Crimson', color: '#EF4444' },
  { name: 'Slate', color: '#64748B' },
] as const;

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  accentColor: string;
  setTheme: (mode: ThemeMode, skipPersist?: boolean) => void;
  setAccentColor: (hex: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);
const STORAGE_KEY = 'semen.theme';
const ACCENT_STORAGE_KEY = 'semen.accent_color';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function readStorageItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorageItem(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage write errors in restricted browsing modes
  }
}

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function upsertMetaTag(name: string, content: string) {
  let meta = document.querySelector(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', name);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', content);
}

function isValidHexColor(val: string | null): val is string {
  return Boolean(val && /^#[0-9a-fA-F]{6}$/.test(val));
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = readStorageItem(STORAGE_KEY)?.trim();
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    return 'system';
  });

  const [accentColor, setAccentColorState] = useState<string>(() => {
    const saved = readStorageItem(ACCENT_STORAGE_KEY)?.trim() ?? null;
    return isValidHexColor(saved) ? saved : DEFAULT_ACCENT_COLOR;
  });

  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    let resumeTimer: number | null = null;

    // Always re-query matchMedia freshly; iOS WebKit and Android WebView can cache
    // stale matches on an old MediaQueryList instance across background/resume cycles.
    const syncSystem = () => {
      setSystemTheme(getSystemTheme());
    };

    const scheduleResumeSync = () => {
      syncSystem();
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
      }
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        syncSystem();
      }, 120);
    };

    const onChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? 'dark' : 'light');
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleResumeSync();
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const next = e.newValue?.trim();
        if (next === 'light' || next === 'dark' || next === 'system') {
          setThemeState(next);
          if (next === 'system') syncSystem();
        } else if (e.newValue === null) {
          setThemeState('system');
          syncSystem();
        }
      } else if (e.key === ACCENT_STORAGE_KEY && isValidHexColor(e.newValue)) {
        setAccentColorState(e.newValue);
      }
    };

    syncSystem();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(onChange);
    }

    window.addEventListener('focus', scheduleResumeSync);
    window.addEventListener('pageshow', scheduleResumeSync);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
      }
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', onChange);
      } else if (typeof mq.removeListener === 'function') {
        mq.removeListener(onChange);
      }
      window.removeEventListener('focus', scheduleResumeSync);
      window.removeEventListener('pageshow', scheduleResumeSync);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? systemTheme : theme;

  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    const isDark = resolvedTheme === 'dark';
    root.dataset.theme = resolvedTheme;
    root.classList.toggle('dark', isDark);
    root.style.colorScheme = isDark ? 'dark' : 'only light';
    root.style.backgroundColor = isDark ? '#0C0E12' : '#F8F9FC';
    upsertMetaTag('theme-color', isDark ? '#0C0E12' : '#FFFFFF');
    upsertMetaTag('color-scheme', isDark ? 'dark' : 'only light');
    upsertMetaTag('apple-mobile-web-app-status-bar-style', isDark ? 'black-translucent' : 'default');
  }, [resolvedTheme]);

  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accentColor);
    root.style.setProperty(
      '--accent-hover',
      resolvedTheme === 'dark'
        ? `color-mix(in srgb, ${accentColor} 88%, #ffffff)`
        : `color-mix(in srgb, ${accentColor} 86%, #000000)`,
    );
    root.style.setProperty(
      '--accent-soft',
      `color-mix(in srgb, ${accentColor} ${resolvedTheme === 'dark' ? '18%' : '12%'}, transparent)`,
    );
  }, [accentColor, resolvedTheme]);

  const setTheme = useCallback((mode: ThemeMode, skipPersist = false) => {
    if (mode === 'system') {
      setSystemTheme(getSystemTheme());
    }
    setThemeState(mode);
    if (!skipPersist) {
      writeStorageItem(STORAGE_KEY, mode);
    }
  }, []);

  const setAccentColor = useCallback((hex: string) => {
    const normalized = hex.trim().startsWith('#') ? hex.trim() : `#${hex.trim()}`;
    if (!isValidHexColor(normalized)) return;
    setAccentColorState(normalized);
    writeStorageItem(ACCENT_STORAGE_KEY, normalized);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, accentColor, setTheme, setAccentColor }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
