import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { FilterRule } from "../../types/config";
import {
  EMPTY_FILTER_RUNTIME_STATUS,
  type FilterRuntimeStatus,
} from "../../types/filterRuntime";
import { FilterSettings } from "./FilterSettings";

const click = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole("button", { name }));

async function openCustom(user: ReturnType<typeof userEvent.setup>) {
  await click(user, "新增规则");
  await click(user, "自定义规则");
}

test("tests all enabled matches offline, without changing rules or the current search", async () => {
  const user = userEvent.setup();
  const save = vi.fn();
  const rule: FilterRule = { id: "one", enabled: true, target: "text", operator: "contains", action: "hide", value: "抽奖", name: "拦截活动" };
  render(<FilterSettings rules={[
    rule, { ...rule, id: "two", action: "highlight", target: "user", value: "鱼", name: "昵称" },
    { ...rule, id: "three", action: "highlight", target: "senderUid", operator: "equals", value: "123", name: "好友" },
    { ...rule, id: "four", enabled: false, name: "已停用规则" },
  ]} blockedWords={["抽奖"]} onRulesChange={save} runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS} />);
  await user.type(screen.getByLabelText("搜索规则"), "好友");
  await click(user, "规则测试");
  await click(user, "规则冲突");
  await user.type(screen.getByLabelText("用户名"), "小鱼");
  expect(screen.getByRole("status")).toHaveTextContent("已屏蔽命中 4 条");
  expect(screen.getByText(/屏蔽优先/)).toBeVisible();
  expect(screen.getByText(/旧版屏蔽词/)).toBeVisible();
  expect(screen.getByText(/关注高亮 · 好友/)).toBeVisible();
  expect(screen.queryByText(/已停用规则/)).toBeNull();
  await user.clear(screen.getByLabelText("弹幕内容"));
  expect(screen.getByRole("status")).toHaveTextContent("高亮 + 关注高亮");
  await user.type(screen.getByLabelText("用户 UID"), "x");
  expect(screen.getByRole("alert")).toHaveTextContent("有效的正整数");
  expect(screen.queryByRole("status")).toBeNull();
  await click(user, "返回列表");
  expect(screen.getByLabelText("搜索规则")).toHaveValue("好友");
  expect(save).not.toHaveBeenCalled();
});

test("unknown medal skips the preview rule without pausing it", async () => {
  const user = userEvent.setup();
  render(<FilterSettings rules={[{ id: "fan-only", enabled: true, name: "只看粉丝", target: "currentRoomFanMedal",
    operator: "equals", value: "no", action: "hide" }]} runtimeStatus={RUNTIME_STATUS} onRulesChange={vi.fn()} />);
  await click(user, "规则测试");
  expect(screen.getByRole("status")).toHaveTextContent("已屏蔽");
  await user.selectOptions(screen.getByLabelText("本房粉丝牌"), "unknown");
  expect(screen.getByText(/跳过粉丝牌规则/)).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("正常显示");
  await click(user, "重置");
  expect(screen.getByRole("status")).toHaveTextContent("已屏蔽");
});

const RUNTIME_STATUS: FilterRuntimeStatus = {
  rooms: [
    {
      roomId: 6,
      pausedFanMedalRuleIds: ["fan-only"],
      pauseReason: "fan_medal_protocol_unknown",
    },
  ],
};

test("renders separate warnings for two simultaneously paused rooms", () => {
  const fanRule: FilterRule = {
    id: "fan-only",
    enabled: true,
    name: "只看本房牌",
    target: "currentRoomFanMedal",
    operator: "equals",
    value: "no",
    action: "hide",
  };
  render(
    <FilterSettings
      onRulesChange={vi.fn()}
      roomLabels={new Map([
        [6, "主播甲 · 6"],
        [7, "主播乙 · 7"],
      ])}
      rules={[fanRule]}
      runtimeStatus={{
        rooms: [
          {
            roomId: 6,
            pausedFanMedalRuleIds: ["fan-only"],
            pauseReason: "fan_medal_protocol_unknown",
          },
          {
            roomId: 7,
            pausedFanMedalRuleIds: ["fan-only"],
            pauseReason: "fan_medal_protocol_unknown",
          },
        ],
      }}
    />,
  );

  expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
    "主播甲 · 6 的粉丝牌协议无法确认，本次连接已暂停相关规则；重新连接后重试",
    "主播乙 · 7 的粉丝牌协议无法确认，本次连接已暂停相关规则；重新连接后重试",
  ]);
});

