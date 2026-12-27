import { useState } from "react";
import { RoomAvatarButton, RoomHeadline, useRoomOpener } from "./RoomIdentity";
import { Check, Ellipsis, Pencil, Trash2, X } from "lucide-react";
import {
  UNGROUPED_SAVED_ROOM_GROUP_ID,
  type SavedRoom,
  type SavedRoomGroup,
} from "../../types/config";
import {
  isNetworkSessionActive,
  type RoomSessionSnapshot,
} from "../../types/roomSession";
import { findRoomSession } from "../../hooks/control/useRoomConnections";
import { hasDefaultRoomName, savedRoomAnchorName } from "../../hooks/control/useSavedRooms";
import type { SavedRoomDetails } from "../../hooks/control/useSavedRoomDetails";
import {
  Button,
  IconButton,
  Input,
  Select,
  Tooltip,
  TooltipProvider,
} from "../ui";
import { EmptyState, StatusDot } from "./settings-ui";
import { sessionStatusText, sessionStatusTone } from "./RoomSessionList";

export type EditingSavedRoom = {
  displayName: string;
  groupId: string;
  id: string;
  roomId: string;
};

type SavedRoomListProps = {
  avatarUrls: Record<number, string | null>;
  commandErrors: Record<string, string>;
  details: Record<number, SavedRoomDetails>;
  editingSavedRoom: EditingSavedRoom | null;
  groups: SavedRoomGroup[];
  onConnectRoom: (room: SavedRoom) => void | Promise<void>;
  onDeleteRoom: (roomId: string) => void;
  onDisconnectSession: (sessionId: string) => void | Promise<void>;
  onEditRoomChange: (room: EditingSavedRoom) => void;
  onRetrySession: (session: RoomSessionSnapshot) => void | Promise<void>;
  onRoomSelected: (savedRoomId: string, selected: boolean) => void | Promise<void>;
  onSaveEditedRoom: () => void;
  onStartEditRoom: (room: SavedRoom) => void;
  onStopEditRoom: () => void;
  rooms: SavedRoom[];
  selecting: boolean;
  selectedSavedRoomIds: Set<string>;
  sessions: RoomSessionSnapshot[];
};

