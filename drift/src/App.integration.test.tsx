import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEFAULT_APP_CONFIG, type AppConfig } from "./types/config";
import type { DanmakuRoomBatch, RoomSessionSnapshot } from "./types/roomSession";
import App from "./App";

const appThemeMock = vi.hoisted(() => ({ setTheme: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/app", () => ({ setTheme: appThemeMock.setTheme }));

const windowMock = vi.hoisted(() => ({ label: "main" }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    label: windowMock.label,
    setSizeConstraints: vi.fn(async () => undefined),
    startDragging: vi.fn(async () => undefined),
    startResizeDragging: vi.fn(async () => undefined),
  }),
}));

const eventMock = vi.hoisted(() => {
  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  return {
    emit: vi.fn(async (event: string, payload?: unknown) => {
      handlers.get(event)?.({ payload });
    }),
    handlers,
    listen: vi.fn(
      async (event: string, callback: (event: { payload: unknown }) => void) => {
        handlers.set(event, callback);
        return vi.fn(() => {
          if (handlers.get(event) === callback) {
            handlers.delete(event);
          }
        });
      },
    ),
    reset() {
      handlers.clear();
    },
  };
});

vi.mock("@tauri-apps/api/event", () => ({
  emit: eventMock.emit,
  listen: eventMock.listen,
}));

vi.mock("./styles/tailwind.css", () => ({}));
vi.mock("./App.css", () => ({}));

vi.mock("./components/OverlayEditWorkspace", () => ({
  OverlayEditWorkspace: () => <div data-testid="workspace" />,
}));

vi.mock("./components/control/ControlPanel", () => ({
  ControlPanel: () => <div data-testid="control-panel" />,
}));

vi.mock("./components/SendDanmakuWindow", () => ({
  SendDanmakuWindow: () => <div data-testid="send-window" />,
}));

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
  text: string,
): DanmakuRoomBatch {
  return {
    sessionId,
    roomId,
    activeSourceCount: 1,
    messages: [
      {
        id: text,
        roomId,
        kind: "danmaku",
        user: "用户",
        text,
      },
    ],
  };
}

function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve: (value: T) => resolve?.(value) };
}

function installIPC(snapshot: Promise<unknown>, config: AppConfig = DEFAULT_APP_CONFIG) {
  const layouts: unknown[] = [];
  mockIPC((command, payload) => {
    if (command === "set_overlay_layout") layouts.push(payload);
    if (command === "load_app_config") {
      return config;
    }
    if (command === "set_edit_mode") {
      return {
        is_edit_mode: true,
        is_click_through: false,
        shortcut: "Command+Option+K",
      };
    }
    if (command === "get_bilibili_room_sessions") {
      return snapshot;
    }
    return null;
  });
  return layouts;
}

async function waitForMainListeners() {
  await waitFor(() =>
    expect(eventMock.handlers.has("bilibili-room-sessions")).toBe(true),
  );
  await waitFor(() =>
    expect(eventMock.handlers.has("danmaku-messages")).toBe(true),
  );
}

async function emitEvent(event: string, payload: unknown) {
  await act(async () => {
    eventMock.handlers.get(event)?.({ payload });
  });
}

async function flushHorizontalScheduler() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
}

beforeEach(() => {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1024);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(240);
});

test("coalesces stage resizing per frame and cancels pending reads on unmount", () => {
  vi.useFakeTimers();
  installIPC(Promise.resolve([]));
  const height = vi.spyOn(Element.prototype, "clientHeight", "get");
  const view = render(<App />);
  height.mockClear();
  for (let index = 0; index < 5; index++) window.dispatchEvent(new Event("resize"));
  expect(height).not.toHaveBeenCalled();
  act(() => vi.advanceTimersToNextFrame());
  expect(height).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event("resize"));
  view.unmount();
  act(() => vi.advanceTimersToNextFrame());
  expect(height).toHaveBeenCalledTimes(1);
});

afterEach(() => {
  vi.restoreAllMocks();
  clearMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
  eventMock.reset();
  localStorage.clear();
  delete document.documentElement.dataset.driftTheme;
  document.documentElement.style.colorScheme = "";
  appThemeMock.setTheme.mockClear();
  windowMock.label = "main";
});

