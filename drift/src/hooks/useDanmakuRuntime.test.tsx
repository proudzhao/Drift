import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { HISTORY_CAPACITY } from "../utils/danmakuHistory";
import { DEFAULT_APP_CONFIG, type AppConfig } from "../types/config";
import type { LiveMessage } from "../types/danmaku";
import type { DanmakuRoomBatch, RoomSessionSnapshot } from "../types/roomSession";
import {
  useDanmakuRuntime,
  type UseDanmakuRuntimeResult,
} from "./useDanmakuRuntime";

function historySnapshot(runtime: UseDanmakuRuntimeResult) {
  return runtime.history.read({ query: "", roomId: "all", anchor: null }, HISTORY_CAPACITY).messages;
}

function stageRows(count: number) {
  return { width: 1024, height: 16 + count * 38, topOffset: 16 };
}

const CONNECTED_SESSIONS: RoomSessionSnapshot[] = [
  {
    sessionId: "current",
    requestedRoomId: 6,
    roomId: 6,
    status: "connected",
    message: "connected",
  },
];

function connected(sessionId: string, roomId: number): RoomSessionSnapshot {
  return {
    sessionId,
    requestedRoomId: roomId,
    roomId,
    status: "connected",
    message: "connected",
  };
}

function batch(
  sessionId: string,
  roomId: number,
  fanMedalName: string,
  text: string,
  messagePatch: Partial<LiveMessage> = {},
): DanmakuRoomBatch {
  return {
    sessionId,
    roomId,
    fanMedalName,
    activeSourceCount: 2,
    messages: [
      {
        id: "message",
        roomId,
        kind: "danmaku",
        user: "用户",
        text,
        ...messagePatch,
      },
    ],
  };
}

function enqueueBatch(
  runtime: Pick<UseDanmakuRuntimeResult, "enqueueLiveBatch">,
  messages: LiveMessage[],
  roomId = 6,
) {
  runtime.enqueueLiveBatch({
    sessionId: "current",
    roomId,
    activeSourceCount: 1,
    messages,
  });
}

function configWithRules(
  rules: AppConfig["filter"]["rules"],
  blockedWords: string[] = [],
): AppConfig {
  return {
    ...DEFAULT_APP_CONFIG,
    filter: { blockedWords, rules },
  };
}

function fanRule(id = "fan-only"): AppConfig["filter"]["rules"][number] {
  return {
    id,
    enabled: true,
    name: "只看本房牌",
    target: "currentRoomFanMedal",
    operator: "equals",
    value: "no",
    action: "hide",
  };
}

function uidRule(
  action: "hide" | "highlight",
): AppConfig["filter"]["rules"][number] {
  return {
    id: `uid-${action}`,
    enabled: true,
    name: action === "hide" ? "屏蔽用户" : "关注用户",
    target: "senderUid",
    operator: "equals",
    value: "42",
    action,
  };
}

function unknownDanmaku(id: string, text = "正文"): LiveMessage {
  return {
    id,
    roomId: 6,
    kind: "danmaku",
    user: "用户",
    text,
    currentRoomFanMedal: "unknown",
  };
}

