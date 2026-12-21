import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useSavedRoomDetails } from "./useSavedRoomDetails";
import { filterSavedRooms } from "./useSavedRooms";
import { ALL_SAVED_ROOM_GROUP_ID } from "../../types/config";

const room = (id: number) => ({
  roomId: String(id), id: String(id), displayName: "自定义名", groupId: "chat", updatedAt: "",
});
const info = { uid: 55, uname: "主播昵称", title: "直播间标题", liveStatus: 1 };
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("refreshes once per minute, reuses the avatar and pauses while hidden or unmounted", async () => {
  const details = vi.fn(() => ({ 6: info }));
  const avatar = vi.fn(() => "https://i2.hdslb.com/face.jpg");
  mockIPC((command) => command === "get_saved_room_details" ? details() : avatar());
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const { result, unmount } = renderHook(() => useSavedRoomDetails([room(6)]));
  await tick(0);
  expect(result.current.avatarUrls[55]).toBe("https://i2.hdslb.com/face.jpg");
  expect(filterSavedRooms([room(6)], ALL_SAVED_ROOM_GROUP_ID, "昵称", result.current.details)).toHaveLength(1);
  await tick(60_000);
  expect(details).toHaveBeenCalledTimes(2);
  expect(avatar).toHaveBeenCalledOnce();
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await tick(120_000);
  expect(details).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(false);
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(details).toHaveBeenCalledTimes(3);
  unmount();
  await tick(120_000);
  expect(details).toHaveBeenCalledTimes(3);
});

test("keeps stale data on reentry, backs off failures, and allows a manual retry", async () => {
  const details = vi.fn().mockResolvedValueOnce({ 7: info })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ 7: { ...info, liveStatus: 0 } });
  mockIPC((command) => command === "get_saved_room_details" ? details() : null);
  const first = renderHook(() => useSavedRoomDetails([room(7)]));
  await tick(0);
  first.unmount();
  const { result } = renderHook(() => useSavedRoomDetails([room(7)]));
  await tick(0);
  expect(result.current.details[7]).toMatchObject({ ...info, stale: true });
  await tick(119_999);
  expect(details).toHaveBeenCalledTimes(2);
  await act(async () => { result.current.refresh(); });
  expect(result.current.details[7].liveStatus).toBe(0);
  expect(result.current.incomplete).toBe(false);
});

test("deduplicates ids, batches by 20 and isolates missing rooms", async () => {
  const batches: number[][] = [];
  mockIPC((command, payload) => {
    if (command !== "get_saved_room_details") return null;
    const { roomIds } = payload as { roomIds: number[] };
    batches.push(roomIds);
    return { [roomIds[0]]: info };
  });
  const rooms = Array.from({ length: 21 }, (_, index) => room(index + 100));
  const { result } = renderHook(() => useSavedRoomDetails([...rooms, room(0), room(100)]));
  await tick(0);
  expect(batches.map((batch) => batch.length)).toEqual([20, 1]);
  expect(result.current.details[120]).toEqual(info);
  expect(result.current.details[101]).toBeUndefined();
  expect(result.current.incomplete).toBe(true);
});

test("resumes after a native hidden-window response without treating it as a failure", async () => {
  const details = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ 8: info });
  mockIPC((command) => command === "get_saved_room_details" ? details() : null);
  const { result } = renderHook(() => useSavedRoomDetails([room(8)]));
  await tick(0);
  expect(result.current.incomplete).toBe(false);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(result.current.details[8]).toEqual(info);
});
