"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ExternalLink, Smartphone } from "lucide-react";
import { describeUnsupported, detectCapabilities } from "@/lib/capabilities";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { isInAppBrowser } from "@/lib/utils";
import { Button, Pill } from "@/components/ui";

/**
 * PRD edge case #1: social in-app browsers (Instagram / TikTok / LINE) either
 * refuse `getUserMedia` or ship a crippled WebCodecs build. We detect the UA
 * before the booth mounts and hand the user explicit instructions plus a copy
 * of the URL, instead of letting the camera prompt fail silently.
 */
export function AppGate({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ inApp: boolean; issues: MessageKey[]; webcodecs: boolean } | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const capabilities = detectCapabilities();
    setState({
      inApp: isInAppBrowser(navigator.userAgent),
      issues: describeUnsupported(),
      webcodecs: capabilities.webcodecs,
    });
  }, []);

  const canContinue = useMemo(() => (state ? state.issues.length === 0 : false), [state]);

  if (!state) return <>{children}</>;
  if ((!state.inApp && canContinue) || dismissed) return <>{children}</>;

  const isFatal = state.issues.length > 0;
  const url = typeof window === "undefined" ? "" : window.location.href;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-5 py-12">
      <div className="surface rounded-3xl p-7">
        <Pill tone="warn">
          <AlertTriangle className="h-3 w-3" aria-hidden /> {t("gate.attention")}
        </Pill>
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
          {state.inApp ? t("gate.inApp.title") : t("gate.unsupported.title")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {state.inApp ? t("gate.inApp.body") : t("gate.unsupported.body")}
        </p>

        {state.issues.length > 0 ? (
          <ul className="mt-5 space-y-2 text-sm text-foreground/85">
            {state.issues.map((issue) => (
              <li key={issue} className="flex gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
                {t(issue)}
              </li>
            ))}
          </ul>
        ) : null}

        {!state.webcodecs ? (
          <p className="mt-5 rounded-2xl border border-border/60 bg-canvas p-3 text-xs leading-relaxed text-muted-foreground">
            {t("gate.webcodecsNote")}
          </p>
        ) : null}

        <div className="mt-6 space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-canvas px-3 py-2.5">
            <Smartphone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <code className="min-w-0 flex-1 truncate text-xs text-foreground/85">{url}</code>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="w-full"
              onClick={() => {
                void navigator.clipboard?.writeText(url);
              }}
            >
              {t("gate.copy")}
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
            >
              {t("gate.openOutside")}
              <ExternalLink className="h-4 w-4" aria-hidden />
            </Button>
          </div>
          {!isFatal ? (
            <Button variant="ghost" className="w-full" onClick={() => setDismissed(true)}>
              {t("gate.continue")}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