afterEach(() => {
  clearMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("useDanmakuRuntime room batches", () => {
  test("keeps interaction details for statistics in the shared history", () => {
    const { result } = renderHook(() => useDanmakuRuntime({
      config: DEFAULT_APP_CONFIG, roomSessions: CONNECTED_SESSIONS, stage: stageRows(3), windowLabel: "main",
    }));
    act(() => enqueueBatch(result.current, [
      { ...unknownDanmaku("sc"), kind: "super_chat", superChatPrice: 30 },
      { ...unknownDanmaku("gift"), kind: "gift", giftName: "小花花", giftCount: 4 },
      { ...unknownDanmaku("guard"), kind: "guard", guardLevel: 2 },
    ]));
    expect(historySnapshot(result.current)).toMatchObject([
      { kind: "super_chat", superChatPrice: 30 },
      { kind: "gift", giftName: "小花花", giftCount: 4 },
      { kind: "guard", guardLevel: 2 },
    ]);
  });

  test("counts hidden message types but excludes blocked senders from stats", () => {
    const config = configWithRules([uidRule("hide")]);
    config.messageDisplay = { ...config.messageDisplay, showGift: false };
    const { result } = renderHook(() => useDanmakuRuntime({
      config, roomSessions: CONNECTED_SESSIONS, stage: stageRows(3), windowLabel: "main",
    }));
    const gift = { ...unknownDanmaku("gift"), kind: "gift" as const, giftCount: 4 };
    act(() => enqueueBatch(result.current, [gift, { ...gift, id: "blocked", senderUid: 42 }]));
    act(() => result.current.setShowStats(true));
    expect(result.current.statsSnapshots.byRoom[6].gifts.count).toBe(4);
    expect(result.current.statsSnapshot.totalMessages).toBe(1);
    expect(historySnapshot(result.current)).toEqual([]);
    expect(result.current.items).toEqual([]);
  });

  test("keeps room sources and scoped stats until the next connection cycle", () => {
    vi.useFakeTimers();
    let roomSessions: RoomSessionSnapshot[] = [
      connected("s1", 6),
      connected("s2", 7),
    ];
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
      result.current.enqueueLiveBatch({
        sessionId: "s1",
        roomId: 6,
        anchorName: " 主播甲 ",
        activeSourceCount: 2,
        messages: [{ ...unknownDanmaku("room-6", "甲消息"), roomId: 6 }],
      });
      result.current.enqueueLiveBatch({
        sessionId: "s2",
        roomId: 7,
        activeSourceCount: 2,
        messages: [{ ...unknownDanmaku("room-7", "乙消息"), roomId: 7 }],
      });
      vi.advanceTimersByTime(1_000);
    });

    expect(result.current.roomSources).toEqual([
      { roomId: 6, label: "主播甲 · 6" },
      { roomId: 7, label: "7" },
    ]);
    expect(historySnapshot(result.current).map((item) => item.sourceRoomId)).toEqual([
      6,
      7,
    ]);
    expect(result.current.statsSnapshots.all.totalMessages).toBe(2);
    expect(result.current.statsSnapshots.byRoom[6]?.totalMessages).toBe(1);
    expect(result.current.statsSnapshots.byRoom[7]?.totalMessages).toBe(1);

    roomSessions = [];
    rerender();

    expect(result.current.roomSources).toEqual([
      { roomId: 6, label: "主播甲 · 6" },
      { roomId: 7, label: "7" },
    ]);
    expect(result.current.statsSnapshots.all.totalMessages).toBe(2);

    roomSessions = [connected("s3", 8)];
    rerender();

    expect(result.current.roomSources).toEqual([]);
    expect(historySnapshot(result.current)).toEqual([]);
    expect(result.current.statsSnapshots.all.totalMessages).toBe(0);
  });

  test("keeps audience samples while stats are closed and discards them on a new cycle", () => {
    vi.useFakeTimers();
    let roomSessions = CONNECTED_SESSIONS;
    let onlineCounts = [{ roomId: 6, count: 45 }];
    const { result, rerender } = renderHook(() => useDanmakuRuntime({
      config: DEFAULT_APP_CONFIG, roomSessions, onlineCounts, stage: stageRows(3), windowLabel: "main",
    }));
    vi.setSystemTime(Date.now() + 60_000);
    onlineCounts = [{ roomId: 6, count: 52 }];
    rerender();
    act(() => result.current.setShowStats(true));
    expect(result.current.statsSnapshots.byRoom[6].trend.recent).toEqual([[0, 45], [0, 52]]);
    roomSessions = [];
    onlineCounts = [];
    rerender();
    roomSessions = [connected("new", 7)];
    rerender();
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.statsSnapshots.byRoom[6]).toBeUndefined();
    expect(result.current.statsSnapshot.trend.recent).toEqual([[0, null]]);
  });

  test("replays a valid batch that arrived before initial sessions are ready", () => {
    let roomSessions: RoomSessionSnapshot[] = [];
    let roomSessionsReady = false;
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        roomSessionsReady,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.enqueueLiveBatch(batch("s1", 6, "牌甲", "early"));
    });
    expect(historySnapshot(result.current)).toEqual([]);

    roomSessions = [connected("s1", 6)];
    roomSessionsReady = true;
    rerender();

    expect(historySnapshot(result.current).map((item) => item.text)).toEqual([
      "early",
    ]);
    rerender();
    expect(historySnapshot(result.current).map((item) => item.text)).toEqual([
      "early",
    ]);
  });

  test("accepts through an enqueue function retained before readiness", () => {
    let roomSessions: RoomSessionSnapshot[] = [];
    let roomSessionsReady = false;
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        roomSessionsReady,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );
    const appListenerEnqueue = result.current.enqueueLiveBatch;

    act(() => result.current.setShowHistory(true));
    roomSessions = [connected("s1", 6)];
    roomSessionsReady = true;
    rerender();
    act(() => appListenerEnqueue(batch("s1", 6, "牌甲", "after-ready")));

    expect(historySnapshot(result.current).map((item) => item.text)).toEqual([
      "after-ready",
    ]);
  });

  test("rejects a stale batch that was buffered before initial readiness", () => {
    let roomSessions: RoomSessionSnapshot[] = [];
    let roomSessionsReady = false;
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        roomSessionsReady,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => result.current.enqueueLiveBatch(batch("stale", 6, "牌", "ignored")));
    roomSessions = [connected("current", 6)];
    roomSessionsReady = true;
    rerender();

    expect(historySnapshot(result.current)).toEqual([]);
  });

  test("keeps only the newest 64 batches before initial readiness", () => {
    let roomSessions: RoomSessionSnapshot[] = [];
    let roomSessionsReady = false;
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        roomSessionsReady,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      for (let index = 0; index < 65; index += 1) {
        result.current.enqueueLiveBatch(batch("s1", 6, "牌", `message-${index}`));
      }
    });
    roomSessions = [connected("s1", 6)];
    roomSessionsReady = true;
    rerender();

    expect(historySnapshot(result.current)).toHaveLength(64);
    expect(historySnapshot(result.current)[0]?.text).toBe("message-1");
    expect(
      historySnapshot(result.current)[
        historySnapshot(result.current).length - 1
      ]?.text,
    ).toBe("message-64");
  });

  test("accepts two current room batches in arrival order", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions: [connected("s1", 6), connected("s2", 7)],
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.enqueueLiveBatch(batch("s1", 6, "牌甲", "left"));
      result.current.enqueueLiveBatch(batch("s2", 7, "牌乙", "right"));
    });

    expect(historySnapshot(result.current).map((item) => item.text)).toEqual([
      "left",
      "right",
    ]);
  });

  test("rejects a stale batch before filter pause and history side effects", () => {
    const invokeCalls: string[] = [];
    mockIPC((command) => {
      invokeCalls.push(command);
      return null;
    });
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config: configWithRules([fanRule()]),
        roomSessions: [connected("current", 6)],
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() =>
      result.current.enqueueLiveBatch(
        batch("stale", 6, "牌", "ignored", {
          currentRoomFanMedal: "unknown",
        }),
      ),
    );

    expect(historySnapshot(result.current)).toEqual([]);
    expect(invokeCalls).not.toContain("pause_fan_medal_rules_for_session");
  });

  test("rejects messages whose embedded room differs from the batch", () => {
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions: [connected("current", 6)],
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() =>
      result.current.enqueueLiveBatch(
        batch("current", 6, "牌", "ignored", { roomId: 7 }),
      ),
    );

    expect(historySnapshot(result.current)).toEqual([]);
  });

  test("same upstream id from two rooms receives unique display ids", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions: [connected("s1", 6), connected("s2", 7)],
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.enqueueLiveBatch(batch("s1", 6, "牌甲", "one", { id: "same" }));
      result.current.enqueueLiveBatch(batch("s2", 7, "牌乙", "two", { id: "same" }));
      vi.advanceTimersByTime(500);
    });

    act(() => {
      result.current.startDanmakuItem(result.current.items[0].id, 0);
      vi.advanceTimersByTime(200);
    });
    const ids = [...result.current.items, ...result.current.verticalItems].map(
      (item) => item.id,
    );
    expect(new Set(ids).size).toBe(2);
  });

  test("keeps a trimmed source label on queued items and omits single-source labels", () => {
    vi.useFakeTimers();
    let roomSessions = [connected("s1", 6), connected("s2", 7)];
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.enqueueLiveBatch(batch("s1", 6, "  牌甲  ", "first"));
      vi.advanceTimersByTime(500);
    });
    expect(result.current.items).toEqual([
      expect.objectContaining({ sourceLabel: "牌甲" }),
    ]);

    roomSessions = [connected("s1", 6)];
    rerender();
    expect(result.current.items).toEqual([
      expect.objectContaining({ sourceLabel: "牌甲" }),
    ]);

    act(() => {
      result.current.startDanmakuItem(result.current.items[0].id, 0);
      result.current.enqueueLiveBatch({
        ...batch("s1", 6, "不显示", "second"),
        activeSourceCount: 1,
      });
      vi.advanceTimersByTime(500);
    });
    expect(result.current.items[result.current.items.length - 1]).toEqual(
      expect.not.objectContaining({ sourceLabel: expect.any(String) }),
    );
  });

  test("assigns five unique stable source colors to active room sessions", () => {
    vi.useFakeTimers();
    const roomSessions = [
      connected("s1", 6),
      connected("s2", 7),
      connected("s3", 8),
      connected("s4", 9),
      connected("s5", 10),
    ];
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        stage: stageRows(5),
        windowLabel: "main",
      }),
    );

    act(() => {
      roomSessions.forEach((session, index) => {
        result.current.enqueueLiveBatch(
          batch(
            session.sessionId,
            session.roomId as number,
            `牌${index + 1}`,
            `room-${index + 1}`,
          ),
        );
      });
      vi.advanceTimersByTime(500);
    });

    for (let index = 0; index < 5; index++) {
      act(() => {
        result.current.startDanmakuItem(result.current.items[index].id, 0);
        vi.advanceTimersByTime(100);
      });
    }
    const sourceColors = result.current.items.map(
      (item) => item.sourceColorIndex,
    );
    expect(sourceColors).toHaveLength(5);
    expect(sourceColors.every((color) => typeof color === "number")).toBe(true);
    expect(new Set(sourceColors).size).toBe(5);

    const firstColor = result.current.items.find(
      (item) => item.text === "room-1",
    )?.sourceColorIndex;
    act(() => {
      vi.advanceTimersByTime(20_000);
      result.current.enqueueLiveBatch(batch("s1", 6, "牌1", "room-1-again"));
      vi.advanceTimersByTime(500);
    });
    expect(
      result.current.items.find((item) => item.text === "room-1-again")
        ?.sourceColorIndex,
    ).toBe(firstColor);
  });

  test("keeps paused fan medal rules isolated by batch room", () => {
    const calls: Array<{ command: string; payload: unknown }> = [];
    mockIPC((command, payload) => {
      calls.push({ command, payload });
      return null;
    });
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config: configWithRules([fanRule()]),
        roomSessions: [connected("s1", 6), connected("s2", 7)],
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.enqueueLiveBatch(
        batch("s1", 6, "牌甲", "one", { currentRoomFanMedal: "unknown" }),
      );
      result.current.enqueueLiveBatch(
        batch("s2", 7, "牌乙", "two", { currentRoomFanMedal: "unknown" }),
      );
    });

    expect(calls).toEqual([
      {
        command: "pause_fan_medal_rules_for_session",
        payload: { sessionId: "s1", roomId: 6, ruleIds: ["fan-only"] },
      },
      {
        command: "pause_fan_medal_rules_for_session",
        payload: { sessionId: "s2", roomId: 7, ruleIds: ["fan-only"] },
      },
    ]);
  });

  test("re-pauses an unknown medal after the same room receives a new lease", () => {
    const calls: Array<{ command: string; payload: unknown }> = [];
    mockIPC((command, payload) => {
      calls.push({ command, payload });
      return null;
    });
    let roomSessions = [connected("old", 6), connected("other", 7)];
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: configWithRules([fanRule()]),
        roomSessions,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() =>
      result.current.enqueueLiveBatch(
        batch("old", 6, "牌", "old", { currentRoomFanMedal: "unknown" }),
      ),
    );
    roomSessions = [connected("new", 6), connected("other", 7)];
    rerender();
    act(() =>
      result.current.enqueueLiveBatch(
        batch("new", 6, "牌", "new", { currentRoomFanMedal: "unknown" }),
      ),
    );

    expect(calls).toEqual([
      {
        command: "pause_fan_medal_rules_for_session",
        payload: { sessionId: "old", roomId: 6, ruleIds: ["fan-only"] },
      },
      {
        command: "pause_fan_medal_rules_for_session",
        payload: { sessionId: "new", roomId: 6, ruleIds: ["fan-only"] },
      },
    ]);
  });

  test("retains horizontal items, history, and stats after all sessions disconnect", () => {
    vi.useFakeTimers();
    let roomSessions = [connected("s1", 6)];
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
      result.current.enqueueLiveBatch(batch("s1", 6, "牌", "flying"));
      vi.advanceTimersByTime(500);
    });
    roomSessions = [];
    rerender();

    expect(result.current.items).toHaveLength(1);
    expect(historySnapshot(result.current)).toHaveLength(1);
    expect(result.current.statsSnapshot.totalMessages).toBe(1);
  });

  test("retains vertical items after all sessions disconnect", () => {
    vi.useFakeTimers();
    let roomSessions = [connected("s1", 6)];
    const config: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      appearance: { ...DEFAULT_APP_CONFIG.appearance, messageFlow: "vertical" },
    };
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.enqueueLiveBatch(batch("s1", 6, "牌", "row"));
      vi.advanceTimersByTime(500);
    });
    roomSessions = [];
    rerender();

    expect(result.current.verticalItems).toHaveLength(1);
  });

  test("clears retained live state when the next connection cycle begins", () => {
    vi.useFakeTimers();
    let roomSessions = [connected("s1", 6)];
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config: DEFAULT_APP_CONFIG,
        roomSessions,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
      result.current.enqueueLiveBatch(batch("s1", 6, "牌", "first-cycle"));
      vi.advanceTimersByTime(500);
    });
    roomSessions = [];
    rerender();
    expect(result.current.items).toHaveLength(1);

    roomSessions = [connected("s2", 7)];
    rerender();

    expect(result.current.items).toEqual([]);
    expect(historySnapshot(result.current)).toEqual([]);
    expect(result.current.statsSnapshot.totalMessages).toBe(0);
  });
});

