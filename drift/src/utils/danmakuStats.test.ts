import { expect, test } from "vitest";
import type { LiveMessage } from "../types/danmaku";
import {
  appendScopedStats,
  buildScopedStatsSnapshots,
  createScopedStatsState,
  updateScopedOnline,
} from "./danmakuStats";

function statsMessage(
  roomId: number,
  user: string,
  text: string,
): LiveMessage & { sourceRoomId: number } {
  return {
    id: `${roomId}-${user}-${text}`,
    roomId,
    kind: "danmaku",
    user,
    text,
    sourceRoomId: roomId,
  };
}

test("keeps peak minutes and highest events beyond chart compression and recent rows", () => {
  const states = createScopedStatsState(100);
  const base = statsMessage(6, "首位", "加油");
  appendScopedStats(states, [base, base, base, { ...base, kind: "guard", guardLevel: 1 },
    { ...base, kind: "super_chat", superChatPrice: 500 }], 60_200);
  updateScopedOnline(states, [{ roomId: 6, count: 90 }, { roomId: 7, count: 10 }], 60_300);
  updateScopedOnline(states, [{ roomId: 6, count: 1 }], 60_400);
  const later = statsMessage(7, "另一位", "再来");
  for (let index = 0; index < 11; index++) {
    appendScopedStats(states, [{ ...later, kind: "guard", guardLevel: 1 },
      { ...later, kind: "super_chat", superChatPrice: 500 }], 120_200 + index);
  }
  const { all, byRoom } = buildScopedStatsSnapshots(states, 300 * 60_000);
  expect(all.trend).toMatchObject({ peakAt: 60_100, peakCount: 3, peakOnline: 100, stride: 4 });
  expect(byRoom[6].trend.peakOnline).toBe(90);
  expect(all.highestSC).toMatchObject({ timestamp: 60_200, price: 500, roomId: 6 });
  expect(all.highestGuard).toMatchObject({ timestamp: 60_200, level: 1, roomId: 6 });
  expect(all.sc.recent).not.toContainEqual(all.highestSC);
  expect(all.guards.recent).not.toContainEqual(all.highestGuard);
  expect(byRoom[7].highestSC?.user).toBe("另一位");
});

test("joins viewer totals by UID across rankings but not across selected rooms", () => {
  const states = createScopedStatsState(1);
  const base = { ...statsMessage(6, "同名", "加油"), senderUid: 10 };
  appendScopedStats(states, [base, { ...base, senderUid: 11, kind: "gift", giftCount: 99 },
    { ...base, user: "新名字", kind: "gift", giftCount: 5 },
    { ...base, sourceRoomId: 7, kind: "super_chat", superChatPrice: 30 },
    { ...base, kind: "guard", guardLevel: 3 }, { ...base, kind: "guard" }], 2);
  const { all, byRoom } = buildScopedStatsSnapshots(states, 3);
  const viewer = { key: 10, messages: 1, gifts: 5, amount: 30, guards: 1 };
  expect(all.topUsers[0].viewer).toEqual(viewer);
  expect(all.gifts.leaders[1].viewer).toEqual(viewer);
  expect(all.sc.leaders[0].viewer).toEqual(viewer);
  expect(byRoom[6].topUsers[0].viewer).toEqual({ ...viewer, amount: 0 });
});

test("samples only regular messages and carries known audience through quiet minutes without inventing zeroes", () => {
  const states = createScopedStatsState(100);
  const message = statsMessage(6, "甲", "加油");
  appendScopedStats(states, [message, { ...message, kind: "gift" }, { ...message, sourceRoomId: undefined }], 200);
  updateScopedOnline(states, [{ roomId: 6, count: 0 }, { roomId: 7, count: 30 }], 60_100);
  updateScopedOnline(states, [{ roomId: 6, count: 10 }], 180_100);
  updateScopedOnline(states, [], 240_100);
  const { all, byRoom } = buildScopedStatsSnapshots(states, 240_101);
  expect(all.trend.recent).toEqual([[2, null], [0, 30], [0, 30], [0, 10], [0, null]]);
  expect(byRoom[6].trend.recent).toEqual([[1, null], [0, 0], [0, 0], [0, 10], [0, null]]);
  expect(byRoom[7].trend.recent).toEqual([[0, null], [0, 30], [0, 30], [0, null], [0, null]]);
});

test("bounds long sessions, preserves partial groups and keeps the last hour at minute resolution", () => {
  const states = createScopedStatsState(0);
  const message = statsMessage(6, "甲", "加油");
  appendScopedStats(states, [message], 0);
  updateScopedOnline(states, [{roomId: 6, count: 10}], 0);
  updateScopedOnline(states, [{roomId: 6, count: 20}], 60_000);
  appendScopedStats(states, [message, message], 119 * 60_000);
  appendScopedStats(states, [message], 120 * 60_000);
  const { trend } = buildScopedStatsSnapshots(states, 120 * 60_000).all;
  expect(trend.recent).toHaveLength(60);
  expect(trend.recent.slice(-2)).toEqual([[2, 20], [1, 20]]);
  expect(trend.session).toHaveLength(61);
  expect(trend.session[0]).toEqual([0.5, 15]);
  expect(trend.session.slice(-2)).toEqual([[1, 20], [1, 20]]);
  const later = buildScopedStatsSnapshots(states, 365 * 86400_000).all.trend;
  expect(later.session.length).toBeLessThanOrEqual(120);
  expect(later.recent).toHaveLength(60);
  expect(later.recent[0]).toEqual([0, 20]);
});

