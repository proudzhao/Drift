import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { FilterAction, FilterRule } from "../types/config";
import { newRuleId } from "./filterRules";

type Request = { id: string; source: string; uid: number; action: FilterAction };
type Result = "created" | "enabled" | "exists" | "conflict" | "failed" | "timeout";
type Reply = { id: string; result: Result };

export function validUid(uid?: number): uid is number {
  return Number.isSafeInteger(uid) && (uid ?? 0) > 0;
}

export function addHistoryRule(rules: FilterRule[], uid: number, action: FilterAction): { rules: FilterRule[]; result: Result } {
  if (!validUid(uid) || (action !== "hide" && action !== "highlight")) return { rules, result: "failed" };
  const value = String(uid);
  const matching = rules.filter(rule => rule.target === "senderUid" && rule.operator === "equals" && rule.value.trim() === value);
  if (matching.some(rule => rule.enabled && rule.action !== action)) return { rules, result: "conflict" };
  if (matching.some(rule => rule.enabled)) return { rules, result: "exists" };
  const existing = matching.find(rule => rule.action === action);
  if (existing) return {
    rules: rules.map(rule => rule === existing ? { ...rule, enabled: true } : rule), result: "enabled",
  };
  const name = `${action === "hide" ? "屏蔽" : "关注"}用户 · ${value}`;
  return {
    rules: [...rules, { id: newRuleId(), enabled: true, target: "senderUid", operator: "equals", value, action, name }],
    result: "created",
  };
}

export function listenHistoryFilters(save: (uid: number, action: FilterAction) => Promise<Result>) {
  return listen<Request>("history-filter-request", async ({ payload }) => {
    if (!payload || (payload.source !== "main" && payload.source !== "edit-dock")) return;
    const { id, source, uid, action } = payload;
    const result = await save(uid, action).catch(() => "failed" as const);
    await emitTo(source, "history-filter-result", { id, result }).catch(() => undefined);
  }, { target: "control" });
}

export async function requestHistoryFilter(uid: number, action: FilterAction): Promise<Result> {
  const source = getCurrentWindow().label;
  const id = newRuleId();
  let finish: (result: Result) => void;
  const reply = new Promise<Result>(resolve => { finish = resolve; });
  const stop = await listen<Reply>("history-filter-result", ({ payload }) => {
    if (payload.id === id) finish(payload.result);
  }, { target: source });
  const timer = window.setTimeout(() => finish("timeout"), 5000);
  try {
    await emitTo("control", "history-filter-request", { id, source, uid, action });
    return await reply;
  } finally {
    window.clearTimeout(timer);
    stop();
  }
}
