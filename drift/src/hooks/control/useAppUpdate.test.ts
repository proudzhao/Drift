import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import type { Channel } from "@tauri-apps/api/core";
import type { DownloadEvent } from "@tauri-apps/plugin-updater";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useAppUpdate } from "./useAppUpdate";

afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
});

test("waits for user action and resets progress on a fresh download attempt", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const install = vi.fn();
  mockIPC((command, args) => {
    if (command === "get_app_version") return { version: "1.2.2" };
    if (command === "check_app_update") return { rid: 12, version: "1.2.3", body: null };
    if (command === "install_app_update") {
      const { rid, onEvent } = args as { rid: number; onEvent: Channel<DownloadEvent> };
      install(rid);
      for (const chunkLength of [80, 100]) {
        onEvent.onmessage({ event: "Started", data: { contentLength: 100 } });
        onEvent.onmessage({ event: "Progress", data: { chunkLength } });
      }
      onEvent.onmessage({ event: "Finished" });
      throw new Error("install failed");
    }
  });
  const { result } = renderHook(() => useAppUpdate({ checkOnStartup: true }));
  await waitFor(() => expect(result.current.state.status).toBe("available"));
  expect(result.current.state.latestVersion).toBe("1.2.3");
  expect(install).not.toHaveBeenCalled();
  await act(() => result.current.installUpdate());
  expect(install).toHaveBeenCalledWith(12);
  expect(result.current.state.downloadedBytes).toBe(100);
  expect(result.current.state.status).toBe("error");
  expect(result.current.state.error).not.toContain("install failed");
});

test("releases the previous update when rechecking and handles total outage", async () => {
  const close = vi.fn();
  let available = true;
  mockIPC((command, args) => {
    if (command === "get_app_version") return { version: "1.2.2" };
    if (command === "plugin:resources|close") close(args);
    if (command === "check_app_update") {
      if (available) return { rid: 42, version: "1.2.3", body: "notes" };
      throw new Error("network error");
    }
  });
  const { result } = renderHook(() => useAppUpdate());
  await act(async () => { await result.current.checkForUpdate(); });
  available = false;
  await act(async () => { await result.current.checkForUpdate(); });
  expect(close).toHaveBeenCalledWith({ rid: 42 });
  expect(result.current.state.status).toBe("error");
  expect(result.current.state.error).toContain("暂时无法获取更新信息");
});
