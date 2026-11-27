import { NextResponse } from "next/server";
import { getOutput } from "@/lib/server/store";
import { BOOMERANG_VARIANT_ID, FRAME_VARIANT_ID, variantFilename, variantSpec } from "@/lib/variants";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const record = getOutput(token);
  if (!record) {
    return NextResponse.json({ error: "expired" }, { status: 404 });
  }
  const variants = [
    { id: FRAME_VARIANT_ID, url: record.imageUrl, type: record.imageType },
    { id: BOOMERANG_VARIANT_ID, url: record.videoUrl, type: record.videoType },
    ...Object.entries(record.assets).map(([id, asset]) => ({ id, url: asset.url, type: asset.type })),
  ]
    .filter((entry): entry is { id: string; url: string; type: string | null } => Boolean(entry.url))
    .map((entry) => {
      const spec = variantSpec(entry.id);
      return {
        id: entry.id,
        url: entry.url,
        kind: spec?.kind ?? "image",
        mime: entry.type ?? spec?.mime ?? "application/octet-stream",
        label: spec?.label ?? entry.id,
        filename: variantFilename(record.roomCode, entry.id),
      };
    });

  return NextResponse.json({
    token: record.token,
    imageUrl: record.imageUrl,
    videoUrl: record.videoUrl,
    variants,
    roomCode: record.roomCode,
    expiresAt: new Date(record.expiresAt).toISOString(),
    createdAt: new Date(record.createdAt).toISOString(),
  });
}
