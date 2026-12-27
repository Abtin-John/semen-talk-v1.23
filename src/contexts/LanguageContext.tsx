import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { translations, type TranslationBundle } from '../i18n/translations';
import type { LanguageCode } from '../types/database';

interface LanguageContextValue {
  lang: LanguageCode;
  dir: 'ltr' | 'rtl';
  t: TranslationBundle;
  setLang: (code: LanguageCode) => void;
  toggleLang: () => void;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);
const STORAGE_KEY = 'semen.lang';

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<LanguageCode>(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'fa') return saved;
    return 'en';
  });

  const dir: 'ltr' | 'rtl' = lang === 'fa' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((code: LanguageCode) => {
    setLangState(code);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, code);
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: LanguageCode = prev === 'en' ? 'fa' : 'en';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
      return next;
    });
  }, []);

  return (
    <LanguageContext.Provider value={{ lang, dir, t: translations[lang] as TranslationBundle, setLang, toggleLang }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider');
  return ctx;
}
