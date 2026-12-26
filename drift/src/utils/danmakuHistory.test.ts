import { afterEach, expect, test, vi } from "vitest";
import {
  applyHistoryPatch, HISTORY_CAPACITY, HISTORY_WINDOW, HistoryBuffer, historyPatch, type HistoryMessage,
} from "./danmakuHistory";

const latest = { query: "", roomId: "all", anchor: null } as const;
function message(index: number): HistoryMessage {
  return {
    id: String(index), kind: "danmaku", sourceRoomId: index % 2 + 1,
    text: `Hello ${index}`, user: `User ${index}`, timestamp: index,
  };
}

afterEach(() => { vi.useRealTimers(); });

test.each([HISTORY_CAPACITY, 20_000])("keeps the last %i rows globally and reads bounded windows", capacity => {
  const buffer = new HistoryBuffer(capacity);
  buffer.append(Array.from({ length: capacity + 123 }, (_, index) => message(index)));
  const tail = buffer.read(latest);
  expect(tail).toMatchObject({ total: capacity, first: 123, offset: capacity - HISTORY_WINDOW });
  expect(tail.messages).toHaveLength(HISTORY_WINDOW);
  expect(tail.messages[HISTORY_WINDOW - 1]).toEqual(message(capacity + 122));
  expect(buffer.read({ ...latest, anchor: 0 }).messages[0]).toEqual(message(123));
  const middle = { ...latest, anchor: 5000 };
  const before = buffer.read(middle);
  buffer.append([message(capacity + 123)]);
  expect(buffer.read(middle).messages).toEqual(before.messages);
  buffer.clear();
  expect(buffer.read(latest)).toEqual({ epoch: 1, first: 0, offset: 0, total: 0, messages: [] });
});

test("updates matching room rows after eviction, filter changes and a full overwrite", () => {
  const buffer = new HistoryBuffer(4);
  const request = { ...latest, query: "hello", roomId: 1 };
  buffer.append([message(0), message(1), message(2), message(3)]);
  expect(buffer.read(request).messages).toEqual([message(0), message(2)]);
  buffer.append([message(4)]);
  expect(buffer.read(request)).toMatchObject({ first: 1, total: 2, messages: [message(2), message(4)] });
  buffer.append([5, 6, 7, 8, 9].map(message));
  expect(buffer.read(request).messages).toEqual([message(6), message(8)]);
  expect(buffer.read({ ...latest, query: "user 7" }).messages).toEqual([message(7)]);
  expect(buffer.read({ ...request, query: "user 7" }).messages).toEqual([]);
});

test("reads all matching records once without disturbing history search", () => {
  vi.useFakeTimers();
  const buffer = new HistoryBuffer(10);
  buffer.append(Array.from({ length: 12 }, (_, index) => ({ ...message(index), senderUid: 3 })));
  const search = { ...latest, query: "hello 1" };
  expect(buffer.read(search).total).toBe(2);
  const receive = vi.fn();
  buffer.subscribe({ ...latest, detail: { type: "viewer", key: 3, until: 11 } }, receive);
  expect(receive.mock.calls[0][0].messages.map((row: HistoryMessage) => row.timestamp)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2]);
  buffer.append([{ ...message(12), user: " User 11 " }]);
  vi.advanceTimersByTime(200);
  expect(receive).toHaveBeenCalledOnce();
  expect(buffer.read({ ...latest, detail: { type: "viewer", key: "User 11" } }).messages).toHaveLength(1);
  expect(buffer.read(search).total).toBe(3);
});

test.each([false, true])("pages through a full history without duplicates, oldestFirst=%s", oldestFirst => {
  const buffer = new HistoryBuffer();
  buffer.append(Array.from({ length: 10_001 }, (_, index) => ({ ...message(index), senderUid: 5 })));
  const request = { ...latest, detail: { type: "viewer", key: 5 } as const, oldestFirst };
  const result: number[] = [];
  while (result.length < 10_000) {
    const page = buffer.read({ ...request, anchor: result.length || null });
    expect(page.total).toBe(10_000);
    expect(page.messages).toHaveLength(Math.min(30, 10_000 - result.length));
    result.push(...page.messages.map(row => row.timestamp));
  }
  expect(result).toEqual(Array.from({ length: 10_000 }, (_, index) => oldestFirst ? index + 1 : 10_000 - index));
});

test("does not read overwritten or newly arrived rows while paging a scoped interaction", () => {
  const buffer = new HistoryBuffer(80);
  buffer.append(Array.from({ length: 80 }, (_, index) => ({ ...message(index), kind: "gift" as const })));
  const request = { ...latest, roomId: 1, detail: { type: "interaction", kind: "gift" } as const };
  expect(buffer.read(request).total).toBe(40);
  buffer.append(Array.from({ length: 10 }, (_, index) => ({ ...message(index + 80), kind: "gift" as const })));
  const next = buffer.read({ ...request, anchor: 30 });
  expect(next.total).toBe(35);
  expect(next.messages.map(row => row.timestamp)).toEqual([18, 16, 14, 12, 10]);
  buffer.append(Array.from({ length: 20 }, (_, index) => message(index + 90)));
  const remaining = buffer.read({ ...request, anchor: 30 });
  expect(remaining).toMatchObject({ total: 25, offset: 0 });
  expect(remaining.messages.map(row => row.timestamp)).toEqual(Array.from({ length: 25 }, (_, index) => 78 - 2 * index));
  buffer.clear();
  expect(buffer.read(request).total).toBe(0);
});

test("filters moments by time and room, and words and phrases by regular message text", () => {
  const buffer = new HistoryBuffer();
  buffer.append([message(0), message(1), { ...message(2), text: "Hello   2" },
    { ...message(3), kind: "gift" }, { ...message(4), text: "HelloWorld" }, message(5)]);
  const range = { since: 1, until: 5 };
  expect(buffer.read({ ...latest, roomId: 2, detail: { type: "moment", ...range } }).messages.map(row => row.id)).toEqual(["3", "1"]);
  expect(buffer.read({ ...latest, detail: { type: "word", text: "hello", ...range } }).messages.map(row => row.id)).toEqual(["2", "1"]);
  expect(buffer.read({ ...latest, detail: { type: "phrase", text: "Hello 2", ...range } }).messages.map(row => row.id)).toEqual(["2"]);
});

test("sends only changed rows and rejects a patch with a missing base", () => {
  const buffer = new HistoryBuffer(40);
  buffer.append(Array.from({ length: 40 }, (_, index) => message(index)));
  const start = buffer.read(latest);
  buffer.append([message(40)]);
  const next = buffer.read(latest);
  const patch = historyPatch(next, start);
  expect(patch).toMatchObject({ keep: 39, messages: [message(40)] });
  expect(applyHistoryPatch(patch, start)).toEqual(next);
  expect(applyHistoryPatch(patch, next)).toBeUndefined();
  expect(applyHistoryPatch(patch)).toBeUndefined();
  buffer.clear();
  expect(historyPatch(buffer.read(latest), next).keep).toBe(0);
});

test("coalesces arrivals and cancels pending and future updates on close", () => {
  vi.useFakeTimers();
  const buffer = new HistoryBuffer();
  const receive = vi.fn();
  const stop = buffer.subscribe(latest, receive);
  buffer.append([message(0)]);
  buffer.append([message(1)]);
  expect(receive).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(150);
  expect(receive).toHaveBeenLastCalledWith(expect.objectContaining({ total: 2 }));
  buffer.clear();
  stop();
  buffer.append([message(2)]);
  vi.advanceTimersByTime(500);
  expect(receive).toHaveBeenCalledTimes(2);
});
