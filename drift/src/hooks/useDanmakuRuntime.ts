import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import type { HistoryMessage } from "../components/DanmakuHistoryDrawer";
import { generateMockMessage, MOCK_KINDS } from "../data/mockDanmaku";
import type { AppConfig } from "../types/config";
import type {
  DanmakuItem,
  GuardAnnouncement,
  LiveMessage,
  LiveMessageKind,
  QueuedLiveMessage,
  VerticalChatItem,
} from "../types/danmaku";
import {
  isNetworkSessionActive,
  isSourceActive,
  type DanmakuRoomBatch,
  type RoomSourceOption,
  type RoomSessionSnapshot,
} from "../types/roomSession";
import type { VerticalFlowStatus } from "../types/verticalFlow";
import {
  calcDensityLimits,
  DANMAKU_FLUSH_INTERVAL_MS,
  createLiveMotion,
  GUARD_DURATION_MS,
  GUARD_QUEUE_LIMIT,
  createLiveLayout,
  liveTrackCapacity,
  type LiveStage,
  isProtectedMessage,
  isMessageTypeVisible,
  type LiveFlight,
  MAX_PENDING_QUEUE,
  MAX_REQUEUE_LATENCY_MS,
  MAX_REQUEUE_ROUNDS,
  nextLiveTrack,
} from "../utils/danmakuRuntime";
import { createDanmakuMeasure } from "../utils/danmakuMeasure";
import { reflowLiveItems, resizeMotion } from "../utils/liveReflow";
import {
  appendScopedStats,
  buildScopedStatsSnapshots,
  createEmptyScopedStatsSnapshots,
  createScopedStatsState,
  type DanmakuStatsSnapshot,
  type ScopedStatsSnapshots,
} from "../utils/danmakuStats";
import { applyFilterConfig } from "../utils/filterRules";
import { useVerticalChatRuntime } from "./useVerticalChatRuntime";

const HISTORY_MAX = 300;
const STATS_REFRESH_INTERVAL_MS = 1000;
const ROOM_SOURCE_COLOR_COUNT = 5;

type SourcedLiveMessage = LiveMessage &
  Pick<
    QueuedLiveMessage,
    | "sourceLabel"
    | "sourceColorIndex"
    | "sourceSessionId"
    | "sourceRoomId"
    | "sourceAnchorName"
    | "sourceFanMedalName"
  >;

function createShuffledSourceColorOrder() {
  const order = Array.from(
    { length: ROOM_SOURCE_COLOR_COUNT },
    (_, index) => index,
  );
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
  }
  return order;
}

function syncSourceColorAssignments(
  assignments: Map<string, number>,
  colorOrder: number[],
  sessions: RoomSessionSnapshot[],
) {
  const activeSessions = sessions.filter((session) =>
    isSourceActive(session.status),
  );
  const activeSessionIds = new Set(
    activeSessions.map((session) => session.sessionId),
  );
  for (const sessionId of assignments.keys()) {
    if (!activeSessionIds.has(sessionId)) {
      assignments.delete(sessionId);
    }
  }

  const usedColors = new Set(assignments.values());
  for (const session of activeSessions) {
    if (assignments.has(session.sessionId)) {
      continue;
    }
    const colorIndex = colorOrder.find((color) => !usedColors.has(color));
    if (colorIndex === undefined) {
      continue;
    }
    assignments.set(session.sessionId, colorIndex);
    usedColors.add(colorIndex);
  }
}

export type MockState = {
  active: boolean;
  kinds: readonly LiveMessageKind[];
  rate: number;
  totalGenerated: number;
};

type UseDanmakuRuntimeParams = {
  config: AppConfig;
  roomSessions: RoomSessionSnapshot[];
  roomSessionsReady?: boolean;
  stage: LiveStage;
  windowLabel: string;
};

