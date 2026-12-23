import type { CSSProperties } from "react";
import { useVerticalChatMotion } from "../hooks/useVerticalChatMotion";
import { DEFAULT_VERTICAL_PANEL, type VerticalPanelConfig } from "../types/config";
import type { VerticalChatItem } from "../types/danmaku";
import { resolveUsernameColor } from "../utils/usernameColor";
import { DanmakuMessageContent } from "./DanmakuMessageContent";

type VerticalChatOverlayProps = {
  panel?: VerticalPanelConfig;
  items: VerticalChatItem[];
  onItemsPruned: (itemIds: string[]) => void;
  showEmotes: boolean;
};

function messageClassName(item: VerticalChatItem) {
  return [
    "vertical-chat-message",
    `vertical-chat-${item.kind}`,
    item.followedUser ? "is-followed" : "",
    item.highlighted ? "is-highlighted" : "",
    item.isSelf ? "is-self" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function VerticalChatOverlay({
  panel = DEFAULT_VERTICAL_PANEL,
  items,
  onItemsPruned,
  showEmotes,
}: VerticalChatOverlayProps) {
  const flowRef = useVerticalChatMotion(items, onItemsPruned);
  const alpha = Math.round(panel.verticalBackgroundOpacity * 255).toString(16).padStart(2, "0");
  const transparent = panel.verticalBackgroundOpacity === 0;

  return (
    <section
      aria-label="Drift vertical chat"
      className="vertical-chat-overlay"
      style={{
        backgroundColor: panel.verticalBackgroundColor + alpha,
        borderRadius: panel.verticalRadius,
        borderColor: transparent || !panel.verticalBorder ? "transparent" : undefined,
        boxShadow: transparent ? "none" : undefined,
      }}
    >
      <div
        className="vertical-chat-scroll"
        style={{ maskImage: panel.verticalTopFade ? undefined : "none" }}
      >
        <div className="vertical-chat-flow" ref={flowRef}>
          {items.map((item) => (
            <article
              className={messageClassName(item)}
              data-entrance={item.entrance}
              data-message-id={item.id}
              key={item.id}
              style={
                {
                  "--username-color": resolveUsernameColor(item),
                  ...(item.kind === "super_chat"
                    ? {
                        "--super-chat-color":
                          item.superChatColor ?? "#f5a962",
                      }
                    : {}),
                } as CSSProperties
              }
            >
              <DanmakuMessageContent
                item={item}
                showEmotes={showEmotes}
                showUsername
              />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
