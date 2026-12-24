import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { CSSProperties, MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ControlPanel } from "./components/control/ControlPanel";
import { DanmakuOverlay } from "./components/DanmakuOverlay";
import { OnlineRankCountOverlay } from "./components/OnlineRankCountOverlay";
import { VerticalChatOverlay } from "./components/VerticalChatOverlay";
import { GuardVoyage } from "./components/GuardVoyage";
import { useRenderPerformance } from "./components/RenderPerformanceDrawer";
import { RenderPerformance } from "./utils/renderPerformance";
import { danmakuColor, danmakuFont } from "./utils/danmakuAppearance";
import {
  OverlayEditWorkspace,
  type OverlayResizeDirection,
} from "./components/OverlayEditWorkspace";
import { SendDanmakuWindow } from "./components/SendDanmakuWindow";
import { useVideoDanmaku } from "./hooks/useVideoDanmaku";
import { useDanmakuRuntime } from "./hooks/useDanmakuRuntime";
import { useOnlineRankCounts } from "./hooks/useOnlineRankCounts";
import { useRoomSessions } from "./hooks/useRoomSessions";
import {
  DEFAULT_APP_CONFIG,
  defaultShortcutLabel,
  mergeAppConfig,
  type AppConfig,
} from "./types/config";
import type { DanmakuRoomBatch } from "./types/roomSession";
import type { VerticalFlowStatus } from "./types/verticalFlow";
import {
  calcDensityLimits,
  calculateTrackCount,
  guardLaneCount,
  TRACK_HEIGHT,
} from "./utils/danmakuRuntime";
import { classNames } from "./utils/classNames";
import {
  applyDocumentUiTheme,
  applyNativeAppTheme,
  readBootstrapUiTheme,
} from "./utils/uiTheme";
import "./styles/tailwind.css";
import "./App.css";

const MIN_WINDOW_WIDTH = 320;
const MIN_WINDOW_HEIGHT = 160;
const DEFAULT_SHORTCUT = defaultShortcutLabel();
function selectSafeVerticalFlowStatus(
  status: VerticalFlowStatus,
): VerticalFlowStatus {
  return {
    active: status.active,
    policy: status.policy,
    backlog: status.backlog,
    speedMultiplier: status.speedMultiplier,
    droppedTotal: status.droppedTotal,
  };
}

function sameVerticalFlowStatus(
  previous: VerticalFlowStatus | null,
  next: VerticalFlowStatus,
) {
  return (
    previous !== null &&
    previous.active === next.active &&
    previous.policy === next.policy &&
    previous.backlog === next.backlog &&
    previous.speedMultiplier === next.speedMultiplier &&
    previous.droppedTotal === next.droppedTotal
  );
}

type EditModeChanged = {
  is_edit_mode: boolean;
  is_click_through: boolean;
  shortcut: string;
};

function createInitialConfig(): AppConfig {
  return {
    ...DEFAULT_APP_CONFIG,
    appearance: {
      ...DEFAULT_APP_CONFIG.appearance,
      theme: readBootstrapUiTheme(),
    },
  };
}

