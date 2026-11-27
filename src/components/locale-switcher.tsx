"use client";

import { Languages } from "lucide-react";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

const LABELS: Record<Locale, string> = { id: "ID", en: "EN" };

/**
 * Floating language toggle shared by every route. Kept visually quiet so it
 * never competes with the booth controls, but always reachable on mobile.
 */
export function LocaleSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      className={cn(
        "fixed bottom-4 right-4 z-50 inline-flex items-center gap-0.5 rounded-full border border-border/70 bg-card/95 p-1 shadow-lg backdrop-blur",
        className,
      )}
      role="group"
      aria-label={t("locale.switch")}
    >
      <Languages className="ml-1.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      {LOCALES.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => setLocale(item)}
          aria-pressed={locale === item}
          aria-label={t(item === "id" ? "locale.id" : "locale.en")}
          title={t(item === "id" ? "locale.id" : "locale.en")}
          className={cn(
            "grid h-8 min-w-8 place-items-center rounded-full px-2 text-[11px] font-bold uppercase tracking-[0.08em] transition",
            locale === item
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          )}
        >
          {LABELS[item]}
        </button>
      ))}
    </div>
  );
}
