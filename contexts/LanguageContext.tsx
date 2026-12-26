import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  SUPPORTED_LANGUAGES,
  SupportedLanguage,
  TRANSLATIONS,
  TranslationSchema,
} from '../src/locales';

export const LANGUAGE_STORAGE_KEY = 'irsw_lang';
const LEGACY_LANGUAGE_STORAGE_KEY = 'irsw_app_language';

function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return (
    typeof value === 'string' &&
    SUPPORTED_LANGUAGES.some((l) => l.code === value)
  );
}

function readInitialLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isSupportedLanguage(stored)) return stored;
    const legacy = window.localStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY);
    if (isSupportedLanguage(legacy)) return legacy;
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return 'en';
}

function resolveNestedString(obj: unknown, path: string): string | undefined {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

export interface LanguageContextValue {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  dir: 'ltr' | 'rtl';
  isRTL: boolean;
  dict: TranslationSchema;
  languages: typeof SUPPORTED_LANGUAGES;
  t: (key: string, fallback?: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<SupportedLanguage>(readInitialLanguage);

  const meta = useMemo(
    () => SUPPORTED_LANGUAGES.find((l) => l.code === language) || SUPPORTED_LANGUAGES[0],
    [language]
  );

  const dir = meta.dir;
  const isRTL = dir === 'rtl';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
      document.documentElement.dir = dir;
    }
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
      window.localStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Ignore storage access errors
    }
  }, [language, dir]);

  const setLanguage = useCallback((lang: SupportedLanguage) => {
    if (isSupportedLanguage(lang)) {
      setLanguageState(lang);
    }
  }, []);

  const dict = useMemo(() => TRANSLATIONS[language] || TRANSLATIONS.en, [language]);

  const t = useCallback(
    (key: string, fallback?: string): string => {
      const value = resolveNestedString(dict, key);
      if (value !== undefined) return value;
      const enFallback = resolveNestedString(TRANSLATIONS.en, key);
      if (enFallback !== undefined) return enFallback;
      return fallback ?? key;
    },
    [dict]
  );

  const contextValue = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      dir,
      isRTL,
      dict,
      languages: SUPPORTED_LANGUAGES,
      t,
    }),
    [language, setLanguage, dir, isRTL, dict, t]
  );

  return <LanguageContext.Provider value={contextValue}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      language: 'en',
      setLanguage: () => {},
      dir: 'ltr',
      isRTL: false,
      dict: TRANSLATIONS.en,
      languages: SUPPORTED_LANGUAGES,
      t: (key: string, fallback?: string) =>
        resolveNestedString(TRANSLATIONS.en, key) ?? fallback ?? key,
    };
  }
  return ctx;
}
