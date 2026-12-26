import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DETAIL_PAGE_SIZE, type HistoryFeed, type HistoryMessage, type HistoryPage, type HistoryRequest,
} from "../utils/danmakuHistory";

const format = new Intl.NumberFormat("zh-CN").format;
const clock = new Intl.DateTimeFormat("zh-CN", { timeStyle: "medium", hourCycle: "h23" });
const levels = { 1: "总督", 2: "提督", 3: "舰长" };
const windowSize = DETAIL_PAGE_SIZE * 3;

function recordLabel(row: HistoryMessage) {
  if (row.kind === "super_chat") {
    const price = row.superChatPrice;
    return price && Number.isSafeInteger(price) && price > 0 ? `SC ¥${format(price)}` : "SC 金额未知";
  }
  if (row.kind === "guard") return row.guardLevel ? levels[row.guardLevel] : "等级未知";
  if (row.kind === "gift") {
    const count = row.giftCount;
    return `${row.giftName?.trim() || "未知礼物"} × ${count && Number.isSafeInteger(count) && count > 0 ? format(count) : 1}`;
  }
}

function mergeWindow(previous: HistoryPage | undefined, page: HistoryPage): HistoryPage {
  if (!previous || previous.epoch !== page.epoch || !page.total) return page;
  const start = previous.first + previous.offset;
  const end = start + previous.messages.length;
  const incoming = page.first + page.offset;
  const backwards = incoming < start;
  const left = Math.max(page.first, Math.min(start, incoming));
  const right = Math.min(page.first + page.total, Math.max(end, incoming + page.messages.length));
  const from = backwards ? left : Math.max(left, right - windowSize);
  const messages: HistoryMessage[] = [];
  for (let rank = from; rank < Math.min(right, from + windowSize); rank++) {
    const row = page.messages[rank - incoming] ?? previous.messages[rank - start];
    if (!row) return page;
    messages.push(row);
  }
  return { ...page, offset: from - page.first, messages };
}

export function StatsHistory({ feed, request, count }: {
  feed?: HistoryFeed; request: Omit<HistoryRequest, "anchor">; count?: number;
}) {
  const list = useRef<HTMLDivElement>(null);
  const position = useRef<{ node: HTMLElement; top: number } | null>(null);
  const [page, setPage] = useState<HistoryPage>();
  const [cursor, setCursor] = useState<{ anchor: number | null }>({ anchor: null });
  const [pending, setPending] = useState(true);
  const start = page ? page.first + page.offset : 0;
  const before = page && page.offset > 0 ? Math.max(page.first, start - DETAIL_PAGE_SIZE) : null;
  const after = page && page.offset + page.messages.length < page.total ? start + page.messages.length : null;

  useEffect(() => feed?.({ ...request, ...cursor }, incoming => {
    const root = list.current?.closest<HTMLElement>(".stats-detail");
    if (root && cursor.anchor !== null) {
      const top = root.getBoundingClientRect().top;
      const node = Array.from(list.current!.querySelectorAll<HTMLElement>(".stats-comment"))
        .find(element => element.getBoundingClientRect().bottom > top);
      if (node) position.current = { node, top: node.getBoundingClientRect().top };
    }
    setPage(previous => cursor.anchor === null ? incoming : mergeWindow(previous, incoming));
    setPending(false);
  }), [feed, request, cursor]);

  useLayoutEffect(() => {
    const root = list.current?.closest<HTMLElement>(".stats-detail");
    if (!root) return;
    const saved = position.current;
    if (!page) root.scrollTop = 0;
    else if (saved?.node.isConnected) root.scrollTop += saved.node.getBoundingClientRect().top - saved.top;
    position.current = null;
  }, [page]);

  function load(offset: number) {
    setPending(true);
    setCursor({ anchor: offset });
  }

  useEffect(() => {
    const root = list.current?.closest<HTMLElement>(".stats-detail");
    if (!root || pending) return;
    function scroll() {
      if (!root) return;
      if (before !== null && root.scrollTop < 80) load(before);
      else if (after !== null && root.scrollHeight - root.clientHeight - root.scrollTop < 120) load(after);
    }
    root.addEventListener("scroll", scroll, { passive: true });
    return () => root.removeEventListener("scroll", scroll);
  }, [pending, before, after]);

  return <div ref={list} aria-busy={!!feed && pending}>
    {page && <small>{count !== undefined && `本次累计 ${format(count)} 条 · `}可回看 {format(page.total)} 条</small>}
    {page && (count === undefined || count > page.total) && <small className="block">仅含历史中保留的消息，不含已淘汰或关闭显示的消息。</small>}
    {(!feed || page?.total === 0) && <p className="stats-empty">当前历史中没有匹配记录</p>}
    {before !== null && <button type="button" className="stats-accent" disabled={pending} onClick={() => load(before)}>加载上一页</button>}
    {page?.messages.map(row => <div className="stats-comment" key={row.id}>
      <div className="stats-row"><b className="truncate" title={row.user}>{row.user}</b>
        <span className="truncate">{request.roomId === "all" && (row.sourceAnchorName || (row.sourceRoomId ? `房间 ${row.sourceRoomId}` : "模拟"))}</span>
        <small>{clock.format(row.timestamp)}</small></div>
      {row.kind !== "danmaku" && <strong className="stats-accent">{recordLabel(row)}</strong>}
      {(row.kind === "danmaku" || row.kind === "super_chat" || (row.kind === "gift" ? !row.giftName : !row.guardLevel)) && <p>{row.text}</p>}
    </div>)}
    {feed && pending && <p className="stats-empty">正在读取历史…</p>}
    {after !== null && <button type="button" className="stats-accent" disabled={pending} onClick={() => load(after)}>加载更多</button>}
    {page && page.total > DETAIL_PAGE_SIZE && <small>当前显示 {format(page.offset + 1)}–{format(page.offset + page.messages.length)} / {format(page.total)}</small>}
  </div>;
}
