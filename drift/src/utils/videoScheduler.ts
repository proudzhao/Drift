import type { DanmakuItem } from "../types/danmaku";
import { createDanmakuMeasure } from "./danmakuMeasure";
import { createLiveMotion, MIN_LANE_GAP_PX, nextLiveTrack, trackReadyTimes, type LiveFlight } from "./danmakuRuntime";
import type { RenderPerformance } from "./renderPerformance";

const MAX_PENDING = 96;
const MAX_LAG_MS = 1500;

export type VideoSettings = {
  trackCount: number;
  maxItems: number;
  fontSize: number;
  fontFamily?: string;
  duration: number;
};

export type VideoFrame = {
  sequence: number;
  revision: number;
  status: "disconnected" | "waiting" | "playing" | "paused" | "buffering" | "unavailable";
  positionMs: number;
  rate: number;
  due: { positionMs: number; text: string; mode?: number }[];
};

type Pending = {
  id: string;
  text: string;
  positionMs: number;
  placement: DanmakuItem["videoPlacement"];
  readyAt: number;
  queuedAt: number;
  expiresAt: number;
};

export class VideoScheduler {
  constructor(private readonly metrics?: RenderPerformance) {}
  private starting = new Map<string, number>();
  items: DanmakuItem[] = [];
  private pending: Pending[] = [];
  private flights = new Map<string, LiveFlight>();
  private fontFamily = "system";
  private measure = createDanmakuMeasure(this.fontFamily);
  private revision = 0;
  private cursor = 0;
  private nextAt = 0;
  private pausedAt?: number;

  clear() {
    this.starting.clear();
    this.items = [];
    this.pending = [];
    this.flights.clear();
    this.cursor = this.nextAt = 0;
    this.pausedAt = undefined;
  }

  receive(frame: VideoFrame, now: number) {
    if (frame.revision !== this.revision || frame.status === "disconnected" || frame.status === "unavailable") {
      this.clear();
      this.revision = frame.revision;
    }
    if (frame.status !== "playing") {
      this.pausedAt ??= now;
      this.pending = [];
      return;
    }
    if (this.pausedAt !== undefined) {
      const pause = now - this.pausedAt;
      this.nextAt += pause;
      for (const flight of this.flights.values()) flight.startedAt += pause;
      this.pausedAt = undefined;
    }
    const { positionMs, rate, due } = frame;
    const oldest = positionMs - MAX_LAG_MS * rate;
    const before = this.pending.length;
    this.pending = this.pending.filter(item => item.positionMs >= oldest);
    if (this.metrics?.active) {
      this.metrics.receive(due.length);
      this.metrics.drop(before - this.pending.length + due.filter(item => item.positionMs < oldest).length);
    }
    const first = due.find(item => item.positionMs >= oldest);
    if (!first) return;
    due.forEach((item, index) => {
      if (item.positionMs < oldest) return;
      const { mode } = item;
      this.pending.push({
        id: `${frame.sequence}-${index}`,
        text: item.text,
        positionMs: item.positionMs,
        placement: mode === 4 ? "bottom" : mode === 5 ? "top" : mode === 6 ? "reverse" : undefined,
        readyAt: now + (item.positionMs - first.positionMs) / rate,
        queuedAt: now,
        expiresAt: now + MAX_LAG_MS - (positionMs - item.positionMs) / rate,
      });
    });
    if (this.pending.length > MAX_PENDING) {
      this.metrics?.drop(this.pending.length - MAX_PENDING);
      this.pending = this.pending.slice(-MAX_PENDING);
    }
  }

  started(id: string, right: number, now: number) {
    const queuedAt = this.starting.get(id);
    if (queuedAt !== undefined) {
      this.metrics?.start(now - queuedAt);
      this.starting.delete(id);
    }
    const flight = this.flights.get(id);
    if (flight) {
      flight.right = right;
      flight.startedAt = this.pausedAt ?? now;
    }
  }

  done(id: string) {
    this.starting.delete(id);
    this.flights.delete(id);
    this.items = this.items.filter(item => item.id !== id);
  }

  private occupied(trackCount: number, placement?: Pending["placement"]) {
    return this.items.map(item => {
      const flight = this.flights.get(item.id);
      if (flight && item.videoPlacement === placement) return flight;
      const track = item.motion ? item.track : item.track % trackCount;
      return {
        track: placement === "bottom" ? trackCount - 1 - track : track,
        startedAt: Infinity, right: 0, speed: 1,
      };
    });
  }

  readLoad(now: number, viewport: number, settings: VideoSettings) {
    const { trackCount, fontSize, duration } = settings;
    const motion = createLiveMotion(viewport, 0, fontSize, duration);
    const time = this.pausedAt ?? now;
    const times = trackReadyTimes(this.occupied(trackCount), trackCount, motion, time);
    return { visible: this.items.length, pending: this.pending.length, available: times.filter(at => at <= time).length };
  }

  advance(now: number, viewport: number, settings: VideoSettings): number {
    const { trackCount, maxItems, fontSize, fontFamily = "system", duration } = settings;
    if (this.fontFamily !== fontFamily) {
      this.fontFamily = fontFamily;
      this.measure = createDanmakuMeasure(fontFamily);
    }
    const before = this.pending.length;
    this.pending = this.pending.filter(item => item.expiresAt >= now);
    this.metrics?.drop(before - this.pending.length);
    if (!this.pending.length || this.items.length >= maxItems) return Infinity;
    if (now < this.nextAt) return this.nextAt;

    let wakeAt = Infinity;
    const checked = new Set<Pending["placement"]>();
    for (const [index, candidate] of this.pending.entries()) {
      const { placement, readyAt, id, text, positionMs } = candidate;
      if (readyAt > now) {
        wakeAt = Math.min(wakeAt, readyAt);
        continue;
      }
      if (checked.has(placement)) continue;
      checked.add(placement);
      const fixed = placement === "top" || placement === "bottom";
      const message = { id, text, kind: "danmaku" as const };
      const width = fixed ? 0 : this.measure(message, fontSize, false, false).width;
      const motion = createLiveMotion(viewport, width, fontSize, duration);
      const flights = this.occupied(trackCount, placement);
      const slot = nextLiveTrack(flights, trackCount, motion, now, fixed ? 0 : this.cursor);
      if (slot.at > now) {
        wakeAt = Math.min(wakeAt, slot.at);
        continue;
      }
      const track = placement === "bottom" ? trackCount - 1 - slot.track : slot.track;
      const seconds = fixed ? Math.min(4, duration) : motion.duration;
      this.pending.splice(index, 1);
      if (this.metrics?.active) this.starting.set(id, candidate.queuedAt);
      this.items = [...this.items, {
        ...message, track, videoPlacement: placement, createdAt: positionMs,
        videoFontFamily: fontFamily,
        motion: fixed ? undefined : motion, duration: seconds, delay: 0,
      }];
      if (!fixed) {
        this.flights.set(id, { track, right: motion.startX + width, speed: motion.speed, startedAt: now });
        this.cursor = (track + 1) % trackCount;
      }
      const laneInterval = fixed ? 0 : (width + MIN_LANE_GAP_PX) / motion.speed / trackCount;
      const interval = Math.min(Math.max(seconds / maxItems, laneInterval), duration / trackCount);
      this.nextAt = now + 1000 * interval;
      return this.pending.length ? this.nextAt : Infinity;
    }
    return wakeAt;
  }
}
