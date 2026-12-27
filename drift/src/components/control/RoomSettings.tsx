import { useState } from "react";
import { Archive, BookmarkPlus, CircleHelp, FolderOpen, Hash, Link2, ListChecks, RefreshCw } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useSavedRoomDetails, type SavedRoomDetails } from "../../hooks/control/useSavedRoomDetails";
import { findRoomSession } from "../../hooks/control/useRoomConnections";
import { filterSavedRooms, savedRoomAnchorName } from "../../hooks/control/useSavedRooms";
import type { AppConfig, SavedRoom } from "../../types/config";
import type { RoomSessionSnapshot } from "../../types/roomSession";
import type { DanmakuRecordingStatus } from "../../types/recording";
import { Button, Input, IconButton, Toggle } from "../ui";
import { RoomSessionList } from "./RoomSessionList";
import { SavedRoomGroupControls } from "./SavedRoomGroupControls";
import { SavedRoomList, type EditingSavedRoom } from "./SavedRoomList";
import {
  SettingsPage,
  SettingsSection,
  StatusBanner,
  StatusDot,
  type StatusTone,
} from "./settings-ui";

type RoomSettingsProps = {
  commandErrors: Record<string, string>;
  config: AppConfig;
  draftRoomId: string;
  editingSavedRoom: EditingSavedRoom | null;
  onConnectDraftRoom: () => void | Promise<void>;
  onConnectSavedRoom: (room: SavedRoom) => void | Promise<void>;
  onConnectSelectedRooms: () => void | Promise<void>;
  onCreateGroup: (name: string) => Promise<boolean>;
  onDeleteGroup: (groupId: string) => Promise<boolean>;
  onDeleteRoom: (roomId: string) => void;
  onDisconnectSession: (sessionId: string) => void | Promise<void>;
  onEditRoomChange: (room: EditingSavedRoom) => void;
  onGroupChange: (groupId: string) => void;
  onOpenRecordingDir: () => void | Promise<void>;
  onRecordingEnabledChange: (enabled: boolean) => void | Promise<void>;
  onRenameGroup: (groupId: string, name: string) => Promise<boolean>;
  onRetryRecording: () => void | Promise<void>;
  onRetrySession: (session: RoomSessionSnapshot) => void | Promise<void>;
  onRoomIdChange: (roomId: string) => void;
  onRoomSelected: (savedRoomId: string, selected: boolean) => void | Promise<void>;
  onRoomDetailsLoaded?: (details: Record<number, SavedRoomDetails>) => void;
  onSaveCurrentRoom: (anchorName?: string) => void;
  onSaveEditedRoom: () => void;
  onSaveTemporaryRoom: (session: RoomSessionSnapshot) => void | Promise<void>;
  onSearchQueryChange: (query: string) => void;
  onStartEditRoom: (room: SavedRoom) => void;
  onStopEditRoom: () => void;
  recordingCommandError: string;
  recordingStatus: DanmakuRecordingStatus;
  savedRoomError: string;
  savedRoomSearchQuery: string;
  selectedGroupId: string;
  selectedSavedRoomIds: Set<string>;
  selectionError: string;
  sessions: RoomSessionSnapshot[];
  snapshotError: string;
  temporarySessions: RoomSessionSnapshot[];
};

