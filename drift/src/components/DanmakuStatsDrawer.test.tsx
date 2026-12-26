import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DanmakuStatsDrawer, kindSharePercent } from "./DanmakuStatsDrawer";
import type { RoomSourceOption } from "../types/roomSession";
import { historyFrom } from "../utils/danmakuHistory";
import { appendScopedStats, buildScopedStatsSnapshots, createEmptyStatsSnapshot, createScopedStatsState, updateScopedOnline } from "../utils/danmakuStats";

const FILLED_STATS = {
  ...createEmptyStatsSnapshot(1),
  startedAt: 1,
  updatedAt: 2,
  totalMessages: 100,
  lastMinuteMessages: 24,
  lastFiveMinuteMessages: 80,
  kindCounts: { danmaku: 70, super_chat: 10, gift: 15, guard: 5 },
  topUsers: [
    { name: "这是一个用于检查截断的超长用户名_Official", count: 18 },
  ],
  topWords: [{ word: "这是一个非常长的高频词条", count: 12 }],
};

const ROOM_SOURCES: RoomSourceOption[] = [
  { roomId: 6, label: "主播甲 · 6" },
  { roomId: 7, label: "主播乙 · 7" },
];

test("calculates bounded message kind shares", () => {
  expect(kindSharePercent(25, 100)).toBe(25);
  expect(kindSharePercent(1, 0)).toBe(0);
  expect(kindSharePercent(120, 100)).toBe(100);
});

test("switches trend metrics and ranges, reads samples and opens rooms without messages", async () => {
  const user = userEvent.setup();
  const states = createScopedStatsState(0);
  updateScopedOnline(states, [{ roomId: 6, count: 25 }, { roomId: 7, count: 0, label: "安静房间" }], 0);
  updateScopedOnline(states, [{ roomId: 6, count: 40 }, { roomId: 7, count: 0 }], 6 * 60_000);
  const snapshots = buildScopedStatsSnapshots(states, 6 * 60_000);
  render(<DanmakuStatsDrawer onClose={vi.fn()} roomSources={[ROOM_SOURCES[0]]} snapshots={snapshots} />);
  const chart = within(screen.getByLabelText("趋势分析"));
  expect(chart.getByRole("slider")).toHaveAttribute("aria-valuemax", "6");
  await user.selectOptions(chart.getByLabelText("趋势指标"), "online");
  expect(chart.getByText("+15")).toBeVisible();
  const plot = chart.getByRole("slider");
  plot.focus();
  await user.keyboard("{Home}");
  expect(plot.getAttribute("aria-valuetext")).toContain("25 人");
  await user.click(chart.getByRole("button", { name: "5 分" }));
  expect(plot).toHaveAttribute("aria-valuemax", "4");
  await user.click(chart.getByRole("button", { name: "本次" }));
  expect(plot).toHaveAttribute("aria-valuemax", "6");
  const rooms = within(screen.getByLabelText("直播间对比"));
  await user.click(rooms.getByRole("button", { name: /查看.*7|安静房间/ }));
  expect(screen.getByLabelText("筛选直播间")).toHaveValue("7");
  expect(screen.queryByLabelText("直播间对比")).toBeNull();
  expect(screen.getByText("当前同接").parentElement).toHaveTextContent("当前同接0");
});

test("shows unavailable audience and separates repeat participants from word increases", async () => {
  const user = userEvent.setup();
  const states = createScopedStatsState(0);
  const message = { id: "1", kind: "danmaku" as const, user: "甲", text: "春日" };
  appendScopedStats(states, [message, message, { ...message, user: "乙" }], 65_000);
  render(<DanmakuStatsDrawer onClose={vi.fn()} roomSources={[]} snapshots={buildScopedStatsSnapshots(states, 65_000)} />);
  await user.selectOptions(screen.getByLabelText("趋势指标"), "online");
  expect(screen.getByText("暂无同接数据")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "热词" }));
  await user.click(screen.getByRole("button", { name: "复读弹幕" }));
  expect(screen.getByText("春日").parentElement).toHaveTextContent("2 人3 次");
  await user.click(screen.getByRole("button", { name: "飙升词" }));
  expect(screen.getByText("+3 次")).toBeVisible();
});

