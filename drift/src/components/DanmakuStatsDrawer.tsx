import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BarChart3, ChevronRight, Clock3, Copy, Gift, Hash, LayoutGrid, MessageSquareText, Ship, Star, Users, X } from "lucide-react";
import type { HistoryFeed } from "../utils/danmakuHistory";
import { Moments, StatsDetails, type Detail, type Inspect } from "./StatsDetails";
import { priceTierLabel, statsSummary } from "../utils/statsSummary";
import type { RoomSourceOption } from "../types/roomSession";
import { createEmptyStatsSnapshot, PRICE_TIERS, type DanmakuStatsSnapshot, type ScopedStatsSnapshots } from "../utils/danmakuStats";
import { IconButton, Select, Tooltip, TooltipProvider } from "./ui";
import captain from "../assets/guard/captain-badge.png";
import prefect from "../assets/guard/prefect-badge.png";
import governor from "../assets/guard/governor-badge.png";
import { GiftImage } from "./GiftImage";
import { StatsTrendChart } from "./StatsTrendChart";
import "../styles/danmaku-stats.css";

export type DanmakuStatsDrawerProps = {
  feed?: HistoryFeed;
  onClose: () => void;
  roomSources: RoomSourceOption[];
  onlineCounts?: { roomId: number; count: number }[];
  snapshots: ScopedStatsSnapshots;
};

type Stats = DanmakuStatsSnapshot;
const pages = { 概览: LayoutGrid, 互动: MessageSquareText, 观众: Users, 热词: Hash };
const kinds = { danmaku: "弹幕", super_chat: "SC", gift: "礼物", guard: "上舰" };
const interactions = { SC: Star, 礼物: Gift, 大航海: Ship };
type Interaction = keyof typeof interactions;
const levels = { 3: ["舰长", captain], 2: ["提督", prefect], 1: ["总督", governor] };
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const format = number.format;
const money = (value: number) => `¥${format(value)}`;
const time = (timestamp: number) => new Date(timestamp).toTimeString().slice(0, 8);

export function kindSharePercent(count: number, total: number) {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((count / total) * 100)));
}

function Metrics({ values }: { values: Record<string, number | string> }) {
  return <div className="stats-metrics" data-columns={Object.keys(values).length}>
    {Object.entries(values).map(([label, value]) => {
      const text = typeof value === "number" ? format(value) : value;
      return <div key={label}><span>{label}</span><strong title={text} data-long={text.length > 6}>{text}</strong></div>;
    })}
  </div>;
}

function Distribution({ label, count, total }: { label: string; count: number; total: number }) {
  const share = kindSharePercent(count, total);
  return <div className="stats-share">
    <span>{label}</span>
    <div aria-label={`${label}占比`} role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100}
      className="overlay-kind-track drift-theme-transition bg-[var(--drift-ui-overlay-track)]">
      <span className="overlay-kind-fill" style={{ width: `${share}%` }} />
    </div>
    <b>{format(count)}</b><small>{share}%</small>
  </div>;
}

function Ranking({ title, items, unit, prefix = "", inspect, since }: {
  title: string; items: Stats["topUsers"]; unit: string; prefix?: string; inspect?: Inspect; since?: number;
}) {
  return <section className="stats-section" aria-label={title}>
    <h3>{title}<small>TOP 10</small></h3>
    {!items.length && <p className="stats-empty">暂无{title}数据</p>}
    {items.map(({ name, count, giftId, viewer }, index) => {
      const content = <>
        <small className="stats-rank">{index + 1}</small>
        {giftId ? <GiftImage id={giftId} key={giftId} /> : null}
        <span className="truncate" title={name}>{name}</span>
        <b>{unit === "元" ? money(count) : `${prefix}${format(count)} ${unit}`}</b>
      </>;
      const detail: Detail | undefined = viewer ? { title: name, viewer, filter: { type: "viewer", key: viewer.key } }
        : since !== undefined ? { title: `「${name}」`, filter: { type: "word", text: name, since } } : undefined;
      return inspect && detail ? <button key={index} type="button" className="stats-row stats-link" onClick={() => inspect(detail)}>
        {content}<ChevronRight /></button> : <div className="stats-row" key={index}>{content}</div>;
    })}
  </section>;
}

