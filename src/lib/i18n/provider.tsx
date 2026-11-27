"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_LOCALE,
  HTML_LANG,
  LOCALE_COOKIE,
  createTranslator,
  isLocale,
  type Locale,
  type Translate,
} from "./config";
import { setRuntimeLocale } from "./runtime";

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: Translate;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function persistLocale(locale: Locale) {
  try {
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  } catch {
    /* cookies may be blocked; the in-memory locale still applies */
  }
  document.documentElement.lang = HTML_LANG[locale];
}

/**
 * Client-side i18n provider. The server reads the same `pb-locale` cookie to
 * render metadata and server components in the visitor's language, so the
 * first paint never flashes a different locale.
 */
export function I18nProvider({
  children,
  initialLocale = DEFAULT_LOCALE,
}: {
  children: React.ReactNode;
  initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  // Keep the non-React translator in sync so toasts and thrown errors use the
  // same language as the rendered UI.
  if (typeof window !== "undefined") setRuntimeLocale(locale);

  // The cookie is the source of truth for SSR; `html[lang]` mirrors it.
  useEffect(() => {
    setRuntimeLocale(locale);
    if (document.documentElement.lang !== HTML_LANG[locale]) {
      document.documentElement.lang = HTML_LANG[locale];
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    if (!isLocale(next)) return;
    setLocaleState(next);
    persistLocale(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t: createTranslator(locale) }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    // Components rendered outside the provider (e.g. isolated stories) still
    // work, just pinned to the default locale.
    return {
      locale: DEFAULT_LOCALE,
      setLocale: () => undefined,
      t: createTranslator(DEFAULT_LOCALE),
    };
  }
  return context;
}

export function useTranslate(): Translate {
  return useI18n().t;
}