test("keeps the drawer positioned before the workspace stylesheet lands", () => {
  render(
    <DanmakuStatsDrawer
      onClose={vi.fn()}
      roomSources={ROOM_SOURCES}
      snapshots={{ all: FILLED_STATS, byRoom: {} }}
    />,
  );

  expect(screen.getByLabelText("弹幕统计")).toHaveClass(
    "absolute",
    "right-0",
    "grid",
    "w-[296px]",
    "pointer-events-auto",
    "box-border",
  );
});

test("uses shared drawer and progress theme tokens", () => {
  render(
    <DanmakuStatsDrawer
      onClose={vi.fn()}
      roomSources={ROOM_SOURCES}
      snapshots={{ all: FILLED_STATS, byRoom: {} }}
    />,
  );

  expect(screen.getByLabelText("弹幕统计")).toHaveClass(
    "drift-theme-transition",
    "border-[var(--drift-ui-border)]",
    "bg-[var(--drift-ui-overlay-drawer)]",
  );
  expect(screen.getByRole("progressbar", { name: "弹幕占比" })).toHaveClass(
    "drift-theme-transition",
    "bg-[var(--drift-ui-overlay-track)]",
  );
});

test("keeps the header fixed and puts all statistics in one scroll area", () => {
  render(
    <DanmakuStatsDrawer
      onClose={vi.fn()}
      roomSources={ROOM_SOURCES}
      snapshots={{ all: FILLED_STATS, byRoom: {} }}
    />,
  );

  const drawer = screen.getByRole("complementary", { name: "弹幕统计" });
  const header = drawer.querySelector<HTMLElement>(".overlay-drawer-header");
  const scrollArea = drawer.querySelector<HTMLElement>(".overlay-stats-scroll");
  const rankings = drawer.querySelector<HTMLElement>(".stats-highlights");
  const footer = drawer.querySelector<HTMLElement>(".overlay-drawer-footer");

  expect(header).not.toBeNull();
  expect(scrollArea).not.toBeNull();
  expect(header?.parentElement).toBe(drawer);
  expect(scrollArea?.parentElement).toBe(drawer);
  expect(scrollArea).toContainElement(screen.getByLabelText("消息概览"));
  expect(scrollArea).toContainElement(screen.getByLabelText("消息类型"));
  expect(scrollArea).toContainElement(rankings);
  expect(footer?.parentElement).toBe(drawer);
  expect(screen.getByRole("navigation", { name: "统计页面" }).parentElement).toBe(drawer);
  expect(scrollArea).toHaveClass("min-h-0", "overflow-y-auto");
  expect(rankings).not.toHaveClass("overflow-y-auto");
});

test("renders KPI, exact counts, shares and ranking labels", () => {
  render(
    <DanmakuStatsDrawer
      onClose={vi.fn()}
      roomSources={ROOM_SOURCES}
      snapshots={{ all: FILLED_STATS, byRoom: {} }}
    />,
  );

  expect(screen.getByText("100")).toBeVisible();
  expect(screen.getByRole("progressbar", { name: "弹幕占比" })).toHaveAttribute(
    "aria-valuenow",
    "70",
  );
  expect(screen.getByRole("progressbar", { name: "SC占比" })).toHaveAttribute(
    "aria-valuenow",
    "10",
  );
  expect(
    screen.getByText("这是一个用于检查截断的超长用户名_Official"),
  ).toHaveClass("truncate");
  expect(screen.getByText("这是一个非常长的高频词条")).toHaveClass(
    "truncate",
  );
});

test("renders zero-width shares when no messages exist", () => {
  render(
    <DanmakuStatsDrawer
      onClose={vi.fn()}
      roomSources={ROOM_SOURCES}
      snapshots={{
        all: {
          ...FILLED_STATS,
          totalMessages: 0,
          kindCounts: { danmaku: 0, super_chat: 0, gift: 0, guard: 0 },
        },
        byRoom: {},
      }}
    />,
  );

  for (const progressbar of screen.getAllByRole("progressbar")) {
    expect(progressbar).toHaveAttribute("aria-valuenow", "0");
    expect(progressbar.firstElementChild).toHaveStyle({ width: "0%" });
  }
});

