import { useState, type CSSProperties } from "react";
import {
  OverlayEditWorkspace,
  type OverlayMockProps,
} from "../components/OverlayEditWorkspace";
import { DanmakuOverlay } from "../components/DanmakuOverlay";
import { OnlineRankCountOverlay } from "../components/OnlineRankCountOverlay";
import { VerticalChatOverlay } from "../components/VerticalChatOverlay";
import type { HistoryMessage } from "../components/DanmakuHistoryDrawer";
import type { DanmakuItem, VerticalChatItem } from "../types/danmaku";
import type { OnlineRankCountItem } from "../hooks/useOnlineRankCounts";
import type { RoomSourceOption } from "../types/roomSession";
import { createFollowedUserPreviewItems, initialMock } from "../data/mockDanmaku";
import {
  createEmptyScopedStatsSnapshots,
  appendScopedStats, buildScopedStatsSnapshots, createScopedStatsState, updateScopedOnline,
  type ScopedStatsSnapshots, type StatsMessage,
} from "../utils/danmakuStats";
import { calculateTrackCount } from "../utils/danmakuRuntime";
import { ThemeScenarioScope } from "./ThemeScenarioScope";
import {
  PREVIEW_MULTI_ROOM_HORIZONTAL_ITEMS,
  PREVIEW_MULTI_ROOM_VERTICAL_ITEMS,
  PREVIEW_VERTICAL_BACKLOG_ITEMS,
  PREVIEW_VERTICAL_LONG_ITEMS,
  PREVIEW_VERTICAL_MIXED_ITEMS,
} from "./fixtures";

export type OverlayScenarioId =
  | "overlay-edit-basic"
  | "overlay-followed-messages"
  | "overlay-horizontal-multi-room"
  | "overlay-mock-idle"
  | "overlay-mock-active"
  | "overlay-history-empty"
  | "overlay-history-filled"
  | "overlay-history-search-empty"
  | "overlay-history-room-filter"
  | "overlay-stats-empty"
  | "overlay-stats-filled"
  | "overlay-stats-room-filter"
  | "overlay-narrow-history"
  | "overlay-narrow-stats"
  | "overlay-theme-light"
  | "overlay-vertical-multi-room"
  | "overlay-vertical-mixed"
  | "overlay-vertical-backlog"
  | "overlay-vertical-long";

export const OVERLAY_SCENARIOS = [
  { id: "overlay-edit-basic", label: "悬浮层 / 基础编辑" },
  { id: "overlay-followed-messages", label: "悬浮层 / 关注高亮" },
  { id: "overlay-horizontal-multi-room", label: "悬浮层 / 多房横向消息" },
  { id: "overlay-mock-idle", label: "悬浮层 / Mock 已停止" },
  { id: "overlay-mock-active", label: "悬浮层 / Mock 运行中" },
  { id: "overlay-history-empty", label: "悬浮层 / 历史空列表" },
  { id: "overlay-history-filled", label: "悬浮层 / 历史长列表" },
  { id: "overlay-history-search-empty", label: "悬浮层 / 历史无结果" },
  { id: "overlay-history-room-filter", label: "悬浮层 / 历史按房间筛选" },
  { id: "overlay-stats-empty", label: "悬浮层 / 统计空状态" },
  { id: "overlay-stats-filled", label: "悬浮层 / 统计完整数据" },
  { id: "overlay-stats-room-filter", label: "悬浮层 / 统计按房间筛选" },
  { id: "overlay-narrow-history", label: "悬浮层 / 窄屏历史" },
  { id: "overlay-narrow-stats", label: "悬浮层 / 窄屏统计" },
  { id: "overlay-theme-light", label: "悬浮层 / 亮色主题" },
  { id: "overlay-vertical-multi-room", label: "悬浮层 / 多房纵向消息" },
  { id: "overlay-vertical-mixed", label: "悬浮层 / 纵向混合消息" },
  { id: "overlay-vertical-backlog", label: "悬浮层 / 纵向积压" },
  { id: "overlay-vertical-long", label: "悬浮层 / 纵向长消息" },
] as const;

const OVERLAY_SCENARIO_IDS = new Set<string>(
  OVERLAY_SCENARIOS.map((scenario) => scenario.id),
);

export function isOverlayScenarioId(value: string): value is OverlayScenarioId {
  return OVERLAY_SCENARIO_IDS.has(value);
}