function Overview({ stats, online, single, open, inspect }: { stats: Stats; online: number | string; single: boolean; open: (item: Interaction) => void; inspect: Inspect }) {
  const cards = {
    SC: ["醒目留言", stats.kindCounts.super_chat && !stats.sc.priced ? "—" : money(stats.sc.amount), `${format(stats.kindCounts.super_chat)} 条`],
    礼物: ["礼物", format(stats.gifts.count), "件"],
    大航海: ["大航海", format(stats.kindCounts.guard), "次"],
  };
  return <>
    <section aria-label="消息概览">
      <Metrics values={{ 总消息: stats.totalMessages, 发言人数: stats.speakers, [single ? "当前同接" : "同接合计"]: online, "消息/分钟": stats.lastMinuteMessages }} />
    </section>
    <StatsTrendChart trend={stats.trend} startedAt={stats.startedAt} />
    <div className="stats-cards">
      {(Object.keys(interactions) as Interaction[]).map(item => {
        const Icon = interactions[item];
        const [label, value, unit] = cards[item];
        return <button key={item} type="button" onClick={() => open(item)}>
          <span><Icon size={14} />{label}<ChevronRight size={12} /></span>
          <strong>{value}</strong> <small>{unit}</small>
        </button>;
      })}
    </div>
    <Moments stats={stats} inspect={inspect} />
    <section aria-label="消息类型" className="stats-section">
      <h3>消息分布<small>近 5 分钟 {format(stats.lastFiveMinuteMessages)} 条</small></h3>
      {(Object.keys(kinds) as (keyof typeof kinds)[]).map(kind =>
        <Distribution key={kind} label={kinds[kind]} count={stats.kindCounts[kind]} total={stats.totalMessages} />)}
    </section>
    <div className="stats-highlights">
      <Ranking title="活跃发言" items={stats.topUsers.slice(0, 3)} unit="条" inspect={inspect} />
      <Ranking title="近期热词" items={stats.topWords.slice(0, 3).map(({word, count}) => ({name: word, count}))} unit="次" inspect={inspect} since={wordStart(stats)} />
    </div>
  </>;
}

function RoomComparison({ rooms, snapshots, online, select }: {
  rooms: RoomSourceOption[]; snapshots: ScopedStatsSnapshots; online: Map<number, number>; select: (room: number) => void;
}) {
  return <section className="stats-section" aria-label="直播间对比">
    <h3>直播间对比<small>本次连接 · 点击查看单房</small></h3>
    <small className="stats-room"><span>直播间</span><span>弹幕</span><span>同接</span><span>SC</span><span>上舰</span></small>
    {rooms.map(({ roomId, label }) => {
      const room = snapshots.byRoom[roomId];
      const amount = room?.kindCounts.super_chat && !room.sc.priced ? "—" : money(room?.sc.amount ?? 0);
      return <button className="stats-room" type="button" key={roomId} onClick={() => select(roomId)} aria-label={`查看${label}统计`}>
        <span className="truncate" title={label}>{label}</span>
        <span>{format(room?.kindCounts.danmaku ?? 0)}</span><span>{online.has(roomId) ? format(online.get(roomId)!) : "—"}</span>
        <span>{amount}</span><span>{format(room?.kindCounts.guard ?? 0)}</span>
      </button>;
    })}
  </section>;
}

function RecentHeader({ kind, stats, inspect }: {
  kind: "super_chat" | "gift" | "guard"; stats: Stats; inspect: Inspect;
}) {
  const [title, label] = { super_chat: ["最近留言", "SC 留言"], gift: ["最近送礼", "送礼记录"], guard: ["上舰记录", "大航海记录"] }[kind];
  const count = stats.kindCounts[kind];
  return <h3>{title}{count > 0 && <button type="button" className="stats-accent" aria-label={`查看更多${label}`}
    onClick={() => inspect({ title: label, count, filter: { type: "interaction", kind } })}>
    查看更多<ChevronRight size={13} />
  </button>}</h3>;
}

