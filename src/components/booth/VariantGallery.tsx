"use client";

import { useMemo, useState } from "react";
import {
  Download,
  Film,
  Image as ImageIcon,
  QrCode as QrCodeIcon,
  ScanLine,
  Sparkles,
  Copy,
  Check,
} from "lucide-react";
import { Button, Pill } from "@/components/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QRCode } from "@/components/booth/QRCode";
import { downloadAsset } from "@/lib/download";
import { useI18n } from "@/lib/i18n/provider";
import { sortVariants, variantLabel } from "@/lib/variants";
import type { OutputVariant } from "@/lib/types";
import { cn } from "@/lib/utils";

function kindIcon(kind: OutputVariant["kind"]) {
  if (kind === "video") return Film;
  if (kind === "gif") return Sparkles;
  return ImageIcon;
}

function kindLabel(variant: OutputVariant) {
  if (variant.kind === "video") return "MP4";
  if (variant.kind === "gif") return "GIF";
  if (variant.mime === "image/jpeg") return "JPG";
  return "PNG";
}

function Thumb({ variant, label, poster }: { variant: OutputVariant; label: string; poster?: string }) {
  if (variant.kind === "video") {
    return (
      <video
        src={variant.url}
        poster={poster}
        muted
        loop
        playsInline
        preload="metadata"
        className="h-full w-full object-cover"
        aria-label={label}
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={variant.url} alt={label} className="h-full w-full object-cover" loading="lazy" />
  );
}

/**
 * Grid of every downloadable rendition of a session. Each card has a QR button
 * that shows a code pointing straight at the file URL, so a phone can grab that
 * single version without navigating the share page.
 */
export function VariantGallery({
  variants,
  roomCode,
  className,
}: {
  variants: OutputVariant[];
  roomCode: string;
  className?: string;
}) {
  const { t } = useI18n();
  const ordered = useMemo(() => sortVariants(variants), [variants]);
  const [active, setActive] = useState<OutputVariant | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  if (ordered.length === 0) return null;

  // Video thumbnails borrow the first still as a poster so the grid does not
  // flash black while `preload="metadata"` fetches the clip header.
  const poster =
    ordered.find((variant) => /^shot-1$/.test(variant.id))?.url ??
    ordered.find((variant) => variant.kind === "image")?.url;
  const labelFor = (variant: OutputVariant) => {
    const { key, vars } = variantLabel(variant.id);
    return t(key, vars ?? undefined);
  };

  const copy = async (variant: OutputVariant) => {
    try {
      await navigator.clipboard.writeText(variant.url);
      setCopied(variant.id);
      window.setTimeout(() => setCopied((current) => (current === variant.id ? null : current)), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div className={cn("space-y-4", className)}>
      <div>
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold">{t("variants.title")}</h2>
          <Pill tone="live">
            <QrCodeIcon className="h-3 w-3" aria-hidden /> {t("variants.count", { count: ordered.length })}
          </Pill>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("variants.description")}</p>
      </div>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {ordered.map((variant) => {
          const Icon = kindIcon(variant.kind);
          const label = labelFor(variant);
          return (
            <li key={variant.id} className="surface flex min-w-0 flex-col overflow-hidden rounded-2xl">
              <div className="relative aspect-square w-full overflow-hidden bg-canvas">
                <Thumb variant={variant} label={label} poster={poster} />
                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-background/85 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-foreground/80 backdrop-blur-sm">
                  <Icon className="h-2.5 w-2.5" aria-hidden /> {kindLabel(variant)}
                </span>
                <button
                  type="button"
                  onClick={() => setActive(variant)}
                  className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-background/85 text-foreground/80 shadow-sm backdrop-blur-sm transition hover:text-primary"
                  aria-label={t("variants.showQr", { label })}
                >
                  <ScanLine className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>

              <div className="flex flex-1 flex-col gap-2 p-2.5">
                <p className="truncate text-[12px] font-semibold leading-tight" title={label}>
                  {label}
                </p>
                <div className="mt-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void downloadAsset(variant.url, variant.filename)}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-border/60 bg-card text-[11px] font-semibold text-foreground/80 transition hover:border-primary/50 hover:text-foreground"
                  >
                    <Download className="h-3 w-3" aria-hidden /> {t("variants.download")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActive(variant)}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-border/60 bg-card text-[11px] font-semibold text-foreground/80 transition hover:border-primary/50 hover:text-foreground"
                  >
                    <QrCodeIcon className="h-3 w-3" aria-hidden /> QR
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog open={Boolean(active)} onOpenChange={(open) => (!open ? setActive(null) : undefined)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{active ? labelFor(active) : t("variants.qrTitle")}</DialogTitle>
            <DialogDescription>{t("variants.qrBody")}</DialogDescription>
          </DialogHeader>
          {active ? (
            <div className="flex flex-col items-center gap-3">
              <QRCode value={active.url} size={220} />
              <code className="w-full break-all rounded-xl border border-border/60 bg-canvas px-3 py-2 text-[10px] leading-relaxed text-muted-foreground">
                {active.url}
              </code>
              <div className="flex w-full gap-2">
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => void downloadAsset(active.url, active.filename)}
                >
                  <Download className="h-4 w-4" aria-hidden /> {t("variants.download")}
                </Button>
                <Button variant="outline" className="flex-1" onClick={() => void copy(active)}>
                  {copied === active.id ? (
                    <Check className="h-4 w-4 text-mint" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                  {copied === active.id ? t("result.copied") : t("variants.copyLink")}
                </Button>
              </div>
              <p className="text-center text-[10px] text-muted-foreground">
                {t("variants.room", { code: roomCode || "—" })}
              </p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
