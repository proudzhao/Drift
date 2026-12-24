import { useEffect, useState } from "react";
import { lookupGiftIcon } from "../utils/giftIcons";
import { displayParts, splitHighlights } from "../utils/danmakuMeasure";
import { resolveUsernameColor } from "../utils/usernameColor";
import { HIGHLIGHT_COLOR } from "../utils/filterRules";
import { estimateSegmentWidth } from "../utils/danmakuRuntime";
import type {
  DisplayMessageItem,
  HighlightRange,
  LiveMessageSegment,
} from "../types/danmaku";

export function messageColors(item: DisplayMessageItem) {
  const username = resolveUsernameColor(item);
  return {
    "--username-color": username,
    "--highlight-color": item.followedUser ? username : item.highlight?.color ?? HIGHLIGHT_COLOR,
  };
}

function markedText(text: string, marks?: HighlightRange[], offset = 0) {
  if (!marks) return text;
  return splitHighlights(text, marks, offset).map((part, index) => part.color
    ? <span key={index} className="danmaku-match" style={{ color: part.color }}>{part.text}</span>
    : part.text);
}

type Props = {
  liveFontSize?: number;
  item: DisplayMessageItem;
  showEmotes: boolean;
  showUsername: boolean;
};

export function DanmakuMessageContent({
  liveFontSize,
  item,
  showEmotes,
  showUsername,
}: Props) {
  const { username, text, gift, badge, segments, marks } = displayParts(item, showUsername, showEmotes);
  let offset = 0;

  if (item.kind === "super_chat") {
    return (
      <span className="danmaku-super-chat-content">
        <SourceLabel
          colorIndex={item.sourceColorIndex}
          label={item.sourceLabel}
        />
        <span className="danmaku-super-chat-badge">
          {badge}
        </span>
        {username ? (
          <span className="danmaku-user-prefix">{username}</span>
        ) : null}
        <span className="danmaku-super-chat-text">{item.text}</span>
      </span>
    );
  }

  return (
    <span className="danmaku-content" style={item.textColor ? { color: item.textColor } : undefined}>
      <SourceLabel
        colorIndex={item.sourceColorIndex}
        label={item.sourceLabel}
      />
      {username ? (
        <span className="danmaku-user-prefix">{username}</span>
      ) : null}
      {gift ? (
        <GiftContent key={item.id} item={item} fallback={text} {...gift} />
      ) : segments ? (
        segments.map((segment, index) => {
          const start = offset;
          offset += segment.text.length;
          return <DanmakuSegment segment={segment} key={`${item.id}-${index}`} liveFontSize={liveFontSize}
            marks={marks} offset={start} />;
        })
      ) : (
        <span className="danmaku-text-segment">
          {markedText(text, marks)}
        </span>
      )}
    </span>
  );
}

function GiftContent({ item, fallback, before, after }: {
  item: DisplayMessageItem; fallback: string; before: string; after: string;
}) {
  const { giftId, giftIconUrl } = item;
  const [src, setSrc] = useState<string | null | undefined>(giftIconUrl);

  useEffect(() => {
    if (src !== undefined || !giftId) return;
    let active = true;
    void lookupGiftIcon(giftId).then((url) => {
      if (active) setSrc(url && url !== giftIconUrl ? url : null);
    });
    return () => {
      active = false;
    };
  }, [giftId, giftIconUrl, src]);

  if (src === null) {
    return (
      <span className="danmaku-text-segment">
        {fallback}
      </span>
    );
  }

  return (
    <span className="danmaku-text-segment">
      {before}{src ? (
        <img
          alt=""
          className="danmaku-gift-icon"
          draggable={false}
          onError={() => setSrc(giftId && src === giftIconUrl ? undefined : null)}
          referrerPolicy="no-referrer"
          src={src}
        />
      ) : (
        <span className="danmaku-gift-icon" />
      )}
      {after}
    </span>
  );
}

export function SourceLabel({
  colorIndex,
  label,
}: {
  colorIndex?: number;
  label?: string;
}) {
  return label ? (
    <span
      className="danmaku-room-source"
      data-source-color={colorIndex ?? 0}
    >
      {label}
    </span>
  ) : null;
}

type DanmakuSegmentProps = {
  segment: LiveMessageSegment;
  liveFontSize?: number;
  marks?: HighlightRange[];
  offset: number;
};

function DanmakuSegment({ segment, liveFontSize, marks, offset }: DanmakuSegmentProps) {
  const [failed, setFailed] = useState(false);
  const width = liveFontSize && segment.type === "emote" && segment.url
    ? estimateSegmentWidth(segment, liveFontSize) : undefined;

  if (segment.type !== "emote" || !segment.url || failed) {
    return <span className="danmaku-text-segment" style={width ? { width, overflow: "hidden", textOverflow: "ellipsis" } : undefined}>
      {markedText(segment.text, marks, offset)}
    </span>;
  }

  return (
    <img
      alt={segment.text}
      className={`danmaku-emote${segment.isLarge ? " is-large" : ""}`}
      draggable={false}
      onError={() => setFailed(true)}
      referrerPolicy="no-referrer"
      src={segment.url}
      style={width ? { width } : undefined}
    />
  );
}