test("long-lived App listener accepts room batches after readiness", async () => {
  const snapshot = deferred<unknown>();
  installIPC(snapshot.promise);
  render(<App />);

  await waitForMainListeners();
  vi.useFakeTimers();
  expect(
    eventMock.listen.mock.calls.filter(
      ([eventName]) => eventName === "danmaku-messages",
    ),
  ).toHaveLength(1);

  await act(async () => {
    snapshot.resolve([connected("s1", 6)]);
    await snapshot.promise;
  });
  await emitEvent("danmaku-messages", batch("s1", 6, "after-ready"));
  await flushHorizontalScheduler();

  expect(screen.getByText("after-ready")).toBeInTheDocument();
});

test("first-cycle buffered replay survives the runtime clear exactly once", async () => {
  const snapshot = deferred<unknown>();
  installIPC(snapshot.promise);
  render(<App />);

  await waitForMainListeners();
  vi.useFakeTimers();
  await emitEvent("danmaku-messages", batch("s1", 6, "buffered-first"));

  await act(async () => {
    snapshot.resolve([connected("s1", 6)]);
    await snapshot.promise;
  });
  await flushHorizontalScheduler();

  expect(screen.getAllByText("buffered-first")).toHaveLength(1);

  await emitEvent("bilibili-room-sessions", [connected("s1", 6)]);
  await flushHorizontalScheduler();

  expect(screen.getAllByText("buffered-first")).toHaveLength(1);
});

test("invalid initial snapshot ends readiness and drains buffered batches safely", async () => {
  const snapshot = deferred<unknown>();
  installIPC(snapshot.promise);
  render(<App />);

  await waitForMainListeners();
  vi.useFakeTimers();
  await emitEvent("danmaku-messages", batch("s1", 6, "buffered-stale"));

  await act(async () => {
    snapshot.resolve({ sessions: [] });
    await snapshot.promise;
  });
  await flushHorizontalScheduler();

  expect(screen.queryByText("buffered-stale")).not.toBeInTheDocument();

  await emitEvent("bilibili-room-sessions", [connected("s1", 6)]);
  await flushHorizontalScheduler();
  expect(screen.queryByText("buffered-stale")).not.toBeInTheDocument();

  await emitEvent("danmaku-messages", batch("s1", 6, "fresh-after-invalid"));
  await flushHorizontalScheduler();

  expect(screen.queryByText("buffered-stale")).not.toBeInTheDocument();
  expect(screen.getByText("fresh-after-invalid")).toBeInTheDocument();
});

test("switches layouts only after config arrives and uses the latest live choice after video", async () => {
  const config = deferred<AppConfig>();
  const layouts: unknown[] = [];
  mockIPC((command, payload) => {
    if (command === "load_app_config") return config.promise;
    if (command === "get_bilibili_room_sessions") return [];
    if (command === "set_overlay_layout") layouts.push(payload);
    if (command === "set_edit_mode") return { is_edit_mode: true, is_click_through: false, shortcut: "K" };
    return null;
  });
  render(<App />);
  await waitForMainListeners();
  expect(layouts).toEqual([]);
  const vertical: AppConfig = {
    ...DEFAULT_APP_CONFIG, appearance: { ...DEFAULT_APP_CONFIG.appearance, messageFlow: "vertical" },
  };
  await act(async () => config.resolve(vertical));
  await emitEvent("app-config-changed", DEFAULT_APP_CONFIG);
  await emitEvent("video-danmaku-frame", { sequence: 1, revision: 1, positionMs: 0, rate: 1, status: "waiting", due: [] });
  await emitEvent("app-config-changed", vertical);
  expect(layouts).toEqual([{ flow: "vertical" }, { flow: "horizontal" }]);
  await emitEvent("video-danmaku-frame", { sequence: 2, revision: 2, positionMs: 0, rate: 1, status: "disconnected", due: [] });
  expect(layouts).toEqual([{ flow: "vertical" }, { flow: "horizontal" }, { flow: "vertical" }]);
});

