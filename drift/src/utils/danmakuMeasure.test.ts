import { afterEach, expect, test, vi } from "vitest";
import type { DisplayMessageItem } from "../types/danmaku";
import { createDanmakuMeasure, displayParts } from "./danmakuMeasure";

const message: DisplayMessageItem = { id: "a", kind: "danmaku", user: "主播", text: "hi你好😀" };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("reserves capsule padding and heart space for followed ordinary live messages", () => {
  const measure = createDanmakuMeasure();
  const plain = measure(message, 20, true, false);
  const followed = measure({ ...message, followedUser: true }, 20, false, false);
  expect(followed.width - plain.width).toBeCloseTo(49, 0);
  expect(followed.height).toBe(30);
  expect(measure({ ...message, isSelf: true }, 32, false, false).height).toBe(36);
});

test("reserves one gift capsule with or without an icon and no extra follow heart", () => {
  const measure = createDanmakuMeasure();
  const gift = { ...message, kind: "gift" as const, giftName: "花", giftCount: 2 };
  const plain = measure(gift, 20, true, false);
  expect(plain).toEqual(measure({ ...message, highlighted: true }, 20, true, false));
  expect(measure({ ...gift, followedUser: true }, 20, false, false)).toEqual(plain);
  expect(measure({ ...gift, giftId: 1 }, 20, true, false).height).toBe(30);
  expect(measure(gift, 32, true, false).height).toBe(36);
});

test("uses separate canvas fonts for the source, forced username, SC price and body and bounds the cache", () => {
  const measureText = vi.fn(() => ({ width: 32.5 }));
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ measureText } as unknown as CanvasRenderingContext2D);
  const measure = createDanmakuMeasure();
  const sc = { ...message, kind: "super_chat" as const, sourceLabel: "粉丝牌", followedUser: true, superChatPrice: 30 };
  const result = measure(sc, 20, false, true);
  expect(result).toEqual({ width: 199, height: 30 });
  expect(measureText.mock.calls.flat()).toEqual(["粉丝牌", "SC ¥30", "主播:", "hi你好😀"]);
  measure(sc, 20, false, true);
  expect(measureText).toHaveBeenCalledTimes(4);
  measure(sc, 24, false, true);
  expect(measureText).toHaveBeenCalledTimes(8);
  for (let index = 0; index < 512; index++) measure({ ...message, text: String(index) }, 20, false, true);
  measure(sc, 20, false, true);
  expect(measureText).toHaveBeenCalledTimes(524);
});

test("caps long source labels at eight label em without increasing track height", () => {
  const measure = createDanmakuMeasure();
  const labeled = (sourceLabel: string) => measure({ ...message, sourceLabel }, 25, false, false);
  const plain = labeled("");
  const long = labeled("一个名字很长的直播间");
  expect(long).toEqual({ width: plain.width + 8 * 18 + 2, height: plain.height });
  expect(labeled("电台").width).toBeLessThan(long.width);
});

test("measures text using the selected family with a system fallback", () => {
  const context = { font: "", measureText: () => ({ width: 24 }) };
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  createDanmakuMeasure("Test Font")(message, 20, false, false);
  expect(context.font).toMatch(/^650 20px "Test Font", .*system-ui/);
});

test("splits gift names once, reserves icon space, and falls back without a canvas", () => {
  vi.stubGlobal("CanvasRenderingContext2D", undefined);
  const measure = createDanmakuMeasure();
  const gift = { ...message, kind: "gift" as const, giftId: 1, giftName: "花", giftCount: 2, text: "主播 送出 花 ×2" };
  expect(displayParts(gift, true, true)).toMatchObject({ username: "主播: ", text: "送出 花 ×2", gift: { before: "送出 " } });
  expect(displayParts(gift, false, true).gift?.before).toBe("主播 送出 ");
  expect(measure(gift, 20, true, false).width).toBeGreaterThan(measure({ ...gift, giftId: undefined }, 20, true, false).width);
  const mixed = { ...message, segments: [
    { type: "text" as const, text: "对" },
    { type: "emote" as const, text: "表情", url: "img", width: 2, height: 1, isLarge: true },
  ] };
  expect(measure(mixed, 20, false, true)).toEqual({ width: 118, height: 48 });
  expect(measure(mixed, 20, false, false)).toEqual({ width: 83, height: 20 });
});
