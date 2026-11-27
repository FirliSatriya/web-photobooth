import { INTL_TAG, type Locale } from "@/lib/i18n/config";

/** Shared money formatting + the PRD price band (Rp 12.000 – Rp 15.000). */
export const SESSION_PASS_PRICE = 12000;
export const SESSION_PASS_PRICE_FALLBACK = SESSION_PASS_PRICE;

/**
 * IDR deliberately keeps the Indonesian grouping and prefix in both locales —
 * it is the actual charge currency — so only the locale tag changes.
 */
export function rupiah(value: number, locale: Locale = "id"): string {
  return new Intl.NumberFormat(INTL_TAG[locale], {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function sessionDuration(ms: number, locale: Locale = "id"): string {
  const minutes = Math.round(ms / 60000);
  if (minutes >= 60) {
    return locale === "en" ? `${Math.round(minutes / 60)} hr` : `${Math.round(minutes / 60)} jam`;
  }
  return locale === "en" ? `${minutes} min` : `${minutes} menit`;
}
