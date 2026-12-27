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

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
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
  expect(result.current.avatarUrls[6]).toBe("https://i2.hdslb.com/face.jpg");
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

test("restores avatars before the first request, refreshes them and prunes removed rooms", async () => {
  const key = "drift-saved-room-avatars-v1";
  const url = "https://i2.hdslb.com/old.jpg";
  const updated = "https://i2.hdslb.com/new.jpg";
  localStorage.setItem(key, JSON.stringify({ 71: { uid: 71, url }, 72: { uid: 72, url } }));
  mockIPC((cmd) => cmd === "get_saved_room_details" ? { 71: { ...info, uid: 71 } } : updated);
  const { result, rerender } = renderHook((rooms) => useSavedRoomDetails(rooms), {
    initialProps: [] as ReturnType<typeof room>[],
  });
  rerender([room(71)]);
  expect(result.current.avatarUrls).toEqual({ 71: url });
  await tick(0);
  expect(result.current.avatarUrls[71]).toBe(updated);
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ 71: { uid: 71, url: updated } });
  rerender([]);
  expect(localStorage.getItem(key)).toBeNull();
});

test("rejects unrelated hosts and drops a cached avatar if the room changes owner", async () => {
  const url = "https://i2.hdslb.com/old.jpg";
  localStorage.setItem("drift-saved-room-avatars-v1", JSON.stringify({
    73: { uid: 73, url }, 74: { uid: 74, url: "https://i2.hdslb.com.example.org/face.jpg" },
  }));
  mockIPC((cmd) => cmd === "get_saved_room_details" ? { 73: { ...info, uid: 75 } } : null);
  const { result } = renderHook(() => useSavedRoomDetails([room(73), room(74)]));
  expect(result.current.avatarUrls).toEqual({ 73: url });
  await tick(0);
  expect(result.current.avatarUrls).toEqual({ 73: null, 74: null });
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

test("keeps temporary details and avatars out of saved room updates and storage", async () => {
  const onLoaded = vi.fn();
  const url = "https://i2.hdslb.com/avatar.jpg";
  mockIPC((command) => command === "get_saved_room_details"
    ? { 81: { ...info, uid: 81 }, 82: { ...info, uid: 82 } } : url);
  const { result } = renderHook(() => useSavedRoomDetails([room(81)], onLoaded, [82, 83]));
  await tick(0);
  expect(result.current.avatarUrls[82]).toBe(url);
  expect(result.current.incomplete).toBe(false);
  expect(onLoaded).toHaveBeenCalledWith({ 81: { ...info, uid: 81 } });
  expect(JSON.parse(localStorage.getItem("drift-saved-room-avatars-v1")!)).toEqual({ 81: { uid: 81, url } });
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