function SuperChats({ stats, inspect }: { stats: Stats; inspect: Inspect }) {
  const { sc, kindCounts } = stats;
  const missing = kindCounts.super_chat - sc.priced;
  return <>
    <Metrics values={{ "SC 总额": missing && !sc.priced ? "—" : money(sc.amount), 留言条数: kindCounts.super_chat, 发送人数: sc.users }} />
    <Metrics values={{ 单条均价: sc.priced ? money(sc.amount / sc.priced) : "—", 人均金额: sc.users ? money(sc.amount / sc.users) : "—", 最高金额: sc.priced ? money(sc.highest) : "—" }} />
    {missing > 0 && <small>有 {missing} 条金额未知，仅计入留言条数和明细。</small>}
    <section className="stats-section stats-tiers">
      <h3>金额分布<small>按已知金额统计</small></h3>
      {PRICE_TIERS.map((price, index) => <Distribution key={price} count={sc.tiers[index]} total={sc.priced}
        label={priceTierLabel(index)} />)}
    </section>
    <section className="stats-section">
      <RecentHeader kind="super_chat" stats={stats} inspect={inspect} />
      {!sc.recent.length && <p className="stats-empty">暂无醒目留言</p>}
      {sc.recent.map((item, index) => <div key={index} className="stats-comment">
        <div className="stats-row"><small>{time(item.timestamp)}</small><span className="truncate" title={item.user}>{item.user}</span>
          <b>{item.price === undefined ? "金额未知" : money(item.price)}</b></div>
        <p>{item.text}</p>
      </div>)}
    </section>
    <Ranking title="SC 贡献榜" items={sc.leaders} unit="元" inspect={inspect} />
  </>;
}

function Guards({ stats, inspect }: { stats: Stats; inspect: Inspect }) {
  const { guards } = stats;
  const unknown = stats.kindCounts.guard - guards[1].count - guards[2].count - guards[3].count;
  return <>
    <div className="stats-badges">
      {([3, 2, 1] as const).map(level => <div key={level}>
        <img src={levels[level][1]} alt="" draggable={false} />
        <span>{levels[level][0]}</span><strong>{format(guards[level].count)} 次</strong>
        <small>{format(guards[level].users)} 人</small>
      </div>)}
    </div>
    <small>按上舰消息计次，各等级单独去重，不代表购买月数。{unknown > 0 && `另有 ${unknown} 次等级未知。`}</small>
    <section className="stats-section"><RecentHeader kind="guard" stats={stats} inspect={inspect} />
      {!guards.recent.length && <p className="stats-empty">暂无上舰记录</p>}
      {guards.recent.map(({ level, user, timestamp }, index) => <div className="stats-row" key={index}>
        <small>{time(timestamp)}</small><span className="truncate" title={user}>{user}</span>
        <b>{level ? levels[level][0] : "未知等级"}</b>
      </div>)}
    </section>
  </>;
}

function Choices<Option extends string>({ options, active, choose }: {
  options: readonly Option[]; active: Option; choose: (option: Option) => void;
}) {
  return <div className="stats-choices">{options.map(option =>
    <button type="button" key={option} aria-pressed={active === option} onClick={() => choose(option)}>{option}</button>)}</div>;
}

function Audience({ stats, inspect }: { stats: Stats; inspect: Inspect }) {
  const [rank, setRank] = useState<"发言榜" | "礼物榜" | "SC 榜">("发言榜");
  return <>
    <Metrics values={{ 发言人数: stats.speakers, 人均发言: stats.speakers ? stats.kindCounts.danmaku / stats.speakers : "—",
      粉丝牌占比: stats.knownMedals ? `${kindSharePercent(stats.medalSpeakers, stats.knownMedals)}%` : "—" }} />
    <small>发言仅计普通弹幕。粉丝牌占比按牌子状态已知的 {format(stats.knownMedals)} 位发言用户计算。</small>
    <Choices options={["发言榜", "礼物榜", "SC 榜"] as const} active={rank} choose={setRank} />
    {rank === "发言榜" && <Ranking title="发言排行" items={stats.topUsers} unit="条" inspect={inspect} />}
    {rank === "礼物榜" && <Ranking title="送礼排行" items={stats.gifts.leaders} unit="件" inspect={inspect} />}
    {rank === "SC 榜" && <Ranking title="SC 贡献榜" items={stats.sc.leaders} unit="元" inspect={inspect} />}
  </>;
}

const wordStart = (stats: Stats, seconds = 300) => (Math.floor(stats.updatedAt / 1000) - seconds + 1) * 1000;

