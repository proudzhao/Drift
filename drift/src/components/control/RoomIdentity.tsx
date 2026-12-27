import { useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";

export function useRoomOpener() {
  const [openErrorId, setOpenErrorId] = useState<string | null>(null);

  async function openRoom(roomId: string) {
    const id = Number(roomId);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    setOpenErrorId(null);
    try {
      await openUrl(`https://live.bilibili.com/${id}`);
    } catch {
      setOpenErrorId(roomId);
    }
  }
  return { openRoom, openErrorId };
}

type RoomAvatarProps = { name: string; roomId: string; url?: string | null };

export function RoomAvatarButton({ name, roomId, url, openRoom }: RoomAvatarProps & {
  openRoom: (roomId: string) => Promise<void>;
}) {
  return (
    <button
      aria-label={`在浏览器打开${name}的直播间`}
      className="grid size-10 shrink-0 cursor-pointer overflow-hidden rounded-full border-0 bg-drift-raised p-0 transition-shadow hover:ring-2 hover:ring-drift-signal/50 focus-visible:ring-2 focus-visible:ring-drift-signal"
      onClick={() => void openRoom(roomId)}
      title="在浏览器打开直播间"
      type="button"
    >
      <RoomAvatar
        name={name}
        roomId={roomId}
        url={url}
      />
    </button>
  );
}

export function RoomHeadline({ name, title, children }: { name: string; title?: string; children: ReactNode }) {
  return (
    <div className="mist-room-headline flex min-w-0 items-center gap-x-2 gap-y-0.5">
      <strong className="truncate text-[13px] font-semibold" title={name}>
        {name}
      </strong>
      {children}
      {title ? (
        <span className="mist-room-title truncate text-xs text-[var(--drift-ui-ink-soft)]" title={title}>
          {title}
        </span>
      ) : null}
    </div>
  );
}

function RoomAvatar({ name, roomId, url }: RoomAvatarProps) {
  const [failed, setFailed] = useState<string>();
  if (url === undefined) return null;
  if (url && failed !== url) {
    return (
      <img
        alt={`${name}的头像`}
        className="size-10 rounded-full object-cover text-transparent"
        loading="lazy"
        onError={() => setFailed(url)}
        referrerPolicy="no-referrer"
        src={url}
      />
    );
  }
  const hues = [210, 18, 145, 256, 181, 335, 36];
  const hue = hues[Number(roomId) % hues.length];
  return (
    <svg aria-hidden="true" className="size-10 shrink-0 rounded-full" viewBox="0 0 48 48">
      <path fill={`hsl(${hue} 40% 79%)`} d="M0 0h48v48H0z" />
      <circle cx="32" cy="14" r="8" fill="#fff0cd" />
      <path fill={`hsl(${hue} 31% 57%)`} d="M0 16 11 9 35 31 48 20V48H0Z" />
      <path fill={`hsl(${hue} 40% 38%)`} d="M0 30 16 23 20 26 48 13v35H0Z" />
      <path fill={`hsl(${hue} 48% 22%)`} d="M0 21 14 31 29 34 48 29v19H0Z" />
      <path fill="#fff" opacity=".6" d="M0 40 25 35 11 39 38 37 0 44Z" />
    </svg>
  );
}
