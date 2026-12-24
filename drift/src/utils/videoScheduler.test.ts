import { expect, test } from "vitest";
import { calcDensityLimits, MIN_LANE_GAP_PX } from "./danmakuRuntime";
import { VideoScheduler, type VideoFrame } from "./videoScheduler";
import { RenderPerformance } from "./renderPerformance";

const settings = { trackCount: 8, maxItems: 40, fontSize: 24, duration: 8 };
const sample: VideoFrame = {
  sequence: 1, revision: 1, status: "playing", positionMs: 0, rate: 1, due: [],
};

test("keeps the measured font for in-flight comments when switching fonts", () => {
  const scheduler = new VideoScheduler();
  scheduler.receive({ ...sample, due: [{ text: "one", positionMs: 0 }, { text: "two", positionMs: 500 }] }, 0);
  scheduler.advance(0, 1280, settings);
  scheduler.advance(500, 1280, { ...settings, fontFamily: "Test Font" });
  expect(scheduler.items.map(item => item.videoFontFamily)).toEqual(["system", "Test Font"]);
});

test("counts fixed video starts, stale drops and excludes pause clears", () => {
  const metrics = new RenderPerformance();
  metrics.active = true;
  const scheduler = new VideoScheduler(metrics);
  scheduler.receive({ ...sample, due: [
    { text: "late", positionMs: -2000 }, { text: "top", positionMs: 0, mode: 5 }, { text: "next", positionMs: 0 },
  ] }, 0);
  scheduler.advance(0, 1280, settings);
  expect(scheduler.readLoad(0, 1280, settings)).toEqual({ visible: 1, pending: 1, available: 7 });
  scheduler.started(scheduler.items[0].id, 0, 42);
  scheduler.receive({ ...sample, status: "paused" }, 100);
  expect(metrics.sample(1000, 60)).toMatchObject({ received: 3, started: 1, delay: 42, dropped: 50 });
});

test.each(["low", "medium", "high"] as const)("paces continuous batches at %s density", density => {
  const scheduler = new VideoScheduler();
  const { maxItems } = calcDensityLimits(density, settings.trackCount);
  const ends = new Map<string, number>();
  const starts: number[] = [];
  let wake = Infinity;
  for (let now = 250; now <= 24000; now++) {
    const frame = now % 250 === 0;
    if (frame) {
      const due = Array.from({ length: 5 }, (_, index) => ({
        text: "这是一条测试弹幕", positionMs: now - 200 + index * 50,
      }));
      scheduler.receive({ ...sample, sequence: now, positionMs: now, due }, now);
    }
    let freed = false;
    for (const [id, end] of ends) {
      if (end > now) continue;
      scheduler.done(id);
      ends.delete(id);
      freed = true;
    }
    if (!frame && !freed && now < wake) continue;
    wake = scheduler.advance(now, 1280, { ...settings, maxItems });
    expect(scheduler.items.length).toBeLessThanOrEqual(maxItems);
    for (const item of scheduler.items) {
      if (ends.has(item.id)) continue;
      ends.set(item.id, now + item.duration * 1000);
      starts.push(now);
      expect(now - item.createdAt).toBeLessThanOrEqual(1500);
    }
  }
  const gaps = starts.slice(1).map((time, index) => time - starts[index]);
  expect(starts[0]).toBe(250);
  expect(starts[starts.length - 1]).toBeGreaterThan(23300);
  expect(Math.min(...gaps)).toBeGreaterThan(0);
  expect(Math.max(...gaps)).toBeLessThan(700);
});

test("retains media spacing at double speed without inventing comments during silence", () => {
  const scheduler = new VideoScheduler();
  scheduler.receive({ ...sample, rate: 2, positionMs: 1000, due: [
    { positionMs: 0, text: "短" }, { positionMs: 1000, text: "这是一条更长的弹幕" },
  ] }, 0);
  scheduler.advance(0, 1280, settings);
  expect(scheduler.advance(499, 1280, settings)).toBe(500);
  expect(scheduler.items).toHaveLength(1);
  expect(scheduler.advance(500, 1280, settings)).toBe(Infinity);
  const [first, second] = scheduler.items;
  expect(first.motion!.speed).toBeCloseTo(second.motion!.speed);
  expect(first.duration).toBeLessThan(second.duration);
});

test("measured animation start and pauses shift the next safe same-lane entrance", () => {
  const scheduler = new VideoScheduler();
  const single = { ...settings, trackCount: 1, maxItems: 5 };
  const due = [{ positionMs: 0, text: "短" }];
  scheduler.receive({ ...sample, due }, 0);
  scheduler.advance(0, 1280, single);
  const { id, motion } = scheduler.items[0];
  scheduler.started(id, motion!.startX + 240, 50);
  scheduler.receive({ ...sample, status: "paused" }, 400);
  scheduler.receive({ ...sample, sequence: 2, due }, 2400);
  const safeAt = 2050 + (240 + MIN_LANE_GAP_PX) * 1000 / motion!.speed;
  expect(scheduler.advance(3500, 1280, single)).toBeCloseTo(safeAt);
  expect(scheduler.items).toHaveLength(1);
  scheduler.advance(Math.ceil(safeAt), 1280, single);
  expect(scheduler.items).toHaveLength(2);
});
