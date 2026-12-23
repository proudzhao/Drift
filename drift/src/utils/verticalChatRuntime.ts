import type { AppearanceConfig, VerticalOverflowPolicy } from "../types/config";
import type { QueuedLiveMessage } from "../types/danmaku";
import type { VerticalSpeedMultiplier } from "../types/verticalFlow";
import { isProtectedMessage } from "./danmakuRuntime";

export const VERTICAL_REALTIME_NORMAL_LIMIT = 200;
export const VERTICAL_QUEUE_HARD_LIMIT = 2_000;
export const VERTICAL_EXPIRY_MS = 3_000;

const BASE_INTERVAL_MS: Record<AppearanceConfig["density"], number> = {
  low: 500,
  medium: 250,
  high: 125,
};

type PaceInput = {
  density: AppearanceConfig["density"];
  policy: VerticalOverflowPolicy;
  waitingMs: number;
  backlog: number;
  arrivalsPerSecond: number;
  visibleRows: number;
  previous: number;
  elapsedMs: number;
};

export function verticalSpeedMultiplier(input: PaceInput): VerticalSpeedMultiplier {
  const { policy, density, waitingMs, backlog, previous, elapsedMs } = input;
  if (!backlog) return 1;
  const baseRate = 1000 / BASE_INTERVAL_MS[density];
  let target: number;
  if (policy === "realtime") {
    const lateSeconds = Math.max(0, waitingMs / 1000 - 1);
    target = Math.min(4, 1 + lateSeconds + Math.max(0, lateSeconds - 1));
  } else {
    const queueSeconds = backlog / baseRate;
    const sustained = Math.min(queueSeconds / 2, input.arrivalsPerSecond / baseRate);
    const pressure = Math.max(0, (waitingMs / 1000 - 1) / 4, (queueSeconds - 1) / 5, sustained - 1);
    const readable = Math.max(1, input.visibleRows / baseRate);
    const catchUp = Math.max(0, waitingMs / 1000 - 5) / 4;
    target = Math.min(8, 1 + pressure, readable + catchUp + 0.5);
  }
  const timeConstant = target < previous ? 900 : policy === "realtime" ? 260 : 650;
  const blend = 1 - Math.exp(-Math.min(250, Math.max(0, elapsedMs)) / timeConstant);
  return previous + (target - previous) * blend;
}

export function verticalWaitMs(queue: QueuedLiveMessage[], now: number) {
  return queue.length ? Math.max(0, now - queue[0].queuedAt) : 0;
}

export function expireVerticalMessages(queue: QueuedLiveMessage[], now: number) {
  if (verticalWaitMs(queue, now) < VERTICAL_EXPIRY_MS) return 0;
  let kept = 0;
  for (const message of queue) {
    if (now - message.queuedAt < VERTICAL_EXPIRY_MS || isProtectedMessage(message)) {
      queue[kept++] = message;
    }
  }
  const expired = queue.length - kept;
  queue.length = kept;
  return expired;
}

export function verticalIntervalMs(
  density: AppearanceConfig["density"],
  multiplier: VerticalSpeedMultiplier,
) {
  return Math.ceil(BASE_INTERVAL_MS[density] / multiplier);
}

export function takeVerticalMessages(
  queue: QueuedLiveMessage[],
  limit: number,
) {
  return queue.splice(0, Math.max(0, limit));
}

export function enqueueVerticalMessages(
  queue: QueuedLiveMessage[],
  messages: QueuedLiveMessage[],
  policy: VerticalOverflowPolicy,
) {
  for (const message of messages) queue.push(message);
  const normalLimit = policy === "realtime" ? VERTICAL_REALTIME_NORMAL_LIMIT : VERTICAL_QUEUE_HARD_LIMIT;
  if (queue.length <= normalLimit) return 0;
  let normalCount = 0;
  for (const message of queue) {
    if (!isProtectedMessage(message)) normalCount++;
  }
  const dropped = Math.max(0, normalCount - normalLimit, queue.length - VERTICAL_QUEUE_HARD_LIMIT);
  if (!dropped) return 0;
  let removeNormal = Math.min(normalCount, dropped);
  let removeProtected = dropped - removeNormal;
  let kept = 0;
  for (const message of queue) {
    if (!isProtectedMessage(message) && removeNormal) removeNormal--;
    else if (isProtectedMessage(message) && removeProtected) removeProtected--;
    else queue[kept++] = message;
  }
  queue.length = kept;
  return dropped;
}
