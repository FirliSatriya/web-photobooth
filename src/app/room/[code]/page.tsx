import type { Metadata } from "next";
import { Booth } from "@/components/booth/Booth";
import { getTranslator } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const { t } = await getTranslator();
  return {
    title: t("room.meta.title", { code }),
    description: t("room.meta.description"),
    robots: { index: false, follow: false },
  };
}

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <Booth code={code} />;
}
