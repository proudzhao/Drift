import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { GuardVoyage } from "./GuardVoyage";

test.each([
  [3, "舰长", "captain"],
  [2, "提督", "prefect"],
  [1, "总督", "governor"],
] as const)("renders the %s voyage with the correct ship and badge", (level, name, asset) => {
  const { container } = render(<GuardVoyage message={{
    id: "ship",
    kind: "guard",
    guardLevel: level,
    user: "咕噜汽水",
    text: `咕噜汽水 开通 ${name} x12`,
    sourceLabel: "直播间",
    sourceColorIndex: 3,
    attempts: 0,
    queuedAt: 0,
  }} />);

  expect(screen.getByText("咕噜汽水")).toBeTruthy();
  expect(screen.getByText(name)).toBeTruthy();
  expect(screen.getByText("×12")).toBeTruthy();
  expect(screen.getByText("直播间").getAttribute("data-source-color")).toBe("3");
  expect(container.querySelector(".guard-ship img")?.getAttribute("src")).toContain(`${asset}.webp`);
  expect(container.querySelector(".guard-badge")?.getAttribute("src")).toContain(`${asset}-badge.png`);
});
