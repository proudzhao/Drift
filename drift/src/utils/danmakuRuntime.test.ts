import { expect, test } from "vitest";
import type { LiveMessage } from "../types/danmaku";
import {
  calculateTrackCount,
  createLiveLayout,
  liveTrackCapacity,
  createLiveMotion,
  estimateMessageWidth,
  nextLiveTrack,
  ONLINE_RANK_BAR_HEIGHT,
  TRACK_HEIGHT,
} from "./danmakuRuntime";

test("uses stage height after the rank bar and counts only rows that actually fit", () => {
  const stage = { width: 320, height: 138, topOffset: 4 };
  const layout = createLiveLayout(stage, 20);
  expect(layout).toMatchObject({ height: 134, step: 38, count: 4 });
  expect(liveTrackCapacity(layout, 48)).toBe(3);
  expect(createLiveLayout({ ...stage, height: 23 }, 20).count).toBe(0);
  const large = createLiveLayout(stage, 40);
  expect(large.step).toBeGreaterThanOrEqual(40);
  expect(liveTrackCapacity(large, 50)).toBe(2);
});

test("checks every occupied row in both directions, including a clipped predecessor", () => {
  const next = createLiveMotion(320, 80, 20, 12);
  const flight = { track: 1, span: 2, right: 1250, speed: 120, startedAt: 0 };
  expect(nextLiveTrack([flight], 3, next, 1000, 2).track).toBe(0);
  expect(nextLiveTrack([flight], 2, next, 1000, 0, 2).at).toBeGreaterThan(1000);
  expect(nextLiveTrack([], 0, next, 1000, 0).at).toBe(Infinity);
});

test("ordinary messages cross at one speed and SC uses its capped actual speed", () => {
  const motions = [120, 240, 600].map((width) => createLiveMotion(1136, width, 20, 12));
  expect(motions.map((motion) => motion.duration)).toEqual([11, 12, 15]);
  expect(motions.map((motion) => motion.speed)).toEqual([120, 120, 120]);
  expect(createLiveMotion(1136, 240, 20, 12, 1000).duration).toBe(24);
  expect(createLiveMotion(1136, 240, 20, 24, 2000)).toMatchObject({ duration: 45, speed: 32 });
});

test("reserves unstarted tracks and checks separation until every predecessor exits", () => {
  const next = createLiveMotion(1136, 240, 20, 12);
  const slow = { track: 0, right: 1440, speed: 60, startedAt: 0 };
  const fast = { track: 0, right: 1440, speed: 120, startedAt: 7000 };
  const blocked = { ...slow, track: 1, startedAt: Infinity };
  const occupied = [slow, fast, blocked];
  const ready = nextLiveTrack(occupied, 2, next, 7000, 0);
  expect(ready.track).toBe(0);
  expect(ready.at).toBeCloseTo(24000 - (1168 - 120) / 120 * 1000);
  expect(nextLiveTrack(occupied, 3, next, 7000, 0)).toEqual({ track: 2, at: 7000 });
  expect(nextLiveTrack([fast], 1, next, 7000, 0).at).toBeCloseTo(7000 + 392 / 120 * 1000);
  expect(nextLiveTrack([], 3, next, 0, 2)).toEqual({ track: 2, at: 0 });
});

function emoteMessage(isLarge: boolean, withDimensions = true): LiveMessage {
  return {
    id: isLarge ? "large" : "regular",
    kind: "danmaku",
    user: "",
    text: "表情",
    segments: [
      {
        type: "emote",
        text: "表情一",
        url: "https://example.test/one.png",
        ...(withDimensions ? { width: 162, height: 162 } : {}),
        isLarge,
      },
      {
        type: "emote",
        text: "表情二",
        url: "https://example.test/two.png",
        ...(withDimensions ? { width: 162, height: 162 } : {}),
        isLarge,
      },
    ],
  };
}

test("estimates marked large emotes at 52px without changing track height", () => {
  expect(estimateMessageWidth(emoteMessage(false), 24, false, true)).toBe(80);
  expect(estimateMessageWidth(emoteMessage(true), 24, false, true)).toBe(106);
  expect(estimateMessageWidth(emoteMessage(true, false), 24, false, true)).toBe(
    106,
  );
  expect(TRACK_HEIGHT).toBe(38);
});

test("reserves horizontal space before a gift icon loads", () => {
  const gift: LiveMessage = { id: "g", kind: "gift", user: "甲", text: "甲 送出 人气票 x2" };
  const plain = estimateMessageWidth(gift, 20, false, false);
  const withIcon = estimateMessageWidth({ ...gift, giftId: 34391 }, 20, false, false);
  expect(withIcon - plain).toBeGreaterThanOrEqual(28);
});

test.each([false, true])("fits two tracks at minimum height with rank bar: %s", (hasRankBar) => {
  const stage = {
    width: 320,
    height: 96 - (hasRankBar ? ONLINE_RANK_BAR_HEIGHT : 0),
    topOffset: hasRankBar ? 4 : 16,
  };
  const layout = createLiveLayout(stage, 20);
  expect(calculateTrackCount(96, hasRankBar)).toBe(2);
  expect(layout.count).toBe(2);
  expect(liveTrackCapacity(layout, 30)).toBe(2);
});

test("reserves one status row from horizontal track calculation", () => {
  expect(ONLINE_RANK_BAR_HEIGHT).toBe(22);
  expect(calculateTrackCount(160, false)).toBe(4);
  expect(calculateTrackCount(160, true)).toBe(3);
  expect(calculateTrackCount(220, true)).toBe(5);
});