describe("useDanmakuRuntime flow routing", () => {
  test("routes after the config is committed before a same-commit layout callback", () => {
    vi.useFakeTimers();
    let config: AppConfig = DEFAULT_APP_CONFIG;
    let enqueueOnCommit = false;
    const { result, rerender } = renderHook(() => {
      const runtime = useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      });
      useLayoutEffect(() => {
        if (!enqueueOnCommit) {
          return;
        }
        enqueueBatch(runtime, [unknownDanmaku("same-render")]);
      }, [runtime.messageFlow]);
      return runtime;
    });

    config = {
      ...DEFAULT_APP_CONFIG,
      appearance: {
        ...DEFAULT_APP_CONFIG.appearance,
        messageFlow: "vertical",
      },
    };
    enqueueOnCommit = true;
    rerender();
    act(() => vi.advanceTimersByTime(500));

    expect(result.current.items).toEqual([]);
    expect(result.current.verticalItems).toEqual([
      expect.objectContaining({ text: "正文" }),
    ]);
    expect(result.current.showHistory).toBe(false);
    act(() => result.current.setShowHistory(true));
    expect(historySnapshot(result.current)).toEqual([
      expect.objectContaining({ id: "current:same-render:0" }),
    ]);
  });

  test("routes one accepted message only to vertical mode and counts history once", () => {
    vi.useFakeTimers();
    const config: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      appearance: {
        ...DEFAULT_APP_CONFIG.appearance,
        messageFlow: "vertical",
      },
    };
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      enqueueBatch(result.current, [unknownDanmaku("vertical")]);
      vi.advanceTimersByTime(500);
    });

    expect(result.current.items).toEqual([]);
    expect(result.current.verticalItems).toHaveLength(1);
    expect(historySnapshot(result.current)).toHaveLength(1);
  });

  test("realtime expiry affects display only, not history or stats", () => {
    vi.useFakeTimers();
    const config: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      appearance: { ...DEFAULT_APP_CONFIG.appearance, messageFlow: "vertical", density: "low" },
    };
    const { result } = renderHook(() => useDanmakuRuntime({
      config, roomSessions: CONNECTED_SESSIONS, stage: stageRows(3), windowLabel: "main",
    }));
    act(() => {
      result.current.setShowStats(true);
      enqueueBatch(result.current, Array.from({ length: 30 }, (_, index) => unknownDanmaku(`row-${index}`)));
      vi.advanceTimersByTime(2000);
    });
    expect(result.current.readLoad()).toMatchObject({ waitingMs: 2000, available: null });
    expect(result.current.readLoad().multiplier).toBeGreaterThan(1);
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.readLoad()).toMatchObject({ waitingMs: 0, multiplier: 1, pending: 0 });
    expect(result.current.verticalFlowStatus.droppedTotal).toBeGreaterThan(0);
    expect(historySnapshot(result.current)).toHaveLength(30);
    expect(result.current.statsSnapshots.all.totalMessages).toBe(30);
  });

  test("mode change clears displays but preserves history and stats", () => {
    vi.useFakeTimers();
    let config: AppConfig = DEFAULT_APP_CONFIG;
    const { result, rerender } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
      enqueueBatch(result.current, [unknownDanmaku("before-switch")]);
      vi.advanceTimersByTime(500);
    });

    config = {
      ...DEFAULT_APP_CONFIG,
      appearance: {
        ...DEFAULT_APP_CONFIG.appearance,
        messageFlow: "vertical",
      },
    };
    rerender();

    expect(result.current.items).toEqual([]);
    expect(result.current.verticalItems).toEqual([]);
    expect(historySnapshot(result.current)).toHaveLength(1);
    expect(result.current.statsSnapshot.totalMessages).toBe(1);
  });

  test.each(["horizontal", "vertical"] as const)("sends a single %s message and keeps history and stats after clearing", messageFlow => {
    vi.useFakeTimers();
    const config = { ...DEFAULT_APP_CONFIG, mockPanelEnabled: true,
      appearance: { ...DEFAULT_APP_CONFIG.appearance, messageFlow } };
    const { result } = renderHook(() => useDanmakuRuntime({ config, roomSessions: [], stage: stageRows(3), windowLabel: "main" }));
    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
      result.current.handleMockAction({ manual: { kind: "danmaku", user: "小明", text: "单发", color: "#00ff00" } });
    });
    act(() => vi.advanceTimersByTime(1000));
    expect([...result.current.items, ...result.current.verticalItems]).toMatchObject([{ text: "单发", textColor: "#00ff00" }]);
    act(() => result.current.handleMockAction("clear"));
    expect([...result.current.items, ...result.current.verticalItems]).toEqual([]);
    expect(historySnapshot(result.current)).toHaveLength(1);
    expect(result.current.statsSnapshot.totalMessages).toBe(1);
    expect(result.current.mock).toMatchObject({ active: false, totalGenerated: 1 });
  });

  test("switches weights while running and stops at the configured duration", () => {
    vi.useFakeTimers();
    const config: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      mockPanelEnabled: true,
      appearance: {
        ...DEFAULT_APP_CONFIG.appearance,
        messageFlow: "vertical",
      },
    };
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: [],
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.handleMockAction({ settings: { scene: "自定义", duration: 30, rate: 5,
        weights: { danmaku: 1, guard: 0, gift: 0, super_chat: 0 } } });
      result.current.handleMockAction("start");
    });
    act(() => vi.advanceTimersByTime(800));
    expect(historySnapshot(result.current).map(item => item.kind)).toEqual(Array(4).fill("danmaku"));
    act(() => result.current.handleMockAction({ settings: { ...result.current.mock.settings,
      weights: { danmaku: 0, guard: 0, gift: 0.5, super_chat: 0 } } }));
    act(() => vi.advanceTimersByTime(4200));

    expect(result.current.items).toEqual([]);
    expect(result.current.verticalItems.length).toBeGreaterThan(0);
    expect(result.current.mock.totalGenerated).toBe(25);
    expect(historySnapshot(result.current)).toHaveLength(25);
    expect(historySnapshot(result.current).slice(4).every((item) => item.kind === "gift")).toBe(true);
    act(() => vi.advanceTimersByTime(26000));
    expect(result.current.mock).toMatchObject({ active: false, totalGenerated: 150, elapsed: 30 });
  });
});

