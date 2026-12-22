import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { expect, test, vi } from "vitest";
import type { SavedRoom, SavedRoomGroup } from "../../types/config";
import type { RoomSessionSnapshot } from "../../types/roomSession";
import type { SavedRoomDetails } from "../../hooks/control/useSavedRoomDetails";
import { SavedRoomList, type EditingSavedRoom } from "./SavedRoomList";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const GROUPS: SavedRoomGroup[] = [
  {
    id: "chat",
    name: "聊天",
    createdAt: "2026-08-17T00:00:00.000Z",
    updatedAt: "2026-08-17T00:00:00.000Z",
  },
];

const ROOM: SavedRoom = {
  id: "room-1",
  roomId: "123456",
  displayName: "深夜电台",
  anchorName: "示例主播",
  groupId: "chat",
  updatedAt: "2026-08-17T00:00:00.000Z",
};

function renderSavedRoomList(
  rooms: SavedRoom[],
  editingSavedRoom: EditingSavedRoom | null = null,
  sessions: RoomSessionSnapshot[] = [],
  details: Record<number, SavedRoomDetails> = {},
  selecting = !Object.keys(details).length,
) {
  const callbacks = {
    onConnectRoom: vi.fn(),
    onDeleteRoom: vi.fn(),
    onDisconnectSession: vi.fn(),
    onEditRoomChange: vi.fn(),
    onRetrySession: vi.fn(),
    onRoomSelected: vi.fn(),
    onSaveEditedRoom: vi.fn(),
    onStartEditRoom: vi.fn(),
    onStopEditRoom: vi.fn(),
  };

  render(
    <SavedRoomList
      avatarUrls={{ 123456: "https://i2.hdslb.com/face.jpg" }}
      details={details}
      editingSavedRoom={editingSavedRoom}
      groups={GROUPS}
      commandErrors={{}}
      rooms={rooms}
      selecting={selecting}
      selectedSavedRoomIds={new Set()}
      sessions={sessions}
      {...callbacks}
    />,
  );

  return callbacks;
}

test.each(["", "房间 123456"])("resolves default name '%s' for display and editing", async (displayName) => {
  const user = userEvent.setup();
  const { onStartEditRoom } = renderSavedRoomList([{ ...ROOM, displayName }], null, [], {
    123456: { uid: 42, title: "今晚的歌单", uname: "新昵称", liveStatus: 0 },
  });
  expect(screen.getByText("新昵称")).toBeVisible();
  expect(screen.getByText("123456 · 聊天")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "更多操作 新昵称" }));
  await user.click(screen.getByRole("button", { name: "修改" }));
  expect(onStartEditRoom).toHaveBeenCalledWith({ ...ROOM, displayName: "新昵称" });
});

test("renders the migrated empty state", () => {
  renderSavedRoomList([]);

  expect(screen.getByText("暂无常用直播间")).toBeVisible();
  expect(screen.getByText("输入房间号后可保存到这里。")).toBeVisible();
});

test.each([[1, "直播中"], [0, "未开播"], [2, "轮播中"], [3, "未知"]] as const)(
  "shows broadcast status %i independently from the connect action", (liveStatus, label) => {
    renderSavedRoomList([ROOM], null, [], {
      123456: { uid: 42, title: "今晚的歌单", uname: "新昵称", liveStatus },
    });
    expect(screen.getByText(label)).toBeVisible();
    expect(screen.getByText("深夜电台")).toBeVisible();
    expect(screen.getByTitle("今晚的歌单")).toBeVisible();
    expect(screen.getByText("123456 · 聊天 · 新昵称")).toBeVisible();
    expect(screen.getByRole("button", { name: "连接房间 123456" })).toBeEnabled();
    const image = screen.getByAltText("新昵称的头像");
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    fireEvent.error(image);
    expect(image).not.toBeInTheDocument();
  },
);

test("uses the cached image before room details arrive without flashing a default avatar", () => {
  renderSavedRoomList([ROOM, { ...ROOM, id: "room-2", roomId: "900", anchorName: "另一位主播" }], null, [], {}, false);
  expect(screen.getByAltText("示例主播的头像")).toHaveAttribute("src", "https://i2.hdslb.com/face.jpg");
  expect(screen.getByRole("button", { name: "在浏览器打开另一位主播的直播间" })).toBeEmptyDOMElement();
});

