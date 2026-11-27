import { messages, type Interpolations, type MessageKey } from "./messages";

export const LOCALES = ["id", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "id";
export const LOCALE_COOKIE = "pb-locale";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Fills `{placeholder}` tokens; unknown tokens are left untouched for debugging. */
export function interpolate(template: string, vars?: Interpolations): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, token: string) =>
    Object.prototype.hasOwnProperty.call(vars, token) ? String(vars[token]) : match,
  );
}

export function translate(locale: Locale, key: MessageKey, vars?: Interpolations): string {
  const table = messages[locale] ?? messages[DEFAULT_LOCALE];
  return interpolate(table[key] ?? messages[DEFAULT_LOCALE][key] ?? key, vars);
}

export type Translate = (key: MessageKey, vars?: Interpolations) => string;

export function createTranslator(locale: Locale): Translate {
  return (key, vars) => translate(locale, key, vars);
}

/** Locale tags for `Intl` / `toLocaleString`. */
export const INTL_TAG: Record<Locale, string> = { id: "id-ID", en: "en-US" };

/** BCP-47 tags for the `<html lang>` attribute. */
export const HTML_LANG: Record<Locale, string> = { id: "id", en: "en" };

export function normalizeLocale(value: unknown): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}