describe("horizontal admission", () => {
  function setup() {
    vi.useFakeTimers();
    return renderHook(() => useDanmakuRuntime({
      config: DEFAULT_APP_CONFIG, roomSessions: CONNECTED_SESSIONS, stage: stageRows(2), windowLabel: "main",
    }));
  }

  test("admits immediately, spaces a burst and sleeps with an empty queue", () => {
    const { result } = setup();
    const idleTimers = vi.getTimerCount();
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("a"), unknownDanmaku("b")]);
      vi.advanceTimersByTime(0);
    });
    expect(result.current.items).toHaveLength(1);
    act(() => {
      result.current.startDanmakuItem(result.current.items[0].id, 0);
      vi.advanceTimersByTime(249);
    });
    expect(result.current.items).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.items.map((item) => item.track)).toEqual([0, 1]);
    expect(vi.getTimerCount()).toBe(idleTimers);
  });

  test("only normal messages expire while waiting for a track; following clears pending work", () => {
    const { result } = setup();
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("a"), unknownDanmaku("b")]);
      vi.advanceTimersByTime(500);
    });
    act(() => {
      result.current.startDanmakuItem(result.current.items[0].id, 0);
      vi.advanceTimersByTime(500);
    });
    act(() => {
      result.current.startDanmakuItem(result.current.items[1].id, 0);
      enqueueBatch(result.current, [unknownDanmaku("c", "expired"), { ...unknownDanmaku("d", "priority"), isSelf: true }]);
      vi.advanceTimersByTime(3500);
    });
    act(() => {
      result.current.removeDanmakuItem(result.current.items[0].id);
      vi.advanceTimersByTime(500);
    });
    expect(result.current.items.map((item) => item.text)).toEqual(["正文", "priority"]);
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("new")]);
      result.current.setVideoFollowing(true);
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.items).toEqual([]);
  });

  test("waits for the real animation start and resumes ahead of a slow SC on the other track", () => {
    const { result } = setup();
    act(() => {
      enqueueBatch(result.current, [
        { ...unknownDanmaku("sc"), kind: "super_chat", superChatPrice: 2000 },
        { ...unknownDanmaku("first"), isSelf: true },
        { ...unknownDanmaku("next"), isSelf: true },
      ]);
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.items).toHaveLength(1);
    act(() => {
      result.current.startDanmakuItem(result.current.items[0].id, 0);
      vi.advanceTimersByTime(250);
    });
    expect(result.current.items).toHaveLength(2);
    const first = result.current.items[1];
    const motion = first.motion!;
    const wait = Math.ceil((motion.distance - motion.startX - 32 + 120) / motion.speed * 1000);
    act(() => {
      result.current.startDanmakuItem(first.id, 0);
      vi.advanceTimersByTime(wait - 1);
    });
    expect(result.current.items).toHaveLength(2);
    act(() => vi.advanceTimersByTime(2));
    expect(result.current.items[2].track).toBe(first.track);
  });
});

