/**
 * Short-form video / GIF montage built from the session stills.
 *
 * Everything here runs inside the media worker on an OffscreenCanvas, so the
 * UI thread stays at 60 fps while a 6–8 second clip is being encoded.
 *
 * Two looks are supported:
 *  - "gentle": slow cross-fade + push-in, used for the 6 s clip
 *  - "fast":   quick slide + punch-in on every beat, used for the 8 s clip
 */
export type MontageStyle = "gentle" | "fast";
export type MontageFormat = "mp4" | "gif";

export interface MontageInput {
  images: ImageBitmap[];
  width: number;
  height: number;
  durationMs: number;
  fps: number;
  format: MontageFormat;
  style: MontageStyle;
}

export interface MontageOutput {
  bytes: Uint8Array;
  mime: string;
}

interface SlidePlan {
  fromIndex: number;
  toIndex: number;
  progress: number;
  zoomFrom: number;
  zoomTo: number;
  panFrom: number;
  panTo: number;
}

function easeInOut(value: number): number {
  return value < 0.5 ? 2 * value * value : 1 - Math.pow(-2 * value + 2, 2) / 2;
}

function easeOut(value: number): number {
  return 1 - Math.pow(1 - value, 3);
}

/** Maps a frame time onto the pair of stills that are on screen at that time. */
function planSlide(input: MontageInput, frameIndex: number, segment: number): SlidePlan {
  const last = input.images.length - 1;
  const position = frameIndex / segment;
  const index = Math.max(0, Math.min(last, Math.floor(position)));
  const within = Math.min(1, position - index);
  // Each still is held, then cross-fades into the next one; the final still
  // fades back into the first so the clip and GIF loop without a jump.
  const next = index === last ? 0 : index + 1;

  if (input.style === "fast") {
    // punch-in on every beat, then a quick 42%-of-a-beat dissolve
    const transition = 0.42;
    const start = 1 - transition;
    const fade = within <= start ? 0 : easeOut((within - start) / transition);
    return {
      fromIndex: index,
      toIndex: next,
      progress: fade,
      zoomFrom: 1.16 - 0.16 * easeOut(Math.min(1, within / 0.6)),
      zoomTo: 1.0,
      panFrom: (index % 2 === 0 ? -1 : 1) * 0.05 * within,
      panTo: 0,
    };
  }

  // gentle: long hold with a slow push-in, then a soft 45% dissolve
  const transition = 0.45;
  const start = 1 - transition;
  const fade = within <= start ? 0 : easeInOut((within - start) / transition);
  return {
    fromIndex: index,
    toIndex: next,
    progress: fade,
    zoomFrom: 1.0 + 0.05 * easeInOut(within),
    zoomTo: 1.02,
    panFrom: 0,
    panTo: 0,
  };
}

function drawSlide(
  ctx: OffscreenCanvasRenderingContext2D,
  bitmap: ImageBitmap,
  width: number,
  height: number,
  zoom: number,
  panX: number,
  alpha: number,
) {
  if (alpha <= 0.001) return;
  const targetAspect = width / height;
  const sourceAspect = bitmap.width / bitmap.height;
  let sw = bitmap.width;
  let sh = bitmap.height;
  if (sourceAspect > targetAspect) {
    sw = bitmap.height * targetAspect;
  } else {
    sh = bitmap.width / targetAspect;
  }
  const sx = (bitmap.width - sw) / 2;
  const sy = (bitmap.height - sh) / 2;

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha));
  ctx.translate(width / 2, height / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-width / 2 + panX * width, -height / 2);
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
  ctx.restore();
}

function fitCanvas(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const scaledWidth = Math.round(width * scale);
  const scaledHeight = Math.round(height * scale);
  // H.264 wants even dimensions; the canvas also stays even for the GIF path.
  return {
    width: Math.max(2, scaledWidth - (scaledWidth % 2)),
    height: Math.max(2, scaledHeight - (scaledHeight % 2)),
  };
}

