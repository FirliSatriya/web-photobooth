import type { OutputVariant, OutputVariantKind } from "./types";
import type { MessageKey } from "./i18n/messages";

/**
 * Canonical catalogue of every rendition a session produces. Both the browser
 * (upload + UI) and the API routes read from here, so the download filenames,
 * MIME types and QR links stay in sync.
 */
export interface VariantSpec {
  /** Indonesian fallback for server payloads; the UI translates by id instead. */
  label: string;
  labelKey: MessageKey;
  kind: OutputVariantKind;
  mime: string;
  ext: string;
}

export const FRAME_VARIANT_ID = "frame";
export const VIDEO_6S_VARIANT_ID = "video-6s";
export const GIF_VARIANT_ID = "gif";
export const SLIDESHOW_VARIANT_ID = "video-slideshow";
export const BOOMERANG_VARIANT_ID = "boomerang";

export const BASE_VARIANTS: Record<string, VariantSpec> = {
  [FRAME_VARIANT_ID]: {
    label: "Hasil dengan frame",
    labelKey: "variants.label.frame",
    kind: "image",
    mime: "image/png",
    ext: "png",
  },
  [VIDEO_6S_VARIANT_ID]: {
    label: "Video 6 detik",
    labelKey: "variants.label.video6s",
    kind: "video",
    mime: "video/mp4",
    ext: "mp4",
  },
  [GIF_VARIANT_ID]: {
    label: "GIF animasi",
    labelKey: "variants.label.gif",
    kind: "gif",
    mime: "image/gif",
    ext: "gif",
  },
  [SLIDESHOW_VARIANT_ID]: {
    label: "Video transisi 8 detik",
    labelKey: "variants.label.slideshow",
    kind: "video",
    mime: "video/mp4",
    ext: "mp4",
  },
  [BOOMERANG_VARIANT_ID]: {
    label: "Boomerang",
    labelKey: "variants.label.boomerang",
    kind: "video",
    mime: "video/mp4",
    ext: "mp4",
  },
};

/** `[key, vars]` for a variant id, so UI labels follow the active locale. */
export function variantLabel(id: string): { key: MessageKey; vars?: { n: number } } {
  const spec = BASE_VARIANTS[id];
  if (spec) return { key: spec.labelKey };
  const shot = SHOT_ID.exec(id);
  if (shot) return { key: "variants.label.shot", vars: { n: Number(shot[1]) } };
  return { key: "variants.label.frame" };
}

const SHOT_ID = /^shot-(\d{1,2})$/;

export function shotVariantId(index: number): string {
  return `shot-${index + 1}`;
}

/** Resolves an id (including dynamic `shot-N`) to its spec, or null if unknown. */
export function variantSpec(id: string): VariantSpec | null {
  const base = BASE_VARIANTS[id];
  if (base) return base;
  const shot = SHOT_ID.exec(id);
  if (!shot) return null;
  const number = Number(shot[1]);
  if (number < 1 || number > 8) return null;
  return {
    label: `Foto ${number}`,
    labelKey: "variants.label.shot",
    kind: "image",
    mime: "image/jpeg",
    ext: "jpg",
  };
}

export function variantFilename(roomCode: string, id: string): string {
  const spec = variantSpec(id);
  const safeCode = roomCode.replace(/[^a-zA-Z0-9-]/g, "") || "session";
  return `firtwoall-photobooth-${safeCode}-${id}.${spec?.ext ?? "bin"}`;
}

/**
 * Builds the full rendition list for an output. Older sessions only stored the
 * framed photo (+ boomerang), so the shot/GIF entries are simply absent and the
 * UI degrades gracefully.
 */
export function deriveVariants(
  output: { imageUrl: string; videoUrl: string | null; variants?: OutputVariant[] },
  options: { roomCode?: string; baseUrl?: string } = {},
): OutputVariant[] {
  const absolute = (url: string) => {
    if (/^https?:\/\//i.test(url)) return url;
    const base = options.baseUrl ?? (typeof window !== "undefined" ? window.location.origin : "");
    return `${base}${url}`;
  };
  const roomCode = options.roomCode ?? "";

  const provided = output.variants ?? [];
  const list: OutputVariant[] = provided.length
    ? provided.map((variant) => ({
        ...variant,
        url: absolute(variant.url),
        filename: variant.filename || variantFilename(roomCode, variant.id),
      }))
    : [];

  // The framed strip is always available, even for older sessions that only
  // stored `imageUrl`, so it is prepended when the API did not list it.
  if (!list.some((variant) => variant.id === FRAME_VARIANT_ID)) {
    list.unshift({
      id: FRAME_VARIANT_ID,
      label: BASE_VARIANTS[FRAME_VARIANT_ID].label,
      kind: "image",
      mime: "image/png",
      url: absolute(output.imageUrl),
      filename: variantFilename(roomCode, FRAME_VARIANT_ID),
    });
  }

  if (output.videoUrl && !list.some((variant) => variant.id === BOOMERANG_VARIANT_ID)) {
    list.push({
      id: BOOMERANG_VARIANT_ID,
      label: BASE_VARIANTS[BOOMERANG_VARIANT_ID].label,
      kind: "video",
      mime: "video/mp4",
      url: absolute(output.videoUrl),
      filename: variantFilename(roomCode, BOOMERANG_VARIANT_ID),
    });
  }

  return list;
}

/** Order used by the gallery: framed photo, per-shot stills, then the clips. */
const VARIANT_ORDER = ["video-6s", "gif", "video-slideshow", "boomerang"];

export function sortVariants(variants: OutputVariant[]): OutputVariant[] {
  const rank = (id: string) => {
    if (id === FRAME_VARIANT_ID) return 0;
    if (/^shot-\d+$/.test(id)) return 1 + Number(id.slice(5));
    const index = VARIANT_ORDER.indexOf(id);
    return index === -1 ? 99 : 20 + index;
  };
  return [...variants].sort((a, b) => rank(a.id) - rank(b.id));
}
