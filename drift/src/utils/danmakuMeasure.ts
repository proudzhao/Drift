import type { DisplayMessageItem } from "../types/danmaku";
import { estimateSegmentWidth, estimateTextWidth } from "./danmakuRuntime";

export function displayParts(item: DisplayMessageItem, showUsername: boolean, showEmotes: boolean) {
  const username = (showUsername || item.followedUser) && item.user ? `${item.user}: ` : "";
  const prefix = `${item.user} `;
  const text = username && (item.kind === "gift" || item.kind === "guard") && item.text.startsWith(prefix)
    ? item.text.slice(prefix.length) : item.text;
  const gift = item.kind === "gift" && item.giftName && item.giftCount != null &&
    (item.giftIconUrl || item.giftId) ? {
      before: `${!username && item.user ? prefix : ""}送出 `,
      after: `${item.giftName} ×${item.giftCount}`,
    } : undefined;
  const badge = item.kind === "super_chat" ? (item.superChatPrice ? `SC ¥${item.superChatPrice}` : "SC") : "";
  const segments = !gift && !badge && showEmotes && item.segments?.length ? item.segments : undefined;
  return { username, text, gift, badge, segments };
}

export function createDanmakuMeasure() {
  const cache = new Map<string, number>();
  const context = typeof CanvasRenderingContext2D === "undefined"
    ? null : document.createElement("canvas").getContext("2d");
  const family = getComputedStyle(document.documentElement).fontFamily || "system-ui";

  function measureText(text: string, size: number, weight: number) {
    const font = `${weight} ${size}px ${family}`;
    const key = `${font}:${text}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    let width: number;
    if (context) {
      context.font = font;
      width = context.measureText(text).width;
    } else {
      width = estimateTextWidth(text, size);
    }
    if (cache.size >= 512) cache.delete(cache.keys().next().value!);
    cache.set(key, width);
    return width;
  }

  return function measure(item: DisplayMessageItem, size: number, showUsername: boolean, showEmotes: boolean) {
    const { username, text, gift, badge, segments } = displayParts(item, showUsername, showEmotes);
    const weight = badge ? 760 : item.kind === "guard" ? 750 : 650;
    const widths: number[] = [];
    let height = badge ? size + 10 : size;
    if (item.sourceLabel) {
      const labelSize = size * 0.66;
      widths.push(Math.min(8 * labelSize, measureText(item.sourceLabel, labelSize, 750) + labelSize * 0.84 + 2));
    }
    if (badge) widths.push(measureText(badge, size * 0.72, 800) + 12);
    if (username) widths.push(measureText(username.trimEnd(), size, 800));
    if (gift) {
      const icon = Math.min(1.4 * size, 34);
      height = Math.max(height, icon);
      widths.push(Math.max(measureText(text, size, weight),
        measureText(gift.before + gift.after, size, weight) + icon + 0.15 * size));
    } else if (segments) {
      for (const segment of segments) {
        if (segment.type === "emote" && segment.url) {
          height = Math.max(height, segment.isLarge ? Math.min(2.4 * size, 52) : Math.min(1.55 * size, 34));
          widths.push(estimateSegmentWidth(segment, size));
        } else {
          widths.push(measureText(segment.text, size, weight));
        }
      }
    } else {
      widths.push(measureText(text, size, weight));
    }
    const gap = badge ? 6 : 2;
    const width = widths.reduce((sum, value) => sum + value, 0) + gap * (widths.length - 1) + (badge ? 21 : 0);
    return { width: Math.ceil(width), height: Math.ceil(height) };
  };
}
