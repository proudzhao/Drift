import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { useControlConfig } from "../hooks/control/useControlConfig";
import { DEFAULT_APP_CONFIG, type AppConfig } from "../types/config";
import { addHistoryRule, requestHistoryFilter } from "../utils/historyFilter";
import { DanmakuHistoryDrawer } from "./DanmakuHistoryDrawer";

const bus = vi.hoisted(() => ({
  source: "edit-dock",
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: bus.source }) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, callback: (event: { payload: unknown }) => void, options: { target: string }) => {
    const key = `${options.target}:${name}`;
    bus.listeners.set(key, callback);
    return () => bus.listeners.delete(key);
  },
  emitTo: async (target: string, name: string, payload: unknown) => {
    bus.listeners.get(`${target}:${name}`)?.({ payload });
  },
}));

afterEach(() => { clearMocks(); bus.listeners.clear(); });

test("reuses the disabled rule, preserving identity and rejecting duplicate or opposite actions", () => {
  const rules = addHistoryRule([], 42, "hide").rules;
  const disabled = { ...rules[0], name: "原名称", enabled: false };
  const enabled = addHistoryRule([disabled], 42, "hide");
  expect(enabled).toEqual({ result: "enabled", rules: [{ ...disabled, enabled: true }] });
  expect(addHistoryRule(rules, 42, "hide").result).toBe("exists");
  expect(addHistoryRule(rules, 42, "highlight").result).toBe("conflict");
  for (const uid of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(addHistoryRule(rules, uid, "hide").result).toBe("failed");
  }
});

test.each(["main", "edit-dock"])("%s saves only the selected UID through the control queue, with retry", async source => {
  bus.source = source;
  const user = userEvent.setup();
  const saves: AppConfig[] = [];
  mockIPC((command, payload) => {
    if (command !== "save_app_config") throw new Error(command);
    const { config } = payload as { config: AppConfig };
    saves.push(config);
    if (saves.length === 1) throw new Error("save failed");
    return config;
  });
  const config = { ...DEFAULT_APP_CONFIG, filter: { rules: [], blockedWords: ["原词"] } };
  const { result } = renderHook(() => useControlConfig({ config, configReady: true, onConfigChange: vi.fn() }));
  const msg = { user: "用户", text: "消息", kind: "danmaku" as const, timestamp: 1 };
  render(<DanmakuHistoryDrawer roomSources={[]} onClose={vi.fn()} messages={[
    { ...msg, id: "no-uid" }, { ...msg, id: "invalid", senderUid: 0 }, { ...msg, id: "valid", senderUid: 42 },
  ]} />);
  await user.click(screen.getByRole("button", { name: "管理 用户 的过滤规则" }));
  expect(screen.getByText("UID 42")).toBeVisible();
  expect(saves).toHaveLength(0);
  await user.click(screen.getByText("本地关注"));
  expect(await screen.findByText(/保存失败/)).toBeVisible();
  await user.click(screen.getByText("本地关注"));
  expect(await screen.findByText(/已添加关注高亮/)).toBeVisible();
  expect(saves[1].filter).toMatchObject({ blockedWords: ["原词"], rules: [
    { target: "senderUid", operator: "equals", action: "highlight", value: "42", enabled: true },
  ] });
  expect(await requestHistoryFilter(42, "highlight")).toBe("exists");
  expect(await requestHistoryFilter(42, "hide")).toBe("conflict");
  await expect(result.current.saveFilterRules([])).rejects.toThrow(/过滤规则已更新/);
  expect(saves).toHaveLength(2);
  await user.click(screen.getByText("返回历史"));
  expect(screen.getByRole("searchbox")).toBeEnabled();
  expect(bus.listeners.size).toBe(1);
});
