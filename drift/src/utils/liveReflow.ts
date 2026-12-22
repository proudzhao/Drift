import type { DanmakuItem, LiveMotion } from "../types/danmaku";
import {
  type createLiveLayout,
  isProtectedMessage,
  type LiveFlight,
  liveTrackCapacity,
  MIN_LANE_GAP_PX,
} from "./danmakuRuntime";

export function resizeMotion(motion: LiveMotion, width: number, fontSize: number, startX = motion.startX) {
  const distance = startX + width + 32;
  return { ...motion, startX, fontSize, distance, duration: distance / motion.speed };
}

type Position = { left: number; right: number; speed: number; track: number; span: number };

function canShareRow(first: Position, second: Position) {
  const [front, back] = first.left < second.left ? [first, second] : [second, first];
  const gap = back.left - front.right;
  const closing = Math.max(0, back.speed - front.speed) * front.right / front.speed;
  return gap - closing >= MIN_LANE_GAP_PX;
}

export function reflowLiveItems(
  items: DanmakuItem[],
  flights: Map<string, LiveFlight>,
  layout: ReturnType<typeof createLiveLayout>,
  now: number,
  fontSize: number,
  measure: (item: DanmakuItem) => { width: number; height: number },
  remeasure: boolean,
) {
  const visible: DanmakuItem[] = [];
  const paused: DanmakuItem[] = [];
  const placed: Position[] = [];
  const displaced = new Set<Position>();
  const candidates = items.flatMap((item) => {
    const flight = flights.get(item.id);
    if (!flight || !item.motion) return [];
    const { startX, speed } = item.motion;
    const { width, height } = remeasure || !flight.height ? measure(item) :
      { width: flight.right - startX, height: flight.height };
    const left = startX - Math.max(0, now - flight.startedAt) * speed / 1000;
    if (left + width <= 0) {
      flights.delete(item.id);
      return [];
    }
    flight.height = height;
    const span = Math.ceil(height / layout.step);
    const capacity = liveTrackCapacity(layout, height);
    const position = { left, right: left + width, speed, track: item.track, span };
    const motion = remeasure ? resizeMotion(item.motion, width, fontSize) : item.motion;
    return [{ item, flight, motion, position, capacity, width }];
  });

  function fits(position: Position, track: number) {
    return placed.every((other) => track >= other.track + other.span ||
      other.track >= track + position.span || canShareRow(position, other));
  }

  for (const { position, capacity } of candidates) {
    if (position.track < capacity && (!remeasure || fits(position, position.track))) {
      placed.push(position);
    } else {
      displaced.add(position);
    }
  }
  for (const { item, flight, motion, position, capacity, width } of candidates) {
    if (displaced.has(position)) {
      let track = Math.min(position.track - 1, capacity - 1);
      while (track >= 0 && !fits(position, track)) track--;
      if (track < 0 && remeasure) {
        for (let index = position.track + 1; index < capacity; index++) {
          if (fits(position, index)) { track = index; break; }
        }
      }
      if (track < 0) {
        flights.delete(item.id);
        if (isProtectedMessage(item)) {
          paused.push({ ...item, motion: resizeMotion(motion, width, fontSize, position.left) });
        }
        continue;
      }
      position.track = track;
      placed.push(position);
    }
    flight.track = position.track;
    flight.span = position.span;
    flight.right = motion.startX + width;
    const liveTop = layout.top + position.track * layout.step;
    visible.push(item.track === position.track && item.liveTop === liveTop && item.motion === motion
      ? item
      : { ...item, track: position.track, liveTop, motion, duration: motion.duration });
  }
  return { visible, paused };
}
