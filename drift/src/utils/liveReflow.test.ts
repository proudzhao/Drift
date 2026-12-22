import { expect, test, vi } from "vitest";
import type { DanmakuItem } from "../types/danmaku";
import { type LiveFlight } from "./danmakuRuntime";
import { reflowLiveItems } from "./liveReflow";

test("preserves an unchanged item on resize but updates it when the top offset moves", () => {
  const motion = { fontSize: 20, startX: 800, speed: 120, distance: 960, duration: 8 };
  const item: DanmakuItem = {
    id: "stable", track: 0, liveTop: 16, text: "正文", kind: "danmaku",
    createdAt: 0, delay: 0, duration: 8, motion,
  };
  const flights = new Map([[item.id, { track: 0, span: 1, speed: 120, right: 928, height: 20, startedAt: 0 }]]);
  const reflow = (top: number) => reflowLiveItems([item], flights,
    { height: 190, step: 38, count: 5, top }, 100, 20, vi.fn(), false).visible[0];
  expect(reflow(16)).toBe(item);
  expect(reflow(4)).toEqual({ ...item, liveTop: 4 });
});

test.each([60, 120])("checks future clearance before relocating a %i px/s follower", (speed) => {
  const items: DanmakuItem[] = [60, speed].map((velocity, track) => ({
    id: String(track), track, text: "SC", kind: "super_chat", createdAt: 0, delay: 0,
    motion: { fontSize: 20, startX: 800, speed: velocity, distance: 932, duration: 932 / velocity },
    duration: 932 / velocity,
  }));
  const flights = new Map<string, LiveFlight>(items.map(({ id, motion, track }) => [id, {
    track, speed: motion!.speed, right: 900, height: 30, span: 1,
    startedAt: track === 0 ? 0 : 8000 - 120000 / speed,
  }]));
  const measure = vi.fn();
  const { visible, paused } = reflowLiveItems(items, flights, { top: 4, height: 38, count: 1, step: 38 },
    8000, 20, measure, false);
  expect(measure).not.toHaveBeenCalled();
  if (speed === 60) {
    expect(visible.map((item) => item.track)).toEqual([0, 0]);
    expect(paused).toEqual([]);
  } else {
    expect(visible).toHaveLength(1);
    expect(paused[0].motion).toMatchObject({ startX: 680, speed, distance: 812 });
    expect(flights.has("1")).toBe(false);
  }
});
