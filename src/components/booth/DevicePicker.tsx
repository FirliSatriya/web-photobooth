"use client";

import { Camera, Mic, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Label, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { DeviceOption } from "@/hooks/useLocalMedia";

export interface DevicePickerProps {
  cameras: DeviceOption[];
  microphones: DeviceOption[];
  cameraId: string | null;
  microphoneId: string | null;
  resolution: { width: number; height: number } | null;
  onCamera: (deviceId: string) => void;
  onMicrophone: (deviceId: string) => void;
  onRefresh: () => void;
  disabled?: boolean;
}

export function DevicePicker({
  cameras,
  microphones,
  cameraId,
  microphoneId,
  resolution,
  onCamera,
  onMicrophone,
  onRefresh,
  disabled,
}: DevicePickerProps) {
  const { t } = useI18n();
  return (
    <div className="space-y-4">
      <div>
        <Label hint={resolution ? `${resolution.width}×${resolution.height}` : undefined}>
          <span className="inline-flex items-center gap-1.5">
            <Camera className="h-3 w-3" /> {t("device.camera")}
          </span>
        </Label>
        <div className="flex gap-2">
          <Select
            value={cameraId ?? ""}
            disabled={disabled || cameras.length === 0}
            onChange={(event) => onCamera(event.target.value)}
            aria-label={t("device.cameraAria")}
          >
            {cameras.length === 0 ? <option value="">{t("device.noCamera")}</option> : null}
            {cameras.map((camera, index) => (
              <option key={camera.deviceId || index} value={camera.deviceId}>
                {camera.label}
              </option>
            ))}
          </Select>
          <button
            type="button"
            onClick={onRefresh}
            aria-label={t("device.refreshAria")}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-border/70 bg-card text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>

      <div>
        <Label>
          <span className="inline-flex items-center gap-1.5">
            <Mic className="h-3 w-3" /> {t("device.mic")}
          </span>
        </Label>
        <Select
          value={microphoneId ?? ""}
          disabled={disabled || microphones.length === 0}
          onChange={(event) => onMicrophone(event.target.value)}
          aria-label={t("device.micAria")}
        >
          {microphones.length === 0 ? <option value="">{t("device.noMic")}</option> : null}
          {microphones.map((mic, index) => (
            <option key={mic.deviceId || index} value={mic.deviceId}>
              {mic.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}

export interface UvcPanelProps {
  enabled: boolean;
  values: { zoom: number; exposure: number; whiteBalance: number };
  onChange: (values: { zoom: number; exposure: number; whiteBalance: number }) => void;
  locked: boolean;
  onUnlock: () => void;
}

/** Hardware UVC controls (PRD 5.A — Session Pass only). */
export function UvcPanel({ enabled, values, onChange, locked, onUnlock }: UvcPanelProps) {
  const { t } = useI18n();
  if (!enabled) return null;

  const rows: Array<{
    key: keyof UvcPanelProps["values"];
    label: string;
    min: number;
    max: number;
  }> = [
    { key: "zoom", label: t("uvc.zoom"), min: 100, max: 400 },
    { key: "exposure", label: t("uvc.exposure"), min: 10, max: 500 },
    { key: "whiteBalance", label: t("uvc.whiteBalance"), min: 2800, max: 7000 },
  ];

  return (
    <div className="relative rounded-2xl border border-border/60 bg-canvas p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          <SlidersHorizontal className="h-3 w-3" aria-hidden /> {t("uvc.title")}
        </span>
        {locked ? (
          <button
            type="button"
            onClick={onUnlock}
            className="inline-flex h-9 items-center text-[11px] font-semibold text-pro hover:underline"
          >
            {t("uvc.unlock")}
          </button>
        ) : null}
      </div>
      <div className={cn("space-y-3", locked && "pointer-events-none opacity-40")}>
        {rows.map((row) => (
          <label key={row.key} className="block">
            <span className="mb-1 flex items-baseline justify-between text-xs text-muted-foreground">
              {row.label}
              <span className="font-mono text-foreground/80">{values[row.key]}</span>
            </span>
            <input
              type="range"
              min={row.min}
              max={row.max}
              step={(row.max - row.min) / 20}
              value={values[row.key]}
              onChange={(event) => onChange({ ...values, [row.key]: Number(event.target.value) })}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input/40 accent-primary"
            />
          </label>
        ))}
      </div>
    </div>
  );
}
