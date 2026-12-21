import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import sidebarSource from "./SettingsSidebar.tsx?raw";
import { SettingsSidebar } from "./SettingsSidebar";

test("keeps existing tab ids while switching sidebar pages", async () => {
  const user = userEvent.setup();
  const onTabChange = vi.fn();

  render(
    <SettingsSidebar
      activeTab="room"
      collapsed={false}
      onCollapsedChange={vi.fn()}
      onTabChange={onTabChange}
    />,
  );

  expect(screen.getByRole("button", { name: "直播间" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await user.click(screen.getByRole("button", { name: "弹幕显示" }));
  expect(onTabChange).toHaveBeenCalledWith("display");
});

test("exposes the manual collapse action", async () => {
  const user = userEvent.setup();
  const onCollapsedChange = vi.fn();

  render(
    <SettingsSidebar
      activeTab="room"
      collapsed={false}
      onCollapsedChange={onCollapsedChange}
      onTabChange={vi.fn()}
    />,
  );

  await user.click(screen.getByRole("button", { name: "收起侧边栏" }));
  expect(onCollapsedChange).toHaveBeenCalledWith(true);
});

test("uses border-box sizing for the target sidebar width", () => {
  render(
    <SettingsSidebar
      activeTab="room"
      collapsed={false}
      onCollapsedChange={vi.fn()}
      onTabChange={vi.fn()}
    />,
  );

  expect(screen.getByRole("complementary")).toHaveClass(
    "box-border",
    "drift-settings-sidebar",
    "bg-[var(--drift-ui-sidebar)]",
  );
  expect(screen.getByRole("complementary")).toHaveAttribute("data-collapsed", "false");
  expect(sidebarSource).not.toMatch(
    /rgba?\(\s*50(?:\s*,\s*|\s+)199(?:\s*,\s*|\s+)217/i,
  );
});
