import type { LiveMessage, LiveMessageKind } from "../types/danmaku";
import { tokenize } from "./danmakuStats";

export type HistoryMessage = Pick<LiveMessage, "superChatPrice" | "giftName" | "giftCount" | "guardLevel"> & {
  id: string;
  kind: LiveMessageKind;
  sourceAnchorName?: string;
  sourceFanMedalName?: string;
  sourceRoomId?: number;
  user: string;
  senderUid?: number;
  text: string;
  timestamp: number;
};

export const HISTORY_CAPACITY = 10_000;
export const HISTORY_WINDOW = 40;
export const DETAIL_PAGE_SIZE = 30;

export type HistoryDetail = (
  | { type: "viewer"; key: string | number; kind?: LiveMessageKind }
  | { type: "interaction"; kind: Exclude<LiveMessageKind, "danmaku"> }
  | { type: "word" | "phrase"; text: string; since: number }
  | { type: "moment"; since: number; until: number }
) & { until?: number };

function matchesDetail(row: HistoryMessage, detail: HistoryDetail) {
  if (detail.until !== undefined && row.timestamp >= detail.until) return false;
  if (detail.type === "interaction") return row.kind === detail.kind;
  if (detail.type === "viewer") {
    if (detail.kind && row.kind !== detail.kind) return false;
    const key = row.senderUid && row.senderUid > 0 ? row.senderUid : row.user.trim() || "未知用户";
    return key === detail.key;
  }
  if (row.timestamp < detail.since) return false;
  if (detail.type === "moment") return true;
  if (row.kind !== "danmaku") return false;
  return detail.type === "phrase" ? row.text.trim().replace(/\s+/gu, " ") === detail.text
    : tokenize(row.text).includes(detail.text);
}

export type HistoryRequest = {
  query: string;
  roomId: number | "all";
  anchor: number | null;
  detail?: HistoryDetail;
  oldestFirst?: boolean;
};

export type HistoryPage = {
  epoch: number;
  first: number;
  total: number;
  offset: number;
  messages: HistoryMessage[];
};

export type HistoryFeed = (request: HistoryRequest, receive: (page: HistoryPage) => void) => () => void;

export type HistoryPatch = HistoryPage & { keep: number; previousEnd?: string };

export function historyPatch(page: HistoryPage, previous?: HistoryPage): HistoryPatch {
  const rows = previous?.messages ?? [];
  const overlap = previous?.epoch === page.epoch ? rows.indexOf(page.messages[0]) : -1;
  const keep = overlap >= 0 && rows.slice(overlap).every((row, index) => row === page.messages[index])
    ? rows.length - overlap : 0;
  return {
    ...page, keep, previousEnd: keep ? rows[rows.length - 1].id : undefined,
    messages: page.messages.slice(keep),
  };
}

export function applyHistoryPatch(patch: HistoryPatch, previous?: HistoryPage): HistoryPage | undefined {
  const { keep, previousEnd, ...page } = patch;
  if (!keep) return page;
  const rows = previous?.messages;
  if (!rows || previous.epoch !== page.epoch || rows.length < keep || rows[rows.length - 1].id !== previousEnd) return;
  return { ...page, messages: rows.slice(-keep).concat(page.messages) };
}

export class HistoryBuffer {
  private rows: HistoryMessage[] = [];
  private end = 0;
  private epoch = 0;
  private listeners = new Set<() => void>();
  private detailIndex?: { key: string; positions: number[]; head: number };
  private filter?: {
    query: string; roomId: HistoryRequest["roomId"]; next: number;
    matches: number[]; head: number; removed: number;
  };

  constructor(private readonly capacity = HISTORY_CAPACITY) {}

  append(messages: HistoryMessage[]) {
    for (const message of messages) this.rows[this.end++ % this.capacity] = message;
    for (const notify of this.listeners) notify();
  }

  clear() {
    this.rows = [];
    this.end = 0;
    this.epoch++;
    this.filter = undefined;
    this.detailIndex = undefined;
    for (const notify of this.listeners) notify();
  }

