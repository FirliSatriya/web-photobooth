import { cookies } from "next/headers";
import { LOCALE_COOKIE, createTranslator, normalizeLocale, type Locale } from "./config";

/** Reads the visitor's locale from the `pb-locale` cookie (server components). */
export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  return normalizeLocale(store.get(LOCALE_COOKIE)?.value);
}

/**
 * Translation helper for server components, `generateMetadata` and route
 * handlers. The returned `t` is scoped to this request, so concurrent requests
 * in different languages never leak into each other.
 */
export async function getTranslator() {
  const locale = await getLocale();
  return { locale, t: createTranslator(locale) };
}
