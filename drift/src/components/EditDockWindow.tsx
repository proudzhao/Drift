import { memo, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { applyDocumentUiTheme } from "../utils/uiTheme";
import type { UiTheme } from "../types/config";
import { OverlayControlDock, type DockState } from "./OverlayControlDock";
import { DanmakuHistoryDrawer } from "./DanmakuHistoryDrawer";
import {
  applyHistoryPatch, historyPatch, type HistoryFeed, type HistoryPage, type HistoryPatch, type HistoryRequest,
} from "../utils/danmakuHistory";
import { DanmakuStatsDrawer, type DanmakuStatsDrawerProps } from "./DanmakuStatsDrawer";
import { RenderPerformanceDrawer, type PerformancePanel } from "./RenderPerformanceDrawer";
import { MockDanmakuPanel, type MockDanmakuPanelProps } from "./MockDanmakuPanel";
import type { RoomSourceOption } from "../types/roomSession";
import type { MockAction, MockState } from "../data/mockDanmaku";

type History = { roomSources: RoomSourceOption[] };
type HistorySubscription = { id: number; request: HistoryRequest };
type HistoryUpdate = { id: number; patch: HistoryPatch };
type State = DockState & {
  theme: UiTheme;
  history?: History;
  stats?: Omit<DanmakuStatsDrawerProps, "onClose" | "feed">;
  performance?: Omit<PerformancePanel, "onReset">;
  mock?: MockState;
};
type Panel = "history" | "stats" | "performance" | "mock";
type Action = Panel | "exit" | "reset" | { mock: MockAction };
type Actions = Record<Panel | "exit" | "reset", () => void> & {
  mockControls: MockDanmakuPanelProps | null;
};

function openPanel(state: DockState): Panel | null {
  if (state.showHistory) return "history";
  if (state.showStats) return "stats";
  if (state.showPerformance) return "performance";
  return state.showMock ? "mock" : null;
}

function useEscape(panel: Panel | null, close: (panel: Panel) => void) {
  const handler = useRef(close);
  handler.current = close;
  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.repeat || event.defaultPrevented) return;
      event.preventDefault();
      handler.current(panel);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);
}

function position(state: State) {
  return invoke("position_edit_dock", { panel: openPanel(state), mock: state.mockActive !== null });
}

export function useEditDock(state: State, actions: Actions, historyFeed?: HistoryFeed) {
  const [attached, setAttached] = useState<boolean | null>(() => isTauri() ? null : false);
  const latest = useRef({ state, actions, historyFeed });
  latest.current = { state, actions, historyFeed };
  const cancelHistory = useRef<(() => void) | undefined>(undefined);
  const panel = openPanel(state);
  const hasMock = state.mockActive !== null;
  useEscape(panel, name => latest.current.actions[name]());
  useEffect(() => {
    if (panel !== "history" || attached === false) cancelHistory.current?.();
  }, [panel, attached]);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const failed = () => { if (!disposed) setAttached(false); };
    const timeout = window.setTimeout(failed, 3000);
    const subscriptions = [
      listen<HistorySubscription>("dock-history-request", ({ payload: { id, request } }) => {
        const state = latest.current.state;
        if (disposed || !(request.detail ? state.showStats : state.showHistory)) return;
        cancelHistory.current?.();
        let previous: HistoryPage | undefined;
        cancelHistory.current = latest.current.historyFeed?.(request, page => {
          const patch = historyPatch(page, previous);
          previous = page;
          void emitTo("edit-dock", "dock-history", { id, patch }).catch(failed);
        });
      }, { target: "main" }),
      listen("dock-ready", async () => {
        if (disposed) return;
        try {
          await emitTo("edit-dock", "dock-state", latest.current.state);
          if (!disposed) await position(latest.current.state);
        } catch { failed(); }
      }, { target: "main" }),
      listen<boolean>("dock-attached", ({ payload }) => {
        window.clearTimeout(timeout);
        if (!disposed) setAttached(payload);
      }, { target: "main" }),
      listen<Action>("dock-action", ({ payload }) => {
        if (disposed) return;
        const { actions } = latest.current;
        if (typeof payload === "object") actions.mockControls?.onAction(payload.mock);
        else actions[payload]?.();
      }, { target: "main" }),
    ];
    void Promise.all(subscriptions).then(() => {
      if (!disposed) return invoke("create_edit_dock");
    }).catch(failed);
    return () => {
      disposed = true;
      cancelHistory.current?.();
      window.clearTimeout(timeout);
      subscriptions.forEach(subscription => void subscription.then(stop => stop(), failed));
    };
  }, []);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!attached) return;
    void position(latest.current.state).catch(() => setAttached(false));
    return () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    };
  }, [attached, panel, hasMock]);
  useEffect(() => {
    if (attached) void emitTo("edit-dock", "dock-state", latest.current.state);
  }, [attached, panel, state.mockActive, state.shortcut, state.theme, state.performance?.mode,
    state.performance?.sample, state.stats?.snapshots, state.mock?.settings, state.mock?.blocked, state.mock?.queuedGuards]);
  useEffect(() => {
    if (!attached || !panel || timer.current !== undefined) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      void emitTo("edit-dock", "dock-state", latest.current.state);
    }, 150);
  }, [attached, panel, state.history?.roomSources, state.stats?.roomSources, state.stats?.onlineCounts, state.mock?.totalGenerated, state.mock?.elapsed]);
  return attached;
}