export type UseDanmakuRuntimeResult = {
  guardAnnouncement?: GuardAnnouncement;
  clearLiveMessageState: () => void;
  enqueueLiveBatch: (batch: DanmakuRoomBatch) => void;
  handleMockRateChange: (rate: number) => void;
  historySnapshot: HistoryMessage[];
  items: DanmakuItem[];
  messageFlow: AppConfig["appearance"]["messageFlow"];
  mock: MockState;
  pruneVerticalItems: (itemIds: string[]) => void;
  removeDanmakuItem: (itemId: string) => void;
  startDanmakuItem: (itemId: string, right: number) => void;
  roomSources: RoomSourceOption[];
  setVideoFollowing: (following: boolean) => void;
  videoFollowing: boolean;
  setShowStats: Dispatch<SetStateAction<boolean>>;
  setShowHistory: Dispatch<SetStateAction<boolean>>;
  showHistory: boolean;
  showStats: boolean;
  startMockDanmaku: () => void;
  statsSnapshot: DanmakuStatsSnapshot;
  statsSnapshots: ScopedStatsSnapshots;
  stopMockDanmaku: () => void;
  handleMockKindsChange: (kinds: readonly LiveMessageKind[]) => void;
  verticalFlowStatus: VerticalFlowStatus;
  verticalItems: VerticalChatItem[];
};

