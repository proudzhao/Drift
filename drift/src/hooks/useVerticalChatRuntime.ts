import type { RenderPerformance } from "../utils/renderPerformance";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  AppearanceConfig,
  VerticalOverflowPolicy,
} from "../types/config";
import type {
  QueuedLiveMessage,
  VerticalChatItem,
} from "../types/danmaku";
import type {
  VerticalFlowStatus,
  VerticalSpeedMultiplier,
} from "../types/verticalFlow";
import {
  enqueueVerticalMessages,
  expireVerticalMessages,
  takeVerticalMessages,
  verticalIntervalMs,
  verticalSpeedMultiplier,
  verticalWaitMs,
} from "../utils/verticalChatRuntime";

type UseVerticalChatRuntimeParams = {
  metrics?: RenderPerformance;
  active: boolean;
  drainPending?: boolean;
  visibleRows?: number;
  density: AppearanceConfig["density"];
  policy: VerticalOverflowPolicy;
};

type UseVerticalChatRuntimeResult = {
  items: VerticalChatItem[];
  status: VerticalFlowStatus;
  readWaitMs: () => number;
  enqueue: (messages: QueuedLiveMessage[]) => void;
  clear: () => void;
  prune: (itemIds: string[]) => void;
};

function toVerticalChatItem(
  message: QueuedLiveMessage,
  sequence: number,
  createdAt: number,
  interval: number,
): VerticalChatItem {
  return {
    id: `${message.id}-vertical-${sequence}`,
    kind: message.kind,
    sourceLabel: message.sourceLabel,
    sourceColorIndex: message.sourceColorIndex,
    user: message.user,
    text: message.text,
    textColor: message.textColor,
    segments: message.segments,
    giftId: message.giftId,
    giftIconUrl: message.giftIconUrl,
    giftName: message.giftName,
    giftCount: message.giftCount,
    currentRoomFanMedalLevel: message.currentRoomFanMedalLevel,
    createdAt,
    entrance: interval < 80 ? "none" : interval < 200 ? "subtle" : "full",
    followedUser: message.followedUser,
    highlighted: message.highlighted,
    highlight: message.highlight,
    isSelf: message.isSelf,
    superChatPrice: message.superChatPrice,
    superChatDuration: message.superChatDuration,
    superChatColor: message.superChatColor,
  };
}

function sameVerticalFlowStatus(
  previous: VerticalFlowStatus,
  next: VerticalFlowStatus,
) {
  return (
    previous.active === next.active &&
    previous.policy === next.policy &&
    previous.backlog === next.backlog &&
    previous.speedMultiplier === next.speedMultiplier &&
    previous.droppedTotal === next.droppedTotal
  );
}

