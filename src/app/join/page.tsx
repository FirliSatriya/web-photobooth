"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, CircleAlert, Hash, Loader2, ScanLine } from "lucide-react";
import { Button, Logo, Pill } from "@/components/ui";
import { ApiError, fetchRoom } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import type { Translate } from "@/lib/i18n/config";
import { normalizeRoomCode } from "@/lib/utils";

function joinErrorMessage(error: unknown, t: Translate): string {
  if (error instanceof ApiError) {
    if (error.status === 410) return error.message;
    if (error.status === 404) return t("join.error.notFound");
    return t("join.error.checkFailed");
  }
  return t("join.error.connection");
}

export default function JoinPage() {
  return (
    <Suspense fallback={<JoinShell />}>
      <JoinForm />
    </Suspense>
  );
}

function JoinShell() {
  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden">
      <div className="page-glow pointer-events-none absolute inset-0" aria-hidden />
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/">
          <Logo />
        </Link>
      </header>
      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 items-center justify-center px-5 pb-16">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    </main>
  );
}

function JoinForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const join = useMutation({
    mutationFn: async (value: string) => {
      const room = await fetchRoom(value);
      if (room.status === "expired") {
        throw new ApiError(t("join.error.expired"), 410);
      }
      return room;
    },
    onSuccess: (room) => router.push(`/room/${room.code}`),
  });

  const prefill = params.get("code") ?? "";
  useEffect(() => {
    if (prefill) setCode(normalizeRoomCode(prefill).slice(0, 6));
  }, [prefill]);

  const submit = () => {
    const normalized = normalizeRoomCode(code);
    if (normalized.length !== 6) {
      setValidationError(t("join.error.invalid"));
      return;
    }
    setValidationError(null);
    join.mutate(normalized);
  };

  const checking = join.isPending;
  const error = validationError ?? (join.isError ? joinErrorMessage(join.error, t) : null);

  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden">
      <div className="page-glow pointer-events-none absolute inset-0" aria-hidden />

      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/">
          <Logo />
        </Link>
        <Link href="/create">
          <Button variant="ghost" size="sm">
            {t("join.create")}
          </Button>
        </Link>
      </header>

      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-16">
        <Pill tone="live">
          <ScanLine className="h-3 w-3" /> {t("join.pill")}
        </Pill>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">{t("join.title")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t("join.body")}</p>

        <form
          className="mt-7"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label htmlFor="room-code" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {t("join.code.label")}
          </label>
          <div className="mt-2 flex items-center gap-2 rounded-2xl border border-border/70 bg-card px-4 py-1 shadow-[0_16px_40px_-30px_var(--brand-strong)] transition focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25">
            <Hash className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              id="room-code"
              value={code}
              onChange={(event) => {
                setCode(normalizeRoomCode(event.target.value));
                setValidationError(null);
                join.reset();
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              placeholder="••••••"
              className="w-full bg-transparent py-3.5 font-mono text-2xl tracking-[0.4em] text-foreground placeholder:text-muted-foreground/80 focus:outline-none"
            />
          </div>

          {error ? (
            <p role="alert" className="mt-3 inline-flex items-start gap-1.5 text-xs leading-relaxed text-destructive">
              <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}

          <Button type="submit" size="lg" className="mt-5 w-full" disabled={code.length !== 6 || checking}>
            {checking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowRight className="h-4 w-4" aria-hidden />}
            {checking ? t("join.submitting") : t("join.submit")}
          </Button>
        </form>

        <p className="mt-6 text-center text-[11px] leading-relaxed text-muted-foreground">
          {t("join.noCode")}{" "}
          <Link href="/create" className="text-foreground/80 underline-offset-4 hover:underline">
            {t("join.createOwn")}
          </Link>{" "}
          {t("join.freeNoLogin")}
        </p>
      </div>
    </main>
  );
}
