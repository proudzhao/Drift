import { useState } from "react";
import { Ban, Copy, Ellipsis, FlaskConical, Heart, ListChecks, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import type { FilterRule } from "../../types/config";
import type { FilterRuntimeStatus } from "../../types/filterRuntime";
import { classNames } from "../../utils/classNames";
import { Button, IconButton, Input, Select, Toggle } from "../ui";
import { FilterRuleEditor } from "./FilterRuleEditor";
import { FilterRuleTester } from "./FilterRuleTester";
import { category, describeRule } from "./filterRuleDraft";
import { EmptyState, SettingsPage } from "./settings-ui";

type FilterSettingsProps = {
  blockedWords?: string[];
  onRulesChange: (rules: FilterRule[]) => void | Promise<void>;
  roomLabels?: ReadonlyMap<number, string>;
  rules: FilterRule[];
  runtimeStatus: FilterRuntimeStatus;
};

const categories = { all: "全部", hide: "屏蔽", highlight: "高亮", follow: "关注" };
const defaultFilters = { query: "", status: "all", tab: "all" as keyof typeof categories };

function RuleBadge({ rule }: { rule: FilterRule }) {
  const type = category(rule);
  const followed = type === "follow" && rule.enabled;
  const Icon = followed ? Heart : type === "hide" ? Ban : Sparkles;
  return (
    <span className={classNames(
      "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-semibold",
      followed
        ? "border-[var(--drift-ui-followed-border)] bg-[var(--drift-ui-followed-soft)] text-[var(--drift-ui-followed)]"
        : type === "hide"
          ? "border-[var(--drift-ui-danger-border)] bg-[var(--drift-ui-danger-soft)] text-[var(--drift-ui-danger)]"
          : "border-transparent bg-[var(--drift-ui-selected)] text-[var(--drift-ui-signal-text)]",
    )}>
      <Icon size={12} />{followed ? "关注高亮" : type === "hide" ? "屏蔽" : "高亮"}
    </span>
  );
}

export function FilterSettings({ blockedWords = [], onRulesChange, roomLabels, rules, runtimeStatus }: FilterSettingsProps) {
  const [filters, setFilters] = useState(defaultFilters);
  const [testing, setTesting] = useState(false);
  const [editor, setEditor] = useState<{ initial: FilterRule | null } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const enabledFanRuleIds = new Set(rules.filter(rule => rule.enabled && rule.target === "currentRoomFanMedal").map(rule => rule.id));
  const pausedRooms = runtimeStatus.rooms.filter(room =>
    room.pausedFanMedalRuleIds.some(id => enabledFanRuleIds.has(id)),
  );
  const query = filters.query.trim().toLowerCase();
  const counts = { all: 0, hide: 0, highlight: 0, follow: 0 };
  const visible = rules.filter(rule => {
    if (filters.status !== "all" && rule.enabled !== (filters.status === "enabled")) return false;
    if (query && ![rule.name, rule.value, describeRule(rule)].some(text => text.toLowerCase().includes(query))) return false;
    const type = category(rule);
    counts.all++;
    counts[type]++;
    return filters.tab === "all" || filters.tab === type;
  });
  const selected = new Set(visible.filter(rule => selection?.has(rule.id)).map(rule => rule.id));
  const allChecked = visible.length > 0 && selected.size === visible.length;

  function changeFilters(patch: Partial<typeof filters>) {
    setFilters({ ...filters, ...patch });
    setSelection(selection ? new Set() : null);
    setMenu(null);
    setDeleting(false);
  }

  function openEditor(initial: FilterRule | null) {
    setEditor({ initial });
    setMenu(null);
    setDeleting(false);
    setSaveError(false);
  }

  async function save(next: FilterRule[]) {
    if (saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      await onRulesChange(next);
      if (editor && !editor.initial?.id) setFilters(defaultFilters);
      setEditor(null);
      setMenu(null);
      setDeleting(false);
      if (selection) setSelection(new Set());
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  function toggleSelection(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelection(next);
    setDeleting(false);
  }

  function setEnabled(ids: Set<string>, enabled: boolean) {
    void save(rules.map(rule => ids.has(rule.id) ? { ...rule, enabled } : rule));
  }

  function confirmDelete(ids: Set<string>) {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
        <span className="mr-auto">删除这 {ids.size} 条规则？</span>
        <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>取消</Button>
        <Button size="sm" variant="danger" disabled={!ids.size}
          onClick={() => save(rules.filter(rule => !ids.has(rule.id)))}>确认删除</Button>
      </div>
    );
  }

  if (testing) return (
    <SettingsPage key="test">
      <FilterRuleTester rules={rules} blockedWords={blockedWords} onBack={() => setTesting(false)} />
    </SettingsPage>
  );

  return (
    <SettingsPage key={editor ? "editor" : "list"}>
      {pausedRooms.map(room => (
        <p key={room.roomId} role="alert" className="m-0 rounded-lg border border-[var(--drift-ui-warning-border)] bg-[var(--drift-ui-warning-soft)] px-3 py-2 text-xs text-[var(--drift-ui-warning)]">
          {roomLabels?.get(room.roomId) ?? `房间 ${room.roomId}`} 的粉丝牌协议无法确认，本次连接已暂停相关规则；重新连接后重试
        </p>
      ))}
      <fieldset disabled={saving} className="m-0 min-w-0 border-0 p-0" aria-busy={saving}>
        {editor ? (
          <FilterRuleEditor initial={editor.initial} rules={rules} onSave={save}
            onCancel={() => { setEditor(null); setSaveError(false); }} />
        ) : (
          <section className="grid min-w-0 grid-cols-1 gap-2.5" aria-label="过滤管理">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--drift-ui-muted)]">
              <span className="mr-auto">已启用 {rules.filter(rule => rule.enabled).length} / {rules.length}</span>
              {selection ? (
                <Button onClick={() => { setSelection(null); setDeleting(false); }}>完成</Button>
              ) : <>
                <Button variant="ghost" onClick={() => {
                  setTesting(true); setMenu(null); setDeleting(false); setSaveError(false);
                }}><FlaskConical size={15} />规则测试</Button>
                {rules.length > 0 && <Button variant="ghost" onClick={() => {
                  setSelection(new Set()); setMenu(null); setDeleting(false);
                }}><ListChecks size={15} />批量管理</Button>}
                <Button variant="primary" onClick={() => openEditor(null)}><Plus size={15} />新增规则</Button>
              </>}
            </div>
            {rules.length > 0 && <>
              <div className="grid grid-cols-[minmax(0,1fr)_100px] gap-2">
                <div className="relative min-w-0">
                  <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--drift-ui-muted)]" />
                  <Input type="search" aria-label="搜索规则" className="pl-8!" placeholder="搜索名称、关键词或 UID"
                    value={filters.query} onChange={event => changeFilters({ query: event.currentTarget.value })} />
                </div>
                <Select className="min-w-0" aria-label="启用状态" value={filters.status}
                  onChange={event => changeFilters({ status: event.currentTarget.value })}>
                  <option value="all">全部状态</option><option value="enabled">已启用</option><option value="disabled">已停用</option>
                </Select>
              </div>
              <div className="flex flex-wrap gap-x-5 border-b border-drift-line @max-[340px]/settings:justify-between @max-[340px]/settings:gap-x-1">
                {(Object.keys(categories) as (keyof typeof categories)[]).map(tab => (
                  <button key={tab} type="button" aria-pressed={tab === filters.tab} onClick={() => changeFilters({ tab })}
                    className="flex cursor-pointer items-center gap-1 border-0 border-b-2 border-transparent bg-transparent px-1 py-2 text-xs text-[var(--drift-ui-muted)] aria-pressed:border-[var(--drift-ui-signal)] aria-pressed:font-semibold aria-pressed:text-[var(--drift-ui-signal-text)]">
                    {categories[tab]}<span className="text-[11px]">{counts[tab]}</span>
                  </button>
                ))}
              </div>
            </>}
            {selection && (
              <div className="sticky top-0 z-10 grid gap-2 rounded-lg bg-[var(--drift-ui-raised)] p-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" className="accent-[var(--drift-ui-signal)]" checked={allChecked} disabled={!visible.length}
                      ref={node => { if (node) node.indeterminate = selected.size > 0 && !allChecked; }}
                      onChange={() => { setSelection(allChecked ? new Set() : new Set(visible.map(rule => rule.id))); setDeleting(false); }} />
                    全选当前结果
                  </label>
                  <span aria-live="polite" className="text-[var(--drift-ui-muted)]">已选 {selected.size} 条</span>
                </div>
                {deleting ? confirmDelete(selected) : (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" disabled={!selected.size} onClick={() => setEnabled(selected, true)}>批量启用</Button>
                    <Button size="sm" disabled={!selected.size} onClick={() => setEnabled(selected, false)}>批量停用</Button>
                    <Button size="sm" disabled={!selected.size} variant="danger" onClick={() => setDeleting(true)}>批量删除</Button>
                  </div>
                )}
              </div>
            )}
            <section aria-label="规则列表" className="grid grid-cols-1 divide-y divide-drift-line">
              {!rules.length ? <EmptyState title="暂无过滤规则" description="点击「新增规则」，选择模板或自定义条件。" />
                : !visible.length && <EmptyState title="没有符合条件的规则" description="请尝试其他关键词或筛选条件。"
                  action={<Button onClick={() => changeFilters(defaultFilters)}>清除筛选</Button>} />}
              {visible.map(rule => (
                <div key={rule.id} className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2.5 @max-[350px]/settings:gap-1.5">
                    {selection ? (
                      <input type="checkbox" aria-label={`选择 ${rule.name}`} className="size-4 shrink-0 accent-[var(--drift-ui-signal)]"
                        checked={selected.has(rule.id)} onChange={() => toggleSelection(rule.id)} />
                    ) : (
                      <Toggle aria-label={`启用规则 ${rule.name}`} checked={rule.enabled}
                        onCheckedChange={enabled => setEnabled(new Set([rule.id]), enabled)} />
                    )}
                    <button type="button" aria-label={`${selection ? "选择规则" : "编辑"} ${rule.name}`}
                      className={classNames("flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent px-0 py-2.5 text-left text-drift-ink hover:text-[var(--drift-ui-signal-text)]", !rule.enabled && "opacity-65")}
                      onClick={() => selection ? toggleSelection(rule.id) : openEditor(rule)}>
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="truncate text-[13px] font-semibold">{rule.name}</span>
                        <span className="truncate text-xs text-[var(--drift-ui-muted)]">{describeRule(rule)}</span>
                      </span>
                      <RuleBadge rule={rule} />
                    </button>
                    {!selection && <IconButton aria-label={`更多操作 ${rule.name}`} aria-expanded={menu === rule.id}
                      onClick={() => { setMenu(menu === rule.id ? null : rule.id); setDeleting(false); }}>
                      <Ellipsis size={17} />
                    </IconButton>}
                  </div>
                  {menu === rule.id && <div className="mb-2 rounded-lg bg-[var(--drift-ui-raised)] p-2">
                    {deleting ? confirmDelete(new Set([rule.id])) : (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" onClick={() => openEditor({ ...rule, id: "", name: `${rule.name} 副本`, enabled: true })}><Copy size={13} />复制</Button>
                        <Button size="sm" variant="danger" onClick={() => setDeleting(true)}><Trash2 size={13} />删除</Button>
                      </div>
                    )}
                  </div>}
                </div>
              ))}
            </section>
          </section>
        )}
        {saveError && <p role="alert" className="sticky bottom-0 m-0 bg-[var(--drift-ui-surface)] py-2 text-xs text-[var(--drift-ui-danger)]">规则保存失败，请重试。</p>}
      </fieldset>
    </SettingsPage>
  );
}
