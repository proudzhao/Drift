import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { RenderPerformance } from "../utils/renderPerformance";
import { RenderPerformanceDrawer, useRenderPerformance } from "./RenderPerformanceDrawer";

test("isolates samples, rolls off after 10 seconds and ignores disabled collection", () => {
  const metrics = new RenderPerformance();
  metrics.receive(3);
  metrics.expire(2);
  metrics.active = true;
  metrics.receive(6);
  metrics.start(100);
  metrics.drop(1);
  expect(metrics.sample(1000, 60)).toMatchObject({ fps: 60, received: 6, started: 1, dropped: 50, expired: 0 });
  metrics.start(200);
  expect(metrics.sample(2000, 55)).toMatchObject({ fps: 55, received: 0, delay: 150 });
  expect(metrics.sample(11000, 540)).toMatchObject({ delay: 200, dropped: 0 });
});

test("counts only observed intersections, once per continuous overlap", () => {
  const metrics = new RenderPerformance();
  const stage = document.createElement("div");
  stage.getBoundingClientRect = () => new DOMRect(0, 0, 320, 200);
  const add = (id: string, left: number) => {
    const item = document.createElement("div");
    item.className = "danmaku";
    item.dataset.renderId = id;
    item.getBoundingClientRect = () => new DOMRect(left, 10, 80, 20);
    stage.append(item);
  };
  add("first", 20);
  add("next", 110);
  add("outside", 340);
  expect(metrics.inspect(stage)).toBe(2);
  add("third", 50);
  metrics.inspect(stage);
  metrics.inspect(stage);
  expect(metrics.sample(1000, 60).conflicts).toBe(2);
});

test("vertical view publishes, resets, and stops animation sampling on unmount", () => {
  const metrics = new RenderPerformance();
  const request = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(123);
  const cancel = vi.spyOn(window, "cancelAnimationFrame");
  const stage = { current: null };
  function Monitor() {
    const panel = useRenderPerformance({ enabled: true, stage, metrics, mode: "纵向聊天",
      readLoad: () => ({ visible: 10, pending: 18, available: null, waitingMs: 1250, multiplier: 2.3 }) });
    return panel && <RenderPerformanceDrawer {...panel} onClose={vi.fn()} />;
  }
  const view = render(<Monitor />);
  metrics.start(86);
  metrics.expire(7);
  act(() => request.mock.calls[0][0](performance.now() + 1010));
  expect(screen.getByText("86 ms")).toBeVisible();
  expect(screen.getByText("1250 ms")).toBeVisible();
  expect(screen.getByText("2.3×")).toBeVisible();
  expect(screen.getByText("过期跳过").nextElementSibling).toHaveTextContent("7");
  expect(screen.queryByText("可用轨道")).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("重置性能数据"));
  expect(screen.getAllByText("—")).toHaveLength(10);
  expect(metrics.sample(2000, 60).expired).toBe(0);
  view.unmount();
  expect(metrics.active).toBe(false);
  expect(cancel).toHaveBeenCalledWith(123);
  vi.restoreAllMocks();
});