export function useVerticalChatRuntime({
  metrics,
  active,
  drainPending,
  visibleRows = 8,
  density,
  policy,
}: UseVerticalChatRuntimeParams): UseVerticalChatRuntimeResult {
  const activeRef = useRef(active);
  const policyRef = useRef(policy);
  const pendingRef = useRef<QueuedLiveMessage[]>([]);
  const visibleRef = useRef<VerticalChatItem[]>([]);
  const sequenceRef = useRef(0);
  const droppedRef = useRef(0);
  const multiplierRef = useRef<VerticalSpeedMultiplier>(1);
  const arrivalsRef = useRef({ rate: 0, at: 0 });
  const lastPaceRef = useRef(0);
  const lastShownRef = useRef(-Infinity);
  const timerRef = useRef<number | undefined>(undefined);
  const scheduleRef = useRef<() => void>(() => {});
  const [items, setItems] = useState<VerticalChatItem[]>([]);
  const [status, setStatus] = useState<VerticalFlowStatus>({
    active,
    policy,
    backlog: 0,
    speedMultiplier: 1,
    droppedTotal: 0,
  });

  const refreshStatus = useCallback(() => {
    const nextStatus: VerticalFlowStatus = {
      active: activeRef.current,
      policy: policyRef.current,
      backlog: pendingRef.current.length,
      speedMultiplier: Number(multiplierRef.current.toFixed(1)),
      droppedTotal: droppedRef.current,
    };
    setStatus((previousStatus) =>
      sameVerticalFlowStatus(previousStatus, nextStatus)
        ? previousStatus
        : nextStatus,
    );
  }, []);

  const readWaitMs = useCallback(() => verticalWaitMs(pendingRef.current, Date.now()), []);

  const expire = useCallback((now: number) => {
    const expired = expireVerticalMessages(pendingRef.current, now);
    if (!expired) return;
    droppedRef.current += expired;
    metrics?.expire(expired);
    if (!pendingRef.current.length) multiplierRef.current = 1;
  }, [metrics]);

  const enqueue = useCallback(
    (messages: QueuedLiveMessage[]) => {
      if (!messages.length) return;
      const now = Date.now();
      if (!pendingRef.current.length) lastPaceRef.current = now;
      const arrivals = arrivalsRef.current;
      arrivals.rate = arrivals.rate * Math.exp(-Math.max(0, now - arrivals.at) / 1000) + messages.length;
      arrivals.at = now;
      const dropped = enqueueVerticalMessages(
        pendingRef.current,
        messages,
        policyRef.current,
      );
      droppedRef.current += dropped;
      metrics?.drop(dropped);
      refreshStatus();
      scheduleRef.current();
    },
    [refreshStatus, metrics],
  );

  const clear = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
    lastShownRef.current = -Infinity;
    arrivalsRef.current = { rate: 0, at: 0 };
    lastPaceRef.current = 0;
    pendingRef.current = [];
    visibleRef.current = [];
    sequenceRef.current = 0;
    droppedRef.current = 0;
    multiplierRef.current = 1;
    setItems([]);
    refreshStatus();
  }, [refreshStatus]);

  const prune = useCallback(
    (itemIds: string[]) => {
      if (itemIds.length === 0) {
        return;
      }

      const prunedIds = new Set(itemIds);
      const nextItems = visibleRef.current.filter(
        (item) => !prunedIds.has(item.id),
      );
      if (nextItems.length === visibleRef.current.length) {
        return;
      }

      visibleRef.current = nextItems;
      setItems(nextItems);
      refreshStatus();
    },
    [refreshStatus],
  );

  useLayoutEffect(() => {
    activeRef.current = active;
    if (policyRef.current !== policy) {
      policyRef.current = policy;
      multiplierRef.current = 1;
      lastPaceRef.current = Date.now();
      if (policy === "realtime") {
        expire(lastPaceRef.current);
        const dropped = enqueueVerticalMessages(pendingRef.current, [], policy);
        droppedRef.current += dropped;
        metrics?.drop(dropped);
      }
    }
    refreshStatus();
  }, [active, policy, refreshStatus, metrics, expire]);

  useLayoutEffect(() => {
    function schedule() {
      if ((!active && !drainPending) || !pendingRef.current.length || timerRef.current !== undefined) return;
      const interval = verticalIntervalMs(density, multiplierRef.current);
      const elapsed = Math.max(0, Date.now() - lastShownRef.current);
      timerRef.current = window.setTimeout(release, Math.max(0, interval - elapsed));
    }

    function release() {
      timerRef.current = undefined;
      const now = Date.now();
      if (policy === "realtime") expire(now);
      const [message] = takeVerticalMessages(pendingRef.current, 1);
      if (!message) {
        refreshStatus();
        return;
      }
      const interval = now - lastShownRef.current;
      lastShownRef.current = now;
      metrics?.start(now - message.queuedAt);
      const item = toVerticalChatItem(message, sequenceRef.current++, now, interval);
      visibleRef.current = visibleRef.current.concat(item);
      setItems(visibleRef.current);
      const arrivals = arrivalsRef.current;
      multiplierRef.current = verticalSpeedMultiplier({
        policy, density, visibleRows,
        waitingMs: verticalWaitMs(pendingRef.current, now),
        backlog: pendingRef.current.length,
        arrivalsPerSecond: arrivals.rate * Math.exp(-Math.max(0, now - arrivals.at) / 1000),
        previous: multiplierRef.current,
        elapsedMs: now - lastPaceRef.current,
      });
      lastPaceRef.current = now;

      refreshStatus();
      schedule();
    }

    scheduleRef.current = schedule;
    schedule();
    return () => {
      window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
      scheduleRef.current = () => {};
    };
  }, [active, drainPending, density, policy, visibleRows, refreshStatus, metrics, expire]);

  return { items, status, readWaitMs, enqueue, clear, prune };
}
