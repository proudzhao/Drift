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
  due: { positionMs: number; text: string }[];
};

type VideoState = {
  revision: number;
  status: Status | "stale";
  items: DanmakuItem[];
  lanes: number[];
};

type Action =
  | { type: "frame"; frame: Frame; settings: DisplaySettings }
  | { type: "timeout" }
  | { type: "unavailable" }
  | { type: "done"; id: string };

function emptyTracks() {
  return { items: [], lanes: [] };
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
  const { items, lanes } = frame.revision !== state.revision ? emptyTracks() : state;
  const next = { revision: frame.revision, status: frame.status, items, lanes };
  if (frame.status !== "playing" || frame.due.length === 0) return next;

  const newItems = [...items];
  const newLanes = [...lanes];
  ensureLaneAvailability(newLanes, settings.trackCount);
  for (const [index, { positionMs, text }] of frame.due.slice(0, settings.perFrame).entries()) {
    const track = findAvailableTrack(newLanes, frame.positionMs);
    if (track === null || newItems.length >= settings.maxItems) break;
    const message = { id: `${frame.sequence}-${index}`, kind: "danmaku" as const, text };
    const width = estimateMessageWidth({ ...message, user: "" }, settings.fontSize, false, false);
    newLanes[track] = frame.positionMs + laneCooldownMs(width, settings.duration) * frame.rate;
    newItems.push({
      ...message,
      track,
      createdAt: positionMs,
      duration: settings.duration,
      delay: 0,
    });
  }
  return { ...next, items: newItems, lanes: newLanes };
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