export function useDanmakuRuntime({
  config,
  roomSessions,
  roomSessionsReady = true,
  stage,
  windowLabel,
}: UseDanmakuRuntimeParams): UseDanmakuRuntimeResult {
  const configRef = useRef<AppConfig>(config);
  const guardQueueRef = useRef<GuardAnnouncement[]>([]);
  const [guardAnnouncement, setGuardAnnouncement] = useState<GuardAnnouncement>();
  const [liveItems, setLiveItems] = useState<DanmakuItem[]>([]);
  const liveItemsRef = useRef<DanmakuItem[]>([]);
  const pausedItemsRef = useRef<DanmakuItem[]>([]);
  const pendingMessagesRef = useRef<QueuedLiveMessage[]>([]);
  const priorityMessagesRef = useRef<QueuedLiveMessage[]>([]);
  const flightsRef = useRef(new Map<string, LiveFlight>());
  const lastStartRef = useRef(-Infinity);
  const trackCursorRef = useRef(0);
  const schedulerRef = useRef<{ wake: () => void; cancel: () => void } | null>(null);
  const measureRef = useRef<ReturnType<typeof createDanmakuMeasure> | null>(null);
  const sessionsRef = useRef(new Map<string, RoomSessionSnapshot>());
  const sourceColorIndexBySessionRef = useRef(new Map<string, number>());
  const sourceColorOrderRef = useRef<number[] | null>(null);
  if (sourceColorOrderRef.current === null) {
    sourceColorOrderRef.current = createShuffledSourceColorOrder();
  }
  const roomSessionsReadyRef = useRef(roomSessionsReady);
  const hadNetworkActiveSessionRef = useRef(false);
  const bufferedBatchesRef = useRef<{ batch: DanmakuRoomBatch; displayEpoch: number }[]>([]);
  const displayEpochRef = useRef(0);
  const videoFollowingRef = useRef(false);
  const [videoFollowing, setVideoFollowingState] = useState(false);
  const pausedRulesBySessionRef = useRef(new Map<string, Set<string>>());
  const roomSourcesRef = useRef(new Map<number, RoomSourceOption>());
  const displaySequenceRef = useRef(0);
  const sequenceRef = useRef(0);
  const historyRef = useRef<HistoryMessage[]>([]);
  const scopedStatsStateRef = useRef(createScopedStatsState(Date.now()));
  const statsDirtyRef = useRef(false);
  const [historySnapshot, setHistorySnapshot] = useState<HistoryMessage[]>([]);
  const [roomSources, setRoomSources] = useState<RoomSourceOption[]>([]);
  const [statsSnapshots, setStatsSnapshots] = useState(() =>
    createEmptyScopedStatsSnapshots(Date.now()),
  );
  const [showHistory, setShowHistory] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const showHistoryRef = useRef(showHistory);
  const [mock, setMock] = useState<MockState>({
    active: false,
    kinds: MOCK_KINDS,
    rate: 50,
    totalGenerated: 0,
  });
  showHistoryRef.current = showHistory;

  const layout = useMemo(
    () => createLiveLayout(stage, config.appearance.fontSize),
    [stage.height, stage.topOffset, stage.width > 0, config.appearance.fontSize],
  );
  const densityLimits = useMemo(
    () => calcDensityLimits(config.appearance.density, layout.count),
    [config.appearance.density, layout.count],
  );
  const hasLiveSource = roomSessions.some(
    (session) =>
      session.status === "connected" || session.status === "reconnecting",
  );
  const items = liveItems;
  const messageFlow = config.appearance.messageFlow;
  const verticalRuntime = useVerticalChatRuntime({
    active:
      windowLabel === "main" &&
      messageFlow === "vertical" &&
      !videoFollowing &&
      (hasLiveSource || mock.active),
    density: config.appearance.density,
    policy: config.appearance.verticalOverflowPolicy,
  });
  const verticalItems = verticalRuntime.items;

  const clearGuardAnnouncements = useCallback(() => {
    guardQueueRef.current = [];
    setGuardAnnouncement(undefined);
  }, []);

  useLayoutEffect(() => {
    if (!config.messageDisplay.showGuard) {
      clearGuardAnnouncements();
      return;
    }
    if (!guardQueueRef.current.length) return;
    guardQueueRef.current = guardQueueRef.current.filter(
      (message) => !message.sourceSessionId || roomSessions.some(
        (session) => session.sessionId === message.sourceSessionId &&
          session.roomId === message.sourceRoomId && isSourceActive(session.status),
      ),
    );
    setGuardAnnouncement(guardQueueRef.current[0]);
  }, [config.messageDisplay.showGuard, roomSessions, clearGuardAnnouncements]);

  useEffect(() => {
    if (!guardAnnouncement) return;
    const timer = window.setTimeout(() => {
      if (guardQueueRef.current[0] !== guardAnnouncement) return;
      guardQueueRef.current.shift();
      setGuardAnnouncement(guardQueueRef.current[0]);
    }, GUARD_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [guardAnnouncement]);

  const clearHorizontalDisplayState = useCallback(() => {
    clearGuardAnnouncements();
    pendingMessagesRef.current = [];
    priorityMessagesRef.current = [];
    schedulerRef.current?.cancel();
    measureRef.current = null;
    flightsRef.current.clear();
    lastStartRef.current = -Infinity;
    trackCursorRef.current = 0;
    sequenceRef.current = 0;
    liveItemsRef.current = [];
    pausedItemsRef.current = [];
    setLiveItems([]);
  }, [clearGuardAnnouncements]);

  const clearVerticalDisplayState = verticalRuntime.clear;
  const setVideoFollowing = useCallback((following: boolean) => {
    if (videoFollowingRef.current === following) return;
    videoFollowingRef.current = following;
    displayEpochRef.current += 1;
    clearHorizontalDisplayState();
    clearVerticalDisplayState();
    setVideoFollowingState(following);
  }, [clearHorizontalDisplayState, clearVerticalDisplayState]);

  function clearLiveMessageState() {
    clearHorizontalDisplayState();
    verticalRuntime.clear();
    pausedRulesBySessionRef.current.clear();
    roomSourcesRef.current = new Map();
    historyRef.current = [];
    resetStats();
    setHistorySnapshot([]);
    setRoomSources([]);
  }

  function resetStats() {
    const now = Date.now();
    scopedStatsStateRef.current = createScopedStatsState(now);
    statsDirtyRef.current = false;
    setStatsSnapshots(createEmptyScopedStatsSnapshots(now));
  }

  function filterMessages(messages: SourcedLiveMessage[]) {
    const accepted: QueuedLiveMessage[] = [];
    const newlyPausedRuleIdsBySession = new Map<
      string,
      { roomId: number; ruleIds: Set<string> }
    >();
    const now = Date.now();

    for (const message of messages) {
      const currentConfig = configRef.current;
      if (!isMessageTypeVisible(message, currentConfig)) {
        continue;
      }

      const pausedFanMedalRuleIds = message.sourceSessionId
        ? (pausedRulesBySessionRef.current.get(message.sourceSessionId) ?? new Set())
        : new Set<string>();
      const decision = applyFilterConfig(message, currentConfig.filter, {
        pausedFanMedalRuleIds,
      });
      for (const ruleId of decision.pauseFanMedalRuleIds) {
        if (
          message.sourceSessionId &&
          message.sourceRoomId &&
          !pausedFanMedalRuleIds.has(ruleId)
        ) {
          pausedFanMedalRuleIds.add(ruleId);
          pausedRulesBySessionRef.current.set(
            message.sourceSessionId,
            pausedFanMedalRuleIds,
          );
          const paused = newlyPausedRuleIdsBySession.get(
            message.sourceSessionId,
          ) ?? { roomId: message.sourceRoomId, ruleIds: new Set<string>() };
          paused.ruleIds.add(ruleId);
          newlyPausedRuleIdsBySession.set(
            message.sourceSessionId,
            paused,
          );
        }
      }
      if (!decision.visible) {
        continue;
      }

      accepted.push({
        ...message,
        attempts: 0,
        followedUser: decision.followedUser,
        highlighted: decision.highlighted,
        queuedAt: now,
      });
    }

    for (const [sessionId, { roomId, ruleIds }] of newlyPausedRuleIdsBySession) {
      void invoke("pause_fan_medal_rules_for_session", {
        sessionId,
        roomId,
        ruleIds: [...ruleIds],
      }).catch(() => {
        console.warn("Failed to report paused fan medal filter rules.");
      });
    }

    return accepted;
  }

  function pushToHistory(messages: QueuedLiveMessage[]) {
    for (const msg of messages) {
      historyRef.current.push({
        id: msg.id,
        kind: msg.kind,
        sourceAnchorName: msg.sourceAnchorName,
        sourceFanMedalName: msg.sourceFanMedalName,
        sourceRoomId: msg.sourceRoomId,
        user: msg.user,
        text: msg.text,
        timestamp: Date.now(),
      });
    }
    if (historyRef.current.length > HISTORY_MAX) {
      historyRef.current.splice(
        0,
        historyRef.current.length - HISTORY_MAX,
      );
    }
    if (showHistoryRef.current) {
      setHistorySnapshot([...historyRef.current]);
    }
  }

  function pushToStats(messages: QueuedLiveMessage[]) {
    if (messages.length === 0) {
      return;
    }

    appendScopedStats(scopedStatsStateRef.current, messages);
    statsDirtyRef.current = true;
  }

  function refreshStatsSnapshot(force = false) {
    if (!force && !statsDirtyRef.current) {
      return;
    }

    setStatsSnapshots(buildScopedStatsSnapshots(scopedStatsStateRef.current));
    statsDirtyRef.current = false;
  }

  function registerRoomSources(messages: QueuedLiveMessage[]) {
    let changed = false;

    for (const message of messages) {
      if (typeof message.sourceRoomId !== "number") {
        continue;
      }

      const anchorName = message.sourceAnchorName?.trim();
      const nextOption = {
        roomId: message.sourceRoomId,
        label: anchorName ? `${anchorName} · ${message.sourceRoomId}` : `${message.sourceRoomId}`,
      };
      const previousOption = roomSourcesRef.current.get(message.sourceRoomId);
      if (previousOption?.label === nextOption.label) {
        continue;
      }

      roomSourcesRef.current.set(message.sourceRoomId, nextOption);
      changed = true;
    }

    if (changed) {
      setRoomSources(
        [...roomSourcesRef.current.values()].sort((left, right) => left.roomId - right.roomId),
      );
    }
  }

  function enqueueMessages(messages: QueuedLiveMessage[]) {
    const previous = priorityMessagesRef.current[0] ?? pendingMessagesRef.current[0];
    const hadNormal = pendingMessagesRef.current.length > 0;
    for (const message of messages) {
      if (isProtectedMessage(message)) {
        priorityMessagesRef.current.push(message);
      } else {
        pendingMessagesRef.current.push(message);
      }
    }
    trimPendingMessages();
    const head = priorityMessagesRef.current[0] ?? pendingMessagesRef.current[0];
    if (previous !== head || (!hadNormal && pendingMessagesRef.current.length)) {
      schedulerRef.current?.wake();
    }
  }

  function trimPendingMessages() {
    const excess = pendingMessagesRef.current.length - MAX_PENDING_QUEUE;
    if (excess > 0) {
      pendingMessagesRef.current.splice(0, excess);
    }
  }

  function dropExpiredPendingMessages(now: number) {
    pendingMessagesRef.current = pendingMessagesRef.current.filter(
      (message) => now - message.queuedAt < MAX_REQUEUE_LATENCY_MS,
    );
  }

  function acceptLiveBatch(batch: DanmakuRoomBatch, mayDisplay = true) {
    const session = sessionsRef.current.get(batch.sessionId);
    if (
      !session ||
      session.roomId !== batch.roomId ||
      (session.status !== "connected" && session.status !== "reconnecting") ||
      batch.messages.some((message) => message.roomId !== batch.roomId)
    ) {
      return;
    }

    const sourceFanMedalName = batch.fanMedalName?.trim();
    const sourceLabel =
      batch.activeSourceCount >= 2 && sourceFanMedalName
        ? sourceFanMedalName
        : undefined;
    const sourceColorIndex = sourceLabel
      ? sourceColorIndexBySessionRef.current.get(batch.sessionId)
      : undefined;
    acceptMessages(
      batch.messages.map((message) => ({
        ...message,
        id: `${batch.sessionId}:${message.id}:${displaySequenceRef.current++}`,
        sourceLabel,
        sourceColorIndex,
        sourceSessionId: batch.sessionId,
        sourceRoomId: batch.roomId,
        sourceAnchorName: batch.anchorName,
        sourceFanMedalName: batch.fanMedalName,
      })),
      mayDisplay,
    );
  }

  function enqueueLiveBatch(batch: DanmakuRoomBatch) {
    if (!roomSessionsReadyRef.current) {
      if (bufferedBatchesRef.current.length >= 64) {
        bufferedBatchesRef.current.shift();
      }
      bufferedBatchesRef.current.push({ batch, displayEpoch: displayEpochRef.current });
      return;
    }
    acceptLiveBatch(batch);
  }

  function routeToDisplayScheduler(messages: QueuedLiveMessage[]) {
    const remaining: QueuedLiveMessage[] = [];
    for (const message of messages) {
      const { kind, guardLevel } = message;
      if (
        kind !== "guard" ||
        (guardLevel !== 1 && guardLevel !== 2 && guardLevel !== 3) ||
        (message.sourceSessionId && guardQueueRef.current.length >= GUARD_QUEUE_LIMIT) ||
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ) {
        remaining.push(message);
        continue;
      }
      const isMock = !message.sourceSessionId;
      if (isMock && guardQueueRef.current.length) continue;
      const announcement: GuardAnnouncement = { ...message, kind, guardLevel };
      guardQueueRef.current.push(announcement);
      if (guardQueueRef.current.length === 1) setGuardAnnouncement(announcement);
    }
    if (!remaining.length) return;
    if (configRef.current.appearance.messageFlow === "vertical") {
      verticalRuntime.enqueue(remaining);
      return;
    }
    enqueueMessages(remaining);
  }

  function acceptMessages(messages: SourcedLiveMessage[], mayDisplay = true) {
    const displayMessages = filterMessages(messages);
    if (displayMessages.length === 0) {
      return;
    }

    registerRoomSources(displayMessages);
    pushToHistory(displayMessages);
    pushToStats(displayMessages);
    if (mayDisplay && !videoFollowingRef.current) {
      routeToDisplayScheduler(displayMessages);
    }
  }

  const startDanmakuItem = useCallback((itemId: string, right: number) => {
    const flight = flightsRef.current.get(itemId);
    if (!flight || flight.startedAt !== Infinity) return;
    flight.startedAt = performance.now();
    lastStartRef.current = flight.startedAt;
    flight.right = Math.max(flight.right, right);
    schedulerRef.current?.wake();
  }, []);

  const removeDanmakuItem = useCallback((itemId: string) => {
    const flight = flightsRef.current.get(itemId);
    if (!flight) return;
    if (flight.startedAt === Infinity) lastStartRef.current = -Infinity;
    flightsRef.current.delete(itemId);
    const nextItems = liveItemsRef.current.filter((item) => item.id !== itemId);
    liveItemsRef.current = nextItems;
    setLiveItems(nextItems);
    schedulerRef.current?.wake();
  }, []);

  function startMockDanmaku() {
    setMock((prev) => ({ ...prev, active: true }));
  }

  function stopMockDanmaku() {
    setMock((prev) => ({ ...prev, active: false }));
    clearLiveMessageState();
  }

  function handleMockRateChange(rate: number) {
    setMock((prev) => ({ ...prev, rate }));
  }

  function handleMockKindsChange(kinds: readonly LiveMessageKind[]) {
    if (kinds.length) setMock((prev) => ({ ...prev, kinds }));
  }

  useLayoutEffect(() => {
    configRef.current = config;
  }, [config]);

  useLayoutEffect(() => {
    const hasNetworkActiveSession = roomSessions.some((session) =>
      isNetworkSessionActive(session.status),
    );
    if (!hadNetworkActiveSessionRef.current && hasNetworkActiveSession) {
      clearLiveMessageState();
      sourceColorIndexBySessionRef.current.clear();
      sourceColorOrderRef.current = createShuffledSourceColorOrder();
    }
    hadNetworkActiveSessionRef.current = hasNetworkActiveSession;
    sessionsRef.current = new Map(
      roomSessions.map((session) => [session.sessionId, session]),
    );
    const sourceColorOrder = sourceColorOrderRef.current;
    if (sourceColorOrder !== null) {
      syncSourceColorAssignments(
        sourceColorIndexBySessionRef.current,
        sourceColorOrder,
        roomSessions,
      );
    }
    roomSessionsReadyRef.current = roomSessionsReady;
    const sessionIds = new Set(sessionsRef.current.keys());
    const remaining = pausedItemsRef.current.filter((item) => {
      if (!item.sourceSessionId) return true;
      const session = sessionsRef.current.get(item.sourceSessionId);
      return session && isSourceActive(session.status);
    });
    if (remaining.length !== pausedItemsRef.current.length) {
      pausedItemsRef.current = remaining;
      schedulerRef.current?.wake();
    }
    for (const sessionId of pausedRulesBySessionRef.current.keys()) {
      if (!sessionIds.has(sessionId)) {
        pausedRulesBySessionRef.current.delete(sessionId);
      }
    }
    if (!roomSessionsReady || bufferedBatchesRef.current.length === 0) {
      return;
    }
    const batches = bufferedBatchesRef.current.splice(0);
    for (const { batch, displayEpoch } of batches) {
      acceptLiveBatch(batch, displayEpoch === displayEpochRef.current);
    }
  }, [roomSessions, roomSessionsReady]);

  const previousMessageFlowRef = useRef(messageFlow);
  useLayoutEffect(() => {
    if (previousMessageFlowRef.current === messageFlow) {
      return;
    }

    previousMessageFlowRef.current = messageFlow;
    clearHorizontalDisplayState();
    verticalRuntime.clear();
  }, [messageFlow]);

  useLayoutEffect(() => {
    measureRef.current = null;
  }, [config.appearance.fontFamily, config.appearance.fontSize, config.appearance.showUsername,
    config.messageDisplay.showEmotes]);

  useLayoutEffect(() => {
    if (windowLabel !== "main" || messageFlow !== "horizontal" || videoFollowing) return;
    function reflow() {
      if (!liveItemsRef.current.length) return;
      const { appearance, messageDisplay } = configRef.current;
      const remeasure = !measureRef.current;
      const measure = measureRef.current ??= createDanmakuMeasure();
      const { visible, paused } = reflowLiveItems(
        liveItemsRef.current, flightsRef.current, layout, performance.now(), appearance.fontSize,
        (item) => measure(item, appearance.fontSize, appearance.showUsername, messageDisplay.showEmotes), remeasure,
      );
      if (lastStartRef.current === Infinity && !visible.some((item) =>
        flightsRef.current.get(item.id)?.startedAt === Infinity)) lastStartRef.current = -Infinity;
      pausedItemsRef.current.push(...paused.filter((item) => {
        if (!item.sourceSessionId) return true;
        const session = sessionsRef.current.get(item.sourceSessionId);
        return session && isSourceActive(session.status);
      }));
      liveItemsRef.current = visible;
      setLiveItems(visible);
    }
    const fontsLoaded = () => {
      measureRef.current = null;
      reflow();
      schedulerRef.current?.wake();
    };
    reflow();
    document.fonts?.addEventListener("loadingdone", fontsLoaded);
    return () => document.fonts?.removeEventListener("loadingdone", fontsLoaded);
  }, [layout, config.appearance.fontFamily, config.appearance.showUsername,
    config.messageDisplay.showEmotes, windowLabel, messageFlow, videoFollowing]);

  useLayoutEffect(() => {
    if (windowLabel !== "main" || messageFlow !== "horizontal" || videoFollowing ||
      (!hasLiveSource && !mock.active)) return;

    let timer: number | undefined;
    const interval = DANMAKU_FLUSH_INTERVAL_MS / densityLimits.perFlush;
    const cancel = () => {
      window.clearTimeout(timer);
      timer = undefined;
    };

    function schedule(at: number) {
      cancel();
      const normal = pendingMessagesRef.current[0];
      if (!normal && !priorityMessagesRef.current.length && !pausedItemsRef.current.length) return;
      const expiry = normal ? normal.queuedAt + MAX_REQUEUE_LATENCY_MS - Date.now() : Infinity;
      const wait = Math.min(expiry, Math.max(at, lastStartRef.current + interval) - performance.now());
      if (Number.isFinite(wait)) timer = window.setTimeout(admit, Math.max(0, Math.ceil(wait)));
    }

    function admit() {
      if (videoFollowingRef.current) return;
      const wallNow = Date.now();
      dropExpiredPendingMessages(wallNow);
      const queue = priorityMessagesRef.current.length ? priorityMessagesRef.current : pendingMessagesRef.current;
      const resume = pausedItemsRef.current[0];
      const message = resume ?? queue[0];
      if (!message) return;
      if (liveItemsRef.current.length >= densityLimits.maxItems) return schedule(Infinity);
      const now = performance.now();
      if (now < lastStartRef.current + interval) return schedule(now);

      const { appearance, messageDisplay } = configRef.current;
      const measure = measureRef.current ??= createDanmakuMeasure();
      const { width, height } = measure(message, appearance.fontSize, appearance.showUsername, messageDisplay.showEmotes);
      const motion = resume?.motion ? resizeMotion(resume.motion, width, appearance.fontSize) :
        createLiveMotion(stage.width, width, appearance.fontSize, appearance.scrollDuration,
          message.kind === "super_chat" ? message.superChatPrice ?? 0 : undefined);
      if (motion.startX + width <= 0) {
        pausedItemsRef.current.shift();
        return schedule(now);
      }
      const count = liveTrackCapacity(layout, height);
      const span = Math.ceil(height / layout.step);
      const { track, at } = nextLiveTrack(flightsRef.current.values(), count, motion, now, trackCursorRef.current, span);
      if (at > now) {
        const normal = queue[0];
        if (!resume && queue === pendingMessagesRef.current && wallNow - normal.queuedAt >= normal.attempts * DANMAKU_FLUSH_INTERVAL_MS) {
          if (normal.attempts >= MAX_REQUEUE_ROUNDS) {
            queue.shift();
            return schedule(now);
          }
          normal.attempts++;
        }
        return schedule(at);
      }

      if (resume) pausedItemsRef.current.shift();
      else queue.shift();
      const item: DanmakuItem = {
        id: resume?.id ?? message.id + "-" + sequenceRef.current++,
        sourceSessionId: message.sourceSessionId,
        kind: message.kind,
        sourceLabel: message.sourceLabel,
        sourceColorIndex: message.sourceColorIndex,
        user: message.user,
        text: message.text,
        segments: message.segments,
        giftId: message.giftId,
        giftIconUrl: message.giftIconUrl,
        giftName: message.giftName,
        giftCount: message.giftCount,
        currentRoomFanMedalLevel: message.currentRoomFanMedalLevel,
        track,
        liveTop: layout.top + track * layout.step,
        motion,
        duration: motion.duration,
        delay: 0,
        createdAt: resume?.createdAt ?? wallNow,
        followedUser: message.followedUser,
        highlighted: message.highlighted,
        isSelf: message.isSelf,
        superChatPrice: message.superChatPrice,
        superChatDuration: message.superChatDuration,
        superChatColor: message.superChatColor,
      };
      flightsRef.current.set(item.id, { track, span, height, right: motion.startX + width, speed: motion.speed, startedAt: Infinity });
      trackCursorRef.current = track + 1;
      lastStartRef.current = Infinity;
      liveItemsRef.current = [...liveItemsRef.current, item];
      setLiveItems(liveItemsRef.current);
      schedule(Infinity);
    }

    const wake = () => schedule(performance.now());
    schedulerRef.current = { wake, cancel };
    wake();
    return () => {
      cancel();
      schedulerRef.current = null;
    };
  }, [
    config.appearance.fontSize,
    config.appearance.fontFamily,
    config.appearance.scrollDuration,
    config.appearance.showUsername,
    config.messageDisplay.showEmotes,
    densityLimits,
    layout,
    stage.width,
    windowLabel,
    messageFlow,
    videoFollowing,
    hasLiveSource,
    mock.active,
  ]);

  useEffect(() => {
    if (hasLiveSource && mock.active) {
      setMock((prev) => ({ ...prev, active: false }));
      clearLiveMessageState();
    }
  }, [hasLiveSource, mock.active]);

  useEffect(() => {
    if (showHistory) {
      setHistorySnapshot([...historyRef.current]);
    }
  }, [showHistory]);

  useEffect(() => {
    if (showStats) {
      refreshStatsSnapshot(true);
    }
  }, [showStats]);

  useEffect(() => {
    if (windowLabel !== "main" || !showStats) {
      return;
    }

    const timer = window.setInterval(() => {
      refreshStatsSnapshot(true);
    }, STATS_REFRESH_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [showStats, windowLabel]);

  useEffect(() => {
    if (windowLabel !== "main" || !mock.active) {
      return;
    }

    const intervalMs = Math.max(5, Math.floor(1000 / mock.rate));
    let nextKind = 0;
    const timer = window.setInterval(() => {
      const message = generateMockMessage(mock.kinds[nextKind]);
      nextKind = (nextKind + 1) % mock.kinds.length;
      acceptMessages([message]);
      setMock((prev) => ({
        ...prev,
        totalGenerated: prev.totalGenerated + 1,
      }));
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [mock.active, mock.kinds, mock.rate, windowLabel]);

  return {
    clearLiveMessageState,
    guardAnnouncement,
    enqueueLiveBatch,
    handleMockRateChange,
    historySnapshot,
    items,
    messageFlow,
    mock,
    pruneVerticalItems: verticalRuntime.prune,
    removeDanmakuItem,
    startDanmakuItem,
    roomSources,
    setShowStats,
    setShowHistory,
    showHistory,
    showStats,
    startMockDanmaku,
    statsSnapshot: statsSnapshots.all,
    statsSnapshots,
    stopMockDanmaku,
    handleMockKindsChange,
    verticalFlowStatus: verticalRuntime.status,
    verticalItems,
    setVideoFollowing,
    videoFollowing,
  };
}
