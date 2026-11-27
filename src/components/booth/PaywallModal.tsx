"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CreditCard, Loader2, QrCode, ShieldCheck } from "lucide-react";
import { Button, Pill } from "@/components/ui";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { confirmDemoPayment, createPayment, fetchRoom, roomKeys } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { SESSION_PASS_PRICE_FALLBACK, rupiah } from "@/lib/pricing";

export interface PaywallModalProps {
  open: boolean;
  code: string;
  onClose: () => void;
  onUnlocked: () => void;
}

type Stage = "idle" | "creating" | "waiting" | "demo" | "done" | "error";

const BENEFITS: MessageKey[] = [
  "paywall.benefit1",
  "paywall.benefit2",
  "paywall.benefit3",
  "paywall.benefit4",
  "paywall.benefit5",
];

export function PaywallModal({ open, code, onClose, onUnlocked }: PaywallModalProps) {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<Stage>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [amount, setAmount] = useState(SESSION_PASS_PRICE_FALLBACK);

  // Poll the room while we wait for the Midtrans webhook to flip the tier.
  const roomStatus = useQuery({
    queryKey: roomKeys.detail(code),
    queryFn: () => fetchRoom(code),
    enabled: open,
    refetchInterval: stage === "waiting" ? 3000 : false,
    // Keep checking even while the Midtrans tab has focus.
    refetchIntervalInBackground: true,
  });
  const { refetch } = roomStatus;

  const pay = useMutation({ mutationFn: () => createPayment(code) });
  const demoConfirm = useMutation({ mutationFn: () => confirmDemoPayment(code) });

  useEffect(() => {
    if (!open) {
      setStage("idle");
      setMessage(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || stage === "done") return;
    if (roomStatus.data?.tier === "paid") {
      setStage("done");
      onUnlocked();
    }
  }, [onUnlocked, open, roomStatus.data?.tier, stage]);

  const checkStatus = async () => {
    const result = await refetch();
    return result.data?.tier === "paid";
  };

  const start = async () => {
    setStage("creating");
    setMessage(null);
    try {
      const payload = await pay.mutateAsync();
      if (payload.alreadyPaid) {
        await checkStatus();
        return;
      }
      if (typeof payload.amount === "number") setAmount(payload.amount);

      if (payload.provider === "demo") {
        // No gateway keys configured: confirm the demo order so the paid
        // feature set stays testable end-to-end.
        setStage("demo");
        const room = await demoConfirm.mutateAsync().catch(() => {
          throw new Error(t("paywall.demoFailed"));
        });
        if (room) queryClient.setQueryData(roomKeys.detail(code), room);
        setStage("done");
        onUnlocked();
        return;
      }

      setStage("waiting");
      if (payload.redirectUrl) {
        window.open(payload.redirectUrl, "_blank", "noopener,noreferrer");
      }
    } catch (error) {
      setStage("error");
      setMessage(error instanceof Error ? error.message : t("paywall.errorFallback"));
    }
  };

  if (!open) return null;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        showCloseButton
        className="w-full max-w-md gap-0 overflow-hidden rounded-3xl border-border/70 bg-card p-0 shadow-2xl"
      >
        <div className="relative border-b border-border/60 bg-gradient-to-br from-primary/15 via-card to-accent/60 p-5">
          <Pill tone="pro">
            <QrCode className="h-3 w-3" aria-hidden /> {t("home.pricing.pass.title")}
          </Pill>
          <DialogTitle className="mt-3 text-xl font-bold tracking-tight">{t("paywall.title")}</DialogTitle>
          <DialogDescription className="mt-1 text-sm">{t("paywall.description")}</DialogDescription>
        </div>

        <div className="p-5">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold tracking-tight">{rupiah(amount, locale)}</span>
            <span className="text-xs text-muted-foreground">{t("paywall.perRoom")}</span>
          </div>

          <ul className="mt-4 space-y-2 text-sm text-foreground/85">
            {BENEFITS.map((item) => (
              <li key={item} className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-mint" />
                {t(item)}
              </li>
            ))}
          </ul>

          {message ? (
            <p role="alert" className="mt-4 text-xs leading-relaxed text-destructive">
              {message}
            </p>
          ) : null}

          <div className="mt-5">
            {stage === "done" ? (
              <div className="flex items-center gap-2 rounded-2xl border border-mint/30 bg-mint/10 px-4 py-3 text-sm font-semibold text-mint">
                <Check className="h-4 w-4" aria-hidden /> {t("paywall.active")}
              </div>
            ) : (
              <Button className="w-full" size="lg" loading={stage === "creating"} onClick={() => void start()}>
                <CreditCard className="h-4 w-4" aria-hidden />
                {stage === "waiting" ? t("paywall.waiting") : t("paywall.pay", { price: rupiah(amount, locale) })}
              </Button>
            )}
          </div>

          {stage === "waiting" ? (
            <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {t("paywall.polling")}
              </span>
              <button
                type="button"
                className="inline-flex h-9 items-center rounded-full px-2 font-semibold text-foreground/80 underline-offset-4 hover:text-foreground hover:underline"
                onClick={() => void checkStatus()}
              >
                {t("paywall.checkNow")}
              </button>
            </div>
          ) : (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3 w-3" aria-hidden /> {t("paywall.methods")}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
