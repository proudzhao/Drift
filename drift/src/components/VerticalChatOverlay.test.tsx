import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, render, screen, waitFor } from "@testing-library/react";
import { DEFAULT_VERTICAL_PANEL } from "../types/config";
import { afterEach, expect, test, vi } from "vitest";
import appCss from "../App.css?raw";
import type { VerticalChatItem } from "../types/danmaku";
import { VerticalChatOverlay } from "./VerticalChatOverlay";

function item(patch: Partial<VerticalChatItem> = {}): VerticalChatItem {
  return {
    id: "vertical-1",
    kind: "danmaku",
    user: "Alice",
    text: "这是一条会完整换行的纵向消息",
    createdAt: 1,
    ...patch,
  };
}

function installMatchMedia(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({
      matches,
      media: "(prefers-reduced-motion: reduce)",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  );
}

afterEach(() => {
  clearMocks();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("shares one catalog across same-name gifts and falls back on missing IDs", async () => {
  const lookup = vi.fn(() => ({
    34391: "https://s1.hdslb.com/a.png",
    33987: "https://s1.hdslb.com/b.png",
  }));
  mockIPC(lookup);
  const { container } = render(
    <VerticalChatOverlay
      items={[34391, 33987, 99999].map((giftId) => item({
        id: String(giftId), kind: "gift", giftId, giftName: "人气票",
        giftCount: 2, text: "Alice 送出 人气票 x2",
      }))}
      onItemsPruned={() => undefined}
      showEmotes={false}
    />,
  );
  await waitFor(() => expect(container.querySelectorAll("img")).toHaveLength(2));
  expect([...container.querySelectorAll("img")].map((icon) => icon.src)).toEqual([
    "https://s1.hdslb.com/a.png", "https://s1.hdslb.com/b.png",
  ]);
  expect(screen.getAllByText("Alice:")).toHaveLength(3);
  expect(screen.getByText("送出 人气票 x2")).toBeVisible();
  expect(lookup).toHaveBeenCalledOnce();
});

test("renders every kind in FIFO DOM order and always shows usernames", () => {
  const { container } = render(
    <VerticalChatOverlay
      items={[
        item({ id: "d", kind: "danmaku" }),
        item({
          id: "sc",
          kind: "super_chat",
          superChatPrice: 100,
          superChatColor: "#e2b52b",
        }),
        item({ id: "g", kind: "gift", text: "Alice 送出 小花 x2" }),
        item({ id: "guard", kind: "guard", text: "Alice 开通 舰长" }),
      ]}
      onItemsPruned={() => undefined}
      showEmotes
    />,
  );

  expect(
    [...container.querySelectorAll(".vertical-chat-message")].map((node) =>
      node.getAttribute("data-message-id"),
    ),
  ).toEqual(["d", "sc", "g", "guard"]);
  expect(screen.getAllByText("Alice:")).toHaveLength(4);
  expect(screen.getByText("SC ¥100")).toBeVisible();
  expect(screen.getByText("送出 小花 x2")).toBeVisible();
  expect(screen.getByText("开通 舰长")).toBeVisible();
  expect(screen.queryByText("Alice 送出 小花 x2")).not.toBeInTheDocument();
  expect(screen.queryByText("Alice 开通 舰长")).not.toBeInTheDocument();
});

test("uses the shared username palette without changing special-message bodies", () => {
  const { container } = render(
    <VerticalChatOverlay
      items={[
        item({ id: "default" }),
        item({ id: "medal", currentRoomFanMedalLevel: 13 }),
        item({
          id: "followed",
          currentRoomFanMedalLevel: 13,
          followedUser: true,
        }),
        item({
          id: "sc",
          kind: "super_chat",
          currentRoomFanMedalLevel: 13,
          superChatPrice: 100,
          superChatColor: "#e2b52b",
        }),
        item({
          id: "gift",
          kind: "gift",
          currentRoomFanMedalLevel: 13,
          text: "Alice 送出 小花 x2",
        }),
        item({
          id: "guard",
          kind: "guard",
          currentRoomFanMedalLevel: 13,
          text: "Alice 开通 舰长",
        }),
      ]}
      onItemsPruned={() => undefined}
      showEmotes
    />,
  );

  expect(
    container.querySelector('[data-message-id="default"]'),
  ).toHaveStyle({ "--username-color": "#c7d0d9" });
  expect(container.querySelector('[data-message-id="medal"]')).toHaveStyle({
    "--username-color": "#bd6686",
  });
  expect(
    container.querySelector('[data-message-id="followed"]'),
  ).toHaveStyle({ "--username-color": "#ff6fbe" });
  for (const id of ["sc", "gift", "guard"]) {
    expect(container.querySelector(`[data-message-id="${id}"]`)).toHaveStyle({
      "--username-color": "#c7d0d9",
    });
  }
  expect(screen.getByText("SC ¥100")).toBeVisible();
  expect(screen.getByText("送出 小花 x2")).toBeVisible();
  expect(screen.getByText("开通 舰长")).toBeVisible();
  expect(screen.queryByText("Alice 送出 小花 x2")).not.toBeInTheDocument();
  expect(screen.queryByText("Alice 开通 舰长")).not.toBeInTheDocument();
});

test("keeps combined semantic classes and full wrapping styles", () => {
  const { container } = render(
    <VerticalChatOverlay
      items={[item({ followedUser: true, highlighted: true, isSelf: true })]}
      onItemsPruned={() => undefined}
      showEmotes
    />,
  );

  expect(container.querySelector(".vertical-chat-message")).toHaveClass(
    "is-followed",
    "is-highlighted",
    "is-self",
  );
  expect(appCss).toContain("overflow-wrap: anywhere");
  expect(appCss).toContain("pointer-events: none");
});

test("keeps the panel independent from message opacity and hides chrome at zero", () => {
  const { container, rerender } = render(
    <VerticalChatOverlay items={[item()]} onItemsPruned={vi.fn()} showEmotes />,
  );
  const panel = screen.getByLabelText("Drift vertical chat");
  expect(panel).toHaveStyle({ borderRadius: "10px", backgroundColor: "#08121f94" });
  rerender(
    <VerticalChatOverlay
      panel={{ ...DEFAULT_VERTICAL_PANEL, verticalBackgroundOpacity: 0, verticalRadius: 16, verticalTopFade: false }}
      items={[item()]}
      onItemsPruned={vi.fn()}
      showEmotes
    />,
  );
  expect(panel.style.borderRadius).toBe("16px");
  expect(panel.style.boxShadow).toBe("none");
  expect(panel.style.borderColor).toBe("transparent");
  expect(panel.style.backgroundColor).toBe("rgba(8, 18, 31, 0)");
  expect(container.querySelector<HTMLElement>(".vertical-chat-scroll")!.style.maskImage).toBe("none");
  expect(appCss).toMatch(/\.vertical-chat-scroll\s*\{[^}]*opacity: var\(--danmaku-opacity/);
  expect(appCss).toContain("transform-origin: left bottom");
  expect(appCss).toContain("translateY(var(--entry-offset, 12px)) scale(var(--entry-scale, 0.85))");
  expect(appCss).toMatch(/\[data-entrance="subtle"\]\s*\{[^}]*animation-duration: 100ms/);
  expect(appCss).toMatch(/\[data-entrance="none"\]\s*\{[^}]*animation: none/);
});

function mockLayout() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains("vertical-chat-flow")) {
      return { height: this.childElementCount * 40, width: 360 } as DOMRect;
    }
    return { top: 0, height: 160, bottom: this.dataset.messageId?.startsWith("old") ? -5 : 160 } as DOMRect;
  });
}