const PREVIEW_HISTORY: HistoryMessage[] = [
  {
    id: "preview-1",
    kind: "danmaku",
    sourceAnchorName: "主播甲",
    sourceRoomId: 6,
    user: "观众 A",
    text: "今天的直播也太好笑了",
    timestamp: 1,
  },
  {
    id: "preview-2",
    kind: "super_chat",
    sourceAnchorName: "主播乙",
    sourceRoomId: 7,
    user: "用于检查截断的超长用户名_Official",
    text: "这是一条用于检查历史列表长内容截断的弹幕",
    timestamp: 2,
  },
  ...Array.from({ length: 18 }, (_, index) => ({
    id: `preview-${index + 3}`,
    kind: "danmaku" as const,
    sourceAnchorName: index % 2 === 0 ? "主播甲" : "主播乙",
    sourceRoomId: index % 2 === 0 ? 6 : 7,
    user: `预览观众 ${index + 3}`,
    text: `第 ${index + 3} 条固定弹幕用于检查长列表滚动`,
    timestamp: index + 3,
  })),
];

const PREVIEW_ROOM_SOURCES: RoomSourceOption[] = [
  { roomId: 6, label: "主播甲 · 6" },
  { roomId: 7, label: "主播乙 · 7" },
];

const PREVIEW_ROOM_FILTER_HISTORY: HistoryMessage[] = [
  {
    id: "history-room-6-1",
    kind: "danmaku",
    sourceAnchorName: "主播甲",
    sourceRoomId: 6,
    user: "观众甲一号",
    text: "房间 6 的第一条固定消息",
    timestamp: 1,
  },
  {
    id: "history-room-6-2",
    kind: "gift",
    sourceAnchorName: "主播甲",
    sourceRoomId: 6,
    user: "观众甲二号",
    text: "房间 6 的第二条固定消息",
    timestamp: 2,
  },
  {
    id: "history-room-6-3",
    kind: "danmaku",
    sourceAnchorName: "主播甲",
    sourceRoomId: 6,
    user: "观众甲三号",
    text: "房间 6 的第三条固定消息",
    timestamp: 3,
  },
  {
    id: "history-room-7-1",
    kind: "super_chat",
    sourceAnchorName: "主播乙",
    sourceRoomId: 7,
    user: "观众乙一号",
    text: "房间 7 的第一条固定消息",
    timestamp: 4,
  },
  {
    id: "history-room-7-2",
    kind: "guard",
    sourceAnchorName: "主播乙",
    sourceRoomId: 7,
    user: "观众乙二号",
    text: "房间 7 的第二条固定消息",
    timestamp: 5,
  },
  {
    id: "history-room-7-3",
    kind: "danmaku",
    sourceAnchorName: "主播乙",
    sourceRoomId: 7,
    user: "观众乙三号",
    text: "房间 7 的第三条固定消息",
    timestamp: 6,
  },
];

function previewStats(size: number) {
  const history: HistoryMessage[] = [];
  const now = Date.now();
  const start = now - 29 * 60_000 - 45_000;
  const states = createScopedStatsState(start);
  let minute = 0;
  for (let index = 0; index < size; index++) {
    const slot = index % 20;
    const message = {
      id: `stats-${index}`,
      sourceRoomId: index < Math.ceil(size * 0.6) ? 6 : 7,
      user: ["用于检查截断的超长用户名_Official", "半糖冰茶", "海盐电台", "牛奶面包"][index % 4],
      text: ["skyline", "海盐", "好听", "超长高频词条用于检查截断"][index % 4],
    };
    const timestamp = start + Math.floor((now - start) * (index / size) ** 0.7);
    while (start + minute * 60_000 <= timestamp) {
      updateScopedOnline(states, [
        { roomId: 6, count: Math.round(2400 + minute * 26 + Math.sin(minute / 2) * 300) },
        { roomId: 7, count: Math.round(900 + Math.cos(minute / 3) * 250) },
      ], start + minute++ * 60_000);
    }
    let event: StatsMessage;
    if (slot === 0) {
      event = { ...message, kind: "guard", guardLevel: ([3, 2, 1] as const)[index % 3] };
    } else if (slot <= 2) {
      event = { ...message, kind: "super_chat", superChatPrice: slot * 100 };
    } else if (slot <= 5) {
      event = { ...message, kind: "gift", giftName: slot === 3 ? "小花花" : "人气票", giftCount: slot };
    } else {
      event = { ...message, kind: "danmaku" };
    }
    appendScopedStats(states, [event], timestamp);
    history.push({ ...message, kind: event.kind, timestamp });
  }
  return { history, snapshots: buildScopedStatsSnapshots(states, now) };
}

const { snapshots: PREVIEW_ROOM_FILTER_STATS, history: ROOM_STATS_HISTORY } = previewStats(9);
const { snapshots: PREVIEW_STATS, history: STATS_HISTORY } = previewStats(100);