test.each(["horizontal", "vertical"] as const)("preserves gift fields in %s mode", (messageFlow) => {
  vi.useFakeTimers();
  const config = {
    ...DEFAULT_APP_CONFIG,
    appearance: { ...DEFAULT_APP_CONFIG.appearance, messageFlow },
  };
  const { result } = renderHook(() => useDanmakuRuntime({
    config, roomSessions: CONNECTED_SESSIONS, stage: stageRows(3), windowLabel: "main",
  }));
  const fields = {
    giftId: 34016, giftName: "小花花", giftCount: 3,
    giftIconUrl: "https://s1.hdslb.com/flower.png", text: "甲 送出 小花花 x3",
  };
  act(() => enqueueBatch(result.current, [
    { id: "flower", roomId: 6, user: "甲", kind: "gift", ...fields },
  ]));
  act(() => vi.advanceTimersByTime(500));
  const items = messageFlow === "vertical" ? result.current.verticalItems : result.current.items;
  expect(items[0]).toMatchObject(fields);
});

describe("horizontal reflow", () => {
  function setup(rows = 2) {
    vi.useFakeTimers();
    const initialProps = { stage: stageRows(rows), config: DEFAULT_APP_CONFIG, roomSessions: CONNECTED_SESSIONS };
    const view = renderHook((props) => useDanmakuRuntime({ ...props, windowLabel: "main" }), { initialProps });
    return { ...view, initialProps };
  }

  test("reserves adjacent rows for large emotes, then remeasures visible content without a restart", () => {
    const { result, rerender, initialProps } = setup(3);
    act(() => {
      enqueueBatch(result.current, [{ ...unknownDanmaku("large"), segments: [
        { type: "emote", text: "大", url: "img", isLarge: true },
      ] }, unknownDanmaku("second")]);
      vi.advanceTimersByTime(0);
    });
    const first = result.current.items[0];
    act(() => {
      result.current.startDanmakuItem(first.id, 0);
      vi.advanceTimersByTime(200);
    });
    expect(result.current.items.map((item) => item.liveTop)).toEqual([16, 92]);
    const config = { ...initialProps.config,
      appearance: { ...initialProps.config.appearance, fontSize: 32, showUsername: true },
      messageDisplay: { ...initialProps.config.messageDisplay, showEmotes: false } };
    rerender({ ...initialProps, config });
    const updated = result.current.items[0];
    expect(updated.id).toBe(first.id);
    expect(updated.motion).toMatchObject({ speed: first.motion!.speed, startX: first.motion!.startX, fontSize: 32 });
    expect(updated.motion!.distance).not.toBe(first.motion!.distance);
    expect(updated.motion!.distance / updated.duration).toBeCloseTo(first.motion!.speed);
  });

  test("narrowing preserves in-flight motion and blocks overtaking while the old item is outside", () => {
    const { result, rerender, initialProps } = setup(1);
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("first")]);
      vi.advanceTimersByTime(0);
    });
    const first = result.current.items[0];
    act(() => result.current.startDanmakuItem(first.id, 0));
    rerender({ ...initialProps, stage: { ...stageRows(1), width: 320 } });
    act(() => {
      enqueueBatch(result.current, [{ ...unknownDanmaku("second"), isSelf: true }]);
      vi.advanceTimersByTime(2000);
    });
    expect(result.current.items).toEqual([first]);
    act(() => vi.advanceTimersByTime(7000));
    expect(result.current.items[1].motion?.startX).toBe(352);
  });

  test("moves displaced items up when safe, retires ordinary overflow and never wraps", () => {
    const { result, rerender, initialProps } = setup(3);
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("first"), unknownDanmaku("second"), unknownDanmaku("third")]);
      vi.advanceTimersByTime(0);
    });
    for (const index of [0, 1]) act(() => {
      result.current.startDanmakuItem(result.current.items[index].id, 0);
      vi.advanceTimersByTime(200);
    });
    const [first, second, third] = result.current.items;
    act(() => result.current.removeDanmakuItem(second.id));
    rerender({ ...initialProps, stage: { ...stageRows(2), topOffset: 4 } });
    expect(result.current.items[1]).toMatchObject({ id: third.id, track: 1, liveTop: 42, motion: third.motion });
    rerender({ ...initialProps, stage: stageRows(1) });
    expect(result.current.items.map((item) => item.id)).toEqual([first.id]);
    rerender(initialProps);
    expect(result.current.items).toEqual([first]);
  });

  test("shrinking the window suspends protected progress and restores it only once", () => {
    const { result, rerender, initialProps } = setup(3);
    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
      enqueueBatch(result.current, [unknownDanmaku("first")]);
      vi.advanceTimersByTime(0);
    });
    act(() => {
      result.current.startDanmakuItem(result.current.items[0].id, 0);
      enqueueBatch(result.current, [{ ...unknownDanmaku("sc"), kind: "super_chat", superChatPrice: 1000 }]);
      vi.advanceTimersByTime(200);
    });
    const sc = result.current.items[1];
    act(() => {
      result.current.startDanmakuItem(sc.id, 0);
      vi.advanceTimersByTime(400);
    });
    rerender({ ...initialProps, stage: stageRows(1) });
    expect(result.current.items).toHaveLength(1);
    act(() => vi.advanceTimersByTime(6000));
    rerender(initialProps);
    act(() => vi.advanceTimersByTime(0));
    const restored = result.current.items.find((item) => item.id === sc.id)!;
    expect(restored.motion?.startX).toBeCloseTo(sc.motion!.startX - 0.4 * sc.motion!.speed);
    expect(restored.duration).toBeCloseTo(sc.duration - 0.4);
    expect(historySnapshot(result.current)).toHaveLength(2);
    expect(result.current.statsSnapshot.kindCounts.super_chat).toBe(1);
  });

  test("zero space expires ordinary entries and clears suspended items when their session leaves", () => {
    const { result, rerender, initialProps } = setup(0);
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("expired"), { ...unknownDanmaku("self"), isSelf: true }]);
      vi.advanceTimersByTime(4000);
    });
    expect(result.current.items).toEqual([]);
    rerender({ ...initialProps, stage: stageRows(2) });
    act(() => vi.advanceTimersByTime(0));
    expect(result.current.items[0].isSelf).toBe(true);
    rerender(initialProps);
    expect(result.current.items).toEqual([]);
    rerender({ ...initialProps, stage: stageRows(2), roomSessions: [connected("another", 7)] });
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.items).toEqual([]);
  });
});