function WordAnalysis({ stats, inspect }: { stats: Stats; inspect: Inspect }) {
  const [mode, setMode] = useState<"高频词" | "复读弹幕" | "飙升词">("高频词");
  return <>
    <Choices options={["高频词", "复读弹幕", "飙升词"] as const} active={mode} choose={setMode} />
    {mode === "高频词" && <Ranking title="近 5 分钟高频词" items={stats.topWords.map(({word, count}) => ({name: word, count}))} unit="次" inspect={inspect} since={wordStart(stats)} />}
    {mode === "复读弹幕" && <section className="stats-section">
      <h3>近 5 分钟相同内容<small>TOP 10</small></h3>
      {!stats.repeats.length && <p className="stats-empty">暂无重复出现的弹幕</p>}
      {stats.repeats.map(({ name, users, count }, index) => <button type="button" className="stats-row stats-link" key={name}
        onClick={() => inspect({ title: `「${name}」`, filter: { type: "phrase", text: name, since: wordStart(stats) } })}>
        <small className="stats-rank">{index + 1}</small><span className="truncate" title={name}>{name}</span>
        <small>{format(users)} 人</small><b>{format(count)} 次</b>
        <ChevronRight />
      </button>)}
    </section>}
    {mode === "飙升词" && <>
      <small>近 1 分钟对比前 1 分钟，仅列出增加至少 2 次的词。</small>
      <Ranking title="出现次数增量" items={stats.rising} unit="次" prefix="+" inspect={inspect} since={wordStart(stats, 60)} />
    </>}
  </>;
}

export function DanmakuStatsDrawer(props: DanmakuStatsDrawerProps) {
  return <StatsDrawer key={props.snapshots.all.startedAt} {...props} />;
}

