"use client";

import { useEffect, useRef } from "react";
import type { FrameSpec } from "@/lib/frames";
import { useI18n } from "@/lib/i18n/provider";
import { renderPlaceholderStrip } from "@/lib/preview";
import { cn } from "@/lib/utils";

export function FrameCanvas({
  frame,
  participantCount = 2,
  longEdge = 760,
  className,
}: {
  frame: FrameSpec;
  participantCount?: number;
  longEdge?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { t } = useI18n();

  useEffect(() => {
    if (!ref.current) return;
    renderPlaceholderStrip(ref.current, frame, { participantCount, longEdge });
  }, [frame, participantCount, longEdge]);

  return (
    <canvas
      ref={ref}
      className={cn("h-full w-full object-contain", className)}
      aria-label={t("frameCanvas.aria", { name: frame.name })}
    />
  );
}
