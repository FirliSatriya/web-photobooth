import type { LayoutType, OutputVariant, PublicRoom, ShareOutput } from "@/lib/types";
import { t } from "@/lib/i18n/runtime";
import type { MessageKey } from "@/lib/i18n/messages";

/** Typed error so UI code can branch on the HTTP status. */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const roomKeys = {
  all: ["rooms"] as const,
  detail: (code: string) => [...roomKeys.all, code] as const,
};

function statusMessage(status: number): string {
  const key: MessageKey =
    status === 404
      ? "errors.notFound"
      : status === 410
        ? "errors.sessionEnded"
        : status >= 500
          ? "errors.server"
          : "errors.requestFailed";
  return t(key);
}

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) {
    throw new ApiError(payload?.error ?? statusMessage(response.status), response.status);
  }
  if (!payload) throw new ApiError(t("errors.invalidResponse"), response.status);
  return payload;
}

export async function fetchRoom(code: string): Promise<PublicRoom> {
  const response = await fetch(`/api/rooms?code=${encodeURIComponent(code)}`, { cache: "no-store" });
  const payload = await readJson<{ room: PublicRoom }>(response);
  return payload.room;
}

export interface CreateRoomResult {
  room: PublicRoom;
  hostToken: string;
  shareUrl: string;
  paymentProvider: "midtrans" | "demo";
}

export async function createRoom(): Promise<CreateRoomResult> {
  const response = await fetch("/api/rooms", { method: "POST" });
  return readJson<CreateRoomResult>(response);
}

export type RoomAction = "unlock" | "retake" | "complete" | "frame";

export async function roomAction(
  code: string,
  action: RoomAction,
  extra?: { frameId?: string; layout?: LayoutType },
): Promise<PublicRoom> {
  const response = await fetch("/api/rooms", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, action, ...extra }),
  });
  const payload = await readJson<{ room: PublicRoom }>(response);
  return payload.room;
}

export async function uploadOutput(form: FormData): Promise<ShareOutput> {
  const response = await fetch("/api/output", { method: "POST", body: form });
  const payload = await readJson<{
    token?: string;
    imageUrl?: string;
    videoUrl?: string | null;
    expiresAt?: string;
    variants?: OutputVariant[];
  }>(response);
  if (!payload.token || !payload.imageUrl || !payload.expiresAt) {
    throw new ApiError(t("errors.uploadFailed"), 502);
  }
  return {
    token: payload.token,
    imageUrl: payload.imageUrl,
    videoUrl: payload.videoUrl ?? null,
    expiresAt: payload.expiresAt,
    variants: payload.variants ?? [],
  };
}

export interface PaymentIntent {
  demo?: boolean;
  orderId?: string;
  amount?: number;
  provider?: "demo" | "midtrans";
  redirectUrl?: string;
  token?: string;
  alreadyPaid?: boolean;
}

export async function createPayment(code: string): Promise<PaymentIntent> {
  const response = await fetch("/api/payments/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  return readJson<PaymentIntent>(response);
}

export async function confirmDemoPayment(code: string): Promise<PublicRoom | null> {
  const response = await fetch("/api/payments/demo-confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  const payload = await readJson<{ room?: PublicRoom | null }>(response);
  return payload.room ?? null;
}