test("shows grouped empty state and rejects empty rule values", async () => {
  const user = userEvent.setup();
  render(
    <FilterSettings
      onRulesChange={vi.fn()}
      rules={[]}
      runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
    />,
  );

  expect(screen.getByText("暂无过滤规则")).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  await openCustom(user);
  expect(screen.getByRole("region", { name: "新增规则" })).toBeVisible();
  expect(screen.getByRole("button", { name: "添加规则" })).toBeDisabled();
  for (const select of screen.getAllByRole("combobox")) {
    expect(select).toHaveClass("min-w-0");
  }
  expect(
    within(screen.getByRole("combobox", { name: "规则目标" }))
      .getAllByRole("option")
      .map((option) => option.getAttribute("value")),
  ).toEqual(["text", "user", "senderUid", "currentRoomFanMedal"]);
  expect(
    screen.queryByRole("combobox", { name: "最近发言用户" }),
  ).not.toBeInTheDocument();
});

test("keeps rule creation, toggling, and deletion with complete arrays", async () => {
  const user = userEvent.setup();
  const onRulesChange = vi.fn();
  const { rerender } = render(
    <FilterSettings
      onRulesChange={onRulesChange}
      rules={[]}
      runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
    />,
  );

  await openCustom(user);
  await user.type(screen.getByLabelText("规则名称"), "隐藏关键词");
  const selects = screen.getAllByRole("combobox");
  await user.selectOptions(selects[0], "user");
  await user.selectOptions(selects[1], "equals");
  await click(user, "高亮");
  await user.type(screen.getByLabelText("规则值"), "Alice");
  await click(user, "添加规则");

  const createdRules = onRulesChange.mock.calls[0][0] as FilterRule[];
  expect(createdRules).toEqual([
    {
      id: expect.any(String),
      enabled: true,
      name: "隐藏关键词",
      target: "user",
      operator: "equals",
      value: "Alice",
      action: "highlight",
    },
  ]);

  onRulesChange.mockClear();
  rerender(
    <FilterSettings
      onRulesChange={onRulesChange}
      rules={createdRules}
      runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
    />,
  );
  await user.click(
    screen.getByRole("switch", { name: "启用规则 隐藏关键词" }),
  );
  const disabledRules = onRulesChange.mock.calls[0][0] as FilterRule[];
  expect(disabledRules).toEqual([{ ...createdRules[0], enabled: false }]);

  onRulesChange.mockClear();
  rerender(
    <FilterSettings
      onRulesChange={onRulesChange}
      rules={disabledRules}
      runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
    />,
  );
  await click(user, "更多操作 隐藏关键词");
  await click(user, "删除");
  expect(onRulesChange).not.toHaveBeenCalled();
  await click(user, "确认删除");
  expect(onRulesChange).toHaveBeenCalledWith([]);
});

test("truncates long rule names and values in narrow layouts", () => {
  const longName = "一条很长很长不会撑开控制窗口的过滤规则名称";
  const longValue = "一段很长很长不会撑开控制窗口的匹配内容";
  render(
    <FilterSettings
      onRulesChange={vi.fn()}
      rules={[
        {
          id: "long-rule",
          enabled: true,
          name: longName,
          target: "text",
          operator: "contains",
          value: longValue,
          action: "hide",
        },
      ]}
      runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
    />,
  );

  expect(screen.getByText(longName)).toHaveClass("truncate");
  expect(screen.getByText(new RegExp(longValue))).toHaveClass("truncate");
  expect(screen.getByRole("button", { name: `编辑 ${longName}` })).toBeVisible();
});