test("switches between all rooms and a single room snapshot", async () => {
  const user = userEvent.setup();
  const view = render(
    <DanmakuStatsDrawer
      onClose={vi.fn()}
      roomSources={ROOM_SOURCES}
      onlineCounts={[{ roomId: 6, count: 90 }, { roomId: 7, count: 12 }]}
      snapshots={{
        all: { ...FILLED_STATS, totalMessages: 3 },
        byRoom: {
          6: { ...FILLED_STATS, totalMessages: 2 },
          7: { ...FILLED_STATS, totalMessages: 1 },
        },
      }}
    />,
  );

  expect(screen.getByText("3")).toBeVisible();
  expect(screen.getByText("102")).toBeVisible();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "筛选直播间" }),
    "7",
  );
  expect(screen.getByText("1", { selector: "strong" })).toBeVisible();
  expect(screen.getByText("12", { selector: "strong" })).toBeVisible();

  view.rerender(
    <DanmakuStatsDrawer
      onClose={vi.fn()}
      roomSources={[ROOM_SOURCES[0]]}
      snapshots={{
        all: { ...FILLED_STATS, totalMessages: 2 },
        byRoom: {
          6: { ...FILLED_STATS, totalMessages: 2 },
        },
      }}
    />,
  );
  expect(screen.getByRole("combobox", { name: "筛选直播间" })).toHaveValue(
    "all",
  );
  expect(screen.getByText("2")).toBeVisible();

});

test("opens scoped moments, viewers and phrases and restores the selected ranking", async () => {
  const user = userEvent.setup();
  const states = createScopedStatsState(1);
  const base = { id: "1", user: "听众", senderUid: 8, sourceRoomId: 6, kind: "danmaku" as const, text: "花火", timestamp: 2 };
  const rows = [base, { ...base, id: "2", text: " 花火 " },
    { ...base, id: "3", sourceRoomId: 7, text: "另一间" },
    { ...base, id: "4", kind: "super_chat" as const, text: "感谢", superChatPrice: 200 }];
  appendScopedStats(states, rows, 2);
  const history = historyFrom([...rows, { ...base, id: "5", text: "快照之后", timestamp: 4 }]);
  render(<DanmakuStatsDrawer onClose={vi.fn()} roomSources={ROOM_SOURCES} feed={history.subscribe}
    snapshots={buildScopedStatsSnapshots(states, 3)} />);
  const details = () => screen.getByLabelText("统计详情");
  const click = (name: string | RegExp) => user.click(screen.getByRole("button", { name }));
  await click(/SC ¥200/);
  expect(details()).toHaveTextContent("感谢");
  expect(details()).not.toHaveTextContent("另一间");
  await click("返回");
  await click(/弹幕峰值/);
  expect(details()).toHaveTextContent("另一间");
  expect(details()).not.toHaveTextContent("快照之后");
  await click("观众");
  await click("SC 榜");
  await click(/听众/);
  expect(details()).toHaveTextContent("已知 SC¥200");
  expect(details()).not.toHaveTextContent("快照之后");
  await user.click(within(details()).getByRole("button", { name: "SC" }));
  expect(details()).toHaveTextContent("可回看 1 条");
  expect(details()).toHaveTextContent("感谢");
  expect(details()).not.toHaveTextContent("另一间");
  await click("返回");
  expect(screen.getByRole("button", { name: "SC 榜" })).toHaveAttribute("aria-pressed", "true");
  await click("热词");
  await click(/花火/);
  expect(details().querySelectorAll(".stats-comment")).toHaveLength(2);
  await click("返回");
  await click("复读弹幕");
  await click(/花火/);
  expect(details().querySelectorAll(".stats-comment")).toHaveLength(2);
  await user.selectOptions(screen.getByLabelText("筛选直播间"), "7");
  expect(screen.queryByLabelText("统计详情")).toBeNull();
});

