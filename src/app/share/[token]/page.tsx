import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Clock, Lock, Sparkles } from "lucide-react";
import { Button, Logo, Pill } from "@/components/ui";
import { QRCode } from "@/components/booth/QRCode";
import { ShareActions } from "@/components/booth/ShareActions";
import { VariantGallery } from "@/components/booth/VariantGallery";
import { getTranslator } from "@/lib/i18n/server";
import { INTL_TAG } from "@/lib/i18n/config";
import { getOutputRecord } from "@/lib/server/store";
import { deriveVariants, variantFilename, variantSpec } from "@/lib/variants";
import type { OutputVariant, OutputVariantKind } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "";

/**
 * The share page is reached from a phone that scanned a QR, so the origin must
 * always be absolute. `NEXT_PUBLIC_APP_URL` wins when configured, otherwise the
 * request host is used (works on previews and localhost).
 */
async function resolveOrigin(): Promise<string> {
  if (APP_URL) return APP_URL;
  try {
    const store = await headers();
    const host = store.get("x-forwarded-host") ?? store.get("host");
    if (!host) return "";
    const proto = store.get("x-forwarded-proto") ?? "https";
    return `${proto}://${host}`;
  } catch {
    return "";
  }
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const { t } = await getTranslator();
  const record = await getOutputRecord(token);
  if (!record) {
    return { title: t("share.meta.expiredTitle"), robots: { index: false, follow: false } };
  }
  // Open Graph crawlers need an absolute image URL; fall back to the request
  // host when NEXT_PUBLIC_APP_URL is not configured.
  const origin = await resolveOrigin();
  const absolute = (url: string) => (/^https?:\/\//i.test(url) ? url : `${origin}${url}`);
  return {
    title: t("share.meta.title"),
    description: t("share.meta.description"),
    openGraph: {
      title: t("share.meta.title"),
      description: t("share.meta.ogDescription"),
      images: [{ url: absolute(record.imageUrl) }],
      type: "website",
    },
    robots: { index: false, follow: false },
  };
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { locale, t } = await getTranslator();
  const record = await getOutputRecord(token);

  if (!record) {
    return (
      <main className="relative flex min-h-dvh flex-col">
        <div className="page-glow pointer-events-none absolute inset-0" aria-hidden />
        <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
          <Link href="/">
            <Logo />
          </Link>
        </header>
        <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-5 pb-20 text-center">
          <Lock className="h-6 w-6 text-muted-foreground" aria-hidden />
          <h1 className="text-2xl font-semibold tracking-tight">{t("share.expired.title")}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">{t("share.expired.body")}</p>
          <Link href="/create" className="mt-2">
            <Button size="lg">{t("share.expired.cta")}</Button>
          </Link>
        </div>
      </main>
    );
  }

  const origin = await resolveOrigin();
  const absolute = (url: string) => (/^https?:\/\//i.test(url) ? url : `${origin}${url}`);
  const imageUrl = absolute(record.imageUrl);
  const videoUrl = record.videoUrl ? absolute(record.videoUrl) : null;
  const pageUrl = `${origin}/share/${token}`;
  const variants: OutputVariant[] = deriveVariants(
    {
      imageUrl: record.imageUrl,
      videoUrl: record.videoUrl,
      variants: Object.entries(record.assets)
        .map(([id, asset]) => {
          const spec = variantSpec(id);
          if (!spec) return null;
          return {
            id,
            label: spec.label,
            kind: spec.kind as OutputVariantKind,
            mime: asset.type || spec.mime,
            url: asset.url,
            filename: variantFilename(record.roomCode, id),
          } satisfies OutputVariant;
        })
        .filter((entry): entry is OutputVariant => entry !== null),
    },
    { roomCode: record.roomCode, baseUrl: origin },
  );
  const expires = new Date(record.expiresAt);
  const hoursLeft = Math.max(0, Math.round((record.expiresAt - Date.now()) / 3600000));

  return (
    <main className="relative min-h-dvh overflow-hidden">
      <div className="page-glow pointer-events-none absolute inset-0" aria-hidden />

      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/">
          <Logo />
        </Link>
        <Pill tone="live">
          <Clock className="h-3 w-3" />{" "}
          {hoursLeft > 0 ? t("share.expiry.hours", { hours: hoursLeft }) : t("share.expiry.soon")}
        </Pill>
      </header>

      <section className="relative z-10 mx-auto grid w-full max-w-5xl items-start gap-5 px-5 pb-16 sm:px-8 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="surface min-w-0 rounded-3xl p-3 sm:p-4">
          <div className="overflow-hidden rounded-2xl border border-border/40 bg-card p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt={t("share.image.alt")}
              className="mx-auto max-h-[76vh] w-auto max-w-full object-contain"
            />
          </div>
          {videoUrl ? (
            <div className="mt-3 overflow-hidden rounded-2xl border border-border/40 bg-neutral-950">
              <video src={videoUrl} controls loop playsInline className="max-h-72 w-full" />
            </div>
          ) : null}
        </div>

        <div className="min-w-0 space-y-4">
          <div className="surface rounded-3xl p-5">
            <Pill>
              <Sparkles className="h-3 w-3" /> {t("share.pill")}
            </Pill>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight">{t("share.title")}</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {t("share.body.prefix")}
              {expires.toLocaleString(INTL_TAG[locale], { dateStyle: "medium", timeStyle: "short" })}.
            </p>

            <div className="mt-5">
              <ShareActions
                shareUrl={pageUrl}
                imageUrl={imageUrl}
                videoUrl={videoUrl}
                filename={`firtwoall-photobooth-${record.token.slice(0, 6)}`}
              />
            </div>
          </div>

          <div className="surface rounded-3xl p-5">
            <VariantGallery variants={variants} roomCode={record.roomCode} />
          </div>

          <div className="surface rounded-3xl p-5">
            <h2 className="text-sm font-medium">{t("share.mobile.title")}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("share.mobile.body")}</p>
            <QRCode value={pageUrl} size={176} className="mt-4" />
          </div>

          <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">{t("share.privacy")}</p>
        </div>
      </section>
    </main>
  );
}