describe("guard voyages", () => {
  function guard(user: string): LiveMessage {
    return { id: user, user, text: `${user} 开通 舰长`, roomId: 6, kind: "guard", guardLevel: 3 };
  }

  function setup(roomSessions = CONNECTED_SESSIONS, config = DEFAULT_APP_CONFIG) {
    vi.useFakeTimers();
    return renderHook((props) => useDanmakuRuntime({ ...props, stage: stageRows(3), windowLabel: "main" }), {
      initialProps: { config, roomSessions },
    });
  }

  test("keeps ordinary and protected tracks moving and admits new items under the voyage", () => {
    const { result } = setup();
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("first"), unknownDanmaku("second")]);
      vi.advanceTimersByTime(0);
    });
    act(() => {
      result.current.startDanmakuItem(result.current.items[0].id, 0);
      vi.advanceTimersByTime(200);
    });
    const before = result.current.items;
    expect(before).toHaveLength(2);
    act(() => {
      result.current.startDanmakuItem(before[1].id, 0);
      enqueueBatch(result.current, [guard("甲"), { ...unknownDanmaku("sc"), kind: "super_chat", superChatPrice: 100 }]);
      vi.advanceTimersByTime(200);
    });
    expect(result.current.guardAnnouncement?.user).toBe("甲");
    const during = result.current.items;
    expect(during.slice(0, 2)).toEqual(before);
    expect(during[2]).toMatchObject({ kind: "super_chat", track: 2 });
    act(() => {
      result.current.startDanmakuItem(during[2].id, 0);
      vi.advanceTimersByTime(6000);
    });
    expect(result.current.guardAnnouncement).toBeUndefined();
    expect(result.current.items).toBe(during);
  });

  test("plays three arrivals in order, showing overflow as text and counting each arrival once", () => {
    const { result } = setup();
    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
      enqueueBatch(result.current, ["甲", "乙", "丙", "丁"].map(guard));
    });
    act(() => vi.advanceTimersByTime(5999));
    expect(result.current.guardAnnouncement?.user).toBe("甲");
    expect(result.current.items.map((item) => item.user)).toEqual(["丁"]);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.guardAnnouncement?.user).toBe("乙");
    act(() => vi.advanceTimersByTime(6000));
    expect(result.current.guardAnnouncement?.user).toBe("丙");
    act(() => vi.advanceTimersByTime(6000));
    expect(result.current.guardAnnouncement).toBeUndefined();
    expect(historySnapshot(result.current)).toHaveLength(4);
    expect(result.current.statsSnapshot.kindCounts.guard).toBe(4);
  });

  test("filters before display, clears on hide and does not replay after video following", () => {
    const config = configWithRules([uidRule("hide")]);
    const { result, rerender } = setup(CONNECTED_SESSIONS, config);
    act(() => enqueueBatch(result.current, [{ ...guard("屏蔽"), senderUid: 42 }, guard("甲")]));
    expect(result.current.guardAnnouncement?.user).toBe("甲");
    const hidden = { ...config, messageDisplay: { ...config.messageDisplay, showGuard: false } };
    rerender({ config: hidden, roomSessions: CONNECTED_SESSIONS });
    act(() => enqueueBatch(result.current, [guard("关闭")]));
    expect(result.current.guardAnnouncement).toBeUndefined();
    rerender({ config, roomSessions: CONNECTED_SESSIONS });
    act(() => {
      enqueueBatch(result.current, [guard("乙"), guard("丙")]);
      result.current.setVideoFollowing(true);
      enqueueBatch(result.current, [guard("丁")]);
    });
    act(() => result.current.setVideoFollowing(false));
    expect(result.current.guardAnnouncement).toBeUndefined();
  });

  test("keeps only active room arrivals in vertical mode", () => {
    const config: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      appearance: { ...DEFAULT_APP_CONFIG.appearance, messageFlow: "vertical" },
    };
    const second = connected("second", 7);
    const { result, rerender } = setup([...CONNECTED_SESSIONS, second], config);
    act(() => {
      enqueueBatch(result.current, [guard("甲")]);
      result.current.enqueueLiveBatch(batch("second", 7, "粉丝牌", "乙 开通 提督", {
        kind: "guard", guardLevel: 2, user: "乙",
      }));
    });
    rerender({ config, roomSessions: [second] });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.guardAnnouncement?.sourceLabel).toBe("粉丝牌");
    expect(result.current.verticalItems).toEqual([]);
    rerender({ config: DEFAULT_APP_CONFIG, roomSessions: [second] });
    expect(result.current.guardAnnouncement).toBeUndefined();
  });

  test("falls back to text for an unknown level or reduced motion", () => {
    const { result } = setup();
    act(() => enqueueBatch(result.current, [{ ...guard("甲"), guardLevel: undefined }]));
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      act(() => enqueueBatch(result.current, [guard("乙")]));
      act(() => vi.advanceTimersByTime(0));
      act(() => result.current.startDanmakuItem(result.current.items[0].id, 0));
      act(() => vi.advanceTimersByTime(1000));
      expect(result.current.guardAnnouncement).toBeUndefined();
      expect(result.current.items.map((item) => item.user)).toEqual(["甲", "乙"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("cancels mock guards on disable and rejects simulation during video or live playback", () => {
    const config = { ...DEFAULT_APP_CONFIG, mockPanelEnabled: true };
    const { result, rerender } = setup([], config);
    const send = () => result.current.handleMockAction({ manual: { kind: "guard", user: "模拟", level: 2 } });
    act(() => { send(); send(); result.current.handleMockAction("start"); });
    rerender({ config: DEFAULT_APP_CONFIG, roomSessions: [] });
    rerender({ config, roomSessions: [] });
    expect(result.current.mock).toMatchObject({ active: false, queuedGuards: 0 });
    expect(result.current.guardAnnouncement).toBeUndefined();
    act(() => result.current.setVideoFollowing(true));
    act(() => { send(); result.current.handleMockAction("start"); });
    act(() => result.current.setVideoFollowing(false));
    rerender({ config, roomSessions: CONNECTED_SESSIONS });
    act(() => {
      enqueueBatch(result.current, [guard("真实")]);
      send();
      result.current.handleMockAction("clear");
      result.current.handleMockAction("start");
    });
    expect(result.current.mock).toMatchObject({ active: false, queuedGuards: 0, totalGenerated: 2 });
    expect(result.current.guardAnnouncement?.user).toBe("真实");
  });

  test("previews high-rate mock guards without a backlog of text", () => {
    const { result } = setup([], { ...DEFAULT_APP_CONFIG, mockPanelEnabled: true });
    act(() => {
      result.current.handleMockAction({ settings: { scene: "自定义", duration: 0, rate: 50,
        weights: { danmaku: 0, guard: 1, gift: 0, super_chat: 0 } } });
      result.current.handleMockAction("start");
    });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.guardAnnouncement?.kind).toBe("guard");
    expect(result.current.mock.totalGenerated).toBe(50);
    expect(result.current.items).toEqual([]);
    expect(result.current.mock.queuedGuards).toBe(0);
    act(() => result.current.handleMockAction("stop"));
    act(() => result.current.handleMockAction("clear"));
    expect(result.current.guardAnnouncement).toBeUndefined();
  });

  test("queues manual guards in order without an automatic run", () => {
    const { result } = setup([], { ...DEFAULT_APP_CONFIG, mockPanelEnabled: true });
    act(() => {
      for (const level of [3, 2, 1, 3] as const) {
        result.current.handleMockAction({ manual: { kind: "guard", user: "测试", level } });
      }
    });
    expect(result.current.mock).toMatchObject({ active: false, queuedGuards: 3, totalGenerated: 4 });
    for (const guardLevel of [3, 2, 1, 3]) {
      expect(result.current.guardAnnouncement?.guardLevel).toBe(guardLevel);
      act(() => vi.advanceTimersByTime(6000));
    }
    expect(result.current.guardAnnouncement).toBeUndefined();
  });
});

describe("useDanmakuRuntime followed users", () => {
  test("propagates followed user decisions to visible items", async () => {
    vi.useFakeTimers();
    const config = configWithRules([uidRule("highlight")]);
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      enqueueBatch(result.current, [
        {
          id: "followed",
          roomId: 6,
          senderUid: 42,
          currentRoomFanMedalLevel: 13,
          kind: "danmaku",
          user: "关注用户",
          text: "正文",
        },
      ]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(result.current.items).toEqual([
      expect.objectContaining({
        id: "current:followed:0-0",
        followedUser: true,
        highlighted: false,
        currentRoomFanMedalLevel: 13,
      }),
    ]);
  });

  test("keeps hidden followed uid messages out of items and history", async () => {
    vi.useFakeTimers();
    const config = configWithRules([uidRule("hide")]);
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      enqueueBatch(result.current, [
        {
          id: "hidden",
          roomId: 6,
          senderUid: 42,
          kind: "danmaku",
          user: "屏蔽用户",
          text: "正文",
        },
      ]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(result.current.items).toEqual([]);
    expect(historySnapshot(result.current)).toEqual([]);
  });
});

describe("useDanmakuRuntime fan medal pauses", () => {
  test("rejects wrong-room unknown medals before filter side effects", async () => {
    vi.useFakeTimers();
    const calls: Array<{ command: string; payload: unknown }> = [];
    mockIPC((command, payload) => {
      calls.push({ command, payload });
      return null;
    });
    const config = configWithRules([fanRule()]);
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      result.current.setShowStats(true);
    });
    act(() => {
      enqueueBatch(result.current, [
        { ...unknownDanmaku("wrong-room"), roomId: 7 },
      ]);
      vi.advanceTimersByTime(1_000);
    });

    expect(calls).toEqual([]);
    expect(historySnapshot(result.current)).toEqual([]);
    expect(result.current.statsSnapshot.totalMessages).toBe(0);
    expect(result.current.items).toEqual([]);

    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("current-room")]);
      vi.advanceTimersByTime(1_000);
    });

    expect(calls).toEqual([
      {
        command: "pause_fan_medal_rules_for_session",
        payload: { sessionId: "current", roomId: 6, ruleIds: ["fan-only"] },
      },
    ]);
    expect(historySnapshot(result.current)).toEqual([
      expect.objectContaining({ id: "current:current-room:0" }),
    ]);
    expect(result.current.statsSnapshot.totalMessages).toBe(1);
    expect(result.current.items).toEqual([
      expect.objectContaining({ id: "current:current-room:0-0" }),
    ]);
  });

  test("reports each uncertain rule once per connection and resets on clear", async () => {
    vi.useFakeTimers();
    const calls: Array<{ command: string; payload: unknown }> = [];
    mockIPC((command, payload) => {
      calls.push({ command, payload });
      return null;
    });
    const config = configWithRules([fanRule()]);
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("u1")]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(calls).toContainEqual({
      command: "pause_fan_medal_rules_for_session",
      payload: { sessionId: "current", roomId: 6, ruleIds: ["fan-only"] },
    });
    expect(result.current.items).toHaveLength(1);

    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("u2")]);
    });
    expect(
      calls.filter(
        ({ command }) => command === "pause_fan_medal_rules_for_session",
      ),
    ).toHaveLength(1);

    act(() => {
      result.current.clearLiveMessageState();
      enqueueBatch(result.current, [unknownDanmaku("u3")]);
    });
    expect(
      calls.filter(
        ({ command }) => command === "pause_fan_medal_rules_for_session",
      ),
    ).toHaveLength(2);
  });

  test("pauses immediately within a batch while other filters still hide", async () => {
    vi.useFakeTimers();
    const calls: Array<{ command: string; payload: unknown }> = [];
    mockIPC((command, payload) => {
      calls.push({ command, payload });
      return null;
    });
    const config = configWithRules(
      [
        fanRule("fan-first"),
        fanRule("fan-second"),
        {
          id: "uid-hide",
          enabled: true,
          name: "屏蔽用户",
          target: "senderUid",
          operator: "equals",
          value: "42",
          action: "hide",
        },
        {
          id: "comment-hide",
          enabled: true,
          name: "屏蔽正文",
          target: "text",
          operator: "contains",
          value: "剧透",
          action: "hide",
        },
      ],
      ["屏蔽"],
    );
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      result.current.setShowHistory(true);
      enqueueBatch(result.current, [
        unknownDanmaku("blocked-word", "命中屏蔽词"),
        { ...unknownDanmaku("blocked-user"), senderUid: 42 },
        unknownDanmaku("blocked-comment", "含有剧透内容"),
        unknownDanmaku("visible"),
      ]);
    });

    expect(calls).toContainEqual({
      command: "pause_fan_medal_rules_for_session",
      payload: {
        sessionId: "current",
        roomId: 6,
        ruleIds: ["fan-first", "fan-second"],
      },
    });
    expect(historySnapshot(result.current)).toEqual([
      expect.objectContaining({ id: "current:visible:3" }),
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.items).toEqual([
      expect.objectContaining({ id: "current:visible:3-0", text: "正文" }),
    ]);
  });

  test("keeps local pauses after the warning command fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const calls: string[] = [];
    mockIPC((command) => {
      calls.push(command);
      if (command === "pause_fan_medal_rules_for_session") {
        throw new Error("ipc unavailable");
      }
      return null;
    });
    const config = configWithRules([fanRule()]);
    const { result } = renderHook(() =>
      useDanmakuRuntime({
        config,
        roomSessions: CONNECTED_SESSIONS,
        stage: stageRows(3),
        windowLabel: "main",
      }),
    );

    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("u1")]);
    });
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      enqueueBatch(result.current, [unknownDanmaku("u2")]);
    });

    expect(
      calls.filter(
        (command) => command === "pause_fan_medal_rules_for_session",
      ),
    ).toHaveLength(1);
    expect(warn).toHaveBeenCalledOnce();
  });
});
