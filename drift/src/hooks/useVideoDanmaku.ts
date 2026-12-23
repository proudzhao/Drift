import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { DanmakuItem } from "../types/danmaku";
import type { RenderPerformance } from "../utils/renderPerformance";
import { VideoScheduler, type VideoFrame, type VideoSettings } from "../utils/videoScheduler";

const SAMPLE_TIMEOUT_MS = 1500;
type Status = VideoFrame["status"] | "stale";

export function useVideoDanmaku({
  metrics,
  enabled = true,
  command,
  settings,
  onFollowingChange,
}: {
  enabled?: boolean;
  metrics?: RenderPerformance;
  command: "start_video_danmaku_preview" | "start_video_danmaku_overlay";
  settings: VideoSettings;
  onFollowingChange?: (following: boolean) => void;
}) {
  const settingsRef = useRef(settings);
  useLayoutEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const [status, setStatus] = useState<Status>("disconnected");
  const [items, setItems] = useState<DanmakuItem[]>([]);
  const schedulerRef = useRef<VideoScheduler | null>(null);
  const pumpRef = useRef<(() => void) | null>(null);
  const startItem = useCallback((id: string, right: number) => {
    schedulerRef.current?.started(id, right, performance.now());
  }, []);
  const removeItem = useCallback((id: string) => {
    schedulerRef.current?.done(id);
    pumpRef.current?.();
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const scheduler = new VideoScheduler(metrics);
    schedulerRef.current = scheduler;
    let disposed = false;
    let sequence = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let wake: ReturnType<typeof setTimeout> | undefined;

    function pump() {
      clearTimeout(wake);
      const next = scheduler.advance(performance.now(), window.innerWidth, settingsRef.current);
      setItems(scheduler.items);
      if (Number.isFinite(next)) {
        wake = setTimeout(pump, Math.max(1, Math.ceil(next - performance.now())));
      }
    }
    pumpRef.current = pump;

    function reset(reason: Status) {
      clearTimeout(timeout);
      clearTimeout(wake);
      scheduler.clear();
      setItems(scheduler.items);
      setStatus(reason);
    }

    const listener = listen<VideoFrame>("video-danmaku-frame", ({ payload }) => {
      if (disposed || payload.sequence <= sequence) return;
      sequence = payload.sequence;
      clearTimeout(timeout);
      onFollowingChange?.(payload.status !== "disconnected" && payload.status !== "unavailable");
      setStatus(payload.status);
      scheduler.receive(payload, performance.now());
      if (payload.status === "playing") {
        timeout = setTimeout(() => reset("stale"), SAMPLE_TIMEOUT_MS);
      }
      pump();
    });
    void listener
      .then(() => {
        if (!disposed) return invoke(command);
      })
      .catch(() => {
        if (!disposed) {
          onFollowingChange?.(false);
          reset("unavailable");
        }
      });
    return () => {
      disposed = true;
      clearTimeout(timeout);
      clearTimeout(wake);
      schedulerRef.current = null;
      pumpRef.current = null;
      void listener.then((unlisten) => unlisten(), () => {});
    };
  }, [command, enabled, onFollowingChange, metrics]);

  const readLoad = () => schedulerRef.current?.readLoad(performance.now(), window.innerWidth, settingsRef.current)
    ?? { visible: 0, pending: 0, available: 0 };
  return { status, items, startItem, removeItem, readLoad };
}
