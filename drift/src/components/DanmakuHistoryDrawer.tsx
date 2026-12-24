import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Ban, Copy, Ellipsis, Heart, History, X } from "lucide-react";
import type { FilterAction } from "../types/config";
import { requestHistoryFilter, validUid } from "../utils/historyFilter";
import { historyFrom, type HistoryFeed, type HistoryMessage, type HistoryPage } from "../utils/danmakuHistory";
import type { RoomSourceOption } from "../types/roomSession";
import { Button, IconButton, Input, Select, Tooltip, TooltipProvider } from "./ui";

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

function HistoryActions({ user, uid, onBack }: { user: string; uid: number; onBack: () => void }) {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [done, setDone] = useState(false);

  async function save(action: FilterAction) {
    setSaving(true);
    const name = action === "hide" ? "屏蔽" : "关注高亮";
    const result = await requestHistoryFilter(uid, action).catch(() => "failed" as const);
    setFeedback({
      created: `已添加${name}规则。`, enabled: `已重新启用${name}规则。`, exists: `${name}规则已生效，无需重复添加。`,
      conflict: "已有相反的 UID 规则，请先在过滤规则中停用。",
      failed: "保存失败，请重试。", timeout: "未收到确认，请在过滤规则中核对保存结果。",
    }[result]);
    setDone(result !== "failed" && result !== "conflict");
    setSaving(false);
  }

  return (
    <section aria-label="用户过滤操作" className="col-span-full row-start-3 min-h-0 overflow-y-auto py-1 text-xs"
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); if (!saving) onBack(); }
      }}>
      <div className="flex items-center gap-2">
        <strong className="truncate">{user}</strong>
        <span className="shrink-0 text-[var(--drift-ui-muted)]">UID {uid}</span>
      </div>
      <p className="my-2 leading-5 text-[var(--drift-ui-ink-soft)]">仅影响 Drift 中所有直播间的后续消息，不改变 B 站关注。已停用的同一规则将重新启用。</p>
      <div role="status" className="mb-2">{saving ? "正在保存…" : feedback}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button autoFocus size="sm" variant="ghost" className="mr-auto" disabled={saving} onClick={onBack}>返回历史</Button>
        {!done && <>
          <Button size="sm" variant="danger" disabled={saving} onClick={() => save("hide")}><Ban size={13} />屏蔽用户</Button>
          <Button size="sm" variant="primary" disabled={saving} onClick={() => save("highlight")}><Heart size={13} />本地关注</Button>
        </>}
      </div>
    </section>
  );
}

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
  const [target, setTarget] = useState<{ user: string; uid: number } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!active) setTarget(null);
    else if (!target && trigger.current) {
      trigger.current.focus({ preventScroll: true });
      trigger.current = null;
    }
  }, [active, target]);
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
          disabled={!!target}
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
          disabled={!!target}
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
          style={{ overflowAnchor: "none", gridRow: 3, visibility: target ? "hidden" : undefined }}
          onScroll={({ currentTarget }) => onScroll(currentTarget)}>
          <div aria-hidden style={{ height: page.offset * ROW_HEIGHT }} />
          {page.total === 0 ? (
            <p className="drift-theme-transition overlay-empty-copy m-0 py-6 text-center text-[11px] text-[var(--drift-ui-muted)]">
              {query.trim() ? "没有匹配的弹幕" : "暂无弹幕"}
            </p>
          ) : (
            page.messages.map((msg) => (
              <div key={msg.id} className="flex min-w-0 items-center" style={{ height: ROW_HEIGHT }}>
              <button
                aria-label={`复制 ${msg.user} 的弹幕`}
                className="drift-theme-transition overlay-history-row grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-1.5 border-0 border-b border-[var(--drift-ui-overlay-divider)] bg-transparent px-1 py-[7px] text-left text-inherit hover:bg-[var(--drift-ui-overlay-row-hover)]"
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
              {validUid(msg.senderUid) && <IconButton size="sm" variant="ghost" className="shrink-0 text-[var(--drift-ui-muted)]"
                aria-label={`管理 ${msg.user} 的过滤规则`} title="屏蔽或本地关注" onClick={event => {
                  if (!validUid(msg.senderUid)) return;
                  trigger.current = event.currentTarget;
                  setTarget({ user: msg.user, uid: msg.senderUid });
                }}><Ellipsis size={15} /></IconButton>}
              </div>
            ))
          )}
          <div aria-hidden style={{ height: (page.total - page.offset - page.messages.length) * ROW_HEIGHT }} />
        </div>
        {target && <HistoryActions {...target} onBack={() => setTarget(null)} />}
      </aside>
    </TooltipProvider>
  );
}
