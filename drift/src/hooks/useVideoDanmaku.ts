import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { DanmakuItem } from "../types/danmaku";
import {
  ensureLaneAvailability,
  estimateMessageWidth,
  findAvailableTrack,
  laneCooldownMs,
} from "../utils/danmakuRuntime";
const SAMPLE_TIMEOUT_MS = 1500;
const MAX_PENDING = 96;
const MAX_LAG_MS = 1500;
type Status = "disconnected" | "waiting" | "playing" | "paused" | "buffering" | "unavailable";

type DisplaySettings = {
  trackCount: number;
  maxItems: number;
  perFrame: number;
  fontSize: number;
  duration: number;
};

type Frame = {
  sequence: number;
  revision: number;
  status: Status;
  positionMs: number;
  rate: number;
  due: { positionMs: number; text: string; mode?: number }[];
};

type VideoState = {
  revision: number;
  status: Status | "stale";
  items: DanmakuItem[];
  lanes: number[];
  pending: Frame["due"];
};

type Action =
  | { type: "frame"; frame: Frame; settings: DisplaySettings }
  | { type: "timeout" }
  | { type: "unavailable" }
  | { type: "done"; id: string };

function emptyTracks(): Pick<VideoState, "items" | "lanes" | "pending"> {
  return { items: [], lanes: [], pending: [] };
}

function update(state: VideoState, action: Action): VideoState {
  if (action.type === "done") {
    return { ...state, items: state.items.filter((item) => item.id !== action.id) };
  }
  if (action.type !== "frame") {
    return {
      ...state,
      ...emptyTracks(),
      status: action.type === "timeout" ? "stale" : "unavailable",
    };
  }
  const { frame, settings } = action;
  const { items, lanes, pending } = frame.revision !== state.revision ? emptyTracks() : state;
  const next = { revision: frame.revision, status: frame.status, items, lanes, pending };
  if (frame.status !== "playing") return { ...next, pending: [] };
  if (!frame.due.length && !pending.length) return next;

  const newItems = [...items];
  const newLanes = [...lanes];
  ensureLaneAvailability(newLanes, settings.trackCount);
  const backlog: Frame["due"] = [];
  const candidates = pending.concat(frame.due).filter(
    item => frame.positionMs - item.positionMs <= MAX_LAG_MS * frame.rate,
  ).slice(-MAX_PENDING);
  const occupied = new Map(newItems.map(item => [item.track % settings.trackCount, item.videoPlacement]));
  for (const [index, candidate] of candidates.entries()) {
    const { positionMs, text, mode } = candidate;
    const fixed = mode === 4 || mode === 5;
    const videoPlacement = mode === 4 ? "bottom" : mode === 5 ? "top" : mode === 6 ? "reverse" : undefined;
    if (newItems.length >= settings.maxItems || newItems.length - items.length >= settings.perFrame) {
      backlog.push(candidate);
      continue;
    }
    const available = newLanes.map((ready, lane) => {
      if (!occupied.has(lane)) return 0;
      return !fixed && occupied.get(lane) === videoPlacement ? ready : Infinity;
    });
    if (mode === 4) available.reverse();
    const selected = findAvailableTrack(available, frame.positionMs);
    if (selected === null) {
      backlog.push(candidate);
      continue;
    }
    const track = mode === 4 ? settings.trackCount - 1 - selected : selected;
    occupied.set(track, videoPlacement);
    const message = { id: `${frame.sequence}-${index}`, kind: "danmaku" as const, text };
    const width = estimateMessageWidth({ ...message, user: "" }, settings.fontSize, false, false);
    newLanes[track] = frame.positionMs + laneCooldownMs(width, settings.duration) * frame.rate;
    newItems.push({
      ...message,
      videoPlacement,
      track,
      createdAt: positionMs,
      duration: fixed ? Math.min(4, settings.duration) : settings.duration,
      delay: 0,
    });
  }
  return { ...next, items: newItems, lanes: newLanes, pending: backlog };
}

export function useVideoDanmaku({
  enabled = true,
  command,
  settings,
  onFollowingChange,
}: {
  enabled?: boolean;
  command: "start_video_danmaku_preview" | "start_video_danmaku_overlay";
  settings: DisplaySettings;
  onFollowingChange?: (following: boolean) => void;
}) {
  const settingsRef = useRef(settings);
  useLayoutEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const [state, dispatch] = useReducer(update, {
    revision: 0,
    status: "disconnected",
    ...emptyTracks(),
  });
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let sequence = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const listener = listen<Frame>("video-danmaku-frame", ({ payload }) => {
      if (disposed || payload.sequence <= sequence) return;
      sequence = payload.sequence;
      clearTimeout(timeout);
      onFollowingChange?.(payload.status !== "disconnected" && payload.status !== "unavailable");
      dispatch({ type: "frame", frame: payload, settings: settingsRef.current });
      if (payload.status === "playing") {
        timeout = setTimeout(() => dispatch({ type: "timeout" }), SAMPLE_TIMEOUT_MS);
      }
    });
    void listener
      .then(() => {
        if (!disposed) return invoke(command);
      })
      .catch(() => {
        if (!disposed) {
          onFollowingChange?.(false);
          dispatch({ type: "unavailable" });
        }
      });
    return () => {
      disposed = true;
      clearTimeout(timeout);
      void listener.then((unlisten) => unlisten(), () => {});
    };
  }, [command, enabled, onFollowingChange]);

  return {
    ...state,
    removeItem: (id: string) => dispatch({ type: "done", id }),
  };
}
