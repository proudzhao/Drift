import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { FilterConfig } from "../../types/config";
import { testFilterConfig } from "../../utils/filterRules";
import { Button, Input, Select } from "../ui";
import { category, describeRule } from "./filterRuleDraft";
import { SettingsSection } from "./settings-ui";

type Sample = { text: string; user: string; uid: string; medal: "yes" | "no" | "unknown" };
const empty: Sample = { text: "", user: "", uid: "", medal: "no" };
const labels = { hide: "屏蔽", highlight: "高亮", follow: "关注高亮" };

export function FilterRuleTester({ rules, blockedWords, onBack }: FilterConfig & { onBack: () => void }) {
  const [sample, setSample] = useState(empty);
  const uid = sample.uid.trim();
  const invalid = uid !== "" && (!/^[1-9]\d*$/.test(uid) || !Number.isSafeInteger(Number(uid)));
  const result = invalid ? null : testFilterConfig({
    id: "preview", kind: "danmaku", text: sample.text, user: sample.user,
    senderUid: uid ? Number(uid) : undefined, currentRoomFanMedal: sample.medal,
  }, { rules, blockedWords });
  const decision = result?.decision;
  const hits = result?.hits;
  const effects = [decision?.highlighted && "高亮", decision?.followedUser && "关注高亮"].filter(Boolean);
  const conflict = !decision?.visible && hits?.rules.some(rule => rule.action === "highlight");
  const examples: Record<string, Sample> = {
    抽奖提醒: { ...empty, text: "别错过今晚的抽奖！", user: "直播小助手" },
    普通聊天: { ...empty, text: "大家晚上好", user: "小鱼", medal: "yes" },
  };
  const follow = rules.find(rule => rule.enabled && category(rule) === "follow");
  const block = rules.find(rule => rule.enabled && rule.action === "hide" && rule.target === "text" && rule.operator !== "regex");
  const word = block?.value.trim() || blockedWords.find(value => value.trim())?.trim();
  if (follow && word) examples.规则冲突 = { ...empty, text: word, uid: follow.value.trim() };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 text-xs">
      <SettingsSection title="规则测试" description="离线模拟普通弹幕，不发送消息，不计入历史或统计。"
        actions={<Button variant="ghost" onClick={onBack}><ArrowLeft size={14} />返回列表</Button>}>
        <div className="grid min-w-0 grid-cols-1 gap-3 p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[var(--drift-ui-muted)]">示例</span>
            {Object.entries(examples).map(([name, value]) => (
              <Button key={name} size="sm" onClick={() => setSample(value)}>{name}</Button>
            ))}
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSample(empty)}>重置</Button>
          </div>
          <label className="grid gap-1.5">弹幕内容
            <Input value={sample.text} placeholder="输入内容，实时查看命中结果" onChange={event => setSample({ ...sample, text: event.currentTarget.value })} />
          </label>
          <div className="grid grid-cols-3 gap-2 @max-[410px]/settings:grid-cols-1">
            <label className="grid min-w-0 gap-1.5">用户名
              <Input value={sample.user} placeholder="选填" onChange={event => setSample({ ...sample, user: event.currentTarget.value })} />
            </label>
            <label className="grid min-w-0 gap-1.5">用户 UID
              <Input inputMode="numeric" aria-invalid={invalid} value={sample.uid} placeholder="选填" onChange={event => setSample({ ...sample, uid: event.currentTarget.value })} />
            </label>
            <label className="grid min-w-0 gap-1.5">本房粉丝牌
              <Select aria-label="本房粉丝牌" value={sample.medal} onChange={event => setSample({ ...sample, medal: event.currentTarget.value as Sample["medal"] })}>
                <option value="no">未佩戴</option><option value="yes">已佩戴</option><option value="unknown">未知</option>
              </Select>
            </label>
          </div>
          {invalid && <span role="alert" className="text-[var(--drift-ui-danger)]">请输入有效的正整数 UID，或留空。</span>}
        </div>
      </SettingsSection>
      {hits && decision && <SettingsSection title="测试结果" description="按已启用规则判断，不读取或改变直播间的暂停状态。">
        <div className="grid min-w-0 grid-cols-1 gap-2 p-3">
          <div role="status" className="flex flex-wrap items-center justify-between gap-2">
            <strong className={decision.visible ? "text-[var(--drift-ui-signal-text)]" : "text-[var(--drift-ui-danger)]"}>
              {decision.visible ? effects.join(" + ") || "正常显示" : "已屏蔽"}
            </strong>
            <span>命中 {hits.rules.length + hits.blockedWords.length} 条</span>
          </div>
          {conflict && <span className="text-[var(--drift-ui-warning)]">屏蔽优先，本条弹幕不会显示或高亮。</span>}
          {decision.pauseFanMedalRuleIds.length > 0 && <span>粉丝牌状态未知，本次测试跳过粉丝牌规则。</span>}
          {hits.blockedWords.map((word, index) => <div key={index} className="[overflow-wrap:anywhere]">屏蔽 · 旧版屏蔽词「{word}」</div>)}
          {hits.rules.map(rule => (
            <div key={rule.id} className="grid gap-1 border-t border-drift-line pt-2 [overflow-wrap:anywhere]">
              <span>{labels[category(rule)]} · {rule.name || describeRule(rule)}</span>
              {rule.name && rule.name !== describeRule(rule) && <span className="text-[var(--drift-ui-muted)]">{describeRule(rule)}</span>}
            </div>
          ))}
        </div>
      </SettingsSection>}
    </div>
  );
}