const send = (action: Action) => void emitTo("main", "dock-action", action);
const HistoryPanel = memo(DanmakuHistoryDrawer);
const MockPanel = memo(MockDanmakuPanel);
const sendMock = (mock: MockAction) => send({ mock });
const closeMock = () => send("mock");
const closeHistory = () => send("history");

function createDockHistory() {
  let id = 0;
  let receive: ((patch: HistoryPatch) => void) | undefined;
  const subscribe: HistoryFeed = (request, onPage) => {
    let previous: HistoryPage | undefined;
    const refresh = () => void emitTo("main", "dock-history-request", { id: ++id, request });
    receive = patch => {
      previous = applyHistoryPatch(patch, previous);
      if (previous) onPage(previous);
      else refresh();
    };
    refresh();
    return () => { receive = undefined; };
  };
  return { subscribe, update: (update: HistoryUpdate) => {
    if (id === update.id) receive?.(update.patch);
  } };
}

export function EditDockWindow() {
  const [state, setState] = useState<State>();
  const [history, setHistory] = useState<History>();
  const [historyFeed] = useState(createDockHistory);
  const [mock, setMock] = useState<MockState>();
  const [layout, setLayout] = useState({ above: false, compact: false });
  const panel = state ? openPanel(state) : null;
  useEscape(panel, send);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    const ready = () => { if (!disposed) void emitTo("main", "dock-ready"); };
    const subscriptions = [
      listen<HistoryUpdate>("dock-history", ({ payload }) => {
        if (!disposed) historyFeed.update(payload);
      }, { target: "edit-dock" }),
      listen<State>("dock-state", ({ payload }) => {
        if (disposed) return;
        if (payload.history) setHistory(payload.history);
        if (payload.mock || payload.mockActive === null) setMock(payload.mock);
        setState(payload);
      }, { target: "edit-dock" }),
      listen<typeof layout>("dock-layout", ({ payload }) => setLayout(payload), { target: "edit-dock" }),
      listen("dock-query", ready, { target: "edit-dock" }),
      listen("dock-moving", () => {
        setMoving(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setMoving(false), 140);
      }, { target: "edit-dock" }),
    ];
    void Promise.all(subscriptions).then(ready);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      subscriptions.forEach(subscription => void subscription.then(stop => stop()));
    };
  }, []);
  useEffect(() => { if (state) applyDocumentUiTheme(state.theme); }, [state?.theme]);
  return state && (
    <main className="drift-overlay-workspace dock-window" data-moving={moving}
      data-above={layout.above} data-compact={layout.compact} data-mock={state.mockActive !== null}>
      <OverlayControlDock {...state} detached drawerOpen={Boolean(panel)} onShowMock={() => send("mock")}
        onToggleHistory={() => send("history")} onToggleStats={() => send("stats")}
        onTogglePerformance={() => send("performance")} onExit={() => send("exit")} />
      {history && <div hidden={!state.history} className="dock-history-container">
        <HistoryPanel {...history} active={!!state.history} feed={historyFeed.subscribe} onClose={closeHistory} />
      </div>}
      {state.stats && <DanmakuStatsDrawer {...state.stats} feed={historyFeed.subscribe} onClose={() => send("stats")} />}
      {state.performance && <RenderPerformanceDrawer {...state.performance}
        onClose={() => send("performance")} onReset={() => send("reset")} />}
      {mock && <div hidden={!state.mock} className="dock-mock-container">
        <MockPanel state={mock} onClose={closeMock} onAction={sendMock} />
      </div>}
    </main>
  );
}
