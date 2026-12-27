import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { GuardVoyage } from "./GuardVoyage";

test.each([
  [3, "舰长", "captain"],
  [2, "提督", "prefect"],
  [1, "总督", "governor"],
] as const)("renders the %s voyage with the correct ship and badge", (level, name, asset) => {
  const { container } = render(<GuardVoyage stage={{ width: 800, height: 220 }} message={{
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

test("scales the 30em by 8em voyage down for narrow or short stages and caps it at 315 by 84", () => {
  const voyageAt = (width: number, height: number) => <GuardVoyage stage={{ width, height }} message={{
    id: "responsive-scale",
    kind: "guard",
    guardLevel: 3,
    user: "咕噜汽水",
    text: "开通舰长",
    attempts: 0,
    queuedAt: 0,
  }} />;
  const { container, rerender } = render(voyageAt(320, 160));
  const voyage = container.querySelector(".guard-voyage")!;
  expect(getComputedStyle(voyage).fontSize).toBe("10.08px");
  rerender(voyageAt(800, 128));
  expect(getComputedStyle(voyage).fontSize).toBe("8.4px");
  rerender(voyageAt(1280, 720));
  expect(getComputedStyle(voyage).fontSize).toBe("10.5px");
  rerender(voyageAt(3840, 2160));
  expect(getComputedStyle(voyage).fontSize).toBe("10.5px");
});
