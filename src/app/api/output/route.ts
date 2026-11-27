import { NextResponse } from "next/server";
import { getAdminClient, getRoom, saveOutput, type OutputAssetRecord } from "@/lib/server/store";
import { storeObject } from "@/lib/server/storage";
import { variantFilename, FRAME_VARIANT_ID, BOOMERANG_VARIANT_ID, variantSpec } from "@/lib/variants";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
/** A phone pulling a QR over 4G should not wait on a multi-MB single still. */
const MAX_VARIANT_IMAGE_BYTES = 6 * 1024 * 1024;

function newToken(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  }
  return Math.random().toString(36).slice(2, 26);
}

/** Collects `variant:<id>` file parts sent alongside the primary image/video. */
function readVariantFiles(form: FormData): Array<{ id: string; file: File; mime: string }> {
  const entries: Array<{ id: string; file: File; mime: string }> = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("variant:") || !(value instanceof File)) continue;
    const id = key.slice("variant:".length);
    const spec = variantSpec(id);
    if (!spec) continue;
    entries.push({ id, file: value, mime: value.type || spec.mime });
  }
  return entries;
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "invalid form data" }, { status: 400 });
  }

  const code = String(form.get("code") ?? "");
  const image = form.get("image");
  const video = form.get("video");

  if (!code || !(image instanceof File)) {
    return NextResponse.json({ error: "code and image are required" }, { status: 400 });
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "image too large" }, { status: 413 });
  }
  if (video instanceof File && video.size > MAX_VIDEO_BYTES) {
    return NextResponse.json({ error: "video too large" }, { status: 413 });
  }

  const room = await getRoom(code);
  if (!room) return NextResponse.json({ error: "room not found" }, { status: 404 });

  const token = newToken();
  const imageBytes = new Uint8Array(await image.arrayBuffer());
  const videoBytes = video instanceof File ? new Uint8Array(await video.arrayBuffer()) : null;
  const imageType = image.type || "image/png";
  const videoType = video instanceof File ? video.type || "video/mp4" : null;
  const variantFiles = readVariantFiles(form);
  const variantBytes = new Map<string, { bytes: Uint8Array; mime: string }>();
  for (const entry of variantFiles) {
    const limit = entry.mime.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_VARIANT_IMAGE_BYTES;
    if (entry.file.size > limit) continue;
    variantBytes.set(entry.id, {
      bytes: new Uint8Array(await entry.file.arrayBuffer()),
      mime: entry.mime,
    });
  }

  // Push to Cloudflare R2 / Supabase Storage when configured. Both have a 24h
  // lifecycle rule, so nothing outlives its share link.
  const [imageStored, videoStored] = await Promise.all([
    storeObject(`outputs/${code}/${token}.png`, imageBytes, imageType),
    videoBytes
      ? storeObject(`outputs/${code}/${token}.mp4`, videoBytes, videoType ?? "video/mp4")
      : Promise.resolve(null),
  ]);

  const imageUrl = imageStored?.url ?? `/api/output/${token}?asset=image`;
  const videoUrl = videoStored?.url ?? (videoBytes ? `/api/output/${token}?asset=video` : null);
  const keepLocal = !imageStored;

  const storedVariants = await Promise.all(
    [...variantBytes.entries()].map(async ([id, entry]) => {
      const spec = variantSpec(id);
      const stored = await storeObject(
        `outputs/${code}/${token}-${id}.${spec?.ext ?? "bin"}`,
        entry.bytes,
        entry.mime,
      );
      const url = stored?.url ?? `/api/output/${token}?asset=${encodeURIComponent(id)}`;
      const asset: OutputAssetRecord = {
        url,
        type: entry.mime,
        bytes: stored ? null : entry.bytes,
      };
      return [id, asset] as const;
    }),
  );

  const assets: Record<string, OutputAssetRecord> = {};
  for (const [id, asset] of storedVariants) assets[id] = asset;

  const record = saveOutput({
    roomCode: code,
    token,
    image: keepLocal ? imageBytes : null,
    imageType,
    imageUrl,
    video: keepLocal ? videoBytes : null,
    videoType,
    videoUrl,
    assets,
  });

  const admin = getAdminClient();
  if (admin) {
    const { error } = await admin.from("photo_outputs").insert({
      room_id: null,
      final_image_url: imageUrl,
      boomerang_video_url: videoUrl,
      share_token: record.token,
      delete_after: new Date(record.expiresAt).toISOString(),
      variants: Object.fromEntries(
        Object.entries(assets).map(([id, asset]) => [id, { url: asset.url, type: asset.type }]),
      ),
    });
    // The rooms table uses a UUID primary key; when the API-only demo room has
    // no DB row this insert would fail on the FK, which is safe to ignore.
    if (error && !/foreign key|violates|column .* does not exist/i.test(error.message)) {
      console.warn("[output] photo_outputs insert failed:", error.message);
    }
  }

  const variants = [
    { id: FRAME_VARIANT_ID, url: imageUrl, kind: "image" as const, mime: imageType },
    ...Object.entries(assets).map(([id, asset]) => {
      const spec = variantSpec(id);
      return {
        id,
        url: asset.url,
        kind: spec?.kind ?? ("image" as const),
        mime: asset.type || spec?.mime || "application/octet-stream",
      };
    }),
  ];
  if (videoUrl) {
    variants.push({
      id: BOOMERANG_VARIANT_ID,
      url: videoUrl,
      kind: "video",
      mime: videoType ?? "video/mp4",
    });
  }
  const payloadVariants = variants.map((entry) => {
    const spec = variantSpec(entry.id);
    return {
      ...entry,
      label: spec?.label ?? entry.id,
      filename: variantFilename(code, entry.id),
    };
  });

  return NextResponse.json({
    token: record.token,
    imageUrl,
    videoUrl,
    expiresAt: new Date(record.expiresAt).toISOString(),
    variants: payloadVariants,
    storage: imageStored ? "object-storage" : "memory",
  });
}
