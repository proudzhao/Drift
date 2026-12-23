import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { VideoDanmakuPreview } from "./VideoDanmakuPreview";

const { listen, invoke } = vi.hoisted(() => ({ listen: vi.fn(), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
  vi.useRealTimers();
  listen.mockReset();
  invoke.mockReset();
});

type Frame = {
  sequence: number;
  revision: number;
  status: string;
  positionMs: number;
  rate: number;
  due: { positionMs: number; text: string; mode?: number }[];
};

function setup() {
  const unlisten = vi.fn();
  let receive: (event: { payload: Frame }) => void = () => {};
  listen.mockImplementation(async (_event, callback) => {
    receive = callback;
    return unlisten;
  });
  const view = render(<VideoDanmakuPreview />);
  return {
    ...view,
    unlisten,
    send(sequence: number, patch: Partial<Frame> = {}) {
      act(() => receive({
        payload: { sequence, revision: 1, status: "playing", positionMs: 2000, rate: 1, due: [], ...patch },
      }));
    },
  };
}

const comment = (text: string) => [{ positionMs: 2000, text }];

test("places fixed and reverse text without crossing active tracks", () => {
  vi.useFakeTimers();
  const { send } = setup();
  send(1, { due: [5, 4, 6, 1].map(mode => ({ positionMs: 2000, text: `mode-${mode}`, mode })) });
  act(() => vi.advanceTimersByTime(800));
  const track = (mode: number) => screen.getByText(`mode-${mode}`).closest<HTMLElement>(".danmaku")!;
  expect(track(5)).toHaveClass("video-top");
  expect(track(4)).toHaveClass("video-bottom");
  expect(track(6)).toHaveClass("video-reverse");
  const tops = [5, 4, 6, 1].map(mode => parseInt(track(mode).style.top));
  expect(new Set(tops).size).toBe(4);
  expect(tops[0]).toBe(Math.min(...tops));
  expect(tops[1]).toBe(Math.max(...tops));
});

test("briefly queues bursts, discarding stale or invalidated text", () => {
  vi.useFakeTimers();
  const { send } = setup();
  const due = Array.from({ length: 6 }, (_, index) => comment(`burst-${index}`)[0]);
  send(1, { due });
  expect(screen.queryByText("burst-1")).toBeNull();
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getByText("burst-1")).toBeVisible();
  expect(screen.queryByText("burst-5")).toBeNull();
  act(() => vi.advanceTimersByTime(1150));
  send(2, { positionMs: 3450 });
  expect(screen.getByText("burst-5")).toBeVisible();
  send(3, { revision: 2, due });
  send(4, { revision: 2, positionMs: 3600 });
  act(() => vi.advanceTimersByTime(1450));
  expect(screen.queryByText("burst-5")).toBeNull();
  send(5, { revision: 3, due });
  send(6, { revision: 4, positionMs: 2100 });
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByRole("region")).toBeEmptyDOMElement();
});

test.each(["paused", "buffering"])("cancels scheduled starts on %s", status => {
  vi.useFakeTimers();
  const { send } = setup();
  send(1, { due: [...comment("running"), ...comment("queued")] });
  send(2, { status });
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.getByText("running")).toBeVisible();
  send(3);
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByText("queued")).toBeNull();
});

test("renders literal text and freezes the same track while paused", () => {
  vi.useFakeTimers();
  const { container, send } = setup();
  const text = '<img src="https://example.invalid/tracker.png">';
  send(1, { due: comment(text) });
  const track = screen.getByText(text).closest(".danmaku");
  expect(track).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
  send(2, { status: "paused", due: comment("暂停时不出弹") });
  expect(screen.getByRole("status")).toHaveTextContent("已暂停");
  expect(track?.closest("main")).toHaveAttribute("data-status", "paused");
  act(() => vi.advanceTimersByTime(5000));
  expect(track).toBeInTheDocument();
  expect(screen.queryByText("暂停时不出弹")).toBeNull();
  send(3);
  expect(screen.getByText(text).closest(".danmaku")).toBe(track);
  expect(track?.closest("main")).toHaveAttribute("data-status", "playing");
});

test("new revision clears previous tracks, and older frames cannot restore them", () => {
  const { send } = setup();
  send(1, { due: comment("P1") });
  send(4, { revision: 2, due: comment("P2") });
  send(3, { due: comment("迟到的 P1") });
  expect(screen.queryByText("P1")).toBeNull();
  expect(screen.queryByText("迟到的 P1")).toBeNull();
  expect(screen.getByText("P2")).toBeInTheDocument();
  send(5, { status: "paused", revision: 3, positionMs: 23000 });
  expect(screen.queryByText("P2")).toBeNull();
  send(6, { revision: 3, positionMs: 23000 });
  expect(screen.getByRole("region")).toBeEmptyDOMElement();
});

test("starts accepting samples only after the event listener is registered", async () => {
  let ready: (unlisten: () => void) => void = () => {};
  listen.mockImplementation(() => new Promise((resolve) => { ready = resolve; }));
  render(<VideoDanmakuPreview />);
  expect(invoke).not.toHaveBeenCalled();
  await act(async () => ready(vi.fn()));
  expect(invoke).toHaveBeenCalledExactlyOnceWith("start_video_danmaku_preview");
});

test("clears on missing playback samples and on bridge disconnect", async () => {
  vi.useFakeTimers();
  const { send, unmount, unlisten } = setup();
  send(1, { due: comment("超时前") });
  act(() => vi.advanceTimersByTime(1500));
  expect(screen.getByRole("status")).toHaveTextContent("播放样本中断");
  expect(screen.queryByText("超时前")).toBeNull();
  send(2, { due: comment("重新同步") });
  expect(screen.getByText("重新同步")).toBeInTheDocument();
  send(3, { status: "disconnected", revision: 2 });
  expect(screen.getByRole("status")).toHaveTextContent("等待 Chrome 连接");
  expect(screen.queryByText("重新同步")).toBeNull();
  unmount();
  await Promise.resolve();
  expect(unlisten).toHaveBeenCalledOnce();
});
