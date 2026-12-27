import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SavedRoom } from "../../types/config";

export type SavedRoomDetails = {
  uid: number;
  uname: string;
  title: string;
  liveStatus: number;
  stale?: boolean;
};

type Details = Record<number, SavedRoomDetails>;
const MINUTE = 60_000;
const BATCH_SIZE = 20;
const AVATAR_KEY = "drift-saved-room-avatars-v1";
type AvatarCache = Record<number, { uid: number; url: string }>;

function readAvatars(ids: string): AvatarCache {
  const cached: AvatarCache = {};
  if (!ids) return cached;
  try {
    const stored = JSON.parse(localStorage.getItem(AVATAR_KEY) ?? "{}");
    for (const id of ids.split(",")) {
      const entry = stored?.[id];
      if (!Number.isSafeInteger(entry?.uid) || entry.uid <= 0 || typeof entry.url !== "string") continue;
      let url: URL;
      try {
        url = new URL(entry.url);
      } catch {
        continue;
      }
      if (url.protocol === "https:" && url.hostname.endsWith(".hdslb.com") &&
          !url.port && !url.username && !url.password) {
        cached[Number(id)] = { uid: entry.uid, url: url.href };
      }
    }
  } catch {
    return {};
  }
  return cached;
}

let lastDetails: Details = {};
const avatars = new Map<number, { url?: string; expires: number }>();
const pending = new Map<number, Promise<string | undefined>>();

function loadAvatar(uid: number) {
  const cached = avatars.get(uid);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.url);
  const existing = pending.get(uid);
  if (existing) return existing;

  const request = invoke<string | null>("get_saved_room_avatar", { uid })
    .catch(() => undefined)
    .then((result) => {
      const url = result || cached?.url;
      if (result !== null) {
        avatars.set(uid, { url, expires: Date.now() + (result ? 360 : 5) * MINUTE });
      }
      return url;
    })
    .finally(() => pending.delete(uid));
  pending.set(uid, request);
  return request;
}

function useAvatars(details: Details, ids: string, incomplete: boolean, temporaryIds: number[]) {
  const cached = useMemo(() => readAvatars(ids), [ids]);
  const [urls, setUrls] = useState<Record<number, string | null>>({});
  useEffect(() => {
    const queue = [...new Set(Object.values(details).map((room) => room.uid))];
    let stopped = false;
    async function worker() {
      while (!stopped && !document.hidden && queue.length) {
        const uid = queue.shift()!;
        const url = await loadAvatar(uid) ?? null;
        if (!stopped) {
          setUrls((prev) => prev[uid] === url ? prev : { ...prev, [uid]: url });
        }
      }
    }
    void worker();
    void worker();
    return () => { stopped = true; };
  }, [details]);
  const byRoom: Record<number, string | null> = {};
  const next: AvatarCache = {};
  for (const id of temporaryIds) {
    const info = details[id];
    if (info) byRoom[id] = urls[info.uid];
  }
  for (const id of ids ? ids.split(",").map(Number) : []) {
    const info = details[id];
    const previous = cached[id];
    const uid = info?.uid ?? previous?.uid;
    if (!uid) {
      if (incomplete) byRoom[id] = null;
      continue;
    }
    const url = urls[uid] ?? (previous?.uid === uid ? previous.url : undefined);
    if (url) {
      byRoom[id] = url;
      next[id] = { uid, url };
    } else if (urls[uid] === null) {
      byRoom[id] = null;
    }
  }
  const serialized = JSON.stringify(next);
  const hadRooms = useRef(false);
  useEffect(() => {
    if (!ids && !hadRooms.current) return;
    hadRooms.current = Boolean(ids);
    try {
      if (ids) localStorage.setItem(AVATAR_KEY, serialized);
      else localStorage.removeItem(AVATAR_KEY);
    } catch {
      return;
    }
  }, [ids, serialized]);
  return byRoom;
}

export function useSavedRoomDetails(
  rooms: SavedRoom[],
  onLoaded?: (details: Details) => void,
  temporaryIds: number[] = [],
) {
  const onLoadedRef = useRef(onLoaded);
  useEffect(() => { onLoadedRef.current = onLoaded; }, [onLoaded]);
  const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
  const savedIds = [...new Set(rooms.map((room) => Number(room.roomId)).filter(validId))];
  const savedKey = savedIds.join(",");
  const ids = [...new Set([...savedIds, ...temporaryIds.filter(validId)])].join(",");
  const [details, setDetails] = useState<Details>(() => lastDetails);
  const [refreshing, setRefreshing] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const avatarUrls = useAvatars(details, savedKey, incomplete, temporaryIds);

  useEffect(() => {
    setRefreshing(false);
    setIncomplete(false);
    if (!ids) {
      lastDetails = {};
      setDetails({});
      return;
    }
    const roomIds = ids.split(",").map(Number);
    const savedRoomIds = savedKey ? savedKey.split(",").map(Number) : [];
    const retained = new Set(roomIds.map((id) => lastDetails[id]?.uid));
    for (const uid of avatars.keys()) {
      if (!retained.has(uid)) avatars.delete(uid);
    }
    let stopped = false;
    let running = false;
    let paused = false;
    let delay = MINUTE;
    let timer: number;

    async function update() {
      if (running || stopped || document.hidden) return;
      window.clearTimeout(timer);
      running = true;
      paused = false;
      setRefreshing(true);
      const results: Details = {};
      for (let start = 0; start < roomIds.length; start += BATCH_SIZE) {
        const batch = await invoke<Details | null>("get_saved_room_details", {
          roomIds: roomIds.slice(start, start + BATCH_SIZE),
        }).catch(() => ({}));
        if (stopped) return;
        if (batch === null || document.hidden) {
          paused = true;
          break;
        }
        Object.assign(results, batch);
      }
      if (!paused) {
        const count = Object.keys(results).length;
        delay = count ? MINUTE : Math.min(delay * 2, 5 * MINUTE);
        setIncomplete(savedRoomIds.some((id) => !results[id]));
        for (const id of roomIds) {
          if (!results[id] && lastDetails[id]) {
            results[id] = { ...lastDetails[id], stale: true };
          }
        }
        lastDetails = results;
        setDetails(results);
        if (savedRoomIds.length && onLoadedRef.current) {
          const saved: Details = {};
          for (const id of savedRoomIds) {
            if (results[id]) saved[id] = results[id];
          }
          onLoadedRef.current(saved);
        }
      }
      running = false;
      setRefreshing(false);
      if (!document.hidden) timer = window.setTimeout(update, delay);
    }

    function onVisibility() {
      window.clearTimeout(timer);
      if (!document.hidden) void update();
    }
    function onFocus() {
      if (paused) void update();
    }
    refresh.current = update;
    timer = window.setTimeout(update, 0);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [ids, savedKey]);

  return { details, avatarUrls, refreshing, incomplete, refresh: () => refresh.current() };
}
