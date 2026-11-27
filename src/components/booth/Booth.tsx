"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Aperture,
  Camera,
  CircleAlert,
  Crown,
  Layers,
  Loader2,
  LogOut,
  FlipHorizontal2,
  RefreshCw,
  Timer,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Button, Logo, Pill, Progress } from "@/components/ui";
import { AppGate } from "@/components/AppGate";
import { useI18n } from "@/lib/i18n/provider";
import { LobbyPanel, type LobbyParticipant } from "@/components/booth/LobbyPanel";
import { StagePreview, type StageSource } from "@/components/booth/StagePreview";
import { FramePicker } from "@/components/booth/FramePicker";
import { DevicePicker, UvcPanel } from "@/components/booth/DevicePicker";
import { BackdropPicker } from "@/components/booth/BackdropPicker";
import { PaywallModal } from "@/components/booth/PaywallModal";
import { ResultPanel } from "@/components/booth/ResultPanel";
import { useLocalMedia, applyUvc, type UvcState } from "@/hooks/useLocalMedia";
import { useSignaling } from "@/hooks/useSignaling";
import { useWebRTC } from "@/hooks/useWebRTC";
import { isCodecUnsupported, useMediaWorker } from "@/hooks/useMediaWorker";
import { useShutterEffects, exportLongEdge } from "@/hooks/useEffects";
import { useCountdown, useRoomLimits } from "@/hooks/useSession";
import { useVirtualBackdrop } from "@/lib/backdrop";
import { ChunkAssembler, bufferFromBlob, splitChunks } from "@/lib/chunking";
import { applySample, EMPTY_CLOCK, hostToLocal, resolvePong, type ClockState, type PendingPing } from "@/lib/clock";
import { captureFrame, captureSource, scheduleAt, type CapturedFrame } from "@/lib/capture";
import { encodeDataText, parseDataText } from "@/lib/protocol";
import { defaultFrameForLayout, getFrame, FRAMES, filterAvailable } from "@/lib/frames";
import { ApiError, fetchRoom, roomAction, roomKeys, uploadOutput } from "@/lib/api";
import {
  limitsFor,
  type FilterId,
  type LayoutType,
  type PublicRoom,
  type ShareOutput,
  type SignalMessage,
  type Tier,
} from "@/lib/types";
import { LAYOUT_SHOTS } from "@/lib/layout";
import {
  GIF_VARIANT_ID,
  SLIDESHOW_VARIANT_ID,
  VIDEO_6S_VARIANT_ID,
  shotVariantId,
} from "@/lib/variants";
import type { CellFeed } from "@/lib/stage";
import { pruneOldShots, putRawShot } from "@/lib/storage/idb";
import { cn, formatClock, formatDateStamp, normalizeRoomCode, uid } from "@/lib/utils";

const COUNTDOWN_MS = 3000;
const SHOT_TIMEOUT_MS = 7000;

interface Captured {
  blob: Blob;
  width: number;
  height: number;
}

type Phase = "lobby" | "booth" | "result";
type Busy = null | "capture" | "compose" | "upload";

