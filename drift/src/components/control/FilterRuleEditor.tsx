import { useState, type CSSProperties } from "react";
import { Ban, Heart, Medal, SlidersHorizontal, Sparkles, UserRoundMinus } from "lucide-react";
import type { FilterOperator, FilterRule, FilterTarget } from "../../types/config";
import { Button, Input, SegmentedControl, Select } from "../ui";
import { SettingsSection } from "./settings-ui";
import { newRuleId, ruleColor } from "../../utils/filterRules";
import { DanmakuMessageContent, messageColors } from "../DanmakuMessageContent";
import type { DisplayMessageItem } from "../../types/danmaku";
import { category, describeRule, OPERATORS, prepareRules, TARGETS, targetDefaults } from "./filterRuleDraft";

const templates = {
  block: ["屏蔽关键词", Ban, "text", "hide"],
  highlight: ["高亮关键词", Sparkles, "text", "highlight"],
  user: ["屏蔽用户", UserRoundMinus, "senderUid", "hide"],
  follow: ["关注用户", Heart, "senderUid", "highlight"],
  medal: ["仅看粉丝", Medal, "currentRoomFanMedal", "hide"],
  custom: ["自定义规则", SlidersHorizontal, "text", "hide"],
} as const;
type Template = keyof typeof templates;

function HighlightPreview({ rule }: { rule: FilterRule }) {
  const color = ruleColor(rule);
  const followed = rule.target === "senderUid";
  const keyword = rule.target === "text";
  const sample = rule.operator === "regex" ? "晚霞" : Array.from(rule.value.trim().split("\n")[0]).slice(0, 10).join("");
  const word = sample || "晚霞";
  const prefix = rule.operator === "startsWith" || rule.operator === "equals" ? "" : "今天的";
  const suffix = rule.operator === "endsWith" || rule.operator === "equals" ? "" : "好漂亮！";
  const item: DisplayMessageItem = {
    id: "preview", kind: "danmaku", user: rule.target === "user" && sample ? sample : "小满",
    text: keyword ? `${prefix}${word}${suffix}` : "来啦，刚好赶上",
    followedUser: followed, highlighted: !followed,
    highlight: followed ? { followColor: color } : { color, ranges: keyword
      ? [{ start: prefix.length, end: prefix.length + word.length, color }] : undefined },
  };
  return (
    <div role="img" aria-label="高亮效果预览" className="flex min-w-0 justify-center overflow-hidden rounded-lg bg-linear-to-br from-slate-600 to-slate-900 p-3 text-sm font-semibold text-white">
      <div className={`danmaku-danmaku inline-flex min-w-0 ${followed ? "is-followed" : "is-highlighted"}`}
        style={{ ...messageColors(item), textShadow: "0 1px 3px #000", overflowWrap: "anywhere" } as CSSProperties}>
        <DanmakuMessageContent item={item} showUsername={!keyword} showEmotes={false} />
      </div>
    </div>
  );
}

function createDraft(template: Template): FilterRule {
  const [, , target, action] = templates[template];
  return { id: "", name: "", enabled: true, action, ...targetDefaults(target) };
}

type EditorProps = {
  initial: FilterRule | null;
  rules: FilterRule[];
  onCancel: () => void;
  onSave: (rules: FilterRule[]) => void;
};