export function RoomSettings({
  commandErrors,
  config,
  draftRoomId,
  editingSavedRoom,
  onConnectDraftRoom,
  onConnectSavedRoom,
  onConnectSelectedRooms,
  onCreateGroup,
  onDeleteGroup,
  onDeleteRoom,
  onDisconnectSession,
  onEditRoomChange,
  onGroupChange,
  onOpenRecordingDir,
  onRecordingEnabledChange,
  onRenameGroup,
  onRetryRecording,
  onRetrySession,
  onRoomIdChange,
  onRoomSelected,
  onRoomDetailsLoaded,
  onSaveCurrentRoom,
  onSaveEditedRoom,
  onSaveTemporaryRoom,
  onSearchQueryChange,
  onStartEditRoom,
  onStopEditRoom,
  recordingCommandError,
  recordingStatus,
  savedRoomError,
  savedRoomSearchQuery,
  selectedGroupId,
  selectedSavedRoomIds,
  selectionError,
  sessions,
  snapshotError,
  temporarySessions,
}: RoomSettingsProps) {
  const [selecting, setSelecting] = useState(false);
  const selectedCount = selectedSavedRoomIds.size;
  const { details, avatarUrls, refreshing, incomplete, refresh } = useSavedRoomDetails(
    config.savedRooms, onRoomDetailsLoaded,
    temporarySessions.map((session) => session.roomId ?? session.requestedRoomId),
  );
  const filteredSavedRooms = filterSavedRooms(
    config.savedRooms, selectedGroupId, savedRoomSearchQuery, details,
  );

  return (
    <SettingsPage className="mist-rooms">
      <section aria-label="连接" className="grid min-w-0 gap-2">
        <form
          className="mist-connect flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (draftRoomId.trim()) void onConnectDraftRoom();
          }}
        >
          <div className="mist-room-input flex min-w-0 flex-1 items-center">
            <Hash aria-hidden="true" size={16} />
            <Input
              aria-label="房间号"
              id="control-room-id"
              inputMode="numeric"
              onChange={(event) => onRoomIdChange(event.currentTarget.value)}
              placeholder="输入房间号"
              value={draftRoomId}
            />
            <IconButton
              aria-label="如何获取房间号"
              onClick={() => invoke("open_help_window")}
              size="sm"
              title="如何获取房间号"
            >
              <CircleHelp aria-hidden="true" size={15} />
            </IconButton>
            <IconButton
              aria-label="保存当前直播间"
              disabled={!draftRoomId.trim()}
              onClick={() => {
                const session = findRoomSession({ roomId: draftRoomId }, sessions);
                onSaveCurrentRoom(savedRoomAnchorName(session?.anchorName)
                  ?? details[Number(draftRoomId)]?.uname);
              }}
              size="sm"
              title="保存当前直播间"
            >
              <BookmarkPlus aria-hidden="true" size={16} />
            </IconButton>
          </div>
          <Button disabled={!draftRoomId.trim()} type="submit" variant="primary">
            <Link2 aria-hidden="true" size={16} />连接
          </Button>
        </form>
        {sessions.some((session) => session.status !== "connected") ? (
          <div className="text-xs text-[var(--drift-ui-muted)]">
            {roomSessionSummary(sessions)}
          </div>
        ) : null}
        {snapshotError || commandErrors.draft || commandErrors.all ? (
          <div className="grid gap-2">
            {snapshotError ? (
              <StatusBanner
                description={snapshotError}
                title="房间会话状态不可用"
                tone="danger"
              />
            ) : null}
            {commandErrors.draft ? (
              <StatusBanner
                description={commandErrors.draft}
                title="临时房间连接失败"
                tone="danger"
              />
            ) : null}
            {commandErrors.all ? (
              <StatusBanner
                description={commandErrors.all}
                title="全部断开失败"
                tone="danger"
              />
            ) : null}
          </div>
        ) : null}
      </section>

      {temporarySessions.length > 0 ? (
        <SettingsSection
          description="未匹配当前常用直播间，只保留到本次运行结束"
          title="临时连接"
        >
          <RoomSessionList
            avatarUrls={avatarUrls}
            commandErrors={commandErrors}
            details={details}
            onDisconnectSession={onDisconnectSession}
            onRetrySession={onRetrySession}
            onSaveRoom={onSaveTemporaryRoom}
            sessions={temporarySessions}
          />
        </SettingsSection>
      ) : null}

      <section aria-label="常用直播间" className="grid min-w-0">
        <SavedRoomGroupControls
          heading={
            <div className="flex items-baseline gap-2">
              <h2 className="m-0 text-[15px] font-semibold">常用直播间</h2>
              <span className="text-xs text-[var(--drift-ui-muted)]">{filteredSavedRooms.length}</span>
            </div>
          }
          actions={
            <div className="flex items-center gap-1">
              <IconButton
                aria-label="刷新直播状态"
                disabled={refreshing || !config.savedRooms.length}
                onClick={refresh}
                size="sm"
                title="刷新直播状态（每分钟自动刷新）"
              >
                <RefreshCw aria-hidden="true" className={refreshing ? "motion-safe:animate-spin" : ""} size={15} />
              </IconButton>
              <Button
                aria-pressed={selecting}
                onClick={() => setSelecting(!selecting)}
                size="sm"
                variant="ghost"
              >
                <ListChecks aria-hidden="true" size={16} />
                {selecting ? "完成" : "多选"}
              </Button>
            </div>
          }
          groups={config.savedRoomGroups}
          onCreateGroup={onCreateGroup}
          onDeleteGroup={onDeleteGroup}
          onRenameGroup={onRenameGroup}
          onSearchQueryChange={onSearchQueryChange}
          onSelectedGroupChange={onGroupChange}
          searchQuery={savedRoomSearchQuery}
          selectedGroupId={selectedGroupId}
        />
        {selecting || selectedCount > 0 ? (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-drift bg-drift-raised px-3 py-1.5 text-xs">
            <span>已选 {selectedCount}/5</span>
            <Button
              disabled={!selectedCount}
              onClick={onConnectSelectedRooms}
              size="sm"
              variant="primary"
            >
              连接已选房间
            </Button>
          </div>
        ) : null}
        {savedRoomError || selectionError ? (
          <StatusBanner
            description={savedRoomError || selectionError}
            title="常用直播间操作失败"
            tone="danger"
          />
        ) : null}
        {incomplete ? (
          <span className="mt-2 text-xs text-[var(--drift-ui-muted)]" role="status">
            部分直播状态未能更新，将自动重试
          </span>
        ) : null}
        <SavedRoomList
          avatarUrls={avatarUrls}
          commandErrors={commandErrors}
          details={details}
          editingSavedRoom={editingSavedRoom}
          groups={config.savedRoomGroups}
          onConnectRoom={onConnectSavedRoom}
          onDeleteRoom={onDeleteRoom}
          onDisconnectSession={onDisconnectSession}
          onEditRoomChange={onEditRoomChange}
          onRetrySession={onRetrySession}
          onRoomSelected={onRoomSelected}
          onSaveEditedRoom={onSaveEditedRoom}
          onStartEditRoom={onStartEditRoom}
          onStopEditRoom={onStopEditRoom}
          rooms={filteredSavedRooms}
          selecting={selecting}
          selectedSavedRoomIds={selectedSavedRoomIds}
          sessions={sessions}
        />
      </section>

      <section aria-label="本地记录" className="grid min-w-0 gap-2 rounded-[10px] bg-drift-raised p-3">
        <div className="flex items-center gap-3">
          <Archive aria-hidden="true" className="shrink-0 text-[var(--drift-ui-muted)]" size={18} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="font-semibold">本地记录</strong>
              <StatusDot label={recordingStatusText(recordingStatus)} tone={recordingStatusTone(recordingStatus)} />
            </div>
            <div className="mt-1 text-[11px] text-[var(--drift-ui-muted)]">
              {recordingStatus.activeFiles.length === 0
                ? "开启后，按日期和房间号自动保存弹幕"
                : recordingStatus.activeFiles.map((file) => (
                    <span className="block" key={file.roomId}>{file.fileName}</span>
                  ))}
            </div>
          </div>
          <IconButton aria-label="打开记录目录" onClick={onOpenRecordingDir} title="打开记录目录">
            <FolderOpen aria-hidden="true" size={17} />
          </IconButton>
          <Toggle
            aria-label="记录弹幕"
            checked={recordingStatus.enabled}
            onCheckedChange={onRecordingEnabledChange}
          />
        </div>
        {recordingStatus.state === "error" ? (
          <div className="border-t border-drift-line p-3">
            <StatusBanner
              actions={<Button onClick={onRetryRecording}>重试记录</Button>}
              description={`${recordingStatus.errorMessage || "记录服务暂不可用"}；暂停期间的消息不会补写`}
              title="记录已暂停"
              tone="danger"
            />
          </div>
        ) : null}
        {recordingCommandError ? (
          <div className="border-t border-drift-line p-3">
            <StatusBanner
              description={recordingCommandError}
              title="本地记录操作失败"
              tone="danger"
            />
          </div>
        ) : null}
      </section>
    </SettingsPage>
  );
}

