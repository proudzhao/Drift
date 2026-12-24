import type { RoomSessionStatus } from "./roomSession";

export type LiveMessageKind = "danmaku" | "gift" | "guard" | "super_chat";

export type LiveMessageSegment =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "emote";
      text: string;
      url?: string;
      width?: number;
      height?: number;
      isLarge?: boolean;
    };

type GiftFields = {
  giftId?: number;
  giftIconUrl?: string;
  giftName?: string;
  giftCount?: number;
};

export type HighlightRange = { start: number; end: number; color: string };

export type MessageHighlight = {
  color?: string;
  followColor?: string;
  ranges?: HighlightRange[];
};

export type DisplayMessageItem = GiftFields & {
  textColor?: string;
  id: string;
  kind: LiveMessageKind;
  sourceLabel?: string;
  sourceColorIndex?: number;
  user?: string;
  text: string;
  segments?: LiveMessageSegment[];
  currentRoomFanMedalLevel?: number;
  followedUser?: boolean;
  highlighted?: boolean;
  highlight?: MessageHighlight;
  isSelf?: boolean;
  superChatPrice?: number;
  superChatDuration?: number;
  superChatColor?: string;
};

export type LiveMotion = {
  fontSize: number;
  startX: number;
  distance: number;
  duration: number;
  speed: number;
};

export type DanmakuItem = DisplayMessageItem & {
  motion?: LiveMotion;
  liveTop?: number;
  sourceSessionId?: string;
  videoPlacement?: "top" | "bottom" | "reverse";
  videoFontFamily?: string;
  track: number;
  duration: number;
  delay: number;
  createdAt: number;
};

export type VerticalChatItem = DisplayMessageItem & {
  createdAt: number;
  entrance?: "full" | "subtle" | "none";
};

export type LiveMessage = GiftFields & {
  textColor?: string;
  id: string;
  roomId?: number;
  senderUid?: number;
  currentRoomFanMedal?: "yes" | "no" | "unknown";
  currentRoomFanMedalLevel?: number;
  kind: LiveMessageKind;
  user: string;
  text: string;
  segments?: LiveMessageSegment[];
  isSelf?: boolean;
  timestamp?: number;
  guardLevel?: 1 | 2 | 3;
  guardName?: "总督" | "提督" | "舰长";
  superChatPrice?: number;
  superChatDuration?: number;
  superChatColor?: string;
};

export type QueuedLiveMessage = LiveMessage & {
  attempts: number;
  followedUser?: boolean;
  highlighted?: boolean;
  highlight?: MessageHighlight;
  queuedAt: number;
  sourceLabel?: string;
  sourceColorIndex?: number;
  sourceSessionId?: string;
  sourceRoomId?: number;
  sourceAnchorName?: string;
  sourceFanMedalName?: string;
};

export type GuardAnnouncement = QueuedLiveMessage & {
  kind: "guard";
  guardLevel: 1 | 2 | 3;
};

export type SendDanmakuStatus = {
  canSend: boolean;
  reason: string;
  roomId?: number;
  anchorName?: string;
  status: RoomSessionStatus | null;
  cooldownMs: number;
};

export type SendDanmakuResult = {
  code: number;
  message: string;
  cooldownMs: number;
};
