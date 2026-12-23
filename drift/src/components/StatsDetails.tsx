import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, Copy, Ship, Star, TrendingUp, Zap } from "lucide-react";
import type { HistoryDetail, HistoryFeed, HistoryMessage } from "../utils/danmakuHistory";
import type { DanmakuStatsSnapshot, Viewer } from "../utils/danmakuStats";
import type { statsSummary } from "../utils/statsSummary";

const format = new Intl.NumberFormat("zh-CN").format;
const time = (timestamp: number) => new Date(timestamp).toTimeString().slice(0, 8);
const levels = { 1: "总督", 2: "提督", 3: "舰长" };
type Stats = DanmakuStatsSnapshot;
type RecordDetail = { title: string; filter: HistoryDetail; viewer?: Viewer; body?: string; roomId?: number };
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

function Records({ detail, feed, room }: { detail: RecordDetail; feed?: HistoryFeed; room: number | "all" }) {
  const [rows, setRows] = useState<HistoryMessage[]>();
  const { viewer, filter, body, roomId } = detail;
  useEffect(() => feed?.({ query: "", roomId: roomId ?? room, anchor: null, detail: filter }, page => {
    setRows(page.messages);
  }), [feed, roomId, room, filter]);
  return <>
    {viewer && <div className="stats-metrics" data-columns="4">
      <div><span>发言</span><strong>{format(viewer.messages)}</strong></div>
      <div><span>礼物件数</span><strong>{format(viewer.gifts)}</strong></div>
      <div><span>已知 SC</span><strong>¥{format(viewer.amount)}</strong></div>
      <div><span>分级上舰</span><strong>{format(viewer.guards)}</strong></div>
    </div>}
    {body && <div className="stats-excerpt">{body}</div>}
    <section className="stats-section">
      <h3>历史弹幕<small>{filter.type === "moment" ? "相关 1 分钟" : "匹配记录"} · 最多 6 条</small></h3>
      {feed && !rows && <p className="stats-empty">正在读取历史…</p>}
      {(!feed || rows?.length === 0) && <p className="stats-empty">当前历史中没有匹配记录</p>}
      {rows?.map((row, index) => <div className="stats-comment" key={index}>
        <div className="stats-row"><b className="truncate">{row.user}</b>
          <span className="truncate">{room === "all" && (row.sourceAnchorName || (row.sourceRoomId ? `房间 ${row.sourceRoomId}` : "模拟"))}</span>
          <small>{time(row.timestamp)}</small></div>
        <p>{row.text}</p>
      </div>)}
    </section>
    <small>仅显示打开时仍保留的历史，已淘汰或关闭显示的消息可能不在其中。</small>
  </>;
}

export function StatsDetails({ detail, feed, room, back }: {
  detail: Detail; feed?: HistoryFeed; room: number | "all"; back: () => void;
}) {
  return <div className="overlay-drawer-scroll overlay-stats-scroll" aria-label="统计详情">
    <div className="stats-detail-header">
      <button type="button" className="stats-accent" onClick={back}><ArrowLeft size={14} />返回</button>
      <strong>{"summary" in detail ? "本次统计摘要" : detail.title}</strong>
    </div>
    {"summary" in detail ? <Summary versions={detail.summary} /> : <Records detail={detail} feed={feed} room={room} />}
  </div>;
}