test("copies only the previewed totals and offers manual copying on failure", async () => {
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, "writeText");
  const states = createScopedStatsState(1);
  const base = { user: "观众昵称", id: "1", text: "留言正文", kind: "super_chat" as const };
  appendScopedStats(states, [base, { ...base, sourceRoomId: 6, superChatPrice: 100 }], 2);
  const { container } = render(<DanmakuStatsDrawer onClose={vi.fn()} roomSources={ROOM_SOURCES}
    snapshots={buildScopedStatsSnapshots(states, 3)} />);
  const show = () => user.click(within(container.querySelector("footer")!).getByText("统计摘要"));
  await show();
  const preview = screen.getByLabelText("统计详情").querySelector(".stats-excerpt")!.textContent;
  expect(preview).toContain("含模拟 1 条");
  expect(preview).toContain("¥100（2 条，1 条金额未知）");
  expect(preview).not.toMatch(/观众昵称|留言正文/);
  await user.click(screen.getByText("复制摘要"));
  expect(write).toHaveBeenCalledWith(preview);
  expect(screen.getByText("已复制统计摘要")).toBeVisible();
  await user.selectOptions(screen.getByLabelText("筛选直播间"), "6");
  await show();
  expect(screen.getByLabelText("统计详情")).not.toHaveTextContent(/模拟|金额未知/);
  write.mockRejectedValueOnce(new Error("denied"));
  await user.click(screen.getByText("复制摘要"));
  expect(screen.getByText(/手动复制/)).toBeVisible();
  write.mockRestore();
});

test("switches summary versions at the same snapshot and copies only the selected scope", async () => {
  const user = userEvent.setup();
  const states = createScopedStatsState(1);
  const base = { id: "1", user: "观众昵称", text: "原始正文", senderUid: 12345678, sourceRoomId: 6 };
  appendScopedStats(states, [
    { ...base, kind: "danmaku", currentRoomFanMedal: "yes" },
    { ...base, kind: "gift", giftName: "小花花", giftCount: 8 },
    { ...base, kind: "guard", guardLevel: 2 },
    { ...base, kind: "super_chat", superChatPrice: 100 },
    { ...base, kind: "super_chat", superChatPrice: 50 },
    { ...base, sourceRoomId: 7, kind: "super_chat" },
    { ...base, sourceRoomId: undefined, kind: "guard" },
  ], 2);
  const props = { onClose: vi.fn(), roomSources: ROOM_SOURCES };
  const { container, rerender } = render(<DanmakuStatsDrawer {...props} snapshots={buildScopedStatsSnapshots(states, 3)} />);
  const open = () => user.click(within(container.querySelector("footer")!).getByText("统计摘要"));
  const preview = () => screen.getByLabelText("统计详情").querySelector(".stats-excerpt")!.textContent!;
  const button = (name: string) => screen.getByRole("button", { name });
  await open();
  const brief = preview();
  expect(button("简略版")).toHaveAttribute("aria-pressed", "true");
  expect(brief).not.toMatch(/小花花|单条均价|分房统计/);
  appendScopedStats(states, [{ ...base, kind: "super_chat", superChatPrice: 500 }], 4);
  rerender(<DanmakuStatsDrawer {...props} snapshots={buildScopedStatsSnapshots(states, 5)} />);
  await user.click(button("详细版"));
  const detailed = preview();
  for (const part of ["总消息：7 条", "粉丝牌占比：100%", "单条均价：¥75", "人均金额：¥150", "¥100–499：1 条",
    "小花花 · 8 件", "提督：1 次 · 1 人", "等级未知：1 次", "含模拟 1 条", "1 条金额未知", "房间 6", "房间 7"]) {
    expect(detailed).toContain(part);
  }
  expect(detailed).not.toMatch(/观众昵称|原始正文|12345678|¥650/);
  await user.click(button("复制摘要"));
  expect(await navigator.clipboard.readText()).toBe(detailed);
  await user.click(button("简略版"));
  expect(preview()).toBe(brief);
  expect(screen.queryByText("已复制统计摘要")).toBeNull();
  await user.selectOptions(screen.getByLabelText("筛选直播间"), "6");
  await open();
  expect(button("简略版")).toHaveAttribute("aria-pressed", "true");
  await user.click(button("详细版"));
  expect(preview()).toContain("醒目留言：¥650");
  expect(preview()).not.toMatch(/分房统计|模拟|等级未知|金额未知/);
});

test("navigates interaction cards, audience rankings and recent words", async () => {
  const user = userEvent.setup();
  const states = createScopedStatsState(1);
  const base = { user: "听众", id: "1", text: "花火", sourceRoomId: 6 };
  appendScopedStats(states, [
    { ...base, kind: "danmaku" }, { ...base, kind: "guard", guardLevel: 2 },
    { ...base, kind: "gift", giftName: "小花花", giftCount: 7 },
    { ...base, kind: "super_chat", superChatPrice: 200, text: "加油" },
  ], 2);
  render(<DanmakuStatsDrawer onClose={vi.fn()} roomSources={ROOM_SOURCES} snapshots={buildScopedStatsSnapshots(states, 3)} />);
  await user.click(screen.getByRole("button", { name: /大航海/ }));
  expect(screen.getAllByText("提督")).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "礼物" }));
  expect(screen.getAllByText("小花花")).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "SC" }));
  expect(screen.getByText("加油")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "观众" }));
  await user.click(screen.getByRole("button", { name: "SC 榜" }));
  expect(screen.getByText("¥200")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "热词" }));
  expect(screen.getByText("花火")).toBeVisible();
});