type OverlayFixture = {
  horizontalItems?: DanmakuItem[];
  historyInitialQuery?: string;
  historyMessages: HistoryMessage[];
  mockActive: boolean | null;
  narrow: boolean;
  onlineRankCounts?: OnlineRankCountItem[];
  roomSources: RoomSourceOption[];
  showHistory: boolean;
  showStats: boolean;
  statsSnapshots: ScopedStatsSnapshots;
  verticalItems?: VerticalChatItem[];
  verticalFontSize?: number;
  viewportHeight?: number;
  viewportWidth?: number;
};

const EMPTY_STATS = createEmptyScopedStatsSnapshots(1);

const FIXTURES: Record<OverlayScenarioId, OverlayFixture> = {
  "overlay-edit-basic": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-followed-messages": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-horizontal-multi-room": {
    horizontalItems: PREVIEW_MULTI_ROOM_HORIZONTAL_ITEMS,
    historyMessages: [],
    mockActive: null,
    narrow: false,
    onlineRankCounts: [
      { sessionId: "preview-6", roomId: 6, label: "主播甲", count: 12000 },
      { sessionId: "preview-7", roomId: 7, label: "主播乙", count: 863 },
    ],
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
    viewportHeight: 160,
    viewportWidth: 320,
  },
  "overlay-mock-idle": {
    historyMessages: [],
    mockActive: false,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-mock-active": {
    historyMessages: [],
    mockActive: true,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-history-empty": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: true,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-history-filled": {
    historyMessages: PREVIEW_HISTORY,
    mockActive: null,
    narrow: false,
    roomSources: PREVIEW_ROOM_SOURCES,
    showHistory: true,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-history-search-empty": {
    historyInitialQuery: "不会匹配任何消息",
    historyMessages: PREVIEW_HISTORY,
    mockActive: null,
    narrow: false,
    roomSources: PREVIEW_ROOM_SOURCES,
    showHistory: true,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-history-room-filter": {
    historyMessages: PREVIEW_ROOM_FILTER_HISTORY,
    mockActive: null,
    narrow: false,
    roomSources: PREVIEW_ROOM_SOURCES,
    showHistory: true,
    showStats: false,
    statsSnapshots: PREVIEW_ROOM_FILTER_STATS,
    viewportHeight: 220,
    viewportWidth: 560,
  },
  "overlay-stats-empty": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: true,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-stats-filled": {
    historyMessages: STATS_HISTORY,
    mockActive: null,
    narrow: false,
    roomSources: PREVIEW_ROOM_SOURCES,
    showHistory: false,
    showStats: true,
    statsSnapshots: PREVIEW_STATS,
  },
  "overlay-stats-room-filter": {
    historyMessages: ROOM_STATS_HISTORY,
    mockActive: null,
    narrow: false,
    roomSources: PREVIEW_ROOM_SOURCES,
    showHistory: false,
    showStats: true,
    statsSnapshots: PREVIEW_ROOM_FILTER_STATS,
    viewportHeight: 220,
    viewportWidth: 560,
  },
  "overlay-narrow-history": {
    historyMessages: PREVIEW_HISTORY,
    mockActive: false,
    narrow: true,
    roomSources: PREVIEW_ROOM_SOURCES,
    showHistory: true,
    showStats: false,
    statsSnapshots: PREVIEW_STATS,
  },
  "overlay-narrow-stats": {
    historyMessages: STATS_HISTORY,
    mockActive: false,
    narrow: true,
    roomSources: PREVIEW_ROOM_SOURCES,
    showHistory: false,
    showStats: true,
    statsSnapshots: PREVIEW_STATS,
  },
  "overlay-theme-light": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
  },
  "overlay-vertical-multi-room": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
    verticalItems: PREVIEW_MULTI_ROOM_VERTICAL_ITEMS,
    verticalFontSize: 14,
    viewportHeight: 220,
    viewportWidth: 560,
  },
  "overlay-vertical-mixed": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
    verticalItems: PREVIEW_VERTICAL_MIXED_ITEMS,
    verticalFontSize: 14,
    viewportHeight: 220,
    viewportWidth: 1280,
  },
  "overlay-vertical-backlog": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
    verticalItems: PREVIEW_VERTICAL_BACKLOG_ITEMS,
    viewportHeight: 220,
    viewportWidth: 560,
  },
  "overlay-vertical-long": {
    historyMessages: [],
    mockActive: null,
    narrow: false,
    roomSources: [],
    showHistory: false,
    showStats: false,
    statsSnapshots: EMPTY_STATS,
    verticalItems: PREVIEW_VERTICAL_LONG_ITEMS,
    verticalFontSize: 14,
    viewportHeight: 160,
    viewportWidth: 320,
  },
};