export function RoomConnectionStatus({
  sessions,
  onDisconnectAllRooms,
}: {
  sessions: RoomSessionSnapshot[];
  onDisconnectAllRooms?: () => void | Promise<void>;
}) {
  if (!sessions.length) return <span>尚未连接直播间</span>;
  const connected = sessions.filter((session) => session.status === "connected").length;
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={connected ? "truncate text-[var(--drift-ui-success)]" : "truncate"}>
        已连接 {connected}/5
      </span>
      {onDisconnectAllRooms ? (
        <Button className="shrink-0" onClick={onDisconnectAllRooms} size="sm" variant="ghost">
          全部断开
        </Button>
      ) : null}
    </div>
  );
}

function roomSessionSummary(sessions: RoomSessionSnapshot[]) {
  const labels: Array<[RoomSessionSnapshot["status"], string]> = [
    ["connected", "已连接"],
    ["connecting", "连接中"],
    ["reconnecting", "重连中"],
    ["not_live", "未开播"],
    ["invalid_room", "房间号不存在"],
    ["error", "连接失败"],
    ["disconnected", "已断开"],
  ];
  return labels
    .map(([status, label]) => {
      const count = sessions.filter((session) => session.status === status).length;
      return count > 0 ? `${label} ${count}` : "";
    })
    .filter(Boolean)
    .join(" · ");
}

function recordingStatusText(status: DanmakuRecordingStatus) {
  switch (status.state) {
    case "waiting":
      return "等待连接";
    case "recording":
      return status.activeFiles.length > 1
        ? `记录中 · ${status.activeFiles.length} 个房间`
        : "记录中";
    case "error":
      return "记录已暂停";
    case "disabled":
    default:
      return "关闭";
  }
}

function recordingStatusTone(status: DanmakuRecordingStatus): StatusTone {
  switch (status.state) {
    case "waiting":
      return "signal";
    case "recording":
      return "success";
    case "error":
      return "danger";
    case "disabled":
    default:
      return "neutral";
  }
}