test("creates a manual UID rule with fixed equals matching", async () => {
  const user = userEvent.setup();
  const onRulesChange = vi.fn();
  const fanRule: FilterRule = {
    id: "fan-only",
    enabled: true,
    name: "只看本房牌",
    target: "currentRoomFanMedal",
    operator: "equals",
    value: "no",
    action: "hide",
  };
  render(
    <FilterSettings
      onRulesChange={onRulesChange}
      rules={[fanRule]}
      runtimeStatus={RUNTIME_STATUS}
    />,
  );

  await openCustom(user);
  const target = screen.getByRole("combobox", { name: "规则目标" });
  expect(target).toHaveTextContent("用户 UID");
  expect(target).toHaveTextContent("本房粉丝牌");

  await user.selectOptions(target, "senderUid");
  expect(screen.getByRole("combobox", { name: "匹配方式" })).toHaveValue(
    "equals",
  );
  await user.type(screen.getByRole("textbox", { name: "规则值" }), "42");
  expect(screen.getByRole("textbox", { name: "规则值" })).toHaveValue("42");

  await click(user, "添加规则");
  expect(onRulesChange).toHaveBeenCalledWith([
    fanRule,
    expect.objectContaining({
      target: "senderUid",
      operator: "equals",
      value: "42",
    }),
  ]);
  const savedRule = onRulesChange.mock.calls[0][0][1] as FilterRule;
  expect(Object.keys(savedRule).sort()).toEqual(
    ["action", "enabled", "id", "name", "operator", "target", "value"].sort(),
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "房间 6",
  );
});

test("keeps text operators and constrains fan medal rules", async () => {
  const user = userEvent.setup();
  render(
    <FilterSettings
      onRulesChange={vi.fn()}
      rules={[]}
      runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
    />,
  );

  await openCustom(user);
  await user.selectOptions(
    screen.getByRole("combobox", { name: "规则目标" }),
    "text",
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "匹配方式" }),
    "endsWith",
  );
  expect(screen.getByRole("combobox", { name: "匹配方式" })).toHaveValue(
    "endsWith",
  );

  await user.selectOptions(
    screen.getByRole("combobox", { name: "规则目标" }),
    "currentRoomFanMedal",
  );
  expect(screen.getByRole("combobox", { name: "匹配方式" })).toHaveValue(
    "equals",
  );
  expect(screen.getByRole("combobox", { name: "粉丝牌状态" })).toHaveValue(
    "no",
  );
  expect(
    screen.getByRole("combobox", { name: "粉丝牌状态" }),
  ).toHaveTextContent("已佩戴");
  expect(
    screen.getByRole("combobox", { name: "粉丝牌状态" }),
  ).toHaveTextContent("未佩戴");
});

test.each(["0", "-1", "1.5", "1e3", "abc"])(
  "rejects invalid manual UID %s",
  async (invalidUid) => {
    const user = userEvent.setup();
    const onRulesChange = vi.fn();
    render(
      <FilterSettings
        onRulesChange={onRulesChange}
        rules={[]}
        runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
      />,
    );

    await openCustom(user);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "规则目标" }),
      "senderUid",
    );
    await user.type(screen.getByRole("textbox", { name: "规则值" }), invalidUid);
    expect(screen.getByRole("button", { name: "添加规则" })).toBeDisabled();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "UID 必须是大于 0 的十进制整数",
    );
    expect(onRulesChange).not.toHaveBeenCalled();
  },
);

