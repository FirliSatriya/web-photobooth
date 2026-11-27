"use client";

import { useCallback, useEffect, useRef } from "react";
import type { FrameSpec } from "@/lib/frames";
import type { MontageFormat, MontageStyle } from "@/lib/montage";
import type { FilterId, LayoutType, Tier } from "@/lib/types";
import { t } from "@/lib/i18n/runtime";
import type { WorkerRequest, WorkerResponse } from "@/lib/workers/media.worker";

export interface ComposeRequest {
  layout: LayoutType;
  tier: Tier;
  frame: FrameSpec;
  filter: FilterId;
  participantIds: string[];
  participantLabels: Record<string, string>;
  shots: Array<Record<string, { blob: Blob; width: number; height: number }>>;
  watermark: boolean;
  roomCode: string;
  dateStamp: string;
  longEdge: number;
}

export interface ShotRequest {
  participantIds: string[];
  photos: Record<string, { blob: Blob; width: number; height: number }>;
  filter: FilterId;
  longEdge: number;
  background?: string;
  mime?: "image/png" | "image/jpeg";
  quality?: number;
}

export interface MontageRequest {
  images: Blob[];
  width: number;
  height: number;
  durationMs: number;
  fps: number;
  format: MontageFormat;
  style: MontageStyle;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** Error kind that survives translation, so callers can branch on the cause. */
export type MediaWorkerErrorCode = "webcodecs" | "h264" | "canvas" | "unknown";

export class MediaWorkerError extends Error {
  readonly code: MediaWorkerErrorCode;
  constructor(code: MediaWorkerErrorCode, message: string) {
    super(message);
    this.name = "MediaWorkerError";
    this.code = code;
  }
}

/** Maps worker error strings (which run outside React) onto localized messages. */
function toWorkerError(message: string): MediaWorkerError {
  if (/WebCodecs/i.test(message)) return new MediaWorkerError("webcodecs", t("errors.webcodecsUnavailable"));
  if (/H\.264/i.test(message)) return new MediaWorkerError("h264", t("errors.h264Unsupported"));
  if (/2D context/i.test(message)) return new MediaWorkerError("canvas", t("errors.canvas2d"));
  return new MediaWorkerError("unknown", message);
}

/** Video encoding failed because the browser/device lacks WebCodecs or H.264. */
export function isCodecUnsupported(error: unknown): boolean {
  if (error instanceof MediaWorkerError) return error.code === "webcodecs" || error.code === "h264";
  return error instanceof Error && /WebCodecs|H\.264/i.test(error.message);
}

/**
 * Single long-lived worker for both photo compositing and MP4 encoding. The
 * heavy lifting (OffscreenCanvas + WebGL + WebCodecs) never touches the UI
 * thread, so the countdown never stutters.
 */
export function useMediaWorker() {
  const workerRef = useRef<Worker | null>(null);
  const pending = useRef(new Map<string, Pending>());

  useEffect(() => {
    const worker = new Worker(new URL("../lib/workers/media.worker.ts", import.meta.url), {
      type: "module",
      name: "photobooth-media",
    });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const entry = pending.current.get(response.id);
      if (!entry) return;
      pending.current.delete(response.id);
      if (response.kind === "error") entry.reject(toWorkerError(response.message));
      else if (response.kind === "compose" || response.kind === "shot") entry.resolve(response.blob);
      else entry.resolve(new Blob([response.buffer], { type: response.mime }));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || t("errors.mediaWorker"));
      for (const [, entry] of pending.current) entry.reject(error);
      pending.current.clear();
    };
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
      pending.current.clear();
    };
  }, []);

  const request = useCallback((payload: WorkerRequest, transfer: Transferable[]) => {
    const worker = workerRef.current;
    if (!worker) return Promise.reject(new Error(t("errors.workerNotReady")));
    return new Promise<unknown>((resolve, reject) => {
      pending.current.set(payload.id, { resolve, reject });
      worker.postMessage(payload, transfer);
    });
  }, []);

  const compose = useCallback(
    async (params: ComposeRequest): Promise<Blob> => {
      type WorkerShots = Array<Record<string, { bitmap: ImageBitmap }>>;
      const shots: WorkerShots = [];
      const transfer: Transferable[] = [];

      for (const shot of params.shots) {
        const record: Record<string, { bitmap: ImageBitmap }> = {};
        for (const [participantId, value] of Object.entries(shot)) {
          const bitmap = await createImageBitmap(value.blob);
          record[participantId] = { bitmap };
          transfer.push(bitmap);
        }
        shots.push(record);
      }

      const id = `compose-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const payload = {
        id,
        kind: "compose",
        input: {
          layout: params.layout,
          tier: params.tier,
          frame: params.frame,
          filter: params.filter,
          participantIds: params.participantIds,
          participantLabels: params.participantLabels,
          watermark: params.watermark,
          roomCode: params.roomCode,
          dateStamp: params.dateStamp,
          longEdge: params.longEdge,
          shots,
        },
      } as unknown as WorkerRequest;
      const result = await request(payload, transfer);
      return result as Blob;
    },
    [request],
  );

  const composeShot = useCallback(
    async (params: ShotRequest): Promise<Blob> => {
      const photos: Record<string, { bitmap: ImageBitmap }> = {};
      const transfer: Transferable[] = [];
      for (const [participantId, value] of Object.entries(params.photos)) {
        const bitmap = await createImageBitmap(value.blob);
        photos[participantId] = { bitmap };
        transfer.push(bitmap);
      }
      const id = `shot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const payload = {
        id,
        kind: "shot",
        participantIds: params.participantIds,
        photos,
        filter: params.filter,
        longEdge: params.longEdge,
        background: params.background,
        mime: params.mime,
        quality: params.quality,
      } as unknown as WorkerRequest;
      const result = await request(payload, transfer);
      return result as Blob;
    },
    [request],
  );

  const encodeVideo = useCallback(
    async (frames: ImageBitmap[], fps: number, pingPong = false): Promise<Blob> => {
      if (frames.length === 0) throw new Error(t("errors.noFrames"));
      const width = frames[0].width;
      const height = frames[0].height;
      const id = `encode-${Date.now()}`;
      const result = await request(
        { id, kind: "encode", width, height, frames, fps, pingPong },
        frames as unknown as Transferable[],
      );
      return result as Blob;
    },
    [request],
  );

  const buildMontageVideo = useCallback(
    async (params: MontageRequest): Promise<Blob> => {
      if (params.images.length === 0) throw new Error(t("errors.noMontageImages"));
      const images: ImageBitmap[] = [];
      for (const blob of params.images) images.push(await createImageBitmap(blob));
      const id = `montage-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const result = await request(
        {
          id,
          kind: "montage",
          width: params.width,
          height: params.height,
          durationMs: params.durationMs,
          fps: params.fps,
          format: params.format,
          style: params.style,
          images,
        },
        images as unknown as Transferable[],
      );
      return result as Blob;
    },
    [request],
  );

  return { compose, composeShot, encodeVideo, buildMontage: buildMontageVideo };
}
