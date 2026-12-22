import { useEffect, useState } from "react";
import type { SavedRoomDetails } from "./useSavedRoomDetails";
import type { EditingSavedRoom } from "../../components/control/SavedRoomList";
import {
  ALL_SAVED_ROOM_GROUP_ID,
  UNGROUPED_SAVED_ROOM_GROUP_ID,
  type AppConfig,
  type SavedRoomGroup,
  type SavedRoom,
} from "../../types/config";
import type { AppConfigUpdater } from "./useControlConfig";

type UseSavedRoomsParams = {
  config: AppConfig;
  draftRoomId: string;
  saveConfig: (updater: AppConfigUpdater) => Promise<void>;
};

export function useSavedRooms({
  config,
  draftRoomId,
  saveConfig,
}: UseSavedRoomsParams) {
  const [editingSavedRoom, setEditingSavedRoom] =
    useState<EditingSavedRoom | null>(null);
  const [savedRoomError, setSavedRoomError] = useState("");
  const [selectedSavedRoomGroupId, setSelectedSavedRoomGroupId] = useState(
    ALL_SAVED_ROOM_GROUP_ID,
  );
  const [savedRoomSearchQuery, setSavedRoomSearchQuery] = useState("");

  useEffect(() => {
    if (
      selectedSavedRoomGroupId !== ALL_SAVED_ROOM_GROUP_ID &&
      !config.savedRoomGroups.some(
        (group) => group.id === selectedSavedRoomGroupId,
      )
    ) {
      setSelectedSavedRoomGroupId(ALL_SAVED_ROOM_GROUP_ID);
    }
  }, [config.savedRoomGroups, selectedSavedRoomGroupId]);

  async function saveCurrentRoom(anchorName?: string) {
    await saveRoom(draftRoomId, anchorName);
  }

  async function saveRoom(roomId: string, anchorName?: string) {
    roomId = roomId.trim();
    if (!isValidRoomId(roomId)) {
      setSavedRoomError("请输入有效的直播间房间号");
      return;
    }

    setSavedRoomError("");
    const now = new Date().toISOString();
    const roomName = savedRoomAnchorName(anchorName);
    await saveConfig((current) => {
      const existingRoom = current.savedRooms.find(
        (room) => room.roomId === roomId,
      );
      const targetGroupId = resolveDefaultSaveGroupId(
        current,
        selectedSavedRoomGroupId,
      );
      const savedRooms = existingRoom
        ? current.savedRooms.map((room) =>
            room.id === existingRoom.id
              ? {
                  ...room,
                  anchorName: roomName || room.anchorName,
                  displayName: hasDefaultRoomName(room) && roomName
                    ? roomName : room.displayName,
                  updatedAt: now,
                }
              : room,
          )
        : [
            {
              id: createSavedRoomId(),
              roomId,
              displayName: roomName ?? "",
              anchorName: roomName,
              groupId: targetGroupId,
              updatedAt: now,
            },
            ...current.savedRooms,
          ];

      return { ...current, savedRooms };
    });
  }

  async function fillSavedRoomNames(details: Record<number, SavedRoomDetails>) {
    function missingName(room: SavedRoom) {
      if (room.displayName) return;
      const info = details[Number(room.roomId)];
      return !info?.stale ? savedRoomAnchorName(info?.uname) : undefined;
    }
    if (!config.savedRooms.some(missingName)) return;
    try {
      await saveConfig((current) => ({
        ...current,
        savedRooms: current.savedRooms.map((room) => {
          const name = missingName(room);
          return name ? { ...room, displayName: name, anchorName: name } : room;
        }),
      }));
    } catch {
      setSavedRoomError("主播名保存失败，下次刷新时将重试");
    }
  }

  async function deleteSavedRoom(savedRoomId: string) {
    if (editingSavedRoom?.id === savedRoomId) {
      setEditingSavedRoom(null);
    }
    setSavedRoomError("");
    await saveConfig((current) => ({
      ...current,
      savedRooms: current.savedRooms.filter((room) => room.id !== savedRoomId),
      selectedSavedRoomIds: current.selectedSavedRoomIds.filter(
        (roomId) => roomId !== savedRoomId,
      ),
    }));
  }

  function startEditSavedRoom(room: SavedRoom) {
    setSavedRoomError("");
    setEditingSavedRoom({
      id: room.id,
      roomId: room.roomId,
      displayName: room.displayName,
      groupId: resolveTargetGroupId(config, room.groupId),
    });
  }

  async function saveEditedRoom() {
    if (!editingSavedRoom) {
      return;
    }

    const roomId = editingSavedRoom.roomId.trim();
    const displayName = editingSavedRoom.displayName.trim();
    if (!displayName) {
      setSavedRoomError("名称不能为空");
      return;
    }
    if (!isValidRoomId(roomId)) {
      setSavedRoomError("请输入有效的直播间房间号");
      return;
    }
    if (
      config.savedRooms.some(
        (room) => room.id !== editingSavedRoom.id && room.roomId === roomId,
      )
    ) {
      setSavedRoomError("该房间号已在常用直播间中");
      return;
    }

    setSavedRoomError("");
    await saveConfig((current) => ({
      ...current,
      savedRooms: current.savedRooms.map((room) =>
        room.id === editingSavedRoom.id
          ? {
              ...room,
              roomId,
              displayName,
              groupId: resolveTargetGroupId(current, editingSavedRoom.groupId),
              updatedAt: new Date().toISOString(),
            }
          : room,
      ),
    }));
    setEditingSavedRoom(null);
  }

  async function createSavedRoomGroup(name: string) {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setSavedRoomError("分组名称不能为空");
      return false;
    }
    if (hasDuplicateGroupName(config.savedRoomGroups, trimmedName)) {
      setSavedRoomError("分组名称已存在");
      return false;
    }

    const now = new Date().toISOString();
    const group: SavedRoomGroup = {
      id: createSavedRoomGroupId(),
      name: trimmedName,
      createdAt: now,
      updatedAt: now,
    };

    setSavedRoomError("");
    await saveConfig((current) => ({
      ...current,
      savedRoomGroups: [...current.savedRoomGroups, group],
    }));
    setSelectedSavedRoomGroupId(group.id);
    return true;
  }

  async function renameSavedRoomGroup(groupId: string, name: string) {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setSavedRoomError("分组名称不能为空");
      return false;
    }
    if (hasDuplicateGroupName(config.savedRoomGroups, trimmedName, groupId)) {
      setSavedRoomError("分组名称已存在");
      return false;
    }
    if (!config.savedRoomGroups.some((group) => group.id === groupId)) {
      setSavedRoomError("分组不存在");
      return false;
    }

    const now = new Date().toISOString();
    setSavedRoomError("");
    await saveConfig((current) => ({
      ...current,
      savedRoomGroups: current.savedRoomGroups.map((group) =>
        group.id === groupId
          ? { ...group, name: trimmedName, updatedAt: now }
          : group,
      ),
    }));
    return true;
  }

  async function deleteSavedRoomGroup(groupId: string) {
    if (config.savedRoomGroups.length <= 1) {
      setSavedRoomError("至少保留一个分组");
      return false;
    }
    const groupExists = config.savedRoomGroups.some(
      (group) => group.id === groupId,
    );
    if (!groupExists) {
      setSavedRoomError("分组不存在");
      return false;
    }

    setSavedRoomError("");
    await saveConfig((current) => ({
      ...current,
      savedRoomGroups: current.savedRoomGroups.filter(
        (group) => group.id !== groupId,
      ),
      savedRooms: current.savedRooms.map((room) =>
        room.groupId === groupId
          ? { ...room, groupId: UNGROUPED_SAVED_ROOM_GROUP_ID }
          : room,
      ),
    }));
    if (selectedSavedRoomGroupId === groupId) {
      setSelectedSavedRoomGroupId(ALL_SAVED_ROOM_GROUP_ID);
    }
    return true;
  }

  return {
    createSavedRoomGroup,
    deleteSavedRoom,
    deleteSavedRoomGroup,
    editingSavedRoom,
    renameSavedRoomGroup,
    savedRoomError,
    savedRoomSearchQuery,
    fillSavedRoomNames,
    saveCurrentRoom,
    saveRoom,
    saveEditedRoom,
    selectedSavedRoomGroupId,
    setEditingSavedRoom,
    setSavedRoomSearchQuery,
    setSelectedSavedRoomGroupId,
    startEditSavedRoom,
  };
}

