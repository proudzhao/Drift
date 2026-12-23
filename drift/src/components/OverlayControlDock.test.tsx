import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { OverlayControlDock } from "./OverlayControlDock";

test("hides the mock status when diagnostics disabled", () => {
  render(
    <OverlayControlDock
      drawerOpen={false}
      mockActive={null}
      onExit={vi.fn()}
      onToggleHistory={vi.fn()}
      onToggleStats={vi.fn()}
      shortcut="Command+Option+K"
      showHistory={false}
      showStats={false}
    />,
  );

  expect(screen.queryByText("Mock", { exact: false })).not.toBeInTheDocument();
});

test("uses a floating dock with no permanent shortcut or title", () => {
  render(
    <OverlayControlDock
      drawerOpen
      mockActive={false}
      onExit={vi.fn()}
      onToggleHistory={vi.fn()}
      onToggleStats={vi.fn()}
      shortcut="Command+Option+K"
      showHistory
      showStats={false}
    />,
  );

  expect(screen.getByRole("navigation", { name: "编辑工作台" })).toHaveClass(
    "overlay-control-dock",
    "pointer-events-auto",
    "box-border",
  );
  expect(screen.queryByText("编辑模式")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "完成编辑" })).toHaveAttribute("title", "完成编辑 · Command+Option+K");
  expect(screen.getByRole("navigation", { name: "编辑工作台" })).toHaveAttribute(
    "data-drawer-open",
    "true",
  );
});

test("shows mock status and forwards workspace actions", async () => {
  const user = userEvent.setup();
  const onToggleHistory = vi.fn();
  const onToggleStats = vi.fn();
  const onExit = vi.fn();
  const onTogglePerformance = vi.fn();
  const onShowMock = vi.fn();
  render(
    <OverlayControlDock
      drawerOpen
      mockActive
      onExit={onExit}
      onTogglePerformance={onTogglePerformance}
      onShowMock={onShowMock}
      onToggleHistory={onToggleHistory}
      onToggleStats={onToggleStats}
      shortcut="Command+Option+K"
      showHistory
      showStats={false}
    />,
  );

  expect(screen.getByLabelText("Mock 运行中")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Mock 弹幕" }));
  expect(onShowMock).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "渲染性能" }));
  expect(onTogglePerformance).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "弹幕历史" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await user.click(screen.getByRole("button", { name: "弹幕历史" }));
  await user.click(screen.getByRole("button", { name: "弹幕统计" }));
  await user.click(screen.getByRole("button", { name: "完成编辑" }));
  expect(onToggleHistory).toHaveBeenCalledOnce();
  expect(onToggleStats).toHaveBeenCalledOnce();
  expect(onExit).toHaveBeenCalledOnce();
});
