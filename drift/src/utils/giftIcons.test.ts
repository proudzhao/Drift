import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { expect, test, vi } from "vitest";
import { lookupGiftIcon } from "./giftIcons";

test("backs off after a catalog error and reuses the next successful lookup", async () => {
  vi.useFakeTimers();
  const url = "https://s1.hdslb.com/flower.png";
  const request = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ 34016: url });
  mockIPC(request);
  try {
    expect(await lookupGiftIcon(34016)).toBeUndefined();
    vi.advanceTimersByTime(59_000);
    expect(await lookupGiftIcon(34391)).toBeUndefined();
    expect(request).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1_000);
    expect(await lookupGiftIcon(34016)).toBe(url);
    expect(await lookupGiftIcon(34016)).toBe(url);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][0]).toBe("get_gift_icons");
  } finally {
    clearMocks();
    vi.useRealTimers();
  }
});