export function FilterRuleEditor({ initial, rules, onCancel, onSave }: EditorProps) {
  const [template, setTemplate] = useState<Template>(initial ? "custom" : "block");
  const [draft, setDraft] = useState(() => {
    if (!initial) return createDraft("block");
    const legacyName = `${TARGETS[initial.target]} ${initial.operator === "regex" ? "正则" : OPERATORS[initial.operator]} ${initial.value}`;
    return initial.name === describeRule(initial) || initial.name === legacyName
      ? { ...initial, name: "" } : initial;
  });
  const editing = Boolean(initial?.id);
  const multi = template === "block" || template === "highlight";
  const custom = template === "custom";
  const medal = draft.target === "currentRoomFanMedal";
  const uid = draft.target === "senderUid";
  const { pending, skipped, error } = prepareRules(draft, rules, multi);
  const valid = !error && pending.length > 0;
  const action = draft.action === "hide" ? "屏蔽" : category(draft) === "follow" ? "关注高亮" : "高亮";

  function save() {
    if (!valid) return;
    onSave(editing
      ? rules.map(rule => rule.id === draft.id ? pending[0] : rule)
      : [...rules, ...pending.map(rule => ({ ...rule, id: newRuleId() }))]);
  }

  return (
    <SettingsSection title={editing ? "编辑规则" : "新增规则"} actions={<Button variant="ghost" onClick={onCancel}>取消</Button>}>
      <div className="grid min-w-0 grid-cols-1 gap-3 p-3 text-xs">
        {!editing && (
          <div className="grid grid-cols-3 gap-1.5 @max-[405px]/settings:grid-cols-2">
            {(Object.keys(templates) as Template[]).map(key => {
              const [label, Icon] = templates[key];
              return (
                <Button key={key} size="sm" aria-pressed={key === template} variant={key === template ? "primary" : "secondary"}
                  onClick={() => {
                    if (key === template) return;
                    const next = createDraft(key);
                    if (multi && (key === "block" || key === "highlight")) next.value = draft.value;
                    setTemplate(key);
                    setDraft({ ...next, name: draft.name });
                  }}>
                  <Icon size={14} />{label}
                </Button>
              );
            })}
          </div>
        )}
        {(custom || template === "user") && (
          <div className="grid grid-cols-2 gap-2 @max-[310px]/settings:grid-cols-1">
            <label className="grid min-w-0 gap-1">匹配对象
              <Select aria-label="规则目标" className="min-w-0" value={draft.target}
                onChange={event => {
                  const defaults = targetDefaults(event.currentTarget.value as FilterTarget);
                  setDraft({ ...draft, ...defaults, operator: custom ? defaults.operator : "equals" });
                }}>
                {Object.entries(TARGETS).filter(([key]) => custom || key === "user" || key === "senderUid")
                  .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </Select>
            </label>
            <label className="grid min-w-0 gap-1">匹配方式
              <Select aria-label="匹配方式" className="min-w-0" value={draft.operator} disabled={uid || medal || !custom}
                onChange={event => setDraft({ ...draft, operator: event.currentTarget.value as FilterOperator })}>
                {Object.entries(OPERATORS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
              </Select>
            </label>
          </div>
        )}
        {multi ? (
          <label className="grid gap-1">关键词
            <textarea className="drift-input box-border w-full min-w-0 resize-y px-2.5 py-2" aria-label="关键词" rows={3}
              placeholder="每行一个关键词，自动去重" value={draft.value}
              onChange={event => setDraft({ ...draft, value: event.currentTarget.value })} />
          </label>
        ) : medal ? (
          custom ? <label className="grid gap-1">本房粉丝牌
            <Select aria-label="粉丝牌状态" className="min-w-0" value={draft.value}
              onChange={event => setDraft({ ...draft, value: event.currentTarget.value })}>
              <option value="yes">已佩戴</option><option value="no">未佩戴</option>
            </Select>
          </label> : <p className="m-0 text-[var(--drift-ui-muted)]">仅保留佩戴本房粉丝牌的普通弹幕，不影响 SC、礼物和上舰。</p>
        ) : (
          <label className="grid gap-1">{uid ? "用户 UID" : draft.operator === "regex" ? "正则表达式" : "匹配内容"}
            <Input aria-label="规则值" inputMode={uid ? "numeric" : "text"} value={draft.value}
              placeholder={uid ? "输入用户 UID" : `输入${TARGETS[draft.target]}`}
              onChange={event => setDraft({ ...draft, value: event.currentTarget.value })} />
          </label>
        )}
        {custom && <SegmentedControl ariaLabel="规则动作" value={draft.action}
          options={[{ label: "屏蔽", value: "hide" }, { label: uid ? "关注高亮" : "高亮", value: "highlight" }]}
          onChange={action => setDraft({ ...draft, action })} />}
        {draft.action === "highlight" && (
          <div className="grid min-w-0 gap-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label className="flex cursor-pointer items-center gap-2">高亮颜色
                <input type="color" aria-label="高亮颜色" value={ruleColor(draft)}
                  className="h-7 w-10 cursor-pointer rounded-md bg-transparent"
                  onChange={event => setDraft({ ...draft, highlightColor: event.currentTarget.value })} />
                <span className="font-mono text-[var(--drift-ui-muted)]">{ruleColor(draft).toUpperCase()}</span>
              </label>
              <Button variant="ghost" size="sm" disabled={!draft.highlightColor}
                onClick={() => setDraft({ ...draft, highlightColor: undefined })}>恢复默认色</Button>
            </div>
            <HighlightPreview rule={pending[0] ?? draft} />
          </div>
        )}
        <label className="grid gap-1">规则名称（可选）
          <Input aria-label="规则名称" placeholder="留空自动命名" value={draft.name}
            onChange={event => setDraft({ ...draft, name: event.currentTarget.value })} />
        </label>
        {error ? <p role="alert" className="m-0 text-[var(--drift-ui-danger)]">{error}</p> : valid && (
          <div aria-live="polite" className="grid gap-1 rounded-lg bg-[var(--drift-ui-surface)] p-2.5 text-[var(--drift-ui-muted)]">
            <strong className="text-drift-ink">{draft.enabled ? "匹配预览" : "启用后生效"} · {action}</strong>
            <span>{describeRule(pending[0])}{pending.length > 1 && ` 等 ${pending.length} 条`}</span>
            {skipped > 0 && <span>已跳过 {skipped} 条重复项</span>}
          </div>
        )}
        <Button variant="primary" disabled={!valid} onClick={save}>
          {editing ? "保存修改" : pending.length > 1 ? `添加 ${pending.length} 条规则` : "添加规则"}
        </Button>
      </div>
    </SettingsSection>
  );
}
