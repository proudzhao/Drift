import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { EditDockWindow, useEditDock } from "./EditDockWindow";
import { initialMock } from "../data/mockDanmaku";
import { historyFrom } from "../utils/danmakuHistory";
import { invoke } from "@tauri-apps/api/core";
import { OverlayEditWorkspace } from "./OverlayEditWorkspace";
import { appendScopedStats, buildScopedStatsSnapshots, createEmptyScopedStatsSnapshots, createScopedStatsState } from "../utils/danmakuStats";

const bridge = vi.hoisted(() => {
  const listeners = new Map<string, (event: { payload: unknown }) => void>();
  return {
    listeners,
    listen: async (name: string, callback: (event: { payload: unknown }) => void, options: { target: string }) => {
      const key = `${options.target}:${name}`;
      listeners.set(key, callback);
      return () => listeners.delete(key);
    },
    emitTo: async (target: string, name: string, payload?: unknown) => {
      listeners.get(`${target}:${name}`)?.({ payload });
    },
  };
});

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/event", () => bridge);
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: vi.fn() }));
vi.mock("../utils/uiTheme", () => ({ applyDocumentUiTheme: vi.fn() }));

test("handshakes with the labelled window, relays actions and restores the fallback on detach", async () => {
  const actions = { exit: vi.fn(), stats: vi.fn(), performance: vi.fn(), history: vi.fn(), mock: vi.fn(), reset: vi.fn(), mockControls: null };
  const main = renderHook((showPerformance: boolean) => useEditDock({
    mockActive: null, showHistory: false, showStats: false, shortcut: "Ctrl+K", theme: "dark", showPerformance,
  }, actions), { initialProps: false });
  const dock = render(<EditDockWindow />);
  const button = await screen.findByRole("button", { name: "渲染性能" });
  await act(() => bridge.emitTo("main", "dock-attached", true));
  expect(main.result.current).toBe(true);
  fireEvent.click(button);
  expect(actions.performance).toHaveBeenCalledOnce();
  main.rerender(true);
  expect(button).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByLabelText("完成编辑"));
  expect(actions.exit).toHaveBeenCalledOnce();
  await act(() => bridge.emitTo("main", "dock-attached", false));
  expect(main.result.current).toBe(false);
  dock.unmount();
  main.unmount();
  await waitFor(() => expect(bridge.listeners.size).toBe(0));
});

test("keeps the stage clear and routes only the selected panel to the dock", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const mock = {
    state: { ...initialMock, active: true, totalGenerated: 25 }, onAction: vi.fn(),
  };
  const historyMessages = historyFrom([{ id: "1", kind: "danmaku", timestamp: 10, user: "观众", text: "你好" }]);
  const readHistory = vi.spyOn(historyMessages, "read");
  const props = {
    mock, historyMessages,
    roomSources: [], statsSnapshots: createEmptyScopedStatsSnapshots(1), shortcut: "Ctrl+K",
    onDragStart: vi.fn(), onResizeStart: vi.fn(), onExit: vi.fn(), onToggleStats: vi.fn(),
    onToggleHistory: vi.fn(), onShowMock: vi.fn(), onTogglePerformance: vi.fn(),
    showHistory: false, showStats: false,
  };
  const stage = render(<OverlayEditWorkspace {...props} showHistory />);
  const dock = render(<EditDockWindow />);
  await act(() => bridge.emitTo("main", "dock-attached", true));
  await act(() => bridge.emitTo("edit-dock", "dock-layout", { above: true, compact: true }));
  expect(dock.container.firstChild).toHaveAttribute("data-above", "true");
  expect(dock.container.firstChild).toHaveAttribute("data-compact", "true");
  expect(stage.container.querySelector("aside, nav")).toBeNull();
  expect(screen.getByText("你好")).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "你好" } });
  historyMessages.append([{ id: "2", kind: "danmaku", timestamp: 11, user: "观众", text: "你好呀" }]);
  expect(await screen.findByText("你好呀")).toBeVisible();
  expect(screen.getByText("2 条匹配")).toBeVisible();
  stage.rerender(<OverlayEditWorkspace {...props} showMock />);
  readHistory.mockClear();
  historyMessages.clear();
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(stage.container.querySelector(".overlay-mock-panel")).toBeNull();
  expect(invoke).toHaveBeenLastCalledWith("position_edit_dock", { panel: "mock", mock: true });
  fireEvent.change(screen.getByRole("slider"), { target: { value: "75" } });
  expect(mock.onAction).toHaveBeenCalledWith({ settings: expect.objectContaining({ rate: 75 }) });
  fireEvent.click(screen.getByRole("button", { name: "手动发送" }));
  fireEvent.change(screen.getByLabelText("弹幕内容"), { target: { value: "保留草稿" } });
  fireEvent.click(screen.getByRole("button", { name: "发送弹幕" }));
  expect(mock.onAction).toHaveBeenCalledWith({ manual: expect.objectContaining({ kind: "danmaku" }) });
  const performance = { mode: "视频弹幕" as const, sample: undefined, onReset: vi.fn() };
  stage.rerender(<OverlayEditWorkspace {...props} performancePanel={performance} />);
  expect(screen.getByLabelText("Mock 运行中")).toBeVisible();
  expect(mock.onAction).not.toHaveBeenCalledWith("stop");
  fireEvent.click(screen.getByLabelText("重置性能数据"));
  expect(performance.onReset).toHaveBeenCalledOnce();
  const states = createScopedStatsState(1);
  const event = { id: "3", kind: "danmaku" as const, user: "观众甲", text: "历史片段", senderUid: 42 };
  historyMessages.append([{ ...event, timestamp: 15 }]);
  appendScopedStats(states, [event], 15);
  stage.rerender(<OverlayEditWorkspace {...props} statsSnapshots={buildScopedStatsSnapshots(states, 16)} showStats />);
  expect(screen.getByRole("complementary", { name: "弹幕统计" })).toBeVisible();
  expect(readHistory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /观众甲/ }));
  expect(screen.getByLabelText("统计详情")).toHaveTextContent("历史片段");
  expect(readHistory).toHaveBeenCalledOnce();
  stage.rerender(<OverlayEditWorkspace {...props} showHistory />);
  expect(screen.getByRole("searchbox")).toHaveValue("你好");
  expect(screen.getByText("没有匹配的弹幕")).toBeVisible();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(props.onToggleHistory).toHaveBeenCalledOnce();
  stage.rerender(<OverlayEditWorkspace {...props} showMock />);
  expect(screen.getByLabelText("弹幕内容")).toHaveValue("保留草稿");
  stage.unmount();
  dock.unmount();
});
