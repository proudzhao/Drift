import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Copy, History, X } from "lucide-react";
import { historyFrom, type HistoryFeed, type HistoryMessage, type HistoryPage } from "../utils/danmakuHistory";
import type { RoomSourceOption } from "../types/roomSession";
import { IconButton, Input, Select, Tooltip, TooltipProvider } from "./ui";

const clock = new Intl.DateTimeFormat("zh-CN", { timeStyle: "medium", hour12: false });

export type { HistoryMessage } from "../utils/danmakuHistory";

const ROW_HEIGHT = 56;
const EMPTY_PAGE: HistoryPage = { epoch: 0, first: 0, offset: 0, total: 0, messages: [] };

type DanmakuHistoryDrawerProps = (
  | { feed: HistoryFeed; messages?: never }
  | { feed?: never; messages: HistoryMessage[] }
) & {
  active?: boolean;
  initialQuery?: string;
  onClose: () => void;
  roomSources: RoomSourceOption[];
};

type CopyFeedback = {
  id: string;
  status: "success" | "error";
} | null;

export function DanmakuHistoryDrawer({
  active = true,
  feed,
  initialQuery = "",
  messages,
  onClose,
  roomSources,
}: DanmakuHistoryDrawerProps) {
  const [query, setQuery] = useState(initialQuery);
  const [selectedRoomId, setSelectedRoomId] = useState<number | "all">("all");
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback>(null);
  const copyTimerRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const subscribe = useMemo(() => feed ?? historyFrom(messages).subscribe, [feed, messages]);
  const normalizedQuery = query.trim().toLowerCase();
  const [page, setPage] = useState(EMPTY_PAGE);
  const [anchor, setAnchor] = useState<number | null>(normalizedQuery ? 0 : null);
  const reading = useRef<number | null>(anchor);
  const epoch = useRef<number | undefined>(undefined);

  function resetPosition(search: string) {
    reading.current = search.trim() ? 0 : null;
    setAnchor(reading.current);
  }

  useEffect(() => {
    if (
      selectedRoomId !== "all" &&
      !roomSources.some((source) => source.roomId === selectedRoomId)
    ) {
      resetPosition(query);
      setSelectedRoomId("all");
    }
  }, [roomSources, selectedRoomId, query]);

  useLayoutEffect(() => {
    if (!active) return;
    return subscribe({ query: normalizedQuery, roomId: selectedRoomId, anchor }, next => {
      if (epoch.current !== undefined && epoch.current !== next.epoch) resetPosition(normalizedQuery);
      epoch.current = next.epoch;
      setPage(next);
    });
  }, [active, subscribe, normalizedQuery, selectedRoomId, anchor]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !active) return;
    list.scrollTop = reading.current === null
      ? list.scrollHeight
      : Math.max(0, reading.current - page.first * ROW_HEIGHT);
  }, [page, active]);

  function onScroll(list: HTMLDivElement) {
    if (!active || !list.clientHeight || !page.total) return;
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 12) {
      reading.current = null;
      setAnchor(null);
      return;
    }
    const top = Math.max(0, list.scrollTop);
    reading.current = page.first * ROW_HEIGHT + top;
    const start = Math.floor(top / ROW_HEIGHT);
    const end = Math.ceil((top + list.clientHeight) / ROW_HEIGHT);
    const loadedEnd = page.offset + page.messages.length;
    if (anchor === null || page.first + start - anchor >= 12 || (page.offset > 0 && start < page.offset + 5) ||
        (loadedEnd < page.total && end > loadedEnd - 5)) {
      setAnchor(page.first + start);
    }
  }

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  async function copyMessage(msg: HistoryMessage) {
    try {
      await navigator.clipboard.writeText(`${msg.user}: ${msg.text}`);
      setCopyFeedback({ id: msg.id, status: "success" });
    } catch {
      setCopyFeedback({ id: msg.id, status: "error" });
    }
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopyFeedback(null), 1500);
  }

  return (
    <TooltipProvider delayDuration={300}>
      <aside
        aria-label="弹幕历史"
        className="drift-theme-transition overlay-drawer overlay-history-drawer pointer-events-auto absolute bottom-[48px] right-0 top-0 z-[2] box-border grid w-[296px] min-w-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-2 overflow-hidden border-l border-[var(--drift-ui-border)] bg-[var(--drift-ui-overlay-drawer)] px-3 py-2.5 text-[var(--drift-ui-ink)] backdrop-blur-[20px] select-none"
      >
        <header className="overlay-drawer-header flex min-w-0 items-center justify-between">
          <div className="flex min-w-0 flex-1 items-center pr-2">
            <strong className="flex items-center gap-2 text-[12px] font-semibold"><History size={16} />弹幕历史</strong>
            <span className="drift-data-text drift-theme-transition ml-auto text-[11px] text-[var(--drift-ui-muted)]">
              {normalizedQuery ? `${page.total} 条匹配` : `最近 ${page.total} 条`}
            </span>
          </div>
          <Tooltip content="关闭弹幕历史">
            <IconButton
              aria-label="关闭弹幕历史"
              className="text-[var(--drift-ui-muted)] hover:bg-[var(--drift-ui-overlay-control-hover)] hover:text-[var(--drift-ui-ink)]"
              onClick={onClose}
              size="sm"
              variant="ghost"
            >
              <X aria-hidden="true" size={14} />
            </IconButton>
          </Tooltip>
        </header>
        <Input
          aria-label="搜索弹幕历史"
          className="overlay-history-search border-[var(--drift-ui-border)] bg-[var(--drift-ui-overlay-surface)] text-[var(--drift-ui-ink)] placeholder:text-[var(--drift-ui-muted)] focus:border-[var(--drift-ui-signal)] focus:ring-[color-mix(in_srgb,var(--drift-ui-signal)_15%,transparent)]"
          inputSize="sm"
          onChange={({ currentTarget }) => {
            if (currentTarget.value.trim().toLowerCase() !== normalizedQuery) resetPosition(currentTarget.value);
            setQuery(currentTarget.value);
          }}
          placeholder="搜索弹幕或用户名"
          role="searchbox"
          value={query}
        />
        <Select
          aria-label="筛选直播间"
          className="border-[var(--drift-ui-border)] bg-[var(--drift-ui-overlay-surface)] text-[var(--drift-ui-ink)] focus:border-[var(--drift-ui-signal)] focus:ring-[color-mix(in_srgb,var(--drift-ui-signal)_15%,transparent)]"
          onChange={(event) => {
            resetPosition(query);
            setSelectedRoomId(
              event.currentTarget.value === "all"
                ? "all"
                : Number(event.currentTarget.value),
            );
          }}
          selectSize="sm"
          value={selectedRoomId}
        >
          <option value="all">全部直播间</option>
          {roomSources.map((source) => (
            <option key={source.roomId} value={source.roomId}>
              {source.label}
            </option>
          ))}
        </Select>
        <div className="overlay-drawer-scroll min-h-0 overflow-y-auto [scrollbar-color:var(--drift-ui-overlay-scrollbar)_transparent] [scrollbar-width:thin]"
          ref={listRef}
          style={{ overflowAnchor: "none" }}
          onScroll={({ currentTarget }) => onScroll(currentTarget)}>
          <div aria-hidden style={{ height: page.offset * ROW_HEIGHT }} />
          {page.total === 0 ? (
            <p className="drift-theme-transition overlay-empty-copy m-0 py-6 text-center text-[11px] text-[var(--drift-ui-muted)]">
              {query.trim() ? "没有匹配的弹幕" : "暂无弹幕"}
            </p>
          ) : (
            page.messages.map((msg) => (
              <button
                aria-label={`复制 ${msg.user} 的弹幕`}
                className="drift-theme-transition overlay-history-row grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-1.5 border-0 border-b border-[var(--drift-ui-overlay-divider)] bg-transparent px-1 py-[7px] text-left text-inherit hover:bg-[var(--drift-ui-overlay-row-hover)]"
                key={msg.id}
                style={{ height: ROW_HEIGHT, boxSizing: "border-box" }}
                onClick={() => void copyMessage(msg)}
                type="button"
              >
                <span className="drift-theme-transition overlay-history-user overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-bold text-[var(--drift-ui-signal-text)]">
                  {msg.user}
                </span>
                <span className="flex min-w-0 items-center gap-2 text-[11px] text-[var(--drift-ui-muted)]">
                  <span className="truncate">{msg.sourceAnchorName || (msg.sourceRoomId && (roomSources.find(source => source.roomId === msg.sourceRoomId)?.label ?? msg.sourceRoomId))}</span>
                  <time>{clock.format(msg.timestamp)}</time>
                </span>
                <span className="drift-theme-transition overlay-history-text overflow-hidden text-ellipsis whitespace-nowrap text-[11px] text-[var(--drift-ui-ink-soft)]">
                  {msg.text}
                </span>
                {copyFeedback?.id === msg.id ? (
                  <span
                    className={
                      copyFeedback.status === "success"
                        ? "drift-theme-transition text-[9px] font-semibold text-[var(--drift-ui-overlay-copy-success)]"
                        : "drift-theme-transition text-[9px] font-semibold text-[var(--drift-ui-overlay-copy-danger)]"
                    }
                    data-tone={
                      copyFeedback.status === "success" ? "success" : "danger"
                    }
                  >
                    {copyFeedback.status === "success" ? "已复制" : "复制失败"}
                  </span>
                ) : <Copy aria-hidden size={14} className="text-[var(--drift-ui-muted)]" />}
              </button>
            ))
          )}
          <div aria-hidden style={{ height: (page.total - page.offset - page.messages.length) * ROW_HEIGHT }} />
        </div>
      </aside>
    </TooltipProvider>
  );
}
