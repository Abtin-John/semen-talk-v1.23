import React from 'react';
import { Globe, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import type { ThemeMode } from '../types/database';

export const ThemeLanguageControls: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { theme, setTheme } = useTheme();
  const { lang, t, toggleLang } = useLanguage();
  const { session, updateSettings } = useAuth();

  const modes: { id: ThemeMode; label: string; icon: React.ReactNode }[] = [
    { id: 'light', label: t.controls.themeLight, icon: <Sun className="w-3.5 h-3.5" /> },
    { id: 'dark', label: t.controls.themeDark, icon: <Moon className="w-3.5 h-3.5" /> },
    { id: 'system', label: t.controls.themeSystem, icon: <Monitor className="w-3.5 h-3.5" /> },
  ];

  const handleThemeSelect = (mode: ThemeMode) => {
    setTheme(mode);
    if (session) {
      void updateSettings({ theme_mode: mode }).catch(() => {});
    }
  };

  const handleLanguageToggle = () => {
    const nextLang = lang === 'en' ? 'fa' : 'en';
    toggleLang();
    if (session) {
      void updateSettings({ language: nextLang }).catch(() => {});
    }
  };

  return (
    <div className={`flex items-center gap-1.5 ${compact ? 'justify-between w-full' : 'flex-wrap'}`}>
      <div
        role="group"
        aria-label={t.settings.themeLabel}
        className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
      >
        {modes.map((m) => {
          const active = theme === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleThemeSelect(m.id)}
              aria-pressed={active}
              title={m.label}
              className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                compact ? 'h-8 w-8' : 'px-2.5 h-8'
              } ${
                active
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {m.icon}
              {!compact && <span>{m.label}</span>}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={handleLanguageToggle}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'h-9 px-2.5' : 'h-9 px-3'
        }`}
      >
        <Globe className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
        <span>{t.controls.langToggle}</span>
      </button>
    </div>
  );
};