export function OverlayScenarioPreview({
  scenarioId,
}: {
  scenarioId: OverlayScenarioId;
}) {
  const fixture = FIXTURES[scenarioId];
  const hasOnlineRankCounts = (fixture.onlineRankCounts?.length ?? 0) > 0;
  const horizontalTrackCount = calculateTrackCount(
    fixture.viewportHeight ?? (fixture.narrow ? 160 : 220),
    hasOnlineRankCounts,
  );
  const [showHistory, setShowHistory] = useState(fixture.showHistory);
  const [showStats, setShowStats] = useState(fixture.showStats);
  const [mockActive, setMockActive] = useState(fixture.mockActive ?? false);
  const [showMock, setShowMock] = useState(fixture.mockActive !== null && !fixture.showHistory && !fixture.showStats);
  const [settings, setSettings] = useState(initialMock.settings);
  const theme =
    scenarioId === "overlay-theme-light" ||
    scenarioId === "overlay-vertical-long"
      ? "light"
      : "dark";
  const showRealMessages =
    scenarioId === "overlay-followed-messages" ||
    scenarioId === "overlay-theme-light";

  function toggleHistory() {
    setShowMock(false);
    setShowHistory((current) => {
      const next = !current;
      if (next) setShowStats(false);
      return next;
    });
  }

  function toggleStats() {
    setShowMock(false);
    setShowStats((current) => {
      const next = !current;
      if (next) setShowHistory(false);
      return next;
    });
  }

  const mock: OverlayMockProps | null =
    fixture.mockActive === null
      ? null
      : {
          state: { ...initialMock, active: mockActive, settings, totalGenerated: fixture.mockActive ? 1248 : 0 },
          onAction: action => {
            if (action === "start" || action === "stop") setMockActive(action === "start");
            if (typeof action === "object" && "settings" in action) setSettings(action.settings);
          },
        };

  return (
    <ThemeScenarioScope theme={theme}>
      <div
        className={
          theme === "light"
            ? "grid h-screen w-screen place-items-center overflow-hidden bg-[var(--drift-ui-workspace)]"
            : "grid h-screen w-screen place-items-center overflow-hidden bg-[#263a43]"
        }
      >
        <div
          className={
            theme === "light"
              ? "relative max-h-[100vh] max-w-[100vw] shrink-0 overflow-hidden bg-[var(--drift-ui-edit-backdrop)]"
              : "relative max-h-[100vh] max-w-[100vw] shrink-0 overflow-hidden bg-[rgba(9,14,20,.16)]"
          }
          style={
            {
              "--danmaku-font-size": fixture.verticalFontSize
                ? `${fixture.verticalFontSize}px`
                : undefined,
              height: fixture.viewportHeight ?? (fixture.narrow ? 160 : 220),
              width: fixture.viewportWidth ?? (fixture.narrow ? 320 : 1280),
            } as CSSProperties
          }
        >
          <OnlineRankCountOverlay items={fixture.onlineRankCounts ?? []} />
          <div
            className={`danmaku-stage${
              hasOnlineRankCounts ? " has-online-rank-counts" : ""
            }`}
          >
            {fixture.verticalItems ? (
              <VerticalChatOverlay
                items={fixture.verticalItems}
                onItemsPruned={() => undefined}
                showEmotes
              />
            ) : fixture.horizontalItems ? (
              <DanmakuOverlay
                items={fixture.horizontalItems}
                showEmotes
                showUsername
                topOffset={hasOnlineRankCounts ? 4 : 16}
                trackCount={horizontalTrackCount}
              />
            ) : showRealMessages ? (
              <DanmakuOverlay
                items={createFollowedUserPreviewItems()}
                showEmotes
                showUsername={false}
                topOffset={hasOnlineRankCounts ? 4 : 16}
                trackCount={horizontalTrackCount}
              />
            ) : (
              <div
                aria-hidden="true"
                className="absolute right-8 top-10 text-sm text-white"
              >
                示例用户：这是一条运行态弹幕背景
              </div>
            )}
          </div>
          <OverlayEditWorkspace
            historyInitialQuery={fixture.historyInitialQuery}
            historyMessages={fixture.historyMessages}
            mock={mock}
            showMock={showMock}
            onDragStart={() => undefined}
            onExit={() => undefined}
            onResizeStart={() => undefined}
            onShowMock={() => {
              setShowMock(current => !current);
              setShowHistory(false);
              setShowStats(false);
            }}
            onToggleHistory={toggleHistory}
            onToggleStats={toggleStats}
            roomSources={fixture.roomSources}
            shortcut="Command+Option+K"
            showHistory={showHistory}
            showStats={showStats}
            statsSnapshots={fixture.statsSnapshots}
          />
        </div>
      </div>
    </ThemeScenarioScope>
  );
}