export function SavedRoomList({
  avatarUrls,
  commandErrors,
  details,
  editingSavedRoom,
  groups,
  onConnectRoom,
  onDeleteRoom,
  onDisconnectSession,
  onEditRoomChange,
  onRetrySession,
  onRoomSelected,
  onSaveEditedRoom,
  onStartEditRoom,
  onStopEditRoom,
  rooms,
  selecting,
  selectedSavedRoomIds,
  sessions,
}: SavedRoomListProps) {
  const [actionsId, setActionsId] = useState<string | null>(null);
  const { openRoom, openErrorId } = useRoomOpener();
  if (rooms.length === 0) {
    return (
      <EmptyState
        description="输入房间号后可保存到这里。"
        title="暂无常用直播间"
      />
    );
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div className="grid min-w-0 content-start">
        {rooms.map((room) => {
          const isEditing = editingSavedRoom?.id === room.id;
          const expanded = actionsId === room.id;
          const info = details[Number(room.roomId)];
          const session = findRoomSession(room, sessions);
          const anchor = savedRoomAnchorName(info?.uname) ?? savedRoomAnchorName(session?.anchorName)
            ?? savedRoomAnchorName(room.anchorName);
          const displayName = hasDefaultRoomName(room) ? anchor ?? room.roomId : room.displayName;
          const group = groups.find((group) => group.id === room.groupId);
          const meta = [
            room.roomId,
            group?.name,
            anchor !== displayName && anchor,
          ].filter(Boolean).join(" · ");
          const active = session && isNetworkSessionActive(session.status);
          const commandError =
            commandErrors[room.id] ||
            (session ? commandErrors[session.sessionId] : "") ||
            (openErrorId === room.roomId ? "无法打开直播间，请检查默认浏览器" : "");

          return (
            <div
              className={
                isEditing
                  ? "mist-room-row grid grid-cols-2 items-center gap-2 py-3"
                  : "mist-room-row drift-theme-transition flex items-center gap-2.5 py-2"
              }
              key={room.id}
            >
              {isEditing && editingSavedRoom ? (
                <>
                  <Input
                    aria-label="直播间名称"
                    inputSize="sm"
                    onChange={(event) =>
                      onEditRoomChange({
                        ...editingSavedRoom,
                        displayName: event.currentTarget.value,
                      })
                    }
                    value={editingSavedRoom.displayName}
                  />
                  <Input
                    aria-label="房间号"
                    inputSize="sm"
                    inputMode="numeric"
                    onChange={(event) =>
                      onEditRoomChange({
                        ...editingSavedRoom,
                        roomId: event.currentTarget.value,
                      })
                    }
                    value={editingSavedRoom.roomId}
                  />
                  <Select
                    aria-label="分组"
                    onChange={(event) =>
                      onEditRoomChange({
                        ...editingSavedRoom,
                        groupId: event.currentTarget.value,
                      })
                    }
                    selectSize="sm"
                    value={editingSavedRoom.groupId}
                  >
                    <option value={UNGROUPED_SAVED_ROOM_GROUP_ID}>不分组</option>
                    {groups.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.name}
                      </option>
                    ))}
                  </Select>
                  <div className="flex items-center justify-end gap-1">
                    <Tooltip content="保存">
                      <IconButton
                        aria-label="保存"
                        onClick={onSaveEditedRoom}
                        size="sm"
                        variant="primary"
                      >
                        <Check aria-hidden="true" size={14} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip content="取消">
                      <IconButton
                        aria-label="取消"
                        onClick={onStopEditRoom}
                        size="sm"
                      >
                        <X aria-hidden="true" size={14} />
                      </IconButton>
                    </Tooltip>
                  </div>
                </>
              ) : (
                <>
                  {selecting ? (
                    <input
                      aria-label={`加入多房间 ${displayName}`}
                      checked={selectedSavedRoomIds.has(room.id)}
                      className="m-0 size-4 shrink-0 cursor-pointer accent-drift-signal"
                      onChange={(event) => void onRoomSelected(room.id, event.currentTarget.checked)}
                      type="checkbox"
                    />
                  ) : (
                    <RoomAvatarButton
                      name={anchor || displayName}
                      openRoom={openRoom}
                      roomId={room.roomId}
                      url={avatarUrls[Number(room.roomId)]}
                    />
                  )}
                  <div className="grid min-w-0 flex-1 grid-cols-1 gap-1">
                    <RoomHeadline name={displayName} title={info?.title}>
                      <LiveBadge info={info} />
                    </RoomHeadline>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[11px] text-[var(--drift-ui-muted)]" title={meta}>
                        {meta}
                      </span>
                      {session ? (
                        <StatusDot
                          className="mist-room-status"
                          label={session.status === "not_live" ? "未连接" : sessionStatusText(session)}
                          tone={sessionStatusTone(session.status)}
                        />
                      ) : null}
                    </div>
                    {commandError ? (
                      <span
                        className="drift-theme-transition text-[9px] text-[var(--drift-ui-danger)]"
                        role="alert"
                      >
                        {commandError}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {expanded ? (
                      <>
                        <IconButton
                          aria-label="修改"
                          title="修改"
                          onClick={() => {
                            setActionsId(null);
                            onStartEditRoom({ ...room, displayName });
                          }}
                          size="sm"
                        >
                          <Pencil aria-hidden="true" size={14} />
                        </IconButton>
                        <IconButton
                          aria-label="删除"
                          title="删除"
                          onClick={() => {
                            setActionsId(null);
                            onDeleteRoom(room.id);
                          }}
                          size="sm"
                          variant="danger"
                        >
                          <Trash2 aria-hidden="true" size={14} />
                        </IconButton>
                      </>
                    ) : active && session ? (
                      <Button
                        aria-label={`断开房间 ${room.roomId}`}
                        onClick={() => void onDisconnectSession(session.sessionId)}
                        size="sm"
                        variant="secondary"
                      >
                        断开
                      </Button>
                    ) : session ? (
                      <Button
                        aria-label={`重试房间 ${room.roomId}`}
                        onClick={() => void onRetrySession(session)}
                        size="sm"
                        variant="primary"
                      >
                        重试
                      </Button>
                    ) : (
                      <Button
                        aria-label={`连接房间 ${room.roomId}`}
                        className="mist-join"
                        onClick={() => void onConnectRoom(room)}
                        size="sm"
                      >
                        连接
                      </Button>
                    )}
                    <IconButton
                      aria-expanded={expanded}
                      aria-label={`更多操作 ${displayName}`}
                      onClick={() => setActionsId(expanded ? null : room.id)}
                      size="sm"
                      title={expanded ? "收起" : "更多操作"}
                    >
                      {expanded ? <X size={16} /> : <Ellipsis size={17} />}
                    </IconButton>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </TooltipProvider>
  );
}

function LiveBadge({ info }: { info?: SavedRoomDetails }) {
  const status = info?.liveStatus;
  const label = status === 1 ? "直播中" : status === 0 ? "未开播" : status === 2 ? "轮播中" : "未知";
  return (
    <span
      className="mist-live-badge shrink-0"
      data-status={status}
      title={info?.stale ? "刷新失败，显示上次状态" : undefined}
    >
      {label}{info?.stale ? " *" : null}
    </span>
  );
}