export function savedRoomAnchorName(name?: string) {
  const trimmed = name?.trim();
  return trimmed && trimmed !== "未知" ? trimmed : undefined;
}

export function hasDefaultRoomName(room: SavedRoom) {
  return !room.displayName || room.displayName === `房间 ${room.roomId}`;
}

export function filterSavedRooms(
  rooms: SavedRoom[],
  selectedGroupId: string,
  query: string,
  details: Record<number, SavedRoomDetails>,
) {
  const normalizedQuery = query.trim().toLowerCase();

  return rooms.filter((room) => {
    const matchesGroup =
      selectedGroupId === ALL_SAVED_ROOM_GROUP_ID ||
      room.groupId === selectedGroupId;
    if (!matchesGroup) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const name = details[Number(room.roomId)]?.uname;
    return [room.roomId, room.displayName, room.anchorName, name].some(
      (value) => value?.toLowerCase().includes(normalizedQuery),
    );
  });
}

function resolveTargetGroupId(config: AppConfig, groupId: string) {
  if (config.savedRoomGroups.some((group) => group.id === groupId)) {
    return groupId;
  }
  return UNGROUPED_SAVED_ROOM_GROUP_ID;
}

function resolveDefaultSaveGroupId(config: AppConfig, selectedGroupId: string) {
  if (
    selectedGroupId !== ALL_SAVED_ROOM_GROUP_ID &&
    config.savedRoomGroups.some((group) => group.id === selectedGroupId)
  ) {
    return selectedGroupId;
  }

  return UNGROUPED_SAVED_ROOM_GROUP_ID;
}

function hasDuplicateGroupName(
  groups: SavedRoomGroup[],
  name: string,
  ignoredGroupId?: string,
) {
  return groups.some(
    (group) => group.id !== ignoredGroupId && group.name === name,
  );
}

function createSavedRoomGroupId() {
  return `group-${createSavedRoomId()}`;
}

function createSavedRoomId() {
  if ("randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isValidRoomId(roomId: string) {
  const numericRoomId = Number(roomId.trim());
  return Number.isSafeInteger(numericRoomId) && numericRoomId > 0;
}
