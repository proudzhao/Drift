import type { DisplayMessageItem, HighlightRange } from "../types/danmaku";
import { danmakuFont } from "./danmakuAppearance";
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
  const ranges = item.kind === "danmaku" ? item.highlight?.ranges : undefined;
  const marks = ranges && (!segments || segments.map(segment => segment.text).join("") === text)
    ? ranges : undefined;
  return { username, text, gift, badge, segments, marks };
}

export function splitHighlights(text: string, marks: HighlightRange[], offset: number) {
  const parts: { text: string; color?: string }[] = [];
  let cursor = 0;
  for (const range of marks) {
    if (range.end <= offset) continue;
    if (range.start >= offset + text.length) break;
    const start = Math.max(0, range.start - offset);
    if (start > cursor) parts.push({ text: text.slice(cursor, start) });
    cursor = range.end - offset;
    parts.push({ text: text.slice(start, cursor), color: range.color });
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}

export function createDanmakuMeasure(fontFamily = "system") {
  const cache = new Map<string, number>();
  const context = typeof CanvasRenderingContext2D === "undefined"
    ? null : document.createElement("canvas").getContext("2d");
  const family = danmakuFont(fontFamily);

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
    const { username, text, gift, badge, segments, marks } = displayParts(item, showUsername, showEmotes);
    const weight = badge ? 760 : item.kind === "guard" ? 750 : 650;
    const highlightedDanmaku = item.kind === "danmaku" && (item.followedUser || item.highlighted || item.isSelf);
    const capsule = item.kind === "gift" || highlightedDanmaku;
    const bodyWidth = (value: string, offset: number) => marks
      ? splitHighlights(value, marks, offset).reduce((sum, part) => sum + measureText(part.text, size, part.color ? 800 : weight), 0)
      : measureText(value, size, weight);
    const widths: number[] = [];
    let height = badge ? size + 10 : size;
    if (item.kind === "gift") height = Math.max(height, Math.min(size * 1.5, 36));
    if (item.sourceLabel) {
      const labelSize = size * 0.72;
      widths.push(Math.min(8 * labelSize, measureText(item.sourceLabel, labelSize, 600) + labelSize * 1.2));
    }
    if (badge) widths.push(measureText(badge, size * 0.72, 800) + 12);
    if (username) widths.push(measureText(username.trimEnd(), size, 800) + (highlightedDanmaku && item.followedUser ? 1.1 * size : 0));
    if (gift) {
      const icon = Math.min(1.4 * size, 34);
      height = Math.max(height, icon);
      widths.push(Math.max(measureText(text, size, weight),
        measureText(gift.before + gift.after, size, weight) + icon + 0.15 * size));
    } else if (segments) {
      let offset = 0;
      for (const segment of segments) {
        if (segment.type === "emote" && segment.url) {
          height = Math.max(height, segment.isLarge ? Math.min(2.4 * size, 52) : Math.min(1.55 * size, 34));
          widths.push(estimateSegmentWidth(segment, size));
        } else {
          widths.push(bodyWidth(segment.text, offset));
        }
        offset += segment.text.length;
      }
    } else {
      widths.push(bodyWidth(text, 0));
    }
    const gap = badge ? 6 : 2;
    const width = widths.reduce((sum, value) => sum + value, 0) + gap * (widths.length - 1) + (badge ? 21 : 0);
    const paddingY = highlightedDanmaku ? Math.max(2, Math.min((36 - size) / 2, size * 0.23)) : 0;
    return { width: Math.ceil(width + (capsule ? 1.36 * size : 0)), height: Math.ceil(height + paddingY * 2) };
  };
}
