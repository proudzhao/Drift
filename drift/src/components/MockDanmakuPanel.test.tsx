import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { initialMock, manualMockMessage, randomKind } from "../data/mockDanmaku";
import { MockDanmakuPanel } from "./MockDanmakuPanel";

vi.mock("../utils/giftIcons", () => ({ lookupGiftIcon: vi.fn(async () => undefined) }));
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

test("normalizes weights, disables empty mixes and changes presets", () => {
  const onAction = vi.fn();
  render(<MockDanmakuPanel state={initialMock} onAction={onAction} />);
  expect(screen.getByText("0.1%")).toBeVisible();
  fill("模拟场景", "纯文字");
  fill("普通弹幕权重", "0");
  expect(screen.getByRole("button", { name: "启动 Mock" })).toBeDisabled();
  fill("礼物权重", "0.5");
  expect(screen.getByText("100%")).toBeVisible();
  click("30 秒");
  expect(onAction).toHaveBeenLastCalledWith({ settings: expect.objectContaining({ duration: 30, scene: "自定义" }) });
  click("启动 Mock");
  expect(onAction).toHaveBeenLastCalledWith("start");
});

test("sends independent drafts, repeats the last request and clears the screen", () => {
  const onAction = vi.fn();
  render(<MockDanmakuPanel state={{ ...initialMock, active: true }} onAction={onAction} />);
  click("手动发送");
  fill("发送者", "小明");
  fill("文字颜色", "#ffddee");
  fill("弹幕内容", "测试");
  click("发送弹幕");
  expect(onAction).toHaveBeenLastCalledWith({ manual: { kind: "danmaku", text: "测试", color: "#ffddee", user: "小明" } });
  click("礼物");
  fill("搜索礼物", "人气");
  click("×66");
  click("发送礼物");
  expect(onAction).toHaveBeenLastCalledWith({ manual: { kind: "gift", giftId: 34391, count: 66, user: "小明" } });
  click("SC");
  fill("金额 (¥)", "888");
  fill("SC 时长", "5");
  fill("SC 留言", "支持");
  click("发送 SC");
  expect(manualMockMessage(onAction.mock.lastCall![0].manual)).toMatchObject({ superChatPrice: 888, superChatDuration: 5, text: "支持", superChatColor: "#e09544" });
  click("上舰");
  click("总督");
  click("模拟上舰");
  click("舰长");
  click("重复上次");
  expect(onAction).toHaveBeenLastCalledWith({ manual: { kind: "guard", user: "小明", level: 1 } });
  click("清屏");
  expect(onAction).toHaveBeenLastCalledWith("clear");
  click("自动模拟");
  click("停止 Mock");
  expect(onAction).toHaveBeenLastCalledWith("stop");
});

test("draws by cumulative weights, skipping zero weights", () => {
  const random = vi.spyOn(Math, "random");
  try {
    const weights = { danmaku: 0, gift: 1.5, guard: 0.5, super_chat: 0 };
    random.mockReturnValueOnce(0).mockReturnValueOnce(0.75);
    expect(randomKind(weights)).toBe("gift");
    expect(randomKind(weights)).toBe("guard");
  } finally { random.mockRestore(); }
});
