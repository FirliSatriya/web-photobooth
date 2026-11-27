"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Check, CircleAlert, Copy, Loader2, QrCode, RefreshCw, ShieldCheck, Sparkles, Users } from "lucide-react";
import { Button, Logo, Pill } from "@/components/ui";
import { QRCode } from "@/components/booth/QRCode";
import { createRoom } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

export default function CreatePage() {
  const router = useRouter();
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const startedRef = useRef(false);

  const room = useMutation({
    mutationFn: createRoom,
    onSuccess: (payload) => {
      window.sessionStorage.setItem(`pb:host:${payload.room.code}`, payload.hostToken);
    },
  });
  const { mutate: create, reset: resetRoom } = room;

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    create();
  }, [create]);

  const data = room.data ?? null;
  const error = room.isError
    ? room.error instanceof Error
      ? room.error.message
      : t("create.error.fallback")
    : null;

  const shareUrl = data ? `${window.location.origin}/room/${data.room.code}` : "";

  return (
    <main className="relative min-h-dvh overflow-hidden">
      <div className="page-glow pointer-events-none absolute inset-0" aria-hidden />

      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/">
          <Logo />
        </Link>
        <Link href="/join">
          <Button variant="ghost" size="sm">
            {t("create.nav.join")}
          </Button>
        </Link>
      </header>

      <section className="relative z-10 mx-auto grid w-full max-w-5xl items-start gap-5 px-5 pb-16 pt-4 sm:px-8 lg:grid-cols-[1fr_0.85fr]">
        <div className="surface min-w-0 rounded-3xl p-6 sm:p-8">
          {!data && !error ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">{t("create.loading.title")}</p>
              <p className="max-w-xs text-xs text-muted-foreground">{t("create.loading.body")}</p>
            </div>
          ) : null}

          {error ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center">
              <CircleAlert className="h-6 w-6 text-destructive" aria-hidden />
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
              <Button onClick={() => { resetRoom(); create(); }}>
                <RefreshCw className="h-4 w-4" aria-hidden /> {t("create.retry")}
              </Button>
            </div>
          ) : null}

          {data ? (
            <>
              <Pill tone="live">
                <Sparkles className="h-3 w-3" /> {t("create.ready")}
              </Pill>
              <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">{t("create.title")}</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {t("create.body", { count: data.room.maxParticipants })}
              </p>

              <div className="mt-6 rounded-2xl border border-border/60 bg-card/85 p-5">
                <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {t("create.code.label")}
                </span>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-[2rem] leading-none tracking-[0.22em] text-foreground sm:text-5xl sm:tracking-[0.32em]">
                    {data.room.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(data.room.code);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1600);
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border/60 px-3.5 text-[11px] font-semibold text-foreground/80 transition hover:border-primary/50 hover:text-foreground"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-mint" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                    {copied ? t("create.copied") : t("create.copy")}
                  </button>
                </div>

                <div className="mt-4 border-t border-border/30 pt-3">
                  <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    {t("create.invite.label")}
                  </span>
                  <div className="mt-1 flex items-center justify-between gap-3">
                    <code className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{shareUrl}</code>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard?.writeText(shareUrl)}
                      className="inline-flex h-10 shrink-0 items-center text-[11px] font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {t("create.copy")}
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <Button
                  size="lg"
                  className="w-full sm:w-auto"
                  onClick={() => router.push(`/room/${data.room.code}?host=1`)}
                >
                  {t("create.enter")}
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button size="lg" variant="outline" className="w-full sm:w-auto" onClick={() => router.push("/join")}>
                  <Users className="h-4 w-4" /> {t("create.joinGuest")}
                </Button>
              </div>

              <ul className="mt-6 grid gap-2 text-[11px] text-muted-foreground sm:grid-cols-3">
                <li className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" /> {t("create.perk.noInstall")}
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <QrCode className="h-3.5 w-3.5" /> {t("create.perk.qr")}
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> {t("create.perk.results")}
                </li>
              </ul>
            </>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="surface rounded-3xl p-5">
            <h2 className="text-sm font-medium">{t("create.scan.title")}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("create.scan.body")}</p>
            {data ? (
              <QRCode value={shareUrl} size={196} className="mt-5" caption={t("create.scan.caption")} />
            ) : (
              <div className="mt-5 grid h-[196px] w-[196px] place-items-center rounded-2xl bg-secondary/30">
                <QrCode className="h-6 w-6 text-muted-foreground/80" />
              </div>
            )}
          </div>

          <div className="surface rounded-3xl p-5">
            <h2 className="text-sm font-medium">{t("create.prep.title")}</h2>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
              <li>{t("create.prep.1")}</li>
              <li>{t("create.prep.2")}</li>
              <li>{t("create.prep.3")}</li>
              <li>{t("create.prep.4")}</li>
            </ul>
          </div>

          {data?.paymentProvider === "demo" ? (
            <div className="rounded-3xl border border-warn/25 bg-warn/10 p-4 text-[11px] leading-relaxed text-foreground/80">
              <span className="mb-1 flex items-center gap-1.5 font-semibold text-warn">
                <Sparkles className="h-3 w-3" aria-hidden /> {t("create.demo.title")}
              </span>
              {t("create.demo.prefix")}
              <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[10px] text-foreground">MIDTRANS_SERVER_KEY</code>
              {t("create.demo.suffix")}
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
