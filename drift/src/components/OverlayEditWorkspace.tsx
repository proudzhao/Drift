import { useMemo, type MouseEvent } from "react";
import { Activity, BarChart3, Beaker, Check, History } from "lucide-react";
import { useEditDock } from "./EditDockWindow";
import type { UiTheme } from "../types/config";
import { RenderPerformanceDrawer, type PerformancePanel } from "./RenderPerformanceDrawer";
import type { RoomSourceOption } from "../types/roomSession";
import type { ScopedStatsSnapshots } from "../utils/danmakuStats";
import { DanmakuHistoryDrawer } from "./DanmakuHistoryDrawer";
import { historyFrom, type HistoryBuffer, type HistoryMessage } from "../utils/danmakuHistory";
import { DanmakuStatsDrawer } from "./DanmakuStatsDrawer";
import { MockDanmakuPanel, type MockDanmakuPanelProps } from "./MockDanmakuPanel";
import { OverlayControlDock } from "./OverlayControlDock";
import { IconButton, Tooltip, TooltipProvider } from "./ui";

export type OverlayResizeDirection =
  | "NorthWest"
  | "NorthEast"
  | "SouthEast"
  | "SouthWest";

export type OverlayMockProps = Pick<MockDanmakuPanelProps, "state" | "onAction">;

type OverlayEditWorkspaceProps = {
  historyInitialQuery?: string;
  historyMessages: HistoryMessage[] | HistoryBuffer;
  mock: OverlayMockProps | null;
  onDragStart: (event: MouseEvent<HTMLElement>) => void;
  onExit: () => void;
  onResizeStart: (
    direction: OverlayResizeDirection,
    event: MouseEvent<HTMLButtonElement>,
  ) => void;
  onShowMock: () => void;
  onToggleHistory: () => void;
  onToggleStats: () => void;
  roomSources: RoomSourceOption[];
  shortcut: string;
  showHistory: boolean;
  showStats: boolean;
  theme?: UiTheme;
  showMock?: boolean;
  performancePanel?: PerformancePanel | null;
  onTogglePerformance?: () => void;
  statsSnapshots: ScopedStatsSnapshots;
  onlineCounts?: { roomId: number; count: number }[];
};

const RESIZE_DIRECTIONS = [
  {
    direction: "NorthWest",
    label: "左上角",
    className: "overlay-resize-northwest",
  },
  {
    direction: "NorthEast",
    label: "右上角",
    className: "overlay-resize-northeast",
  },
  {
    direction: "SouthEast",
    label: "右下角",
    className: "overlay-resize-southeast",
  },
  {
    direction: "SouthWest",
    label: "左下角",
    className: "overlay-resize-southwest",
  },
] as const;