test("only warns for paused enabled fan medal rules", () => {
  const fanRule: FilterRule = {
    id: "fan-only",
    enabled: true,
    name: "只看本房牌",
    target: "currentRoomFanMedal",
    operator: "equals",
    value: "no",
    action: "hide",
  };
  const { rerender } = render(
    <FilterSettings
      onRulesChange={vi.fn()}
      rules={[fanRule]}
      runtimeStatus={RUNTIME_STATUS}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "本次连接已暂停相关规则",
  );

  rerender(
    <FilterSettings
      onRulesChange={vi.fn()}
      rules={[{ ...fanRule, enabled: false }]}
      runtimeStatus={RUNTIME_STATUS}
    />,
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("uses room labels supplied by the session snapshot", () => {
  render(
    <FilterSettings
      onRulesChange={vi.fn()}
      roomLabels={new Map([[6, "主播甲 · 6"]])}
      rules={[
        {
          id: "fan-only",
          enabled: true,
          name: "只看本房牌",
          target: "currentRoomFanMedal",
          operator: "equals",
          value: "no",
          action: "hide",
        },
      ]}
      runtimeStatus={RUNTIME_STATUS}
    />,
  );

  expect(screen.getByRole("alert")).toHaveTextContent("主播甲 · 6");
});

test("distinguishes enabled valid followed user rules from generic highlights", () => {
  const rules: FilterRule[] = [
    {
      id: "followed",
      enabled: true,
      name: "关注 Alice",
      target: "senderUid",
      operator: "equals",
      value: "42",
      action: "highlight",
    },
    {
      id: "disabled-followed",
      enabled: false,
      name: "停用关注 Bob",
      target: "senderUid",
      operator: "equals",
      value: "7",
      action: "highlight",
    },
    {
      id: "invalid-followed",
      enabled: true,
      name: "无效关注",
      target: "senderUid",
      operator: "equals",
      value: "0",
      action: "highlight",
    },
    {
      id: "generic",
      enabled: true,
      name: "关键词高亮",
      target: "text",
      operator: "contains",
      value: "关键词",
      action: "highlight",
    },
  ];

  render(
    <FilterSettings
      onRulesChange={vi.fn()}
      rules={rules}
      runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS}
    />,
  );

  const ruleList = within(screen.getByRole("region", { name: "规则列表" }));
  expect(ruleList.getAllByText("关注高亮")).toHaveLength(1);
  expect(ruleList.getAllByText("高亮")).toHaveLength(3);
  expect(ruleList.getByText("关注高亮")).toHaveClass(
    "border-[var(--drift-ui-followed-border)]",
    "bg-[var(--drift-ui-followed-soft)]",
    "text-[var(--drift-ui-followed)]",
  );
});

const original: FilterRule = {
  id: "old", name: "旧关键词", target: "text", operator: "contains",
  value: "加群", action: "hide", enabled: false,
};

function setup(rules: FilterRule[] = [original], onRulesChange = vi.fn()) {
  render(<FilterSettings rules={rules} onRulesChange={onRulesChange} runtimeStatus={EMPTY_FILTER_RUNTIME_STATUS} />);
  return { user: userEvent.setup(), onRulesChange };
}

test("adds trimmed unique lines in one save without reviving disabled rules", async () => {
  const { user, onRulesChange } = setup();
  await click(user, "新增规则");
  await user.click(screen.getByLabelText("关键词"));
  await user.paste(" 加群 \n\n 广告 \n广告\n福利");
  expect(screen.getByText(/跳过 2 条重复/)).toBeVisible();
  await click(user, "添加 2 条规则");
  expect(onRulesChange).toHaveBeenCalledTimes(1);
  const saved = onRulesChange.mock.calls[0][0] as FilterRule[];
  expect(saved.map(rule => rule.value)).toEqual(["加群", "广告", "福利"]);
  expect(saved[0]).toEqual(original);
  expect(new Set(saved.map(rule => rule.id)).size).toBe(3);
});

test("edits in place and refuses invalid regex", async () => {
  const { user, onRulesChange } = setup();
  await click(user, "编辑 旧关键词");
  await user.selectOptions(screen.getByLabelText("匹配方式"), "regex");
  const value = screen.getByLabelText("规则值");
  await user.clear(value);
  await user.type(value, "(");
  expect(screen.getByRole("alert")).toHaveTextContent("正则");
  expect(screen.getByRole("button", { name: "保存修改" })).toBeDisabled();
  await user.type(value, "广告)");
  await click(user, "保存修改");
  expect(onRulesChange).toHaveBeenCalledWith([{ ...original, operator: "regex", value: "(广告)" }]);
});

test("updates legacy automatic names when editing the condition", async () => {
  const { user, onRulesChange } = setup([{ ...original, name: "弹幕内容 包含 加群" }]);
  await click(user, "编辑 弹幕内容 包含 加群");
  await user.clear(screen.getByLabelText("规则值"));
  await user.type(screen.getByLabelText("规则值"), "推广");
  await click(user, "保存修改");
  expect(onRulesChange).toHaveBeenCalledWith([{ ...original, name: "弹幕内容包含「推广」", value: "推广" }]);
});

test("limits batch changes to current search and clears selection across filters", async () => {
  const other = { ...original, id: "other", name: "关注用户", target: "senderUid", operator: "equals", value: "123", action: "highlight", enabled: true } as const;
  const { user, onRulesChange } = setup([original, other]);
  await click(user, "批量管理");
  await user.click(screen.getByLabelText("全选当前结果"));
  await user.type(screen.getByLabelText("搜索规则"), "123");
  expect(screen.getByRole("button", { name: "批量删除" })).toBeDisabled();
  await user.click(screen.getByLabelText("全选当前结果"));
  await click(user, "批量删除");
  await click(user, "确认删除");
  expect(onRulesChange).toHaveBeenCalledWith([original]);
});

test("copies into a draft, checks duplicates and keeps the draft on save failure", async () => {
  const { user, onRulesChange } = setup([original], vi.fn().mockRejectedValue(new Error("save")));
  await click(user, "更多操作 旧关键词");
  await click(user, "复制");
  expect(screen.getByRole("alert")).toHaveTextContent("相同规则");
  await user.type(screen.getByLabelText("规则值"), "吧");
  await click(user, "添加规则");
  expect(onRulesChange).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole("alert")).toHaveTextContent("保存失败");
  expect(screen.getByLabelText("规则值")).toHaveValue("加群吧");
});

test("filters by status and category, batch enabling only visible rules", async () => {
  const other = { ...original, id: "other", name: "关注海盐", target: "senderUid", operator: "equals", value: "42", action: "highlight" } as const;
  const { user, onRulesChange } = setup([original, other, { ...original, id: "active", enabled: true }]);
  await user.selectOptions(screen.getByLabelText("启用状态"), "disabled");
  await user.click(screen.getByRole("button", { name: /关注\s*1/ }));
  expect(screen.queryByText("旧关键词")).not.toBeInTheDocument();
  await click(user, "批量管理");
  await user.click(screen.getByLabelText("全选当前结果"));
  await click(user, "批量启用");
  expect(onRulesChange).toHaveBeenCalledWith([original, { ...other, enabled: true }, { ...original, id: "active", enabled: true }]);
});

test("previews, resets and saves highlight colors per rule", async () => {
  const { user, onRulesChange } = setup([]);
  await click(user, "新增规则");
  expect(screen.queryByLabelText("高亮颜色")).toBeNull();
  await click(user, "高亮关键词");
  await user.type(screen.getByLabelText("关键词"), "云朵");
  const picker = screen.getByLabelText("高亮颜色");
  const preview = screen.getByLabelText("高亮效果预览");
  fireEvent.change(picker, { target: { value: "#123abc" } });
  expect(within(preview).getByText("云朵")).toHaveStyle({ color: "#123abc" });
  await click(user, "恢复默认色");
  expect(picker).toHaveValue("#ffcd67");
  await click(user, "关注用户");
  expect(screen.getByLabelText("高亮颜色")).toHaveValue("#ff97bc");
  await user.type(screen.getByLabelText("规则值"), "42");
  fireEvent.change(screen.getByLabelText("高亮颜色"), { target: { value: "#abc123" } });
  await click(user, "添加规则");
  expect(onRulesChange).toHaveBeenCalledWith([expect.objectContaining({ highlightColor: "#abc123" })]);
});

test.each([
  ["关注用户", "senderUid", "42", "highlight"],
  ["仅看粉丝", "currentRoomFanMedal", "no", "hide"],
  ["屏蔽用户", "senderUid", "42", "hide"],
])("creates %s with fixed equals matching", async (label, target, value, action) => {
  const { user, onRulesChange } = setup([]);
  await click(user, "新增规则");
  await click(user, label);
  if (target === "senderUid") await user.type(screen.getByLabelText("规则值"), value);
  await click(user, "添加规则");
  expect(onRulesChange).toHaveBeenCalledWith([expect.objectContaining({ target, value, action, operator: "equals", enabled: true })]);
});