function App() {
  const windowLabel = getCurrentWindow().label;
  const [isClickThrough, setIsClickThrough] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);
  const [showPerformance, setShowPerformance] = useState(false);
  const [showMock, setShowMock] = useState(false);
  const [metrics] = useState(() => new RenderPerformance());
  const [shortcut, setShortcut] = useState(DEFAULT_SHORTCUT);
  const stageRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth, height: window.innerHeight, windowHeight: window.innerHeight, topOffset: 16,
  }));
  const [config, setConfig] = useState<AppConfig>(createInitialConfig);
  const [configReady, setConfigReady] = useState(false);
  const layoutRequest = useRef(Promise.resolve());
  const { isInitialReady: roomSessionsReady, sessions: roomSessions } = useRoomSessions({
    enabled: windowLabel === "main",
  });
  const onlineRankCounts = useOnlineRankCounts({
    enabled: windowLabel === "main",
    roomSessions,
  });
  const trackCount = calculateTrackCount(viewport.height, false);
  const videoTrackCount = calculateTrackCount(viewport.windowHeight, false);
  const guardHeight = Math.min(viewport.width * 0.2666, guardLaneCount(trackCount) * TRACK_HEIGHT) * 0.9;
  const {
    enqueueLiveBatch,
    guardAnnouncement,
    handleMockAction,
    history,
    items,
    messageFlow,
    mock,
    pruneVerticalItems,
    readLoad,
    removeDanmakuItem,
    startDanmakuItem,
    roomSources,
    setShowStats,
    setShowHistory,
    showHistory,
    showStats,
    statsSnapshots,
    verticalFlowStatus,
    verticalItems,
    setVideoFollowing,
    videoFollowing,
  } = useDanmakuRuntime({
    onlineCounts: onlineRankCounts,
    metrics,
    config,
    roomSessions,
    roomSessionsReady,
    stage: viewport,
    windowLabel,
  });
  const videoDensity = calcDensityLimits(config.appearance.density, videoTrackCount);
  const video = useVideoDanmaku({
    metrics,
    enabled: windowLabel === "main",
    command: "start_video_danmaku_overlay",
    onFollowingChange: setVideoFollowing,
    settings: {
      trackCount: videoTrackCount,
      maxItems: videoDensity.maxItems,
      fontSize: config.appearance.fontSize,
      fontFamily: config.appearance.fontFamily,
      duration: config.appearance.scrollDuration,
    },
  });
  const hasOnlineRankCounts = !videoFollowing && onlineRankCounts.length > 0;
  const layoutFlow = videoFollowing ? "horizontal" : messageFlow;
  useLayoutEffect(() => {
    if (windowLabel !== "main" || !configReady) return;
    let cancelled = false;
    layoutRequest.current = layoutRequest.current.then(async () => {
      if (!cancelled) await invoke("set_overlay_layout", { flow: layoutFlow });
    }).catch(() => console.warn("Failed to switch overlay layout."));
    return () => { cancelled = true; };
  }, [windowLabel, configReady, layoutFlow]);
  const verticalFlowStatusRef = useRef(
    selectSafeVerticalFlowStatus(verticalFlowStatus),
  );
  const verticalFlowListenerReadyRef = useRef(false);
  const lastScheduledVerticalFlowStatusRef =
    useRef<VerticalFlowStatus | null>(null);
  const verticalFlowEmitQueueRef = useRef<Promise<void>>(Promise.resolve());
  const verticalFlowWarningLatchedRef = useRef(false);

  const publishVerticalFlowStatus = useCallback((force = false) => {
    const snapshot = selectSafeVerticalFlowStatus(
      verticalFlowStatusRef.current,
    );
    if (
      !force &&
      sameVerticalFlowStatus(
        lastScheduledVerticalFlowStatusRef.current,
        snapshot,
      )
    ) {
      return;
    }
    lastScheduledVerticalFlowStatusRef.current = snapshot;

    verticalFlowEmitQueueRef.current = verticalFlowEmitQueueRef.current.then(
      async () => {
        try {
          await emit("vertical-flow-status", snapshot);
          verticalFlowWarningLatchedRef.current = false;
        } catch {
          if (!verticalFlowWarningLatchedRef.current) {
            verticalFlowWarningLatchedRef.current = true;
            console.warn("Failed to publish vertical flow status.");
          }
        }
      },
    );
  }, []);

  async function setEditMode(enabled: boolean) {
    const result = await invoke<EditModeChanged>("set_edit_mode", { enabled });
    setIsEditMode(result.is_edit_mode);
    setIsClickThrough(result.is_click_through);
    setShortcut(result.shortcut);
  }

  async function exitEditMode() {
    await setEditMode(false);
  }

  async function startDragging(event: MouseEvent<HTMLElement>) {
    if (event.button !== 0 || !isEditMode) {
      return;
    }

    event.preventDefault();
    await getCurrentWindow().startDragging();
  }

  async function startResizeDragging(
    direction: OverlayResizeDirection,
    event: MouseEvent<HTMLButtonElement>,
  ) {
    if (event.button !== 0 || !isEditMode) {
      return;
    }

    event.preventDefault();
    await getCurrentWindow().startResizeDragging(direction);
  }

  useLayoutEffect(() => {
    if (windowLabel !== "main") {
      return;
    }

    const safeStatus = selectSafeVerticalFlowStatus(verticalFlowStatus);
    verticalFlowStatusRef.current = safeStatus;
    if (verticalFlowListenerReadyRef.current) {
      publishVerticalFlowStatus();
    }
  }, [publishVerticalFlowStatus, verticalFlowStatus, windowLabel]);

  useEffect(() => {
    if (windowLabel !== "main") {
      return;
    }

    let disposed = false;
    let disposeListener: (() => void) | undefined;
    const listener = listen("vertical-flow-status-request", () => {
      publishVerticalFlowStatus(true);
    });
    void listener
      .then((dispose) => {
        if (disposed) {
          dispose();
        } else {
          disposeListener = dispose;
          verticalFlowListenerReadyRef.current = true;
          publishVerticalFlowStatus();
        }
      })
      .catch(() => {
        console.warn("Failed to listen for vertical flow status requests.");
      });

    return () => {
      disposed = true;
      verticalFlowListenerReadyRef.current = false;
      disposeListener?.();
    };
  }, [publishVerticalFlowStatus, windowLabel]);

  useEffect(() => {
    if (windowLabel === "send") {
      return;
    }

    let disposed = false;
    let receivedConfigEvent = false;
    const unlistenConfig = listen<AppConfig>("app-config-changed", (event) => {
      receivedConfigEvent = true;
      if (!disposed) {
        setConfig(mergeAppConfig(event.payload));
        setConfigReady(true);
      }
    });

    void (async () => {
      await unlistenConfig;
      if (disposed) {
        return;
      }

      const loadedConfig = await invoke<AppConfig>("load_app_config");
      if (!disposed && !receivedConfigEvent) {
        setConfig(mergeAppConfig(loadedConfig));
        setConfigReady(true);
      }
    })();

    const unlistenMessage =
      windowLabel === "main"
        ? listen<DanmakuRoomBatch>("danmaku-messages", (event) => {
            enqueueLiveBatch(event.payload);
          })
        : Promise.resolve(() => undefined);
    const unlistenEditMode = listen<EditModeChanged>(
      "edit-mode-changed",
      (event) => {
        setIsEditMode(event.payload.is_edit_mode);
        setIsClickThrough(event.payload.is_click_through);
        setShortcut(event.payload.shortcut);
      },
    );
    return () => {
      disposed = true;
      void unlistenMessage.then((unlisten) => unlisten());
      void unlistenEditMode.then((unlisten) => unlisten());
      void unlistenConfig.then((unlisten) => unlisten());
    };
  }, [windowLabel]);

  useEffect(() => {
    if (windowLabel === "send") {
      return;
    }

    const theme = config.appearance.theme;
    applyDocumentUiTheme(theme);
    void applyNativeAppTheme(theme);
  }, [config.appearance.theme, windowLabel]);

  useEffect(() => {
    if (windowLabel !== "main") {
      return;
    }

    void setEditMode(true);
    void getCurrentWindow().setSizeConstraints({
      minWidth: MIN_WINDOW_WIDTH,
      minHeight: MIN_WINDOW_HEIGHT,
    });
  }, [windowLabel]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let frame: number | undefined;
    const measureStage = () => {
      frame = undefined;
      setViewport({ width: stage.clientWidth, height: stage.clientHeight, windowHeight: window.innerHeight,
        topOffset: hasOnlineRankCounts ? 4 : 16 });
    };
    const resize = () => { frame ??= window.requestAnimationFrame(measureStage); };
    measureStage();
    window.addEventListener("resize", resize);
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [hasOnlineRankCounts, windowLabel]);

  const performancePanel = useRenderPerformance({
    enabled: isEditMode && showPerformance,
    metrics, stage: stageRef,
    readLoad: videoFollowing ? video.readLoad : readLoad,
    mode: videoFollowing ? "视频弹幕" : messageFlow === "vertical" ? "纵向聊天" : "横向弹幕",
  });

  useEffect(() => {
    if (!isEditMode || !config.mockPanelEnabled) setShowMock(false);
    if (!isEditMode) {
      setShowPerformance(false);
      setShowHistory(false);
      setShowStats(false);
    }
  }, [isEditMode, config.mockPanelEnabled, setShowHistory, setShowStats]);

  function toggleHistoryDrawer() {
    setShowMock(false);
    setShowHistory(prev => !prev);
    setShowStats(false);
    setShowPerformance(false);
  }

  function toggleStatsDrawer() {
    setShowMock(false);
    setShowStats(prev => !prev);
    setShowHistory(false);
    setShowPerformance(false);
  }

  function togglePerformanceDrawer() {
    setShowMock(false);
    setShowPerformance(prev => !prev);
    setShowHistory(false);
    setShowStats(false);
  }

  function showMockWorkspace() {
    setShowMock(prev => !prev);
    setShowPerformance(false);
    setShowHistory(false);
    setShowStats(false);
  }

  if (windowLabel === "control") {
    return (
      <ControlPanel
        configReady={configReady}
        config={config}
        onConfigChange={(nextConfig) => setConfig(mergeAppConfig(nextConfig))}
      />
    );
  }

  if (windowLabel === "send") {
    return <SendDanmakuWindow />;
  }

  return (
    <main
      className={classNames(
        "relative h-screen w-screen min-w-0 overflow-hidden",
        isClickThrough && "is-click-through",
        isEditMode
          ? "is-edit-mode bg-[var(--drift-ui-edit-backdrop)] [outline:1px_dashed_var(--drift-ui-edit-outline)]"
          : "is-display-mode bg-transparent outline-0",
      )}
      style={
        {
          "--danmaku-font-size": `${config.appearance.fontSize}px`,
          "--danmaku-font-family": danmakuFont(config.appearance.fontFamily),
          "--danmaku-color": danmakuColor(config.appearance.color),
          "--self-color": config.appearance.selfColor,
          "--danmaku-opacity": config.appearance.opacity,
          "--guard-height": `${guardHeight}px`,
        } as CSSProperties
      }
    >
      {!videoFollowing && <OnlineRankCountOverlay items={onlineRankCounts} />}
      <div
        ref={stageRef}
        data-video-status={videoFollowing ? video.status : undefined}
        className={classNames(
          "danmaku-stage",
          hasOnlineRankCounts && "has-online-rank-counts",
        )}
      >
        {videoFollowing ? (
          <DanmakuOverlay
            key="video"
            items={video.items}
            onItemStart={video.startItem}
            onItemDone={video.removeItem}
            showEmotes={false}
            showUsername={false}
            trackCount={videoTrackCount}
          />
        ) : messageFlow === "vertical" ? (
          <VerticalChatOverlay
            panel={config.appearance}
            items={verticalItems}
            onItemsPruned={pruneVerticalItems}
            showEmotes={config.messageDisplay.showEmotes}
          />
        ) : (
          <DanmakuOverlay
            items={items}
            onItemDone={removeDanmakuItem}
            onItemStart={startDanmakuItem}
            showEmotes={config.messageDisplay.showEmotes}
            showUsername={config.appearance.showUsername}
            topOffset={hasOnlineRankCounts ? 4 : 16}
            trackCount={trackCount}
          />
        )}
        {!videoFollowing && guardAnnouncement && (
          <GuardVoyage key={guardAnnouncement.id} message={guardAnnouncement} />
        )}
      </div>
      {isEditMode ? (
        <OverlayEditWorkspace
          theme={config.appearance.theme}
          onTogglePerformance={togglePerformanceDrawer}
          performancePanel={performancePanel}
          showMock={showMock}
          historyMessages={history}
          mock={
            config.mockPanelEnabled
              ? { state: mock, onAction: handleMockAction }
              : null
          }
          onDragStart={startDragging}
          onExit={() => void exitEditMode()}
          onResizeStart={(direction, event) =>
            void startResizeDragging(direction, event)
          }
          onShowMock={showMockWorkspace}
          onToggleHistory={toggleHistoryDrawer}
          onToggleStats={toggleStatsDrawer}
          roomSources={roomSources}
          shortcut={shortcut}
          showHistory={showHistory}
          showStats={showStats}
          statsSnapshots={statsSnapshots}
          onlineCounts={onlineRankCounts}
        />
      ) : null}
    </main>
  );
}

export default App;
