import { DEFAULT_LOCALE, interpolate, translate, type Locale } from "./config";
import type { Interpolations, MessageKey } from "./messages";

/**
 * Locale for non-React modules (fetch helpers, hooks, workers' callers) that
 * cannot call `useI18n`. `I18nProvider` keeps it in sync with the active
 * locale, so toasts and thrown errors match the UI language.
 */
let currentLocale: Locale = DEFAULT_LOCALE;

export function setRuntimeLocale(locale: Locale) {
  currentLocale = locale;
}

export function getRuntimeLocale(): Locale {
  return currentLocale;
}

/** Translate using the active runtime locale. */
export function t(key: MessageKey, vars?: Interpolations): string {
  return translate(currentLocale, key, vars);
}

export { interpolate };
