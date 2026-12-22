import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { DEFAULT_APP_CONFIG, type AppConfig } from "../../types/config";
import type { AppConfigUpdater } from "./useControlConfig";
import { useSavedRoomDetails } from "./useSavedRoomDetails";
import { useSavedRooms } from "./useSavedRooms";

afterEach(clearMocks);

test("an unconnected room gets its saved name from the normal list refresh", async () => {
  const lookup = vi.fn(() => ({
    98: { uid: 51, uname: "夜间电台", title: "今晚的歌", liveStatus: 0 },
  }));
  mockIPC((command) => command === "get_saved_room_details" ? lookup() : null);
  const { result } = renderHook(() => {
    const [config, setConfig] = useState(DEFAULT_APP_CONFIG);
    const rooms = useSavedRooms({
      config, draftRoomId: "98", saveConfig: async (update) => setConfig(update),
    });
    useSavedRoomDetails(config.savedRooms, rooms.fillSavedRoomNames);
    return { config, save: rooms.saveCurrentRoom };
  });
  await act(() => result.current.save());
  await waitFor(() => expect(result.current.config.savedRooms[0]).toMatchObject({
    roomId: "98", displayName: "夜间电台", anchorName: "夜间电台",
  }));
  expect(lookup).toHaveBeenCalledOnce();
});

test("draft saves fill a missing name once without replacing a concurrent rename", async () => {
  const saveConfig = vi.fn(async (_updater: AppConfigUpdater) => undefined);
  const { result, rerender } = renderHook((config: AppConfig) =>
    useSavedRooms({ config, draftRoomId: " 77 ", saveConfig }),
    { initialProps: DEFAULT_APP_CONFIG },
  );
  await act(() => result.current.saveCurrentRoom());
  const saved = saveConfig.mock.calls[0][0](DEFAULT_APP_CONFIG);
  rerender(saved);
  const info = { uid: 25, uname: " 小主播 ", liveStatus: 0, title: "标题" };
  await act(() => result.current.fillSavedRoomNames({ 77: { ...info, stale: true } }));
  await act(() => result.current.fillSavedRoomNames({ 77: { ...info, uname: "未知" } }));
  expect(saveConfig).toHaveBeenCalledOnce();
  await act(() => result.current.fillSavedRoomNames({ 77: info }));
  const fill = saveConfig.mock.calls[1][0];
  const filled = fill(saved);
  expect(filled.savedRooms[0]).toMatchObject({ displayName: "小主播", anchorName: "小主播" });
  const custom = { ...saved.savedRooms[0], displayName: "自定义" };
  expect(fill({ ...saved, savedRooms: [custom] }).savedRooms[0]).toEqual(custom);
  rerender(filled);
  await act(() => result.current.fillSavedRoomNames({ 77: info }));
  expect(saveConfig).toHaveBeenCalledTimes(2);
});

test("saving a temporary room does not select it", async () => {
  const config: AppConfig = {
    ...DEFAULT_APP_CONFIG,
    selectedSavedRoomIds: ["existing"],
  };
  const saveConfig = vi.fn(async (_updater: AppConfigUpdater) => undefined);
  const { result } = renderHook(() =>
    useSavedRooms({
      config,
      draftRoomId: "",
      saveConfig,
    }),
  );

  await act(() => result.current.saveRoom("9", "临时主播"));

  const updater = saveConfig.mock.calls[0][0];
  const next = updater(config);
  expect(next.savedRooms[0]).toMatchObject({
    roomId: "9",
    displayName: "临时主播",
    anchorName: "临时主播",
  });
  expect(next.selectedSavedRoomIds).toEqual(["existing"]);
});
