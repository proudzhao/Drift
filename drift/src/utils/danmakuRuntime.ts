import type { AppConfig } from "../types/config";
import type {
  LiveMessage,
  LiveMessageSegment,
  LiveMotion,
  QueuedLiveMessage,
} from "../types/danmaku";

export const DANMAKU_FLUSH_INTERVAL_MS = 500;
export const MIN_TRACK_COUNT = 3;
export const TRACK_HEIGHT = 38;
export type LiveStage = { width: number; height: number; topOffset: number };

export function liveTrackCapacity(layout: { height: number; step: number }, contentHeight: number) {
  return Math.max(0, 1 + Math.floor((layout.height - contentHeight) / layout.step));
}

export function createLiveLayout(stage: LiveStage, fontSize: number) {
  const height = stage.width > 0 ? Math.max(0, stage.height - stage.topOffset) : 0;
  const step = Math.max(TRACK_HEIGHT, fontSize + 4);
  return { height, step, top: stage.topOffset, count: liveTrackCapacity({ height, step }, fontSize) };
}

export const GUARD_DURATION_MS = 6000;
export const GUARD_QUEUE_LIMIT = 3;

export function guardLaneCount(trackCount: number) {
  return Math.min(4, Math.ceil(trackCount / 2), trackCount - 1);
}

export const ONLINE_RANK_BAR_HEIGHT = 22;
export const MAX_PENDING_QUEUE = 200;
export const MAX_REQUEUE_ROUNDS = 6;
export const MAX_REQUEUE_LATENCY_MS = 3000;

export const MIN_LANE_GAP_PX = 120;
const EMOTE_RENDER_HEIGHT_RATIO = 1.55;
const EMOTE_RENDER_MAX_HEIGHT = 34;
const LARGE_EMOTE_RENDER_HEIGHT_RATIO = 2.4;
const LARGE_EMOTE_RENDER_MAX_HEIGHT = 52;
const EMOTE_FALLBACK_WIDTH_RATIO = 1.8;
const SEGMENT_GAP_PX = 2;
const SUPER_CHAT_HORIZONTAL_CHROME_PX = 44;
const SUPER_CHAT_BADGE_GAP_PX = 6;
const SUPER_CHAT_DEFAULT_SCROLL_DURATION_RATIO = 1.2;
const SUPER_CHAT_MAX_SCROLL_DURATION_SECONDS = 45;

type Density = AppConfig["appearance"]["density"];

export type DensityLimits = {
  maxItems: number;
  perFlush: number;
};

const DENSITY_PER_TRACK: Record<
  Density,
  { itemsPerTrack: number; perFlushPerTrack: number }
> = {
  low: { itemsPerTrack: 1.5, perFlushPerTrack: 0.2 },
  medium: { itemsPerTrack: 3.0, perFlushPerTrack: 0.5 },
  high: { itemsPerTrack: 5.0, perFlushPerTrack: 1.0 },
};

export function calculateTrackCount(
  windowHeight: number,
  hasOnlineRankCounts: boolean,
) {
  const availableHeight = Math.max(
    0,
    windowHeight - (hasOnlineRankCounts ? ONLINE_RANK_BAR_HEIGHT : 0),
  );
  return Math.max(MIN_TRACK_COUNT, Math.floor(availableHeight / TRACK_HEIGHT));
}

export function calcDensityLimits(
  density: Density,
  trackCount: number,
): DensityLimits {
  const cfg = DENSITY_PER_TRACK[density];
  return {
    maxItems: Math.max(
      Math.min(MIN_TRACK_COUNT, trackCount),
      Math.ceil(cfg.itemsPerTrack * trackCount),
    ),
    perFlush: Math.max(1, Math.ceil(cfg.perFlushPerTrack * trackCount)),
  };
}

export function estimateTextWidth(text: string, fontSize: number) {
  return Array.from(text).reduce((width, character) => {
    return width + (character.charCodeAt(0) <= 0x7f ? fontSize * 0.56 : fontSize);
  }, 0);
}

export function estimateMessageWidth(
  message: LiveMessage,
  fontSize: number,
  showUsername: boolean,
  showEmotes: boolean,
) {
  if (message.kind === "super_chat") {
    return estimateSuperChatWidth(message, fontSize, showUsername);
  }

  const usernameWidth =
    showUsername && message.user
      ? estimateTextWidth(`${message.user}: `, fontSize)
      : 0;
  const contentWidth =
    showEmotes && message.segments && message.segments.length > 0
      ? estimateSegmentsWidth(message.segments, fontSize)
      : estimateTextWidth(message.text, fontSize);
  const giftWidth = message.kind === "gift" && (message.giftIconUrl || message.giftId)
    ? Math.min(1.4 * fontSize, 34) + 0.6 * fontSize
    : 0;
  return Math.max(80, usernameWidth + contentWidth + giftWidth);
}

function estimateSuperChatWidth(
  message: LiveMessage,
  fontSize: number,
  showUsername: boolean,
) {
  const badgeText = message.superChatPrice
    ? `SC ¥${message.superChatPrice}`
    : "SC";
  const badgeWidth = estimateTextWidth(badgeText, fontSize * 0.72) + 12;
  const usernameWidth =
    showUsername && message.user
      ? estimateTextWidth(`${message.user}: `, fontSize)
      : 0;
  const textWidth = estimateTextWidth(message.text, fontSize);

  return Math.max(
    120,
    SUPER_CHAT_HORIZONTAL_CHROME_PX +
      badgeWidth +
      SUPER_CHAT_BADGE_GAP_PX +
      usernameWidth +
      textWidth,
  );
}