test("pages scoped SC history in both directions and restores interaction scroll", async () => {
  const user = userEvent.setup();
  const states = createScopedStatsState(1);
  const rows = Array.from({ length: 131 }, (_, index) => ({
    id: String(index), sourceRoomId: 6, kind: "super_chat" as const, user: "听众", text: `留言 ${index}`,
    timestamp: index + 2, superChatPrice: 30,
  }));
  appendScopedStats(states, rows, 150);
  const history = historyFrom([...rows.slice(1), { ...rows[0], sourceRoomId: 7 }]);
  render(<DanmakuStatsDrawer onClose={vi.fn()} roomSources={ROOM_SOURCES} feed={history.subscribe}
    snapshots={buildScopedStatsSnapshots(states, 200)} />);
  await user.selectOptions(screen.getByLabelText("筛选直播间"), "6");
  const click = (name: RegExp | string) => user.click(screen.getByRole("button", { name }));
  await click("互动");
  const preview = screen.getByText("留言 130").closest<HTMLElement>(".overlay-stats-scroll")!;
  expect(preview.querySelectorAll(".stats-comment")).toHaveLength(10);
  preview.scrollTop = 224;
  await click("查看更多SC 留言");
  const detail = screen.getByLabelText("统计详情");
  const comments = () => detail.querySelectorAll(".stats-comment");
  expect(detail).toHaveTextContent("本次累计 131 条 · 可回看 130 条");
  expect(comments()).toHaveLength(30);
  expect(comments()[0]).toHaveTextContent("SC ¥30留言 130");
  fireEvent.scroll(detail, { target: { scrollTop: 900 } });
  expect(comments()).toHaveLength(60);
  await click("加载更多");
  await click("加载更多");
  expect(comments()).toHaveLength(90);
  expect(comments()[0]).toHaveTextContent("留言 100");
  await click("加载上一页");
  expect(comments()[0]).toHaveTextContent("留言 130");
  await click(/最新优先/);
  expect(comments()[0].querySelector("p")).toHaveTextContent(/^留言 1$/);
  preview.scrollTop = 0;
  await click("返回");
  expect(preview.scrollTop).toBe(224);
  expect(screen.getByLabelText("筛选直播间")).toHaveValue("6");
  await click("查看更多SC 留言");
  await user.selectOptions(screen.getByLabelText("筛选直播间"), "all");
  expect(screen.queryByLabelText("统计详情")).not.toBeInTheDocument();
  expect(screen.getByText("留言 130").closest(".overlay-stats-scroll")?.scrollTop).toBe(0);
});

test("shows gift quantities and guard levels beyond the ten latest events", async () => {
  const user = userEvent.setup();
  const states = createScopedStatsState(1);
  const rows = Array.from({ length: 12 }, (_, index) => {
    const base = { user: "听众", text: "互动", timestamp: 2, sourceRoomId: 6 };
    return [
      { ...base, id: `gift${index}`, kind: "gift" as const, giftName: "小花花", giftCount: 7 },
      { ...base, id: `guard${index}`, kind: "guard" as const, guardLevel: 2 as const },
    ];
  }).flat();
  appendScopedStats(states, rows, 2);
  render(<DanmakuStatsDrawer onClose={vi.fn()} roomSources={ROOM_SOURCES} feed={historyFrom(rows).subscribe}
    snapshots={buildScopedStatsSnapshots(states, 3)} />);
  const click = (name: string) => user.click(screen.getByRole("button", { name }));
  await click("互动");
  await click("礼物");
  await click("查看更多送礼记录");
  expect(within(screen.getByLabelText("统计详情")).getAllByText("小花花 × 7")).toHaveLength(12);
  await click("返回");
  await click("大航海");
  await click("查看更多大航海记录");
  expect(within(screen.getByLabelText("统计详情")).getAllByText("提督")).toHaveLength(12);
});