export async function buildMontage(input: MontageInput): Promise<MontageOutput> {
  if (input.images.length === 0) throw new Error("No images to build a montage");

  const isGif = input.format === "gif";
  const fps = isGif ? Math.min(input.fps, 10) : input.fps;
  const size = fitCanvas(input.width, input.height, isGif ? 400 : 720);
  const totalFrames = Math.max(2, Math.round((input.durationMs / 1000) * fps));
  // One continuous timeline split evenly between the stills; the final beat of
  // the last still fades back to the first so the clip and GIF loop cleanly.
  const segment = totalFrames / input.images.length;

  const canvas = new OffscreenCanvas(size.width, size.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D context unavailable for montage");

  const paintFrame = (frameIndex: number) => {
    const plan = planSlide(input, frameIndex, segment);
    const from = input.images[plan.fromIndex] ?? input.images[0];
    const to = input.images[plan.toIndex] ?? from;
    ctx.fillStyle = "#0b0b0f";
    ctx.fillRect(0, 0, size.width, size.height);
    drawSlide(ctx, from, size.width, size.height, plan.zoomFrom, plan.panFrom, 1);
    if (plan.toIndex !== plan.fromIndex) {
      drawSlide(ctx, to, size.width, size.height, plan.zoomTo, plan.panTo, plan.progress);
    }
  };

  if (isGif) {
    const { GIFEncoder, applyPalette, quantize } = await import("gifenc");
    const gif = GIFEncoder();

    // A single global palette (sampled from a few frames) keeps every frame on
    // the same colour table. A per-frame local palette would make the
    // cross-fades shimmer, and frames without a table would be decoded with the
    // wrong colours, since GIF falls back to the *global* table only.
    const sampleCount = Math.min(4, totalFrames);
    const samples: Uint8ClampedArray[] = [];
    for (let i = 0; i < sampleCount; i += 1) {
      const index = Math.round((i * (totalFrames - 1)) / Math.max(1, sampleCount - 1));
      paintFrame(index);
      samples.push(ctx.getImageData(0, 0, size.width, size.height).data);
    }
    const merged = new Uint8ClampedArray(samples.reduce((sum, data) => sum + data.length, 0));
    let offset = 0;
    for (const data of samples) {
      merged.set(data, offset);
      offset += data.length;
    }
    const palette = quantize(merged, 128, { format: "rgb565" });

    for (let i = 0; i < totalFrames; i += 1) {
      paintFrame(i);
      const data = ctx.getImageData(0, 0, size.width, size.height).data;
      const indexBytes = applyPalette(data, palette, "rgb565");
      gif.writeFrame(indexBytes, size.width, size.height, {
        // Only the first frame carries the table; it becomes the global palette.
        palette: i === 0 ? palette : undefined,
        delay: Math.round(1000 / fps),
        repeat: 0,
        transparent: false,
        dispose: 2,
      });
    }
    gif.finish();
    return { bytes: gif.bytes(), mime: "image/gif" };
  }

  if (typeof VideoEncoder === "undefined") {
    throw new Error("WebCodecs VideoEncoder is not available in this browser");
  }

  const muxerModule = await import("mp4-muxer");
  const target = new muxerModule.ArrayBufferTarget();
  const muxer = new muxerModule.Muxer({
    target,
    video: { codec: "avc", width: size.width, height: size.height, frameRate: fps },
    fastStart: "in-memory",
  });

  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      encoderError = error instanceof Error ? error : new Error(String(error));
    },
  });

  const config: VideoEncoderConfig = {
    codec: "avc1.42001f",
    width: size.width,
    height: size.height,
    bitrate: 2_800_000,
    framerate: fps,
    avc: { format: "avc" },
  };
  const support = await VideoEncoder.isConfigSupported(config).catch(() => null);
  if (!support?.supported) {
    const fallback: VideoEncoderConfig = { ...config, codec: "avc1.4d0028", bitrate: 4_000_000 };
    const fallbackSupport = await VideoEncoder.isConfigSupported(fallback).catch(() => null);
    if (!fallbackSupport?.supported) throw new Error("H.264 encoding is not supported on this device");
    encoder.configure(fallback);
  } else {
    encoder.configure(config);
  }

  const frameDuration = 1_000_000 / fps;
  try {
    for (let i = 0; i < totalFrames; i += 1) {
      paintFrame(i);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(i * frameDuration),
        duration: Math.round(frameDuration),
      });
      encoder.encode(frame, { keyFrame: i % Math.max(1, fps) === 0 });
      frame.close();
      if (encoder.encodeQueueSize > 8) await new Promise((resolve) => setTimeout(resolve, 0));
      if (encoderError) throw encoderError;
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  if (encoderError) throw encoderError;
  muxer.finalize();

  return { bytes: new Uint8Array(target.buffer), mime: "video/mp4" };
}