test("continues an in-flight push from the previous visual position and settles", () => {
  installMatchMedia(false);
  mockLayout();
  vi.useFakeTimers();
  const rows = [item({ id: "one" }), item({ id: "two" }), item({ id: "three" })];
  const view = (count: number) => (
    <VerticalChatOverlay items={rows.slice(0, count)} onItemsPruned={vi.fn()} showEmotes />
  );
  const { container, rerender } = render(view(1));
  const flow = container.querySelector<HTMLElement>(".vertical-chat-flow")!;
  const offset = () => parseFloat(flow.style.transform.split(",")[1]);
  expect(flow.style.transform).toBe("");
  rerender(view(2));
  expect(offset()).toBe(40);
  act(() => vi.advanceTimersByTime(64));
  const remaining = offset();
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThan(40);
  rerender(view(3));
  expect(offset()).toBeCloseTo(remaining + 40);
  act(() => vi.advanceTimersByTime(600));
  expect(flow.style.transform).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});

test("uses the appended height when pruning and adding a row in the same render", () => {
  installMatchMedia(false);
  mockLayout();
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40);
  const view = (ids: string[]) => (
    <VerticalChatOverlay items={ids.map((id) => item({ id }))} onItemsPruned={vi.fn()} showEmotes />
  );
  const { container, rerender } = render(view(["old", "retained"]));
  rerender(view(["retained", "new"]));
  const flow = container.querySelector<HTMLElement>(".vertical-chat-flow")!;
  expect(flow.style.transform).toContain("40px");
});

test("prunes departed rows during a stream without moving retained rows or pruning the newest", () => {
  installMatchMedia(false);
  mockLayout();
  vi.useFakeTimers();
  const prune = vi.fn();
  const rows = [item({ id: "older" }), item({ id: "old" }), item({ id: "old-but-newest" })];
  const view = (items: VerticalChatItem[]) => (
    <VerticalChatOverlay items={items} onItemsPruned={prune} showEmotes />
  );
  const { container, rerender, unmount } = render(view(rows.slice(0, 2)));
  act(() => vi.advanceTimersByTime(80));
  rerender(view(rows));
  act(() => vi.advanceTimersByTime(40));
  expect(prune).toHaveBeenCalledWith(["older", "old"]);
  const flow = container.querySelector<HTMLElement>(".vertical-chat-flow")!;
  const previous = flow.style.transform;
  rerender(view(rows.slice(2)));
  expect(flow.style.transform).toBe(previous);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("reduced motion skips the push and resize still prunes offscreen rows", () => {
  installMatchMedia(true);
  mockLayout();
  vi.useFakeTimers();
  const prune = vi.fn();
  const { container, rerender } = render(
    <VerticalChatOverlay items={[item({ id: "old" })]} onItemsPruned={prune} showEmotes />,
  );
  rerender(
    <VerticalChatOverlay items={[item({ id: "old" }), item()]} onItemsPruned={prune} showEmotes />,
  );
  window.dispatchEvent(new Event("resize"));
  expect(container.querySelector<HTMLElement>(".vertical-chat-flow")!.style.transform).toBe("");
  act(() => vi.advanceTimersByTime(120));
  expect(prune).toHaveBeenCalledWith(["old"]);
});

test("keeps only the latest row if the entire viewport collapses", () => {
  vi.useFakeTimers();
  const prune = vi.fn();
  render(
    <VerticalChatOverlay items={[item({ id: "old" }), item()]} onItemsPruned={prune} showEmotes />,
  );
  act(() => vi.advanceTimersByTime(120));
  expect(prune).toHaveBeenCalledWith(["old"]);
});
