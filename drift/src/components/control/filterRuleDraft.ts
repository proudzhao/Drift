import type { FilterOperator, FilterRule, FilterTarget } from "../../types/config";

export const TARGETS: Record<FilterTarget, string> = {
  text: "弹幕内容", user: "用户名", senderUid: "用户 UID", currentRoomFanMedal: "本房粉丝牌",
};
export const OPERATORS: Record<FilterOperator, string> = {
  contains: "包含", equals: "等于", startsWith: "开头是", endsWith: "结尾是", regex: "正则匹配",
};

export function category(rule: FilterRule) {
  if (rule.action === "hide") return "hide";
  return rule.target === "senderUid" && rule.operator === "equals" && /^[1-9]\d*$/.test(rule.value.trim())
    ? "follow" : "highlight";
}

export function describeRule({ target, operator, value }: FilterRule) {
  if (target === "currentRoomFanMedal" && (value === "yes" || value === "no")) {
    return `${value === "yes" ? "已佩戴" : "未佩戴"}本房粉丝牌`;
  }
  if (target === "senderUid") return `用户 UID 为 ${value}`;
  return `${TARGETS[target]}${OPERATORS[operator]}「${value}」`;
}

export function targetDefaults(target: FilterTarget): Pick<FilterRule, "target" | "value" | "operator"> {
  return {
    target,
    operator: target === "text" || target === "user" ? "contains" : "equals",
    value: target === "currentRoomFanMedal" ? "no" : "",
  };
}

export function prepareRules(draft: FilterRule, rules: FilterRule[], multi: boolean) {
  const values = (multi ? draft.value.split(/\r?\n/) : [draft.value])
    .map(value => value.trim()).filter(Boolean);
  const pending: FilterRule[] = [];
  let error = "";
  if (!values.length) return { pending, skipped: 0, error };
  if (draft.target === "senderUid" && !/^[1-9]\d*$/.test(values[0])) {
    error = "UID 必须是大于 0 的十进制整数";
  }
  if (draft.operator === "regex") {
    try {
      new RegExp(values[0]);
    } catch {
      error = "正则表达式格式不正确，请检查括号或转义符。";
    }
  }
  const existing = new Set(rules.filter(rule => rule.id !== draft.id &&
    rule.target === draft.target && rule.operator === draft.operator && rule.action === draft.action)
    .map(rule => rule.value.trim()));
  for (const value of values) {
    if (existing.has(value)) continue;
    existing.add(value);
    const rule = { ...draft, value, name: draft.name.trim() };
    if (rule.action === "hide" || !rule.highlightColor) delete rule.highlightColor;
    if (!rule.name) rule.name = describeRule(rule);
    else if (values.length > 1) rule.name += ` · ${value}`;
    pending.push(rule);
  }
  if (!pending.length && !error) error = "相同规则已存在，请修改条件或启用已有规则。";
  return { pending, skipped: values.length - pending.length, error };
}
