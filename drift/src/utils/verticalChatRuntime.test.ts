import { describe, expect, it } from "vitest";
import type { QueuedLiveMessage } from "../types/danmaku";
import {
  VERTICAL_QUEUE_HARD_LIMIT,
  VERTICAL_REALTIME_NORMAL_LIMIT,
  enqueueVerticalMessages,
  expireVerticalMessages,
  takeVerticalMessages,
  verticalIntervalMs,
  verticalSpeedMultiplier,
} from "./verticalChatRuntime";

function message(
  id: string,
  patch: Partial<QueuedLiveMessage> = {},
): QueuedLiveMessage {
  return {
    id,
    roomId: 1,
    kind: "danmaku",
    user: "观众",
    text: id,
    attempts: 0,
    queuedAt: 1_000,
    ...patch,
  };
}

describe("vertical FIFO", () => {
  it("takes messages in receive order without promoting protected kinds", () => {
    const queue = [
      message("normal-1"),
      message("sc", { kind: "super_chat" }),
      message("normal-2"),
    ];
    expect(takeVerticalMessages(queue, 3).map((item) => item.id)).toEqual([
      "normal-1",
      "sc",
      "normal-2",
    ]);
  });

  it("drops the oldest normal messages above realtime limit", () => {
    const queue = Array.from(
      { length: VERTICAL_REALTIME_NORMAL_LIMIT },
      (_, index) => message(`normal-${index}`),
    );
    const dropped = enqueueVerticalMessages(
      queue,
      [message("sc", { kind: "super_chat" }), message("new-normal")],
      "realtime",
    );
    expect(dropped).toBe(1);
    expect(queue[0].id).toBe("normal-1");
    expect(queue.some((item) => item.id === "sc")).toBe(true);
  });

  it("uses a final hard limit even for an all-protected queue", () => {
    const queue = Array.from(
      { length: VERTICAL_QUEUE_HARD_LIMIT },
      (_, index) => message(`sc-${index}`, { kind: "super_chat" }),
    );
    expect(
      enqueueVerticalMessages(
        queue,
        [message("latest", { kind: "guard" })],
        "complete",
      ),
    ).toBe(1);
    expect(queue).toHaveLength(VERTICAL_QUEUE_HARD_LIMIT);
    expect(queue[queue.length - 1]?.id).toBe("latest");
  });

  it("expires only stale ordinary rows, preserving protected FIFO at the boundary", () => {
    const queue = [
      message("old"), message("self", { isSelf: true }), message("highlight", { highlighted: true }),
      message("follow", { followedUser: true }), message("sc", { kind: "super_chat" }),
      message("gift", { kind: "gift" }), message("guard", { kind: "guard" }),
      message("fresh", { queuedAt: 1001 }),
    ];
    expect(expireVerticalMessages(queue, 3999)).toBe(0);
    expect(expireVerticalMessages(queue, 4000)).toBe(2);
    expect(queue.map(row => row.id)).toEqual(["self", "follow", "sc", "gift", "guard", "fresh"]);
    expect(expireVerticalMessages(queue, 4000)).toBe(0);
  });

  const pace = {
    density: "medium", policy: "complete", waitingMs: 0, backlog: 16,
    arrivalsPerSecond: 0, visibleRows: 20, previous: 1, elapsedMs: 200,
  } as const;

  it("smoothly tracks inflow and readable space without jumping to the cap", () => {
    const burst = { ...pace, arrivalsPerSecond: 12 };
    const accelerated = verticalSpeedMultiplier(burst);
    expect(accelerated).toBeGreaterThan(verticalSpeedMultiplier(pace));
    expect(accelerated).toBeGreaterThan(verticalSpeedMultiplier({ ...burst, visibleRows: 2 }));
    expect(verticalSpeedMultiplier({ ...burst, elapsedMs: 0 })).toBe(1);
    const slow = verticalSpeedMultiplier({ ...pace, previous: accelerated, backlog: 1 });
    expect(slow).toBeGreaterThan(1);
    expect(slow).toBeLessThan(accelerated);
    expect(verticalSpeedMultiplier({ ...pace, previous: accelerated, backlog: 0 })).toBe(1);
    expect(verticalSpeedMultiplier({ ...pace, previous: 8, waitingMs: 60_000 })).toBe(8);
  });

  it("limits realtime acceleration to late arrivals and caps it at 4x", () => {
    const realtime = { ...pace, policy: "realtime", backlog: 200 } as const;
    expect(verticalSpeedMultiplier({ ...realtime, waitingMs: 1000 })).toBe(1);
    expect(verticalSpeedMultiplier({ ...realtime, waitingMs: 2100 })).toBeGreaterThan(1);
    expect(verticalSpeedMultiplier({ ...realtime, waitingMs: 30_000, previous: 4 })).toBe(4);
  });

  it.each([
    ["low", 500],
    ["medium", 250],
    ["high", 125],
  ] as const)("uses %s density interval %i", (density, base) => {
    expect(verticalIntervalMs(density, 1)).toBe(base);
    expect(verticalIntervalMs(density, 8)).toBe(Math.ceil(base / 8));
  });
});
