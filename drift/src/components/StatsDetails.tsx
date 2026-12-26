import { useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, Copy, Ship, Star, TrendingUp, Zap } from "lucide-react";
import type { HistoryDetail, HistoryFeed } from "../utils/danmakuHistory";
import type { LiveMessageKind } from "../types/danmaku";
import { StatsHistory } from "./StatsHistory";
import type { DanmakuStatsSnapshot, Viewer } from "../utils/danmakuStats";
import type { statsSummary } from "../utils/statsSummary";

const format = new Intl.NumberFormat("zh-CN").format;
const time = (timestamp: number) => new Date(timestamp).toTimeString().slice(0, 8);
const levels = { 1: "总督", 2: "提督", 3: "舰长" };
type Stats = DanmakuStatsSnapshot;
type RecordDetail = { title: string; filter: HistoryDetail; viewer?: Viewer; body?: string; roomId?: number; count?: number };
type SummaryVersions = ReturnType<typeof statsSummary>;
export type Detail = RecordDetail | { summary: SummaryVersions };
export type Inspect = (detail: Detail) => void;

export function Moments({ stats, inspect }: { stats: Stats; inspect: Inspect }) {
  const { trend, highestSC, highestGuard } = stats;
  const moments: { timestamp: number; name: string; label: string; icon: typeof Star; roomId?: number; body?: string; peak?: boolean }[] = [];
  if (trend.peakCount) moments.push({ timestamp: trend.peakAt, name: "弹幕峰值", icon: TrendingUp,
    label: `${format(trend.peakCount)} 条/分`, peak: true });
  if (highestSC?.price) moments.push({ timestamp: highestSC.timestamp, name: highestSC.user, icon: Star,
    label: `SC ¥${format(highestSC.price)}`, roomId: highestSC.roomId, body: highestSC.text });
  if (highestGuard?.level) moments.push({ timestamp: highestGuard.timestamp, name: highestGuard.user, icon: Ship,
    label: `开通${levels[highestGuard.level]}`, roomId: highestGuard.roomId });
  if (!moments.length) return null;
  return <section className="stats-section" aria-label="高能时刻">
    <h3><span className="stats-accent"><Zap size={14} />高能时刻</span><small>本次连接</small></h3>
    {moments.sort((left, right) => right.timestamp - left.timestamp).map(({ timestamp, name, label, icon: Icon, body, roomId, peak }) => {
      const until = peak ? timestamp + 60_000 : timestamp + 1;
      return <button type="button" className="stats-row stats-link" key={label} onClick={() => inspect({
        title: `${time(timestamp)} · ${name} · ${label}`, roomId, body,
        filter: { type: "moment", since: until - 60_000, until },
      })}>
        <small>{time(timestamp)}</small><Icon /><span className="truncate" title={name}>{name}</span><b>{label}</b><ChevronRight />
      </button>;
    })}
  </section>;
}

function Summary({ versions }: { versions: SummaryVersions }) {
  const [version, select] = useState<keyof SummaryVersions>("简略版");
  return <>
    <div className="stats-choices" role="group" aria-label="摘要版本">
      {(["简略版", "详细版"] as const).map(option => <button type="button" key={option}
        aria-pressed={option === version} onClick={() => select(option)}>{option}</button>)}
    </div>
    <SummaryPreview key={version} text={versions[version]} />
  </>;
}

function SummaryPreview({ text }: { text: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("已复制统计摘要");
    } catch {
      setStatus("复制失败，请选中下方文字手动复制。");
    }
  }
  return <>
    <button type="button" className="stats-copy" onClick={copy}><Copy size={14} />复制摘要</button>
    {status && <small role="status">{status}</small>}
    <div className="stats-excerpt">{text}</div>
  </>;
}

const kinds = { all: "全部", danmaku: "弹幕", super_chat: "SC", gift: "礼物", guard: "大航海" };

function Records({ detail, feed, room }: { detail: RecordDetail; feed?: HistoryFeed; room: number | "all" }) {
  const [kind, setKind] = useState<LiveMessageKind | "all">("all");
  const [oldestFirst, setOldestFirst] = useState(false);
  const { viewer, filter, body, roomId, count } = detail;
  const request = useMemo(() => ({ query: "", roomId: roomId ?? room, oldestFirst,
    detail: filter.type === "viewer" && kind !== "all" ? { ...filter, kind } : filter,
  }), [roomId, room, oldestFirst, filter, kind]);
  return <>
    {viewer && <div className="stats-metrics" data-columns="4">
      <div><span>发言</span><strong>{format(viewer.messages)}</strong></div>
      <div><span>礼物件数</span><strong>{format(viewer.gifts)}</strong></div>
      <div><span>已知 SC</span><strong>¥{format(viewer.amount)}</strong></div>
      <div><span>分级上舰</span><strong>{format(viewer.guards)}</strong></div>
    </div>}
    {body && <div className="stats-excerpt">{body}</div>}
    <section className="stats-section stats-history">
      {filter.type === "viewer" && <div className="stats-choices" role="group" aria-label="筛选消息类型">
        {(Object.keys(kinds) as (keyof typeof kinds)[]).map(value => <button type="button" key={value}
          aria-pressed={value === kind} onClick={() => setKind(value)}>{kinds[value]}</button>)}
      </div>}
      <h3>{filter.type === "moment" ? "相关 1 分钟" : "历史记录"}
        <button type="button" className="stats-accent" onClick={() => setOldestFirst(!oldestFirst)}>
          {oldestFirst ? "最早优先 ↑" : "最新优先 ↓"}
        </button>
      </h3>
      <StatsHistory key={`${kind}-${oldestFirst}`} feed={feed} request={request} count={count} />
    </section>
  </>;
}

export function StatsDetails({ detail, feed, room, back }: {
  detail: Detail; feed?: HistoryFeed; room: number | "all"; back: () => void;
}) {
  const title = "summary" in detail ? "本次统计摘要" : detail.title;
  return <div className="overlay-drawer-scroll overlay-stats-scroll stats-detail" aria-label="统计详情">
    <div className="stats-detail-header">
      <button type="button" className="stats-accent" onClick={back}><ArrowLeft size={14} />返回</button>
      <strong className="truncate" title={title}>{title}</strong>
    </div>
    {"summary" in detail ? <Summary versions={detail.summary} /> : <Records detail={detail} feed={feed} room={room} />}
  </div>;
}