export function OverlayEditWorkspace(props: OverlayEditWorkspaceProps) {
  const history = useMemo(() => Array.isArray(props.historyMessages)
    ? historyFrom(props.historyMessages) : props.historyMessages, [props.historyMessages]);
  const performance = props.performancePanel;
  const showPerformance = Boolean(performance);
  const mock = props.showMock ? props.mock : null;
  const drawerOpen = props.showHistory || props.showStats || showPerformance || Boolean(mock);
  const state = {
    mockActive: props.mock?.state.active ?? null, shortcut: props.shortcut, theme: props.theme ?? "dark",
    showHistory: props.showHistory, showStats: props.showStats, showPerformance,
    showMock: Boolean(mock),
    history: props.showHistory ? { roomSources: props.roomSources } : undefined,
    stats: props.showStats ? { snapshots: props.statsSnapshots, roomSources: props.roomSources, onlineCounts: props.onlineCounts } : undefined,
    performance: performance ? { mode: performance.mode, sample: performance.sample } : undefined,
    mock: mock?.state,
  };
  const attached = useEditDock(state, {
    history: props.onToggleHistory, stats: props.onToggleStats,
    performance: () => props.onTogglePerformance?.(), exit: props.onExit,
    reset: () => performance?.onReset(), mock: props.onShowMock, mockControls: props.mock,
  }, history.subscribe);

  return (
    <TooltipProvider delayDuration={300}>
      <section
        aria-label="弹幕编辑工作台"
        data-attached={attached}
        className="drift-overlay-workspace pointer-events-none absolute inset-0 z-[2] select-none"
      >
        <section
          aria-label="拖动弹幕窗口"
          className="overlay-drag-region pointer-events-auto"
          data-drawer-open={attached === false && drawerOpen}
          data-mock-visible={attached === false && Boolean(mock)}
          data-tauri-drag-region
          onMouseDown={props.onDragStart}
        />

        {attached === false && <OverlayControlDock
          {...state}
          drawerOpen={drawerOpen}
          onExit={props.onExit}
          onToggleHistory={props.onToggleHistory}
          onToggleStats={props.onToggleStats}
          onTogglePerformance={props.onTogglePerformance}
          onShowMock={props.onShowMock}
        />}

        {attached === false && mock ? (
          <MockDanmakuPanel {...mock} onClose={props.onShowMock} />
        ) : null}

        {attached === false && props.showHistory ? (
          <DanmakuHistoryDrawer
            initialQuery={props.historyInitialQuery}
            feed={history.subscribe}
            onClose={props.onToggleHistory}
            roomSources={props.roomSources}
          />
        ) : null}
        {attached === false && props.showStats ? (
          <DanmakuStatsDrawer
            feed={history.subscribe}
            onlineCounts={props.onlineCounts}
            onClose={props.onToggleStats}
            roomSources={props.roomSources}
            snapshots={props.statsSnapshots}
          />
        ) : null}

        {attached === false && performance && <RenderPerformanceDrawer {...performance} onClose={() => props.onTogglePerformance?.()} />}
        {drawerOpen && attached === false ? (
          <nav
            aria-label="窄屏工作台模式"
            className="drift-theme-transition overlay-narrow-rail pointer-events-auto"
          >
            {props.mock ? (
              <Tooltip content="Mock 控制">
                <IconButton
                  aria-label="显示 Mock 控制"
                  active={Boolean(mock)}
                  aria-pressed={Boolean(mock)}
                  onClick={props.onShowMock}
                  size="sm"
                >
                  <Beaker aria-hidden="true" size={14} />
                </IconButton>
              </Tooltip>
            ) : null}
            <Tooltip content="弹幕历史">
              <IconButton
                active={props.showHistory}
                aria-label="显示弹幕历史"
                aria-pressed={props.showHistory}
                onClick={props.onToggleHistory}
                size="sm"
              >
                <History aria-hidden="true" size={14} />
              </IconButton>
            </Tooltip>
            <Tooltip content="弹幕统计">
              <IconButton
                active={props.showStats}
                aria-label="显示弹幕统计"
                aria-pressed={props.showStats}
                onClick={props.onToggleStats}
                size="sm"
              >
                <BarChart3 aria-hidden="true" size={14} />
              </IconButton>
            </Tooltip>
            <Tooltip content="渲染性能">
              <IconButton active={showPerformance} aria-label="显示渲染性能" aria-pressed={showPerformance} onClick={props.onTogglePerformance} size="sm">
                <Activity aria-hidden="true" size={14} />
              </IconButton>
            </Tooltip>
            <Tooltip content="完成编辑">
              <IconButton
                aria-label="完成编辑"
                className="mt-auto"
                onClick={props.onExit}
                size="sm"
                variant="primary"
              >
                <Check aria-hidden="true" size={14} />
              </IconButton>
            </Tooltip>
          </nav>
        ) : null}

        {RESIZE_DIRECTIONS.map((item) => (
          <button
            aria-label={`${item.label}缩放弹幕窗口`}
            className={`overlay-resize-handle ${item.className}`}
            key={item.direction}
            onMouseDown={(event) => props.onResizeStart(item.direction, event)}
            type="button"
          />
        ))}
      </section>
    </TooltipProvider>
  );
}
