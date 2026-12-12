'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en, type DashboardDictionary } from './en/index';
import { fr } from './fr/index';

export type Locale = 'en' | 'fr';

const LOCALE_STORAGE_KEY = 'san_wa_locale';

export interface I18nContextValue {
  readonly locale: Locale;
  readonly t: DashboardDictionary;
  readonly setLocale: (next: Locale) => void;
  readonly formatTime: (value: string | Date) => string;
  readonly formatDateTime: (value: string | Date) => string;
}

const DEFAULT_VALUE: I18nContextValue = {
  locale: 'en',
  t: en,
  setLocale: () => {},
  formatTime: (value) => new Date(value).toLocaleTimeString('en-US'),
  formatDateTime: (value) => new Date(value).toLocaleString('en-US'),
};

const I18nContext = createContext<I18nContextValue>(DEFAULT_VALUE);

export function I18nProvider({ children }: { readonly children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(LOCALE_STORAGE_KEY) : null;
    if (saved === 'fr' || saved === 'en') {
      setLocaleState(saved);
      document.documentElement.lang = saved;
    } else {
      document.documentElement.lang = 'en';
    }
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      document.documentElement.lang = next;
    }
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const dateLocale = locale === 'fr' ? 'fr-FR' : 'en-US';
    return {
      locale,
      t: locale === 'fr' ? fr : en,
      setLocale,
      formatTime: (v) => new Date(v).toLocaleTimeString(dateLocale),
      formatDateTime: (v) => new Date(v).toLocaleString(dateLocale),
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
