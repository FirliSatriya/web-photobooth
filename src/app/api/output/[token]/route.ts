import { getOutput } from "@/lib/server/store";
import { getTranslator } from "@/lib/i18n/server";
import { variantSpec } from "@/lib/variants";

export const dynamic = "force-dynamic";

function contentTypeFor(asset: string, fallback: string): string {
  const spec = variantSpec(asset);
  if (spec) return spec.mime;
  if (asset === "video" || asset.startsWith("video-")) return "video/mp4";
  if (asset === "gif") return "image/gif";
  return fallback;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { t } = await getTranslator();
  const { token } = await context.params;
  const asset = new URL(request.url).searchParams.get("asset") ?? "image";
  const record = getOutput(token);
  if (!record) {
    return new Response(t("errors.outputExpired"), {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  if (asset === "image" || asset === "video") {
    // Object storage configured: redirect to the durable URL instead of proxying.
    const hosted = asset === "video" ? record.videoUrl : record.imageUrl;
    const bytes = asset === "video" ? record.video : record.image;
    if (!bytes) {
      if (hosted && !hosted.startsWith("/api/")) {
        return Response.redirect(hosted, 302);
      }
      return new Response(t("errors.assetUnavailable"), { status: 404 });
    }
    const type = asset === "video" ? record.videoType ?? "video/mp4" : record.imageType;
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": `inline; filename="firtwoall-photobooth-${token}.${asset === "video" ? "mp4" : "png"}"`,
      },
    });
  }

  const variant = record.assets[asset];
  if (!variant) {
    return new Response(t("errors.assetUnavailable"), { status: 404 });
  }
  if (!variant.bytes) {
    if (!variant.url.startsWith("/api/")) {
      return Response.redirect(variant.url, 302);
    }
    return new Response(t("errors.assetUnavailable"), { status: 404 });
  }
  const ext = asset === "gif" ? "gif" : asset.startsWith("video-") ? "mp4" : variant.type === "image/jpeg" ? "jpg" : "png";
  return new Response(new Uint8Array(variant.bytes), {
    headers: {
      "Content-Type": variant.type || contentTypeFor(asset, "application/octet-stream"),
      "Cache-Control": "private, max-age=3600",
      "Content-Disposition": `inline; filename="firtwoall-photobooth-${token}-${asset}.${ext}"`,
    },
  });
}
