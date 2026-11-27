import type { MessageKey } from "./i18n/messages";

export type Tier = "free" | "paid";
export type LayoutType = "1x4_strip" | "2x2_grid" | "1x2_wide";
export type RoomStatus = "waiting" | "active" | "completed" | "expired";
export type FilterId = "none" | "mono" | "vintage" | "cinematic" | "dreamy" | "grain";

export const LAYOUTS: Array<{
  id: LayoutType;
  labelKey: MessageKey;
  hintKey: MessageKey;
  shots: number;
}> = [
  { id: "1x4_strip", labelKey: "layouts.strip.label", hintKey: "layouts.strip.hint", shots: 4 },
  { id: "2x2_grid", labelKey: "layouts.grid.label", hintKey: "layouts.grid.hint", shots: 4 },
  { id: "1x2_wide", labelKey: "layouts.wide.label", hintKey: "layouts.wide.hint", shots: 2 },
];

export const TIER_LIMITS = {
  free: {
    durationMs: 10 * 60 * 1000,
    maxParticipants: 2,
    maxRetakes: 1,
    outputEdge: 1280,
    watermark: true,
    boomerang: false,
    backdrop: false,
    hd: false,
  },
  paid: {
    durationMs: 60 * 60 * 1000,
    maxParticipants: 4,
    maxRetakes: Number.POSITIVE_INFINITY,
    outputEdge: 2560,
    watermark: false,
    boomerang: true,
    backdrop: true,
    hd: true,
  },
} as const;

export function limitsFor(tier: Tier) {
  return tier === "paid" ? TIER_LIMITS.paid : TIER_LIMITS.free;
}

export interface PublicRoom {
  code: string;
  tier: Tier;
  layout: LayoutType;
  maxParticipants: number;
  maxRetakes: number;
  retakesUsed: number;
  status: RoomStatus;
  createdAt: string;
  expiresAt: string;
  selectedFrameId: string | null;
  isDemo: boolean;
}

export interface RoomCreateResponse {
  room: PublicRoom;
  hostToken: string;
  shareUrl: string;
  paymentProvider: "midtrans" | "demo";
}

/** One downloadable rendition attached to a share token. */
export type OutputVariantKind = "image" | "video" | "gif";

export interface OutputVariant {
  /** stable slug, also used as the `?asset=` key on the output route */
  id: string;
  label: string;
  kind: OutputVariantKind;
  mime: string;
  url: string;
  filename: string;
}

export interface ShareOutput {
  token: string;
  imageUrl: string;
  videoUrl: string | null;
  expiresAt: string;
  /** every rendition (per-shot photos, framed strip, videos, GIF) */
  variants: OutputVariant[];
}

export interface PeerInfo {
  peerId: string;
  name: string;
  isHost: boolean;
  mirrored: boolean;
  joinedAt: number;
}

export interface Hit {
  peerId: string;
  shotIndex: number;
  blob: Blob;
  width: number;
  height: number;
}

export type SignalMessage =
  | { t: "hello"; peer: PeerInfo }
  | { t: "welcome"; peer: PeerInfo }
  | { t: "presence"; peers: PeerInfo[]; hostId: string | null }
  | { t: "peer-joined"; peer: PeerInfo }
  | { t: "peer-left"; peerId: string }
  | { t: "full"; to: string; capacity: number }
  | { t: "offer"; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { t: "answer"; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { t: "ice"; from: string; to: string; candidate: RTCIceCandidateInit | null }
  | { t: "ping"; from: string; to: string; id: string; sentAt: number }
  | { t: "pong"; from: string; to: string; id: string; sentAt: number; receivedAt: number }
  | { t: "mirror"; peerId: string; mirrored: boolean }
  | { t: "rename"; peerId: string; name: string }
  | { t: "timer"; shotIndex: number; targetHostTs: number; countdownMs: number; isRetake: boolean }
  | { t: "shot-ready"; shotIndex: number; by: string }
  | { t: "tier"; tier: Tier; maxParticipants: number; maxRetakes: number; expiresAt: string }
  | { t: "frame"; frameId: string; layout: LayoutType; filter: FilterId }
  | { t: "backdrop"; enabled: boolean }
  | { t: "result"; token: string; shareUrl: string; imageUrl: string; videoUrl: string | null; expiresAt: string; variants?: OutputVariant[] }
  | { t: "status"; status: RoomStatus }
  | { t: "finish" }
  | { t: "bye"; peerId: string };