function estimateSegmentsWidth(segments: LiveMessageSegment[], fontSize: number) {
  return segments.reduce((width, segment, index) => {
    const gap = index > 0 ? SEGMENT_GAP_PX : 0;
    return width + gap + estimateSegmentWidth(segment, fontSize);
  }, 0);
}

export function estimateSegmentWidth(segment: LiveMessageSegment, fontSize: number) {
  if (segment.type === "text" || !segment.url) {
    return estimateTextWidth(segment.text, fontSize);
  }

  const renderedHeight = segment.isLarge
    ? Math.min(
        fontSize * LARGE_EMOTE_RENDER_HEIGHT_RATIO,
        LARGE_EMOTE_RENDER_MAX_HEIGHT,
      )
    : Math.min(fontSize * EMOTE_RENDER_HEIGHT_RATIO, EMOTE_RENDER_MAX_HEIGHT);
  if (segment.width && segment.height && segment.height > 0) {
    return (segment.width / segment.height) * renderedHeight;
  }
  return segment.isLarge
    ? renderedHeight
    : fontSize * EMOTE_FALLBACK_WIDTH_RATIO;
}

export function laneCooldownMs(width: number, durationSeconds: number) {
  const viewportWidth =
    typeof window === "undefined" ? 1280 : Math.max(1, window.innerWidth);
  const travelDistance = viewportWidth + width + 64;
  const pixelsPerMs = travelDistance / (durationSeconds * 1000);
  return Math.ceil((width + MIN_LANE_GAP_PX) / pixelsPerMs);
}

export function resolveSuperChatDurationMultiplier(price?: number) {
  if (price === undefined || !Number.isFinite(price) || price < 30) {
    return SUPER_CHAT_DEFAULT_SCROLL_DURATION_RATIO;
  }
  if (price >= 2000) return 2.25;
  if (price >= 1000) return 2;
  if (price >= 500) return 1.75;
  if (price >= 100) return 1.55;
  if (price >= 50) return 1.4;
  return 1.3;
}

export function createLiveMotion(
  viewport: number,
  width: number,
  fontSize: number,
  scrollDuration: number,
  scPrice?: number,
): LiveMotion {
  const distance = viewport + width + 64;
  const speed = (viewport + 12 * fontSize + 64) / scrollDuration;
  const duration = scPrice === undefined ? distance / speed : Math.min(
    distance / speed * resolveSuperChatDurationMultiplier(scPrice),
    SUPER_CHAT_MAX_SCROLL_DURATION_SECONDS,
  );
  return { fontSize, startX: viewport + 32, distance, duration, speed: distance / duration };
}

export type LiveFlight = {
  track: number;
  span?: number;
  height?: number;
  right: number;
  startedAt: number;
  speed: number;
};

export function nextLiveTrack(
  flights: Iterable<LiveFlight>,
  trackCount: number,
  motion: LiveMotion,
  now: number,
  cursor: number,
  span = 1,
) {
  if (trackCount <= 0) return { track: -1, at: Infinity };
  const available = Array<number>(trackCount).fill(now);
  const clearance = motion.startX - MIN_LANE_GAP_PX;
  for (const flight of flights) {
    const first = Math.max(0, flight.track - span + 1);
    const end = Math.min(trackCount, flight.track + (flight.span ?? 1));
    if (first >= end) continue;
    const exitAt = flight.startedAt + 1000 * flight.right / flight.speed;
    const safeAt = exitAt - 1000 * Math.max(0, clearance) / Math.max(motion.speed, flight.speed);
    for (let index = first; index < end; index++) {
      available[index] = Math.max(available[index], safeAt);
    }
  }
  let track = cursor % trackCount;
  for (let offset = 1; offset < trackCount; offset++) {
    const index = (cursor + offset) % trackCount;
    if (available[index] < available[track]) track = index;
  }
  return { track, at: available[track] };
}

export function ensureLaneAvailability(lanes: number[], trackCount: number) {
  if (lanes.length > trackCount) {
    lanes.length = trackCount;
  }

  while (lanes.length < trackCount) {
    lanes.push(0);
  }
}

export function findAvailableTrack(lanes: number[], now: number) {
  let selectedTrack: number | null = null;
  let oldestAvailability = Number.POSITIVE_INFINITY;

  lanes.forEach((availableAt, track) => {
    if (availableAt <= now && availableAt < oldestAvailability) {
      selectedTrack = track;
      oldestAvailability = availableAt;
    }
  });

  return selectedTrack;
}

export function isMessageTypeVisible(message: LiveMessage, config: AppConfig) {
  switch (message.kind) {
    case "gift":
      return config.messageDisplay.showGift;
    case "guard":
      return config.messageDisplay.showGuard;
    case "super_chat":
      return config.messageDisplay.showSuperChat;
    case "danmaku":
    default:
      return config.messageDisplay.showDanmaku;
  }
}

export function isProtectedMessage(
  message: Pick<
    QueuedLiveMessage,
    "kind" | "isSelf" | "followedUser" | "highlighted"
  >,
) {
  return (
    message.followedUser === true ||
    message.isSelf === true ||
    message.kind === "super_chat" ||
    message.kind === "guard" ||
    message.kind === "gift"
  );
}
