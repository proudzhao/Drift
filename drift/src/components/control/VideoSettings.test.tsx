import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import { VideoSettings } from "./VideoSettings";

afterEach(clearMocks);

const folder = "/tmp/drift-test/Library/Application Support/com.proudzhao.drift/chrome-extension";

test("describes anonymous and signed-in video loading", async () => {
  mockIPC(() => ({ folder, registered: true, files: "ready" }));
  const view = render(<VideoSettings />);
  expect(await screen.findByText(/当前匿名获取/)).toBeVisible();
  expect(await screen.findByText(/关闭网页不会断开/)).toBeVisible();
  view.rerender(<VideoSettings loggedIn />);
  expect(screen.getByText(/优先使用 Drift/)).toBeVisible();
});

test("only repairs a stale registration after an explicit click", async () => {
  const user = userEvent.setup();
  const actions: string[] = [];
  mockIPC((_, payload) => {
    const { action } = payload as { action: string };
    actions.push(action);
    return { folder, registered: action === "repair", canRepair: action === "status", files: "ready" };
  });
  render(<VideoSettings />);
  const repair = await screen.findByRole("button", { name: "重新注册助手" });
  expect(screen.getByText(/原位置找不到 Drift/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "启用助手" })).toBeNull();
  expect(actions).toEqual(["status"]);
  await user.click(repair);
  expect(await screen.findByText("已注册")).toBeVisible();
  expect(screen.getByText(/扩展文件未更改/)).toBeVisible();
  expect(actions).toEqual(["status", "repair"]);
});

test("requires a fresh check if the previous installation returns", async () => {
  const user = userEvent.setup();
  mockIPC((_, payload) => {
    if ((payload as { action: string }).action === "repair") throw new Error("安装冲突");
    return { folder, registered: false, canRepair: true, files: "ready" };
  });
  render(<VideoSettings />);
  await user.click(await screen.findByRole("button", { name: "重新注册助手" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("安装冲突");
  expect(screen.queryByRole("button", { name: "重新注册助手" })).toBeNull();
  expect(screen.getByRole("button", { name: "重新检查" })).toBeEnabled();
});

test("registers, opens and unregisters without claiming Chrome has loaded the extension", async () => {
  const user = userEvent.setup();
  const actions: string[] = [];
  mockIPC((command, payload) => {
    expect(command).toBe("chrome_video_setup");
    const { action } = payload as { action: string };
    actions.push(action);
    return { folder, registered: action === "enable" || action === "openFolder", files: action === "status" ? "missing" : "ready" };
  });
  render(<VideoSettings />);
  expect(await screen.findByText("未注册")).toBeVisible();
  expect(screen.getByText(/⌘⇧G/)).toBeVisible();
  expect(screen.getByRole("button", { name: "打开扩展目录" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "启用助手" }));
  expect(await screen.findByText("已注册")).toBeVisible();
  expect(screen.getByText(/扩展是否已加载请在 Chrome 中确认/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "复制路径" }));
  expect(await navigator.clipboard.readText()).toBe(folder);
  await user.click(screen.getByRole("button", { name: "打开扩展目录" }));
  await user.click(screen.getByRole("button", { name: "取消注册" }));
  expect(await screen.findByText("未注册")).toBeVisible();
  expect(screen.getByText("已就绪")).toBeVisible();
  expect(actions).toEqual(["status", "enable", "openFolder", "unregister"]);
});

test("shows Windows folder instructions and copies the complete local path", async () => {
  const user = userEvent.setup();
  const path = String.raw`C:\Users\测试 用户\AppData\Local\com.proudzhao.drift\chrome-extension`;
  mockIPC(() => ({ folder: path, registered: true, files: "ready" }));
  render(<VideoSettings />);
  expect(await screen.findByText(/地址栏并按回车/)).toBeVisible();
  expect(screen.queryByText(/⌘⇧G/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "复制路径" }));
  expect(await navigator.clipboard.readText()).toBe(path);
});

test("allows a registered user to update files and prompts for a browser reload", async () => {
  const user = userEvent.setup();
  mockIPC((_, payload) => ({
    folder, registered: true, files: (payload as {action: string}).action === "enable" ? "ready" : "outdated",
  }));
  render(<VideoSettings />);
  await user.click(await screen.findByRole("button", { name: "更新扩展文件" }));
  expect(await screen.findByText(/请在 Chrome 中重新加载扩展/)).toBeVisible();
  expect(screen.getByRole("button", { name: "打开扩展目录" })).toBeEnabled();
});

test("does not offer to overwrite conflicting files", async () => {
  mockIPC(() => ({ folder, registered: false, files: "conflict" }));
  render(<VideoSettings />);
  expect(await screen.findByRole("button", { name: "启用助手" })).toBeDisabled();
  expect(screen.getByText(/请先备份/)).toBeVisible();
});

test("can retry failed checks and does not offer setup on unsupported builds", async () => {
  const user = userEvent.setup();
  let failed = false;
  mockIPC(() => {
    if (failed) return null;
    failed = true;
    throw new Error("注册冲突");
  });
  render(<VideoSettings />);
  expect(await screen.findByRole("alert")).toHaveTextContent("注册冲突");
  await user.click(screen.getByRole("button", { name: "重新检查" }));
  expect(await screen.findByText("当前版本不支持视频弹幕")).toBeVisible();
  expect(screen.queryByRole("button", { name: "启用助手" })).toBeNull();
});
