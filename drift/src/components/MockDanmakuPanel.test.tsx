import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { MockDanmakuPanel } from "./MockDanmakuPanel";

test("keeps its left panel layout marker and optional workspace class", () => {
  render(
    <MockDanmakuPanel
      active={false}
      className="overlay-covered-on-narrow"
      rate={50}
      totalGenerated={0}
      onStart={vi.fn()}
      onStop={vi.fn()}
      kinds={["danmaku"]}
      onKindsChange={vi.fn()}
      onRateChange={vi.fn()}
    />,
  );

  expect(screen.getByLabelText("Mock 弹幕控制")).toHaveClass(
    "overlay-mock-panel",
    "absolute",
    "bottom-14",
    "left-3",
    "pointer-events-auto",
    "box-border",
    "overlay-covered-on-narrow",
  );
});

test("selects multiple kinds and keeps start and rate callbacks", async () => {
  const user = userEvent.setup();
  const onStart = vi.fn();
  const onKindsChange = vi.fn();
  const onRateChange = vi.fn();
  render(
    <MockDanmakuPanel
      active={false}
      rate={50}
      totalGenerated={0}
      onStart={onStart}
      onStop={vi.fn()}
      kinds={["danmaku", "guard"]}
      onKindsChange={onKindsChange}
      onRateChange={onRateChange}
    />,
  );

  await user.click(screen.getByRole("button", { name: "启动 Mock" }));
  expect(screen.queryByRole("button", { name: /爆发/ })).toBeNull();
  await user.click(screen.getByRole("button", { name: "普通弹幕", pressed: true }));
  expect(onKindsChange).toHaveBeenLastCalledWith(["guard"]);
  await user.click(screen.getByRole("button", { name: "礼物", pressed: false }));
  expect(onKindsChange).toHaveBeenLastCalledWith(["danmaku", "guard", "gift"]);
  fireEvent.change(screen.getByRole("slider", { name: "Mock 弹幕速率" }), {
    target: { value: "75" },
  });
  expect(onStart).toHaveBeenCalledOnce();
  expect(onRateChange).toHaveBeenCalledWith(75);
  expect(screen.getByRole("slider", { name: "Mock 弹幕速率" })).toHaveAttribute(
    "min",
    "5",
  );
  expect(screen.getByRole("slider", { name: "Mock 弹幕速率" })).toHaveAttribute(
    "max",
    "200",
  );
  expect(screen.getByRole("slider", { name: "Mock 弹幕速率" })).toHaveAttribute(
    "step",
    "5",
  );
});

test("keeps at least one kind selected and allows changes while running", async () => {
  const user = userEvent.setup();
  const onStop = vi.fn();
  const onKindsChange = vi.fn();
  render(
    <MockDanmakuPanel
      active
      rate={50}
      totalGenerated={1234}
      onStart={vi.fn()}
      onStop={onStop}
      kinds={["super_chat"]}
      onKindsChange={onKindsChange}
      onRateChange={vi.fn()}
    />,
  );

  expect(screen.getByRole("button", { name: "SC", pressed: true })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "舰长" }));
  expect(onKindsChange).toHaveBeenCalledWith(["super_chat", "guard"]);
  await user.click(screen.getByRole("button", { name: "停止 Mock" }));
  expect(onStop).toHaveBeenCalledOnce();
  expect(screen.getByText("已生成 1,234 条")).toBeVisible();
});