test.each([
  ["horizontal", "disconnected"],
  ["vertical", "unavailable"],
] as const)("restores %s live display after video %s without replay", async (messageFlow, endStatus) => {
  const snapshot = deferred<unknown>();
  const layouts = installIPC(snapshot.promise, {
    ...DEFAULT_APP_CONFIG,
    appearance: { ...DEFAULT_APP_CONFIG.appearance, messageFlow, scrollDuration: 12 },
  });
  const { container } = render(<App />);
  await waitForMainListeners();
  expect(eventMock.handlers.has("video-danmaku-frame")).toBe(true);
  vi.useFakeTimers();
  await act(async () => snapshot.resolve([connected("s1", 6)]));
  await emitEvent("bilibili-online-rank-count", { sessionId: "s1", roomId: 6, count: 10 });
  await emitEvent("danmaku-messages", batch("s1", 6, "before-video"));
  await flushHorizontalScheduler();
  expect(screen.getByText("before-video")).toBeInTheDocument();
  await emitEvent("danmaku-messages", batch("s1", 6, "queued-before-video"));

  const videoFrame = { sequence: 1, revision: 1, positionMs: 1000, rate: 1, status: "playing", due: [] };
  await emitEvent("video-danmaku-frame", {
    ...videoFrame,
    due: [{ positionMs: 1000, text: "video-text" }],
  });
  const style = screen.getByText("video-text").closest<HTMLElement>(".danmaku")!.style;
  const distance = -parseFloat(style.getPropertyValue("--drift-shift"));
  expect(distance / parseFloat(style.animationDuration)).toBeCloseTo((window.innerWidth + 12 * 20 + 64) / 12);
  expect(screen.queryByText("before-video")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("直播间同接数")).not.toBeInTheDocument();
  await emitEvent("bilibili-online-rank-count", { sessionId: "s1", roomId: 6, count: 11 });
  await emitEvent("video-danmaku-frame", { ...videoFrame, sequence: 2, status: "paused" });
  expect(container.querySelector(".danmaku-stage")).toHaveAttribute("data-video-status", "paused");
  expect(screen.getByText("video-text")).toBeInTheDocument();
  await emitEvent("danmaku-messages", batch("s1", 6, "during-video"));
  await flushHorizontalScheduler();
  expect(screen.queryByText("during-video")).not.toBeInTheDocument();
  expect(layouts).toEqual(messageFlow === "vertical"
    ? [{ flow: "vertical" }, { flow: "horizontal" }]
    : [{ flow: "horizontal" }]);

  await emitEvent("video-danmaku-frame", { ...videoFrame, sequence: 3, revision: 2, status: endStatus });
  expect(layouts[layouts.length - 1]).toEqual({ flow: messageFlow });
  expect(screen.queryByText("video-text")).not.toBeInTheDocument();
  expect(screen.getByLabelText("直播间同接数")).toHaveTextContent("11");
  await emitEvent("danmaku-messages", batch("s1", 6, "new-live"));
  await flushHorizontalScheduler();
  expect(screen.getByText("new-live")).toBeInTheDocument();
  expect(screen.queryByText("queued-before-video")).not.toBeInTheDocument();
  expect(screen.queryByText("during-video")).not.toBeInTheDocument();
});

test("live batches buffered during video follow do not display after room readiness", async () => {
  const snapshot = deferred<unknown>();
  installIPC(snapshot.promise);
  render(<App />);
  await waitForMainListeners();
  vi.useFakeTimers();
  const videoFrame = { sequence: 1, revision: 1, positionMs: 0, rate: 1, status: "waiting", due: [] };
  await emitEvent("video-danmaku-frame", videoFrame);
  await emitEvent("danmaku-messages", batch("s1", 6, "buffered-during-video"));
  await emitEvent("video-danmaku-frame", { ...videoFrame, sequence: 2, revision: 2, status: "disconnected" });
  await act(async () => snapshot.resolve([connected("s1", 6)]));
  await flushHorizontalScheduler();
  expect(screen.queryByText("buffered-during-video")).not.toBeInTheDocument();
  await emitEvent("danmaku-messages", batch("s1", 6, "live-after-ready"));
  await flushHorizontalScheduler();
  expect(screen.getByText("live-after-ready")).toBeInTheDocument();
});
