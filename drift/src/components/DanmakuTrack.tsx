import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { DanmakuItem } from "../types/danmaku";
import { TRACK_HEIGHT } from "../utils/danmakuRuntime";
import { danmakuFont } from "../utils/danmakuAppearance";
import { DanmakuMessageContent, messageColors } from "./DanmakuMessageContent";

type DanmakuTrackProps = {
  item: DanmakuItem;
  onDone?: (itemId: string) => void;
  onStart?: (itemId: string, right: number) => void;
  showEmotes: boolean;
  showUsername: boolean;
  topOffset?: number;
  trackCount: number;
};

export const DanmakuTrack = memo(function DanmakuTrack({
  item,
  onDone,
  onStart,
  showEmotes,
  showUsername,
  topOffset = 16,
  trackCount,
}: DanmakuTrackProps) {
  const elementRef = useRef<HTMLDivElement>(null);
  const { motion, id } = item;
  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const start = () => onStart?.(id, motion ? motion.startX + element.offsetWidth : 0);
    const cancel = () => onDone?.(id);
    element.addEventListener("animationstart", start);
    element.addEventListener("animationcancel", cancel);
    return () => {
      element.removeEventListener("animationstart", start);
      element.removeEventListener("animationcancel", cancel);
    };
  }, [id, motion, onStart, onDone]);
  const track = motion ? item.track : item.track % trackCount;
  const isSuperChat = item.kind === "super_chat";
  const hasVisibleLargeEmote = Boolean(
    showEmotes &&
      item.segments?.some(
        (segment) =>
          segment.type === "emote" && Boolean(segment.url) && segment.isLarge,
      ),
  );
  const anchorToBottom = !motion && hasVisibleLargeEmote && track === trackCount - 1;
  const superChatColor = item.superChatColor ?? "#F5A962";
  const className = [
    "danmaku",
    `danmaku-${item.kind}`,
    item.videoPlacement ? `video-${item.videoPlacement}` : "",
    item.followedUser ? "is-followed" : "",
    item.highlighted ? "is-highlighted" : "",
    item.isSelf ? "is-self" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const positionStyle: CSSProperties = anchorToBottom
    ? { bottom: "0px" }
    : { top: item.liveTop ?? track * TRACK_HEIGHT + topOffset };
  const style: CSSProperties & {
    "--username-color": string;
    "--super-chat-color"?: string;
    "--drift-shift"?: string;
  } = {
    ...positionStyle,
    ...(item.videoFontFamily ? { fontFamily: danmakuFont(item.videoFontFamily) } : {}),
    ...(motion ? { display: "inline-flex", left: motion.startX, "--drift-shift": `${-motion.distance}px` } : {}),
    animationDuration: `${item.duration}s`,
    animationDelay: `${item.delay}s`,
    ...messageColors(item),
    ...(isSuperChat ? { "--super-chat-color": superChatColor } : {}),
  };

  return (
    <div
      className={className}
      ref={elementRef}
      data-render-id={id}
      onAnimationEnd={(event) => {
        if (event.animationName === "drift-across" || event.animationName === "drift-fixed") {
          onDone?.(item.id);
        }
      }}
      style={style}
    >
      <DanmakuMessageContent
        item={item}
        liveFontSize={motion?.fontSize}
        showEmotes={showEmotes}
        showUsername={showUsername}
      />
    </div>
  );
});