test("ranks repeated phrases by occurrences and compares adjacent sliding minutes for rising words", () => {
  const states = createScopedStatsState(0);
  const original = { ...statsMessage(6, "甲", "加油"), senderUid: 1 };
  appendScopedStats(states, [original], 0);
  appendScopedStats(states, [{ ...original, user: "改名", text: " 加油 " }, original,
    { ...original, senderUid: 2, sourceRoomId: 7 }, { ...original, kind: "super_chat" }], 60_000);
  const { all, byRoom } = buildScopedStatsSnapshots(states, 60_000);
  expect(all.repeats).toEqual([{ name: "加油", users: 2, count: 4 }]);
  expect(all.rising).toEqual([{ name: "加油", count: 2 }]);
  expect(byRoom[6].repeats).toEqual([{ name: "加油", count: 3, users: 1 }]);
  expect(byRoom[6].rising).toEqual([]);
  expect(byRoom[7].repeats).toEqual([]);
  expect(buildScopedStatsSnapshots(states, 120_000).all.rising).toEqual([]);
  expect(buildScopedStatsSnapshots(states, 300_000).all.repeats[0].count).toBe(3);
  expect(buildScopedStatsSnapshots(states, 360_000).all.repeats).toEqual([]);
  expect(all.repeats[0].count).toBe(4);
});

test("builds independent room snapshots without changing the global total", () => {
  const states = createScopedStatsState(1);
  appendScopedStats(
    states,
    [
      statsMessage(6, "甲", "alpha"),
      statsMessage(7, "乙", "beta"),
      statsMessage(6, "甲", "gamma"),
    ],
    2,
  );

  const snapshots = buildScopedStatsSnapshots(states, 3);
  expect(snapshots.all.totalMessages).toBe(3);
  expect(snapshots.byRoom[6]?.totalMessages).toBe(2);
  expect(snapshots.byRoom[7]?.totalMessages).toBe(1);
});

test("keeps cumulative counts and expires only recent activity and regular danmaku words", () => {
  const states = createScopedStatsState(0);
  const message = { ...statsMessage(6, "观众", "海盐"), senderUid: 42 };
  appendScopedStats(states, [{ ...message, currentRoomFanMedal: "yes" }], 0);
  const before = buildScopedStatsSnapshots(states, 1).all;
  appendScopedStats(states, [
    { ...message, user: "改名", sourceRoomId: 7 },
    { ...message, senderUid: 43, currentRoomFanMedal: "no" },
    { ...message, kind: "super_chat", text: "排除" },
  ], 61_000);
  const after = buildScopedStatsSnapshots(states, 62_000).all;
  expect(before.topUsers[0]).toMatchObject({ name: "观众", count: 1 });
  expect(after).toMatchObject({ totalMessages: 4, lastMinuteMessages: 3, lastFiveMinuteMessages: 4,
    speakers: 2, medalSpeakers: 1, knownMedals: 2, topWords: [{ word: "海盐", count: 3 }] });
  expect(buildScopedStatsSnapshots(states, 370_000).all).toMatchObject({ totalMessages: 4,
    lastMinuteMessages: 0, lastFiveMinuteMessages: 0, topWords: [], speakers: 2 });
});

test("separates gifts, SC price tiers and guard levels without estimating missing amounts", () => {
  const states = createScopedStatsState(0);
  const message = statsMessage(6, "观众", "正文");
  appendScopedStats(states, [
    ...[30, 50, 100, 500, 1000, 2000, undefined].map(superChatPrice => ({ ...message, kind: "super_chat" as const, superChatPrice })),
    ...([1, 2, 3, 3] as const).map(guardLevel => ({ ...message, kind: "guard" as const, guardLevel })),
    { ...message, kind: "gift", giftName: "花", giftCount: 3 },
    { ...message, kind: "gift", giftName: "花", giftCount: 5 },
    { ...message, kind: "gift", giftName: "星", sourceRoomId: undefined },
  ], 2);
  const { all, byRoom } = buildScopedStatsSnapshots(states, 3);
  expect(all).toMatchObject({ mockCount: 1, speakers: 0, kindCounts: { super_chat: 7, gift: 3, guard: 4 },
    sc: { priced: 6, amount: 3680, highest: 2000, users: 1, tiers: [1, 1, 1, 1, 1, 1] },
    guards: { 1: { count: 1 }, 2: { count: 1 }, 3: { count: 2, users: 1 } },
    gifts: { count: 9, types: 2, users: 1 } });
  expect(all.sc.recent[0].price).toBeUndefined();
  expect(byRoom[6].gifts.popular).toMatchObject([{ name: "花", count: 8 }]);
});

test("keeps a bounded top ten and recent list as users overtake the leaders", () => {
  const states = createScopedStatsState(1);
  const messages = Array.from({ length: 15 }, (_, index) => ({ ...statsMessage(6, `用户${index}`, "文字"),
    kind: "super_chat" as const, superChatPrice: 50 }));
  appendScopedStats(states, [...messages, messages[14]], 2);
  const { sc } = buildScopedStatsSnapshots(states, 3).all;
  expect(sc.recent).toHaveLength(10);
  expect(sc.leaders).toHaveLength(10);
  expect(sc.leaders[0]).toMatchObject({ name: "用户14", count: 100 });
  appendScopedStats(states, [{ ...messages[8], superChatPrice: 200 }], 4);
  expect(buildScopedStatsSnapshots(states, 5).all.sc.leaders[0]).toMatchObject({ name: "用户8", count: 250 });
});