function StatsDrawer({ onClose, roomSources, snapshots, onlineCounts, feed }: DanmakuStatsDrawerProps) {
  const [detail, setDetail] = useState<Detail>();
  const overview = useRef<HTMLDivElement>(null);
  const returnPosition = useRef<{ element: HTMLDivElement; top: number } | null>(null);
  const [selected, setSelected] = useState<number | "all">("all");
  const [page, setPage] = useState<keyof typeof pages>("概览");
  const [interaction, setInteraction] = useState<Interaction>("SC");
  const rooms = new Map(roomSources.map(room => [room.roomId, room]));
  const current = new Map<number, number>();
  for (const [id, room] of Object.entries(snapshots.byRoom)) {
    const roomId = Number(id);
    if (!rooms.has(roomId)) rooms.set(roomId, { roomId, label: room.roomLabel || `房间 ${id}` });
    const latest = room.trend.recent[room.trend.recent.length - 1][1];
    if (!onlineCounts && latest !== null) current.set(roomId, latest);
  }
  for (const {roomId, count} of onlineCounts ?? []) current.set(roomId, count);
  const hasSelected = selected === "all" || rooms.has(selected);
  useEffect(() => {
    if (!hasSelected) { setSelected("all"); setDetail(undefined); }
  }, [hasSelected]);
  const stats = selected === "all" ? snapshots.all : snapshots.byRoom[selected] ?? createEmptyStatsSnapshot(snapshots.all.startedAt);
  const online = selected === "all" ? (current.size ? [...current.values()].reduce((sum, count) => sum + count, 0) : "—") : current.get(selected) ?? "—";
  const { gifts } = stats;
  useLayoutEffect(() => {
    if (detail) return;
    const saved = returnPosition.current;
    if (saved && saved.element === overview.current) saved.element.scrollTop = saved.top;
    returnPosition.current = null;
  }, [detail]);
  function inspect(next?: Detail) {
    if (next && overview.current) returnPosition.current = { element: overview.current, top: overview.current.scrollTop };
    if (!next || "summary" in next) return setDetail(next);
    const until = Math.min(stats.updatedAt + 1, next.filter.until ?? Infinity);
    setDetail({ ...next, filter: { ...next.filter, until } });
  }
  function showSummary() {
    const label = selected === "all" ? "全部直播间" : rooms.get(selected)?.label ?? `房间 ${selected}`;
    inspect({ summary: statsSummary(stats, label, selected === "all" ? snapshots.byRoom : undefined) });
  }
  return <TooltipProvider delayDuration={300}>
    <aside aria-label="弹幕统计" className="drift-theme-transition overlay-drawer overlay-stats-drawer pointer-events-auto absolute bottom-[48px] right-0 top-0 z-[2] box-border grid w-[296px] min-w-0 overflow-hidden border-l border-[var(--drift-ui-border)] bg-[var(--drift-ui-overlay-drawer)] text-[var(--drift-ui-ink)] select-none">
      <header className="overlay-drawer-header">
        <strong><BarChart3 size={16} />弹幕统计</strong>
        <Select aria-label="筛选直播间" selectSize="sm" value={selected}
          onChange={event => { inspect(undefined); setSelected(event.target.value === "all" ? "all" : Number(event.target.value)); }}>
          <option value="all">全部直播间</option>
          {[...rooms.values()].map(source => <option key={source.roomId} value={source.roomId}>{source.label}</option>)}
        </Select>
        <Tooltip content="关闭弹幕统计"><IconButton aria-label="关闭弹幕统计" size="sm" variant="ghost" onClick={onClose}><X size={15} /></IconButton></Tooltip>
      </header>
      <nav aria-label="统计页面" className="stats-pages">
        {(Object.keys(pages) as (keyof typeof pages)[]).map(label => {
          const Icon = pages[label];
          return <button key={label} type="button" aria-pressed={page === label} onClick={() => { inspect(undefined); setPage(label); }}><Icon size={14} />{label}</button>;
        })}
      </nav>
      <div ref={overview} className="overlay-drawer-scroll overlay-stats-scroll min-h-0 overflow-y-auto" key={`${selected}-${page}`} style={detail ? {display: "none"} : undefined}>
        {page === "概览" && <Overview stats={stats} online={online} single={selected !== "all"} inspect={inspect} open={item => { setInteraction(item); setPage("互动"); }} />}
        {page === "概览" && selected === "all" && rooms.size > 1 &&
          <RoomComparison rooms={[...rooms.values()]} snapshots={snapshots} online={current} select={setSelected} />}
        {page === "互动" && <>
          <Choices options={Object.keys(interactions) as Interaction[]} active={interaction} choose={setInteraction} />
          {interaction === "SC" && <SuperChats stats={stats} inspect={inspect} />}
          {interaction === "礼物" && <>
            <Metrics values={{ 礼物件数: gifts.count, 送礼人数: gifts.users, 送礼次数: stats.kindCounts.gift, 礼物种类: gifts.types }} />
            <Ranking title="热门礼物" items={gifts.popular} unit="件" />
            <section className="stats-section">
              <RecentHeader kind="gift" stats={stats} inspect={inspect} />
              {!gifts.recent.length && <p className="stats-empty">暂无送礼记录</p>}
              {gifts.recent.map(({ timestamp, user, name, count }, index) => <div className="stats-row" key={index}>
                <small>{time(timestamp)}</small><span className="truncate" title={user}>{user}</span>
                <b className="truncate" title={name}>{name}</b>× {format(count)}
              </div>)}
            </section>
            <Ranking title="送礼排行" items={gifts.leaders} unit="件" inspect={inspect} />
          </>}
          {interaction === "大航海" && <Guards stats={stats} inspect={inspect} />}
        </>}
        {page === "观众" && <Audience stats={stats} inspect={inspect} />}
        {page === "热词" && <WordAnalysis stats={stats} inspect={inspect} />}
        {stats.limited && <small>已达到统计容量上限，部分人数、种类和排行可能不完整。</small>}
        <button className="stats-accent stats-compact-summary" type="button" onClick={showSummary}><Copy size={13} />统计摘要</button>
      </div>
      {detail && <StatsDetails detail={detail} feed={feed} room={selected} back={() => inspect(undefined)} />}
      <footer className="overlay-drawer-footer">
        <span><Clock3 size={12} />{time(stats.startedAt)} 起</span>
        <span>{selected === "all" ? `${rooms.size} 个直播间` : `房间 ${selected}`}</span>
        {stats.mockCount > 0 && <span>含模拟 {format(stats.mockCount)} 条</span>}
        {!detail && <button className="stats-accent" type="button" onClick={showSummary}><Copy size={13} />统计摘要</button>}
      </footer>
    </aside>
  </TooltipProvider>;
}