  private search(query: string, roomId: HistoryRequest["roomId"], oldest: number) {
    if (!this.filter || this.filter.query !== query || this.filter.roomId !== roomId) {
      this.filter = { query, roomId, next: oldest, matches: [], head: 0, removed: 0 };
    }
    const filter = this.filter;
    while (filter.head < filter.matches.length && filter.matches[filter.head] < oldest) {
      filter.head++;
      filter.removed++;
    }
    if (filter.head >= 512 && filter.head * 2 >= filter.matches.length) {
      filter.matches = filter.matches.slice(filter.head);
      filter.head = 0;
    }
    for (let index = Math.max(oldest, filter.next); index < this.end; index++) {
      const row = this.rows[index % this.capacity];
      if (roomId !== "all" && row.sourceRoomId !== roomId) continue;
      if (!query || row.text.toLowerCase().includes(query) || row.user.toLowerCase().includes(query)) {
        filter.matches.push(index);
      }
    }
    filter.next = this.end;
    return filter;
  }

  private readDetail(detail: HistoryDetail, { roomId, anchor, oldestFirst }: HistoryRequest): HistoryPage {
    const oldest = this.end - this.rows.length;
    const key = JSON.stringify([roomId, detail]);
    if (anchor === null || this.detailIndex?.key !== key) {
      const positions: number[] = [];
      for (let index = oldest; index < this.end; index++) {
        const row = this.rows[index % this.capacity];
        if (roomId !== "all" && row.sourceRoomId !== roomId) continue;
        if (matchesDetail(row, detail)) positions.push(index);
      }
      this.detailIndex = { key, positions, head: 0 };
    }
    const index = this.detailIndex;
    const { positions } = index;
    while (index.head < positions.length && positions[index.head] < oldest) index.head++;
    const total = positions.length - index.head;
    const first = oldestFirst ? index.head : 0;
    const requested = Math.max(0, (anchor ?? first) - first);
    const offset = requested < total ? requested : Math.max(0, total - DETAIL_PAGE_SIZE);
    const messages: HistoryMessage[] = [];
    for (let rank = offset; rank < Math.min(total, offset + DETAIL_PAGE_SIZE); rank++) {
      const sequence = positions[oldestFirst ? index.head + rank : positions.length - 1 - rank];
      messages.push(this.rows[sequence % this.capacity]);
    }
    return { epoch: this.epoch, first, total, offset, messages };
  }

  read(request: HistoryRequest, limit = HISTORY_WINDOW): HistoryPage {
    const { query, roomId, anchor, detail } = request;
    if (detail) return this.readDetail(detail, request);
    const oldest = this.end - this.rows.length;
    const filter = query || roomId !== "all" ? this.search(query, roomId, oldest) : undefined;
    const first = filter ? filter.removed : oldest;
    const total = filter ? filter.matches.length - filter.head : this.rows.length;
    const lastPage = Math.max(0, total - limit);
    const offset = anchor === null ? lastPage : Math.min(lastPage, Math.max(0, anchor - first - 12));
    const messages: HistoryMessage[] = [];
    for (let index = offset; index < Math.min(total, offset + limit); index++) {
      const sequence = filter ? filter.matches[filter.head + index] : oldest + index;
      messages.push(this.rows[sequence % this.capacity]);
    }
    return { epoch: this.epoch, first, total, offset, messages };
  }

  subscribe: HistoryFeed = (request, receive) => {
    if (request.detail) {
      receive(this.read(request));
      return () => {};
    }
    let timer: number | undefined;
    const notify = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        receive(this.read(request));
      }, 150);
    };
    this.listeners.add(notify);
    receive(this.read(request));
    return () => {
      this.listeners.delete(notify);
      window.clearTimeout(timer);
    };
  };
}

export function historyFrom(messages: HistoryMessage[]) {
  const buffer = new HistoryBuffer();
  buffer.append(messages);
  return buffer;
}