export function Booth({ code }: { code: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <BoothSkeleton code={code} />;
  return (
    <AppGate>
      <BoothSession code={code} />
    </AppGate>
  );
}

function BoothSkeleton({ code }: { code: string }) {
  const { t } = useI18n();
  return (
    <div
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col items-center justify-center gap-3 px-5"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
      <p className="text-sm text-muted-foreground">{t("booth.preparing", { code })}</p>
    </div>
  );
}

function readName(): string {
  const stored = window.sessionStorage.getItem("pb:name");
  if (stored) return stored;
  const pool = ["Kopi", "Senja", "Lumen", "Pandan", "Kamboja", "Aurora", "Karang", "Melati"];
  const generated = `${pool[Math.floor(Math.random() * pool.length)]} ${Math.floor(Math.random() * 90 + 10)}`;
  window.sessionStorage.setItem("pb:name", generated);
  return generated;
}

function BoothSession({ code }: { code: string }) {
  const router = useRouter();
  const { t } = useI18n();

  // ------------------------------------------------------------------ identity
  const [identity] = useState(() => {
    const peerKey = `pb:peer:${code}`;
    let id = window.sessionStorage.getItem(peerKey);
    if (!id) {
      id = uid("peer");
      window.sessionStorage.setItem(peerKey, id);
    }
    const joinKey = `pb:joined:${code}`;
    let joinedAt = Number(window.sessionStorage.getItem(joinKey) ?? 0);
    if (!joinedAt) {
      joinedAt = Date.now();
      window.sessionStorage.setItem(joinKey, String(joinedAt));
    }
    return { id, joinedAt };
  });

  const [selfName, setSelfName] = useState(() => readName());

  const [isHost] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("host") === "1") {
      window.sessionStorage.setItem(`pb:host:${code}`, "1");
      return true;
    }
    return Boolean(window.sessionStorage.getItem(`pb:host:${code}`));
  });

  // --------------------------------------------------------------------- room
  const queryClient = useQueryClient();
  const roomQuery = useQuery({
    queryKey: roomKeys.detail(code),
    queryFn: () => fetchRoom(code),
    retry: false,
  });
  const room = roomQuery.data ?? null;
  const loadingRoom = roomQuery.isPending;
  const roomError = roomQuery.isError
    ? roomQuery.error instanceof ApiError && roomQuery.error.status === 404
      ? t("booth.error.roomNotFound")
      : roomQuery.error instanceof ApiError
        ? t("booth.error.roomLoad")
        : t("booth.error.connection")
    : null;

  const syncRoom = useCallback(
    (next: PublicRoom) => {
      queryClient.setQueryData(roomKeys.detail(code), next);
      return next;
    },
    [code, queryClient],
  );

  const { mutateAsync: retakeRoom } = useMutation({
    mutationFn: () => roomAction(code, "retake"),
    onSuccess: syncRoom,
  });
  const { mutate: completeRoom } = useMutation({
    mutationFn: () => roomAction(code, "complete"),
    onSuccess: syncRoom,
  });
  const { mutate: saveFrame } = useMutation({
    mutationFn: (input: { frameId: string; layout: LayoutType }) =>
      roomAction(code, "frame", { frameId: input.frameId, layout: input.layout }),
  });
  const { mutateAsync: uploadResult } = useMutation({ mutationFn: uploadOutput });

  const refreshRoom = useCallback(async () => {
    try {
      return await queryClient.fetchQuery({
        queryKey: roomKeys.detail(code),
        queryFn: () => fetchRoom(code),
        staleTime: 0,
      });
    } catch {
      return null;
    }
  }, [code, queryClient]);

  useEffect(() => {
    void pruneOldShots(code).catch(() => undefined);
  }, [code]);

  const tier: Tier = room?.tier ?? "free";
  const limits = limitsFor(tier);

  const sessionEndsAt = useMemo(() => {
    if (!room) return null;
    const created = Date.parse(room.createdAt) + limits.durationMs;
    const expiry = Date.parse(room.expiresAt);
    return new Date(Math.min(created, expiry)).toISOString();
  }, [room, limits.durationMs]);

  const session = useRoomLimits(sessionEndsAt, room?.retakesUsed ?? 0, room?.maxRetakes ?? 1);

  // --------------------------------------------------------------------- media
  const media = useLocalMedia();
  const requestedRef = useRef(false);
  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    void media.request({ withAudio: true });
  }, [media]);

  const [mirrored, setMirrored] = useState(false);
  const [uvc, setUvc] = useState<UvcState>({ zoom: 100, exposure: 120, whiteBalance: 5200 });
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);

  const [phase, setPhase] = useState<Phase>("lobby");
  const [busy, setBusy] = useState<Busy>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [shotIndex, setShotIndex] = useState(0);
  const [filled, setFilled] = useState(0);
  const [awaitingResult, setAwaitingResult] = useState(false);
  const [review, setReview] = useState<Array<{ shotIndex: number; url: string }>>([]);
  const [output, setOutput] = useState<ShareOutput | null>(null);
  const [shareUrl, setShareUrl] = useState("");
  const [readyPeers, setReadyPeers] = useState<string[]>([]);
  const [selfReady, setSelfReady] = useState(false);
  const [clock, setClock] = useState<ClockState>(EMPTY_CLOCK);
  const [toolOpen, setToolOpen] = useState(false);

  // ------------------------------------------------------------------- visuals
  const [layout, setLayout] = useState<LayoutType>("1x4_strip");
  const [frameId, setFrameId] = useState<string>(() => defaultFrameForLayout("1x4_strip", "free").id);
  const [filter, setFilter] = useState<FilterId>("none");
  const initialisedRef = useRef(false);

  useEffect(() => {
    if (!room || initialisedRef.current) return;
    initialisedRef.current = true;
    const stored = room.selectedFrameId ? FRAMES.find((item) => item.id === room.selectedFrameId) : undefined;
    const next = stored ?? defaultFrameForLayout(room.layout, room.tier);
    setLayout(next.layout);
    setFrameId(next.id);
  }, [room]);

  const frame = getFrame(frameId);

  // --------------------------------------------------------------------- hooks
  const { send, subscribe, status: signalStatus, mode: signalMode } = useSignaling(code, identity.id);
  const shutter = useShutterEffects(true);
  const countdown = useCountdown();
  const worker = useMediaWorker();
  const backdrop = useVirtualBackdrop();

  // ---------------------------------------------------------------------- refs
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shotsRef = useRef(new Map<number, Map<string, Captured>>());
  const waitersRef = useRef(new Map<number, () => void>());
  const expectedRef = useRef<string[]>([identity.id]);
  const assemblerRef = useRef(new ChunkAssembler());
  const pendingPingsRef = useRef<PendingPing[]>([]);
  const clockRef = useRef<ClockState>(EMPTY_CLOCK);
  const sendToRef = useRef<(peerId: string, data: ArrayBuffer | string) => boolean>(() => false);
  const hostIdRef = useRef<string | null>(null);
  const hostRef = useRef(isHost);
  const phaseRef = useRef<Phase>(phase);
  const tierRef = useRef<Tier>(tier);
  const mirroredRef = useRef(mirrored);
  const filterRef = useRef(filter);
  const layoutRef = useRef(layout);
  const frameIdRef = useRef(frameId);
  const limitsRef = useRef(limits);
  const backdropRef = useRef(backdrop);
  const shutterRef = useRef(shutter);
  const participantsRef = useRef<Array<{ peerId: string; name: string; isHost: boolean }>>([]);
  const reviewRef = useRef<Array<{ shotIndex: number; url: string }>>([]);
  const captureTickRef = useRef<(index: number, isRetake: boolean) => Promise<void>>(async () => undefined);
  const timerHandlerRef = useRef<(message: Extract<SignalMessage, { t: "timer" }>) => void>(() => undefined);
  const busyRef = useRef(false);

  hostRef.current = isHost;
  phaseRef.current = phase;
  tierRef.current = tier;
  mirroredRef.current = mirrored;
  filterRef.current = filter;
  layoutRef.current = layout;
  frameIdRef.current = frameId;
  limitsRef.current = limits;
  backdropRef.current = backdrop;
  shutterRef.current = shutter;
  busyRef.current = busy !== null;
  reviewRef.current = review;

  const captureEdge = tier === "paid" ? 2048 : 1440;

  // ------------------------------------------------------------------- storage
  const storeShot = useCallback(
    (index: number, participantId: string, captured: Captured) => {
      const existing = shotsRef.current.get(index) ?? new Map<string, Captured>();
      existing.set(participantId, captured);
      shotsRef.current.set(index, existing);
      setFilled([...shotsRef.current.values()].filter((bucket) => bucket.size > 0).length);

      void putRawShot({
        key: `${code}:${index}:${participantId}`,
        roomCode: code,
        shotIndex: index,
        participantId,
        blob: captured.blob,
        width: captured.width,
        height: captured.height,
        savedAt: Date.now(),
      }).catch(() => undefined);

      const waiter = waitersRef.current.get(index);
      if (waiter && expectedRef.current.length > 0 && expectedRef.current.every((id) => existing.has(id))) {
        waitersRef.current.delete(index);
        waiter();
      }
    },
    [code],
  );

  const markReady = useCallback((peerId: string) => {
    setReadyPeers((previous) => (previous.includes(peerId) ? previous : [...previous, peerId]));
  }, []);

  // -------------------------------------------------------------- data channel
  const handleData = useCallback(
    (peerId: string, data: ArrayBuffer | string) => {
      if (typeof data === "string") {
        const message = parseDataText(data);
        if (!message) return;
        if (message.t === "ping") {
          sendToRef.current(
            peerId,
            encodeDataText({ t: "pong", id: message.id, sentAt: message.sentAt, receivedAt: Date.now() }),
          );
          return;
        }
        if (message.t === "pong") {
          const sample = resolvePong(pendingPingsRef.current, message.id, message.receivedAt);
          if (!sample) return;
          pendingPingsRef.current = pendingPingsRef.current.filter((item) => item.id !== message.id);
          const next = applySample(clockRef.current, sample);
          clockRef.current = next;
          setClock(next);
          return;
        }
        if (message.t === "ready") markReady(peerId);
        return;
      }

      const result = assemblerRef.current.push(data);
      if (!result.done) return;
      const transfer = result.blob;
      storeShot(transfer.shotIndex, transfer.participantId, {
        blob: assemblerRef.current.assemble(transfer),
        width: transfer.width,
        height: transfer.height,
      });
    },
    [markReady, storeShot],
  );

  const onPeerOpen = useCallback(
    (peerId: string) => {
      if (!hostRef.current) {
        sendToRef.current(peerId, encodeDataText({ t: "ping", id: uid(), sentAt: Date.now() }));
      }
      if (hostRef.current && phaseRef.current === "booth") {
        send({ t: "status", status: "active" });
      }
    },
    [send],
  );

  const onPeerClosed = useCallback((peerId: string) => {
    setReadyPeers((previous) => previous.filter((id) => id !== peerId));
  }, []);

  const webrtc = useWebRTC({
    roomCode: code,
    selfId: identity.id,
    selfName,
    isHost,
    localStream: media.stream,
    sendSignal: send,
    subscribe,
    maxParticipants: room?.maxParticipants ?? 2,
    onDataMessage: handleData,
    onPeerOpen,
    onPeerClosed,
  });

  sendToRef.current = webrtc.sendTo;
  hostIdRef.current = isHost ? identity.id : webrtc.hostId;

  // --------------------------------------------------------------- participants
  const participants = useMemo(() => {
    const all = [
      { peerId: identity.id, name: selfName, isHost, mirrored, joinedAt: identity.joinedAt },
      ...webrtc.peers.map((peer) => peer.info),
    ];
    return all
      .slice()
      .sort((a, b) => a.joinedAt - b.joinedAt || a.peerId.localeCompare(b.peerId))
      .map(({ peerId, name, isHost: peerHost }) => ({ peerId, name, isHost: peerHost }));
  }, [identity.id, identity.joinedAt, isHost, mirrored, selfName, webrtc.peers]);

  participantsRef.current = participants;

  const lobbyParticipants: LobbyParticipant[] = participants.map((participant) => ({
    peerId: participant.peerId,
    name: participant.name,
    isHost: participant.isHost,
    ready: participant.peerId === identity.id ? selfReady : readyPeers.includes(participant.peerId),
    self: participant.peerId === identity.id,
  }));

  const stageSources: StageSource[] = useMemo(() => {
    return participants.map((participant) => {
      if (participant.peerId === identity.id) {
        return { id: "self", stream: media.stream, mirrored };
      }
      const peer = webrtc.peers.find((item) => item.info.peerId === participant.peerId);
      return { id: participant.peerId, stream: peer?.stream ?? null, mirrored: peer?.info.mirrored ?? false };
    });
  }, [identity.id, media.stream, mirrored, participants, webrtc.peers]);

  const selfFeed = useCallback((): CellFeed | null => {
    const video = localVideoRef.current;
    const current = backdropRef.current;
    const canvas = backdropCanvasRef.current;
    if (current.enabled && current.ready && canvas && video && video.videoWidth > 0) {
      if (current.render(video, canvas, { mirrored: mirroredRef.current })) {
        return { image: canvas, width: canvas.width, height: canvas.height, mirrored: false };
      }
    }
    if (video && video.videoWidth > 0) {
      return { image: video, width: video.videoWidth, height: video.videoHeight, mirrored: mirroredRef.current };
    }
    return null;
  }, []);

  const handleCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    stageCanvasRef.current = canvas;
  }, []);

  // ------------------------------------------------------------------ backdrop
  useEffect(() => {
    if (backdropCanvasRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 720;
    backdropCanvasRef.current = canvas;
  }, []);

  // -------------------------------------------------------------- local <video>
  /**
   * The capture element lives outside the conditional phase tree, but it is
   * still mounted after the room skeleton disappears. A plain effect keyed on
   * `media.stream` can therefore run while the ref is still null and never
   * retry, so a callback ref attaches the stream the moment it mounts.
   */
  const streamRef = useRef<MediaStream | null>(null);
  streamRef.current = media.stream;

  const attachLocalVideo = useCallback((element: HTMLVideoElement | null) => {
    localVideoRef.current = element;
    if (!element) return;
    if (element.srcObject !== streamRef.current) element.srcObject = streamRef.current;
    void element.play().catch(() => undefined);
  }, []);

  useEffect(() => {
    const video = localVideoRef.current;
    if (!video) return;
    if (video.srcObject !== media.stream) video.srcObject = media.stream;
    void video.play().catch(() => undefined);
  }, [media.stream]);

  // ------------------------------------------------------------- boomerang ring
  const boomerangRef = useRef<ImageBitmap[]>([]);
  const boomerangActiveRef = useRef(false);
  const boomerangCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (phase !== "booth") return;
    let raf = 0;
    let last = 0;
    let inflight = false;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!boomerangActiveRef.current || tierRef.current !== "paid") return;
      if (now - last < 1000 / 12 || inflight) return;
      const stage = stageCanvasRef.current;
      if (!stage || !stage.width) return;
      last = now;

      if (!boomerangCanvasRef.current) boomerangCanvasRef.current = document.createElement("canvas");
      const canvas = boomerangCanvasRef.current;
      const scale = Math.min(1, 540 / Math.max(stage.width, stage.height));
      const width = Math.max(1, Math.round(stage.width * scale));
      const height = Math.max(1, Math.round(stage.height * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(stage, 0, 0, width, height);

      inflight = true;
      void createImageBitmap(canvas)
        .then((bitmap) => {
          inflight = false;
          if (!boomerangActiveRef.current) {
            bitmap.close();
            return;
          }
          boomerangRef.current.push(bitmap);
          while (boomerangRef.current.length > 18) boomerangRef.current.shift()?.close();
        })
        .catch(() => {
          inflight = false;
        });
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  useEffect(() => {
    return () => {
      for (const bitmap of boomerangRef.current) bitmap.close();
      boomerangRef.current = [];
    };
  }, []);

  const stopBoomerang = useCallback((): ImageBitmap[] | null => {
    boomerangActiveRef.current = false;
    const frames = boomerangRef.current;
    boomerangRef.current = [];
    if (frames.length < 6) {
      for (const frame of frames) frame.close();
      return null;
    }
    return frames;
  }, []);

  // ---------------------------------------------------------------- clock sync
  useEffect(() => {
    if (isHost) return;
    const timer = window.setInterval(() => {
      const host = hostIdRef.current;
      if (!host) return;
      const id = uid();
      pendingPingsRef.current.push({ id, sentAt: Date.now() });
      sendToRef.current(host, encodeDataText({ t: "ping", id, sentAt: Date.now() }));
      if (pendingPingsRef.current.length > 8) pendingPingsRef.current.shift();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [isHost]);

  // ------------------------------------------------------------------ signals
  const timerHandler = useCallback(
    (message: Extract<SignalMessage, { t: "timer" }>) => {
      if (hostRef.current) return;
      const localTarget = hostToLocal(message.targetHostTs, clockRef.current);
      const remaining = Math.max(0, localTarget - Date.now());
      countdown.start(remaining, () => undefined, {
        shotIndex: message.shotIndex,
        isRetake: message.isRetake,
      });
      scheduleAt(localTarget, () => {
        void captureTickRef.current(message.shotIndex, message.isRetake);
      });
      setShotIndex(message.shotIndex);
      if (message.shotIndex >= LAYOUT_SHOTS[layoutRef.current] - 1) setAwaitingResult(true);
    },
    [countdown],
  );
  timerHandlerRef.current = timerHandler;

  useEffect(() => {
    const unsubscribe = subscribe((message) => {
      switch (message.t) {
        case "timer":
          timerHandlerRef.current(message);
          break;
        case "frame": {
          const next = FRAMES.find((item) => item.id === message.frameId);
          if (next) setFrameId(next.id);
          setLayout(message.layout);
          if (filterAvailable(message.filter, tierRef.current)) setFilter(message.filter);
          break;
        }
        case "tier": {
          queryClient.setQueryData<PublicRoom>(roomKeys.detail(code), (previous) =>
            previous
              ? {
                  ...previous,
                  tier: message.tier,
                  maxParticipants: message.maxParticipants,
                  maxRetakes: message.maxRetakes,
                  expiresAt: message.expiresAt,
                }
              : previous,
          );
          break;
        }
        case "status": {
          if (message.status === "active") setPhase((current) => (current === "result" ? current : "booth"));
          break;
        }
        case "result": {
          setOutput({
            token: message.token,
            imageUrl: message.imageUrl,
            videoUrl: message.videoUrl,
            expiresAt: message.expiresAt,
            variants: message.variants ?? [],
          });
          setShareUrl(message.shareUrl);
          setPhase("result");
          setAwaitingResult(false);
          break;
        }
        case "full": {
          toast.warning(t("booth.full"));
          break;
        }
        default:
          break;
      }
    });
    return unsubscribe;
  }, [code, queryClient, subscribe, t]);

  // --------------------------------------------------------------- frame wiring
  const broadcastFrame = useCallback(
    (nextFrameId: string, nextLayout: LayoutType, nextFilter: FilterId) => {
      send({ t: "frame", frameId: nextFrameId, layout: nextLayout, filter: nextFilter });
      saveFrame({ frameId: nextFrameId, layout: nextLayout });
    },
    [saveFrame, send],
  );

  const chooseFrame = useCallback(
    (nextFrameId: string) => {
      const next = FRAMES.find((item) => item.id === nextFrameId);
      if (!next) return;
      if (next.isPremium && tierRef.current === "free") {
        setPaywallOpen(true);
        return;
      }
      setFrameId(next.id);
      setLayout(next.layout);
      broadcastFrame(next.id, next.layout, filterRef.current);
    },
    [broadcastFrame],
  );

  const chooseLayout = useCallback(
    (nextLayout: LayoutType) => {
      setLayout(nextLayout);
      const current = getFrame(frameIdRef.current);
      const candidate = current.layout === nextLayout ? current : defaultFrameForLayout(nextLayout, tierRef.current);
      const next =
        candidate.isPremium && tierRef.current === "free" ? defaultFrameForLayout(nextLayout, "free") : candidate;
      setFrameId(next.id);
      broadcastFrame(next.id, nextLayout, filterRef.current);
    },
    [broadcastFrame],
  );

  const chooseFilter = useCallback(
    (nextFilter: FilterId) => {
      if (!filterAvailable(nextFilter, tierRef.current)) {
        setPaywallOpen(true);
        return;
      }
      setFilter(nextFilter);
      broadcastFrame(frameIdRef.current, layoutRef.current, nextFilter);
    },
    [broadcastFrame],
  );

  // ------------------------------------------------------------------- capture
  const captureTick = useCallback(
    async (index: number) => {
      shutterRef.current.trigger();
      try {
        const video = localVideoRef.current;
        const currentBackdrop = backdropRef.current;
        const backdropCanvas = backdropCanvasRef.current;
        let captured: CapturedFrame | null = null;

        // A participant may join seconds before the shutter, or the tab may
        // have just been re-shown. Give the camera a short grace period for its
        // first decoded frame instead of dropping the slot immediately.
        if (video && video.videoWidth === 0) {
          await new Promise<void>((resolve) => {
            const startedAt = Date.now();
            const poll = () => {
              if (!video || video.videoWidth > 0 || Date.now() - startedAt > 1200) resolve();
              else window.setTimeout(poll, 80);
            };
            poll();
          });
        }

        if (
          currentBackdrop.enabled &&
          currentBackdrop.ready &&
          backdropCanvas &&
          backdropCanvas.width > 1 &&
          video &&
          video.videoWidth > 0
        ) {
          captured = await captureSource(backdropCanvas, backdropCanvas.width, backdropCanvas.height, {
            mirrored: false,
            maxEdge: captureEdge,
          });
        } else if (video && video.videoWidth > 0) {
          captured = await captureFrame(video, { mirrored: mirroredRef.current, maxEdge: captureEdge });
        }

        if (!captured) {
          toast.warning(t("booth.camera.noFrame"));
          return;
        }

        if (hostRef.current) {
          storeShot(index, identity.id, captured);
          return;
        }

        const host = hostIdRef.current;
        if (!host) {
          toast.warning(t("booth.host.missing"));
          return;
        }
        const buffer = await bufferFromBlob(captured.blob);
        const packets = splitChunks(
          captured.blob,
          {
            id: `${identity.id}-${index}-${Date.now()}`,
            shotIndex: index,
            participantId: identity.id,
            width: captured.width,
            height: captured.height,
          },
          buffer,
        );
        for (const packet of packets) sendToRef.current(host, packet);
        sendToRef.current(host, encodeDataText({ t: "shot-done", shotIndex: index }));
      } catch (error) {
        toast.warning(error instanceof Error ? error.message : t("booth.capture.failed"));
      }
    },
    [captureEdge, identity.id, storeShot, t],
  );
  captureTickRef.current = captureTick;

  const runShot = useCallback(
    async (index: number, isRetake: boolean) => {
      shotsRef.current.set(index, new Map());
      const target = Date.now() + COUNTDOWN_MS;
      send({ t: "timer", shotIndex: index, targetHostTs: target, countdownMs: COUNTDOWN_MS, isRetake });
      countdown.start(COUNTDOWN_MS, () => undefined, { shotIndex: index, isRetake });
      scheduleAt(target, () => {
        void captureTickRef.current(index, isRetake);
      });
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => {
          waitersRef.current.delete(index);
          resolve();
        }, COUNTDOWN_MS + SHOT_TIMEOUT_MS);
        waitersRef.current.set(index, () => {
          window.clearTimeout(timer);
          resolve();
        });
      });
    },
    [countdown, send],
  );

  const buildReview = useCallback(() => {
    const shotCount = LAYOUT_SHOTS[layoutRef.current];
    const entries: Array<{ shotIndex: number; url: string }> = [];
    for (let index = 0; index < shotCount; index += 1) {
      const bucket = shotsRef.current.get(index);
      const own = bucket?.get(identity.id) ?? bucket?.values().next().value;
      if (!own) continue;
      entries.push({ shotIndex: index, url: URL.createObjectURL(own.blob) });
    }
    setReview((previous) => {
      for (const item of previous) URL.revokeObjectURL(item.url);
      return entries;
    });
  }, [identity.id]);

  const finalize = useCallback(
    async (boomerangFrames: ImageBitmap[] | null) => {
      try {
        setBusy("compose");
        const shotCount = LAYOUT_SHOTS[layoutRef.current];
        const order =
          expectedRef.current.length > 0 ? expectedRef.current : participantsRef.current.map((item) => item.peerId);
        const shots: Array<Record<string, { blob: Blob; width: number; height: number }>> = [];
        for (let index = 0; index < shotCount; index += 1) {
          const bucket = shotsRef.current.get(index);
          const record: Record<string, { blob: Blob; width: number; height: number }> = {};
          if (bucket) {
            for (const [peerId, captured] of bucket) {
              record[peerId] = { blob: captured.blob, width: captured.width, height: captured.height };
            }
          }
          shots.push(record);
        }

        const labels: Record<string, string> = {};
        for (const participant of participantsRef.current) labels[participant.peerId] = participant.name;

        const currentFrame = getFrame(frameIdRef.current);
        const image = await worker.compose({
          layout: layoutRef.current,
          tier: tierRef.current,
          frame: currentFrame,
          filter: filterRef.current,
          participantIds: order,
          participantLabels: labels,
          shots,
          watermark: limitsRef.current.watermark,
          roomCode: code,
          dateStamp: formatDateStamp(),
          longEdge: exportLongEdge(tierRef.current, order.length),
        });

        // --- Extra renditions offered through the QR / share sheet ---------
        // 1. one clean photo per jepretan (no strip frame)
        const perShot: Array<{ index: number; blob: Blob }> = [];
        for (let index = 0; index < shotCount; index += 1) {
          const bucket = shots[index];
          // A slot with no uploads would only render placeholder gradients, so
          // it is skipped instead of being published as a "photo".
          if (!bucket || Object.keys(bucket).length === 0) continue;
          try {
            const blob = await worker.composeShot({
              participantIds: order.filter((peerId) => Boolean(bucket[peerId])),
              photos: bucket,
              filter: filterRef.current,
              longEdge: 1440,
              background: currentFrame.paper,
              mime: "image/jpeg",
              quality: 0.9,
            });
            perShot.push({ index, blob });
          } catch {
            // a single failed still must not sink the whole session
          }
        }

        // 2. animated GIF + short transitions built from those stills. A single
        //    still cannot make a transition, so the clips are skipped and the
        //    gallery simply shows the framed photo + that one shot.
        let video6s: Blob | null = null;
        let gif: Blob | null = null;
        let slideshow: Blob | null = null;
        if (perShot.length >= 2) {
          const montageBase = {
            images: perShot.map((entry) => entry.blob),
            width: 1080,
            height: 1080,
            fps: 24,
          };
          try {
            video6s = await worker.buildMontage({
              ...montageBase,
              durationMs: 6000,
              format: "mp4",
              style: "gentle",
            });
          } catch (error) {
            console.warn("[finalize] video 6s skipped:", error);
          }
          try {
            gif = await worker.buildMontage({
              ...montageBase,
              durationMs: 5000,
              format: "gif",
              style: "fast",
            });
          } catch (error) {
            console.warn("[finalize] gif skipped:", error);
          }
          try {
            slideshow = await worker.buildMontage({
              ...montageBase,
              durationMs: 8000,
              format: "mp4",
              style: "fast",
            });
          } catch (error) {
            console.warn("[finalize] slideshow skipped:", error);
          }
        }

        let video: Blob | null = null;
        if (tierRef.current === "paid" && boomerangFrames && boomerangFrames.length >= 6) {
          try {
            video = await worker.encodeVideo(boomerangFrames, 12, true);
          } catch (error) {
            toast.warning(
              isCodecUnsupported(error)
                ? t("booth.boomerang.unsupported")
                : t("booth.boomerang.encodeFailed"),
            );
          }
        }

        setBusy("upload");
        const form = new FormData();
        form.append("code", code);
        form.append("image", new File([image], `firtwoall-photobooth-${code}.png`, { type: "image/png" }));
        if (video) form.append("video", new File([video], `firtwoall-photobooth-${code}.mp4`, { type: "video/mp4" }));
        perShot.forEach((entry) => {
          form.append(
            `variant:${shotVariantId(entry.index)}`,
            new File([entry.blob], `firtwoall-photobooth-${code}-shot-${entry.index + 1}.jpg`, {
              type: "image/jpeg",
            }),
          );
        });
        if (video6s) {
          form.append(
            `variant:${VIDEO_6S_VARIANT_ID}`,
            new File([video6s], `firtwoall-photobooth-${code}-6s.mp4`, { type: "video/mp4" }),
          );
        }
        if (gif) {
          form.append(
            `variant:${GIF_VARIANT_ID}`,
            new File([gif], `firtwoall-photobooth-${code}.gif`, { type: "image/gif" }),
          );
        }
        if (slideshow) {
          form.append(
            `variant:${SLIDESHOW_VARIANT_ID}`,
            new File([slideshow], `firtwoall-photobooth-${code}-slideshow.mp4`, { type: "video/mp4" }),
          );
        }

        const nextOutput = await uploadResult(form);
        const share = `${window.location.origin}/share/${nextOutput.token}`;
        setOutput(nextOutput);
        setShareUrl(share);
        setPhase("result");
        send({
          t: "result",
          token: nextOutput.token,
          shareUrl: share,
          imageUrl: nextOutput.imageUrl,
          videoUrl: nextOutput.videoUrl,
          expiresAt: nextOutput.expiresAt,
          variants: nextOutput.variants,
        });
        completeRoom();
      } catch (error) {
        toast.warning(error instanceof Error ? error.message : t("booth.compose.failed"));
      } finally {
        setBusy(null);
      }
    },
    [code, completeRoom, send, t, uploadResult, worker],
  );

  /** Runs every slot, then composes + uploads. Host only. */
  const runAll = useCallback(
    async () => {
      if (!hostRef.current || busyRef.current) return;
      const shotCount = LAYOUT_SHOTS[layoutRef.current];
      const order = participantsRef.current.map((participant) => participant.peerId);
      if (order.length > 0) expectedRef.current = order;
      setBusy("capture");
      setAwaitingResult(false);
      setReview((previous) => {
        for (const item of previous) URL.revokeObjectURL(item.url);
        return [];
      });
      boomerangActiveRef.current = tierRef.current === "paid";

      for (let index = 0; index < shotCount; index += 1) {
        setShotIndex(index);
        await runShot(index, false);
      }

      const frames = stopBoomerang();
      if (tierRef.current === "paid" && (!frames || frames.length < 6)) {
        toast.warning(t("booth.boomerang.hidden"));
      }
      buildReview();
      setBusy(null);
      await finalize(frames);
    },
    [buildReview, finalize, runShot, stopBoomerang, t],
  );

  const retakeShot = useCallback(
    async (index: number) => {
      if (!hostRef.current || busyRef.current) return;
      if (room && room.retakesUsed >= room.maxRetakes) {
        toast.warning(t("booth.retake.exhausted"));
        setPaywallOpen(true);
        return;
      }
      setBusy("capture");
      setReview((previous) => {
        for (const item of previous) URL.revokeObjectURL(item.url);
        return [];
      });
      if (room) {
        try {
          await retakeRoom();
        } catch {
          // Retake accounting failed; keep the shoot flow usable.
        }
      }
      expectedRef.current = participantsRef.current.map((participant) => participant.peerId);
      boomerangActiveRef.current = false;
      await runShot(index, true);
      buildReview();
      setBusy(null);
      await finalize(null);
    },
    [buildReview, finalize, retakeRoom, room, runShot, t],
  );

  /**
   * "Ulangi jepretan" from the result screen re-runs every slot. It has to
   * consume the same retake quota as the per-slot retake button, otherwise the
   * free tier could reshoot indefinitely from the result panel.
   */
  const retakeSession = useCallback(async () => {
    if (!hostRef.current || busyRef.current) return;
    if (room && room.retakesUsed >= room.maxRetakes) {
      toast.warning(t("booth.retake.exhausted"));
      setPaywallOpen(true);
      return;
    }
    if (room) {
      try {
        await retakeRoom();
      } catch {
        // Retake accounting failed; still allow the reshoot below.
      }
    }
    setOutput(null);
    setPhase("booth");
    await runAll();
  }, [room, retakeRoom, runAll, t]);

  // --------------------------------------------------------------- transitions
  const enterBooth = useCallback(() => {
    if (!isHost) {
      setSelfReady(true);
      markReady(identity.id);
      const host = hostIdRef.current;
      if (host) sendToRef.current(host, encodeDataText({ t: "ready", at: Date.now() }));
      return;
    }
    setPhase("booth");
    send({ t: "status", status: "active" });
    setReadyPeers((previous) => [...new Set([...previous, identity.id])]);
  }, [identity.id, isHost, markReady, send]);

  const leave = useCallback(() => {
    media.stop();
    router.push("/");
  }, [media, router]);

  const onUnlocked = useCallback(() => {
    void refreshRoom().then((next) => {
      if (!next) return;
      send({
        t: "tier",
        tier: next.tier,
        maxParticipants: next.maxParticipants,
        maxRetakes: next.maxRetakes,
        expiresAt: next.expiresAt,
      });
      setPaywallOpen(false);
    });
  }, [refreshRoom, send]);

  const switchCamera = useCallback(
    async (deviceId: string) => {
      const track = await media.switchCamera(deviceId);
      if (track) await webrtc.replaceVideoTrack(track);
    },
    [media, webrtc],
  );

  const toggleCamera = useCallback(() => {
    const track = media.stream?.getVideoTracks()[0];
    if (!track) {
      void media.request({ withAudio: micOn });
      setCameraOn(true);
      return;
    }
    track.enabled = !track.enabled;
    setCameraOn(track.enabled);
  }, [media, micOn]);

  const toggleMic = useCallback(() => {
    const track = media.stream?.getAudioTracks()[0];
    if (!track) {
      void media.request({ withAudio: true });
      setMicOn(true);
      return;
    }
    track.enabled = !track.enabled;
    setMicOn(track.enabled);
  }, [media]);

  const applyUvcControls = useCallback(
    async (next: UvcState) => {
      setUvc(next);
      const track = media.stream?.getVideoTracks()[0];
      if (track) await applyUvc(track, next);
    },
    [media.stream],
  );

  const changeName = useCallback(
    (value: string) => {
      const clean = value.slice(0, 18);
      setSelfName(clean);
      window.sessionStorage.setItem("pb:name", clean);
      webrtc.setSelfName(clean);
    },
    [webrtc],
  );

  const toggleMirror = useCallback(() => {
    const value = !mirroredRef.current;
    setMirrored(value);
    send({ t: "mirror", peerId: identity.id, mirrored: value });
  }, [identity.id, send]);

  useEffect(() => {
    return () => {
      for (const item of reviewRef.current) URL.revokeObjectURL(item.url);
    };
  }, []);

  // ---------------------------------------------------------------------- views
  if (loadingRoom) return <BoothSkeleton code={code} />;

  if (roomError || !room) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center justify-center gap-4 px-5 text-center">
        <CircleAlert className="h-7 w-7 text-destructive" aria-hidden />
        <h1 className="text-xl font-bold tracking-tight">{t("booth.error.title")}</h1>
        <p className="text-sm text-muted-foreground">{roomError ?? t("booth.error.fallback")}</p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Link href="/join">
            <Button variant="secondary">{t("booth.tryOtherCode")}</Button>
          </Link>
          <Link href="/create">
            <Button>{t("booth.createNew")}</Button>
          </Link>
        </div>
      </div>
    );
  }

  const shotCount = LAYOUT_SHOTS[layout];
  const busyLabel =
    busy === "capture"
      ? t("booth.busy.shot", { current: Math.min(shotIndex + 1, shotCount), total: shotCount })
      : busy === "compose"
        ? t("booth.busy.compose")
        : busy === "upload"
          ? t("booth.busy.upload")
          : null;

  return (
    <div className="min-h-dvh">
      <video ref={attachLocalVideo} autoPlay playsInline muted className="pointer-events-none fixed h-px w-px opacity-0" />

      <TopBar code={code} tier={tier} remaining={session.remaining} signalMode={signalMode} onLeave={leave} />

      {phase === "lobby" ? (
        <LobbyPanel
          room={room}
          code={code}
          shareUrl={`${window.location.origin}/room/${code}`}
          isHost={isHost}
          participants={lobbyParticipants}
          selfName={selfName}
          onName={changeName}
          mirrored={mirrored}
          onMirror={(value) => {
            setMirrored(value);
            send({ t: "mirror", peerId: identity.id, mirrored: value });
          }}
          stream={media.stream}
          cameraOn={cameraOn && Boolean(media.stream)}
          micOn={micOn}
          onToggleCamera={toggleCamera}
          onToggleMic={toggleMic}
          mediaError={media.error}
          requesting={media.permission === "requesting"}
          onRetryMedia={() => void media.request({ withAudio: true })}
          device={{
            cameras: media.devices.cameras,
            microphones: media.devices.microphones,
            cameraId: media.cameraId,
            microphoneId: media.microphoneId,
            resolution: media.resolution,
            onCamera: (deviceId) => void switchCamera(deviceId),
            onMicrophone: (deviceId) => void media.switchMicrophone(deviceId),
            onRefresh: () => void media.refreshDevices(),
          }}
          uvc={{
            enabled: media.supportsUvcControls,
            values: { zoom: uvc.zoom ?? 100, exposure: uvc.exposure ?? 120, whiteBalance: uvc.whiteBalance ?? 5200 },
            onChange: (values) => void applyUvcControls(values),
            locked: tier === "free",
            onUnlock: () => setPaywallOpen(true),
          }}
          backdrop={{
            presets: backdrop.presets,
            presetId: backdrop.presetId,
            enabled: backdrop.enabled,
            ready: backdrop.ready,
            loading: backdrop.loading,
            error: backdrop.error,
            locked: tier === "free",
            onToggle: (value) => backdrop.setEnabled(value),
            onPreset: (id) => backdrop.setPresetId(id),
            onUnlock: () => setPaywallOpen(true),
          }}
          remainingMs={session.remaining}
          expired={session.expired}
          onUnlock={() => setPaywallOpen(true)}
          onReady={enterBooth}
          ready={selfReady}
          waitingForHost={!isHost && selfReady}
        />
      ) : phase === "result" && output ? (
        <ResultPanel
          output={output}
          shareUrl={shareUrl}
          roomCode={code}
          isHost={isHost}
          retakeLabel={session.retakeLabel}
          canRetake={isHost}
          onRetake={() => {
            void retakeSession();
          }}
          onNewSession={() => {
            setOutput(null);
            setReview((previous) => {
              for (const item of previous) URL.revokeObjectURL(item.url);
              return [];
            });
            shotsRef.current.clear();
            setFilled(0);
            setSelfReady(false);
            setPhase("lobby");
            void refreshRoom();
            send({ t: "status", status: "waiting" });
          }}
          busy={busy !== null}
        />
      ) : (
        <>
          <div className="mx-auto grid w-full max-w-7xl gap-4 px-4 pb-28 pt-2 sm:px-6 lg:grid-cols-[1fr_360px] lg:pb-8">
            <div className="relative flex min-h-[52vh] items-center justify-center lg:sticky lg:top-4 lg:h-[calc(100dvh-7rem)] lg:min-h-0 lg:self-start">
              <div
                className="pointer-events-none absolute inset-6 -z-10 rounded-[3rem] bg-brand/20 blur-3xl dark:bg-brand/25"
                aria-hidden
              />
              <div
                className="pointer-events-none absolute -bottom-4 right-8 -z-10 size-52 rounded-full bg-lilac/25 blur-3xl"
                aria-hidden
              />

              <StagePreview
                sources={stageSources}
                frame={frame}
                layout={layout}
                participantCount={participants.length}
                tier={tier}
                watermark={limits.watermark}
                roomCode={code}
                dateStamp={formatDateStamp()}
                selfFeed={selfFeed}
                onCanvas={handleCanvas}
                className="max-h-[74vh] w-full"
              />

              {countdown.running && countdown.value !== null ? (
                <div className="pointer-events-none absolute inset-0 grid place-items-center">
                  <span
                    key={countdown.value}
                    className="animate-countdown font-display text-[26vw] font-extrabold leading-none text-primary [text-shadow:0_6px_30px_color-mix(in_oklab,var(--background)_90%,transparent)] sm:text-[14rem]"
                  >
                    {countdown.value}
                  </span>
                </div>
              ) : null}

              {busyLabel || awaitingResult ? (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pb-4">
                  <div className="surface-strong inline-flex items-center gap-2.5 rounded-full px-4 py-2 text-xs text-foreground/90">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    {busyLabel ?? t("booth.result.waitingHost")}
                  </div>
                </div>
              ) : null}

              {session.expired ? (
                <div className="absolute inset-0 grid place-items-center rounded-2xl bg-background/75 text-center backdrop-blur-md">
                  <div className="px-6">
                    <Timer className="mx-auto h-6 w-6 text-warn" />
                    <h2 className="mt-3 text-lg font-medium">{t("booth.session.expired.title")}</h2>
                    <p className="mt-1 max-w-xs text-sm text-muted-foreground">{t("booth.session.expired.body")}</p>
                    <Link href="/create" className="mt-4 inline-block">
                      <Button size="sm">{t("booth.session.expired.cta")}</Button>
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>

            <aside className="space-y-4">
              <div className="surface rounded-3xl p-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-medium">
                    <Users className="h-4 w-4 text-muted-foreground" />{" "}
                    {t("booth.participants", { current: participants.length, max: room.maxParticipants })}
                  </h2>
                  <span className={cn("text-[11px]", clock.samples > 0 ? "text-mint" : "text-muted-foreground")}>
                    {clock.samples > 0
                      ? t("booth.sync.ms", { ms: Math.round(clock.rtt / 2) })
                      : isHost
                        ? t("booth.sync.timeSource")
                        : t("booth.sync.pending")}
                  </span>
                </div>
                <ul className="mt-3 space-y-1.5">
                  {participants.map((participant) => (
                    <li key={participant.peerId} className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-mint" />
                        <span className="truncate text-foreground/90">
                          {participant.name}
                          {participant.peerId === identity.id ? t("booth.you") : ""}
                        </span>
                      </span>
                      {participant.isHost ? (
                        <span className="shrink-0 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                          {t("booth.role.host")}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={toggleMirror}
                    aria-pressed={mirrored}
                    className={cn(
                      "inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition",
                      mirrored
                        ? "border-primary/50 bg-primary/12 text-foreground"
                        : "border-border/70 bg-card/70 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden /> {t("booth.mirror")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setToolOpen((value) => !value)}
                    aria-pressed={toolOpen}
                    aria-expanded={toolOpen}
                    className={cn(
                      "inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition",
                      toolOpen
                        ? "border-primary/50 bg-primary/12 text-foreground"
                        : "border-border/70 bg-card/70 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden /> {t("booth.camera")}
                  </button>
                </div>

                {toolOpen ? (
                  <div className="mt-3 space-y-3 border-t border-border/30 pt-3">
                    <DevicePicker
                      cameras={media.devices.cameras}
                      microphones={media.devices.microphones}
                      cameraId={media.cameraId}
                      microphoneId={media.microphoneId}
                      resolution={media.resolution}
                      onCamera={(deviceId) => void switchCamera(deviceId)}
                      onMicrophone={(deviceId) => void media.switchMicrophone(deviceId)}
                      onRefresh={() => void media.refreshDevices()}
                    />
                    <UvcPanel
                      enabled={media.supportsUvcControls}
                      values={{
                        zoom: uvc.zoom ?? 100,
                        exposure: uvc.exposure ?? 120,
                        whiteBalance: uvc.whiteBalance ?? 5200,
                      }}
                      onChange={(values) => void applyUvcControls(values)}
                      locked={tier === "free"}
                      onUnlock={() => setPaywallOpen(true)}
                    />
                  </div>
                ) : null}
              </div>

              <div className="surface rounded-3xl p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-medium">
                    <Layers className="h-4 w-4 text-muted-foreground" /> {t("booth.frames.title")}
                  </h2>
                  {tier === "free" ? (
                    <button
                      type="button"
                      onClick={() => setPaywallOpen(true)}
                      className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.12em] text-pro hover:underline"
                    >
                      <Crown className="h-2.5 w-2.5" /> {t("booth.pass")}
                    </button>
                  ) : null}
                </div>
                <FramePicker
                  tier={tier}
                  layout={layout}
                  frameId={frameId}
                  filter={filter}
                  participantCount={participants.length}
                  onLayout={chooseLayout}
                  onFrame={chooseFrame}
                  onFilter={chooseFilter}
                  onUnlock={() => setPaywallOpen(true)}
                />
              </div>

              <div className="surface rounded-3xl p-4">
                <BackdropPicker
                  presets={backdrop.presets}
                  presetId={backdrop.presetId}
                  enabled={backdrop.enabled}
                  ready={backdrop.ready}
                  loading={backdrop.loading}
                  error={backdrop.error}
                  locked={tier === "free"}
                  onToggle={(value) => backdrop.setEnabled(value)}
                  onPreset={(id) => backdrop.setPresetId(id)}
                  onUnlock={() => setPaywallOpen(true)}
                />
              </div>
            </aside>
          </div>

          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border/60 bg-card/95 px-4 py-3 backdrop-blur-xl sm:px-6">
            <div className="mx-auto flex w-full max-w-7xl items-center gap-3">
              <div className="hidden min-w-0 flex-1 sm:block">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{t("booth.slots", { filled, total: shotCount })}</span>
                  <span>
                    {t("booth.retakeInfo", {
                      label: session.retakeLabel,
                      watermark: limits.watermark ? t("booth.watermark.on") : t("booth.watermark.off"),
                    })}
                  </span>
                </div>
                <Progress value={(filled / shotCount) * 100} className="mt-2" />
              </div>

              {isHost ? (
                <Button
                  size="lg"
                  className="w-full sm:w-auto"
                  disabled={busy !== null || !media.stream || session.expired}
                  onClick={() => void runAll()}
                >
                  <Aperture className="h-4.5 w-4.5" />
                  {busy
                    ? t("booth.button.processing")
                    : review.length > 0
                      ? t("booth.button.reshootAll")
                      : t("booth.button.start")}
                </Button>
              ) : (
                <div className="flex w-full items-center justify-center gap-2 text-xs text-muted-foreground sm:w-auto">
                  <Wifi className="h-3.5 w-3.5" /> {t("booth.waitingHostStart")}
                </div>
              )}
            </div>
          </div>

          {isHost && review.length > 0 && busy === null && !session.expired ? (
            <div className="fixed inset-x-0 bottom-16 z-10 px-4 sm:bottom-20">
              <div className="surface-strong mx-auto flex max-w-3xl flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
                  {review.map((item) => (
                    <div key={item.shotIndex} className="relative shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.url}
                        alt={t("booth.shot.alt", { n: item.shotIndex + 1 })}
                        className="h-16 w-12 rounded-lg object-cover ring-1 ring-border/60"
                      />
                      <button
                        type="button"
                        onClick={() => void retakeShot(item.shotIndex)}
                        className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-background transition hover:bg-primary/90"
                        aria-label={t("booth.shot.retakeAria", { n: item.shotIndex + 1 })}
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden />
                      </button>
                    </div>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void retakeShot(review[review.length - 1]?.shotIndex ?? 0)}
                  disabled={busy !== null}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> {t("booth.retake", { label: session.retakeLabel })}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}

      <PaywallModal open={paywallOpen} code={code} onClose={() => setPaywallOpen(false)} onUnlocked={onUnlocked} />

      {signalStatus === "error" ? (
        <div
          role="status"
          className="fixed left-4 top-16 z-30 inline-flex items-center gap-2 rounded-full bg-destructive px-3 py-1.5 text-[11px] font-semibold text-destructive-foreground shadow-lg"
        >
          <WifiOff className="h-3 w-3" aria-hidden /> {t("booth.signalLost")}
        </div>
      ) : null}
    </div>
  );
}

function TopBar({
  code,
  tier,
  remaining,
  signalMode,
  onLeave,
}: {
  code: string;
  tier: Tier;
  remaining: number;
  signalMode: "supabase" | "broadcast-channel";
  onLeave?: () => void;
}) {
  const { t } = useI18n();
  return (
    <header className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <div className="flex items-center gap-3">
        <Link href="/" aria-label={t("booth.home")}>
          <Logo compact />
        </Link>
        <div className="hidden items-center gap-2 sm:flex">
          <span className="rounded-lg border border-border/50 bg-secondary/30 px-2.5 py-1 font-mono text-xs tracking-[0.24em] text-foreground/85">
            {normalizeRoomCode(code)}
          </span>
          {tier === "paid" ? (
            <Pill tone="pro">
              <Crown className="h-2.5 w-2.5" /> {t("booth.pass")}
            </Pill>
          ) : (
            <Pill>{t("booth.free")}</Pill>
          )}
          {signalMode === "broadcast-channel" ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-warn">
              <Wifi className="h-2.5 w-2.5" /> {t("booth.demoLocal")}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Timer className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">{t("booth.sessionRemaining")}</span>
          <span className={cn("font-mono tabular-nums", remaining < 60000 && "font-semibold text-destructive")}>
            {formatClock(remaining)}
          </span>
        </span>
        {onLeave ? (
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border/60 px-3.5 text-[11px] font-semibold text-muted-foreground transition hover:border-destructive/40 hover:text-destructive"
          >
            <LogOut className="h-3 w-3" aria-hidden /> {t("booth.leave")}
          </button>
        ) : null}
      </div>
    </header>
  );
}