test("opens the room from the avatar or its fallback without connecting or selecting", async () => {
  const user = userEvent.setup();
  const callbacks = renderSavedRoomList([ROOM], null, [], {
    123456: { uid: 42, title: "今晚的歌单", uname: "新昵称", liveStatus: 0 },
  });
  const image = screen.getByAltText("新昵称的头像");
  await user.click(image);
  expect(openUrl).toHaveBeenCalledWith("https://live.bilibili.com/123456");
  fireEvent.error(image);
  vi.mocked(openUrl).mockRejectedValueOnce(new Error("no browser"));
  await user.click(screen.getByRole("button", { name: "在浏览器打开新昵称的直播间" }));
  expect(screen.getByRole("alert")).toHaveTextContent("无法打开直播间");
  expect(callbacks.onConnectRoom).not.toHaveBeenCalled();
  expect(callbacks.onRoomSelected).not.toHaveBeenCalled();
});

test("selects without connecting and keeps connect, edit, and delete callbacks", async () => {
  const user = userEvent.setup();
  const callbacks = renderSavedRoomList([ROOM]);
  expect(screen.queryByRole("button", { name: /在浏览器打开/ })).not.toBeInTheDocument();

  const more = screen.getByRole("button", { name: "更多操作 深夜电台" });
  expect(more).toHaveAttribute("aria-expanded", "false");
  await user.click(
    screen.getByRole("checkbox", { name: "加入多房间 深夜电台" }),
  );
  expect(callbacks.onConnectRoom).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "连接房间 123456" }));
  await user.click(more);
  expect(more).toHaveAttribute("aria-expanded", "true");
  await user.click(screen.getByRole("button", { name: "修改" }));
  await user.click(more);
  await user.click(screen.getByRole("button", { name: "删除" }));

  expect(callbacks.onRoomSelected).toHaveBeenCalledWith("room-1", true);
  expect(callbacks.onConnectRoom).toHaveBeenCalledWith(ROOM);
  expect(callbacks.onStartEditRoom).toHaveBeenCalledWith(ROOM);
  expect(callbacks.onDeleteRoom).toHaveBeenCalledWith("room-1");
});

test("shows matching session state and the appropriate row action", async () => {
  const user = userEvent.setup();
  const connected: RoomSessionSnapshot = {
    sessionId: "s-1",
    requestedRoomId: 123456,
    roomId: 123456,
    status: "connected",
    message: "已连接",
  };
  const callbacks = renderSavedRoomList([ROOM], null, [connected]);

  expect(screen.getByText("已连接")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "连接房间 123456" }),
  ).toBeNull();
  await user.click(
    screen.getByRole("button", { name: "断开房间 123456" }),
  );

  expect(callbacks.onDisconnectSession).toHaveBeenCalledWith("s-1");
});

test("keeps edited room fields and save or cancel actions", async () => {
  const user = userEvent.setup();
  const editingSavedRoom: EditingSavedRoom = {
    displayName: "深夜电台",
    groupId: "chat",
    id: "room-1",
    roomId: "123456",
  };
  const callbacks = renderSavedRoomList([ROOM], editingSavedRoom);

  fireEvent.change(screen.getByRole("textbox", { name: "直播间名称" }), {
    target: { value: "午夜电台" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "房间号" }), {
    target: { value: "654321" },
  });
  await user.click(screen.getByRole("button", { name: "保存" }));
  await user.click(screen.getByRole("button", { name: "取消" }));

  expect(callbacks.onEditRoomChange).toHaveBeenCalledWith({
    ...editingSavedRoom,
    displayName: "午夜电台",
  });
  expect(callbacks.onEditRoomChange).toHaveBeenCalledWith({
    ...editingSavedRoom,
    roomId: "654321",
  });
  expect(callbacks.onSaveEditedRoom).toHaveBeenCalledOnce();
  expect(callbacks.onStopEditRoom).toHaveBeenCalledOnce();
});
