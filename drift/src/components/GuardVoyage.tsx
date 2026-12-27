import { memo, type CSSProperties } from "react";
import captain from "../assets/guard/captain.webp";
import captainBadge from "../assets/guard/captain-badge.png";
import prefect from "../assets/guard/prefect.webp";
import prefectBadge from "../assets/guard/prefect-badge.png";
import governor from "../assets/guard/governor.webp";
import governorBadge from "../assets/guard/governor-badge.png";
import type { GuardAnnouncement } from "../types/danmaku";
import { GUARD_DURATION_MS } from "../utils/danmakuRuntime";
import { SourceLabel } from "./DanmakuMessageContent";
import "./GuardVoyage.css";

const ships = {
  1: { name: "总督", ship: governor, badge: governorBadge },
  2: { name: "提督", ship: prefect, badge: prefectBadge },
  3: { name: "舰长", ship: captain, badge: captainBadge },
};

const glints = [[17, 56], [54, 86], [30, 21], [79, 48], [10, 34], [66, 22], [48, 40], [76, 75]];

type GuardVoyageProps = {
  message: GuardAnnouncement;
  stage: { width: number; height: number };
};

export const GuardVoyage = memo(function GuardVoyage({ message, stage }: GuardVoyageProps) {
  const fontSize = Math.min(10.5, (stage.width * 0.945) / 30, (stage.height * 0.525) / 8);
  const { name, ship, badge } = ships[message.guardLevel];
  const count = message.text.match(/ x(\d+)$/)?.[1];
  const user = message.user || "匿名用户";

  return (
    <div className="guard-voyage" data-level={message.guardLevel}
      style={{ fontSize, animationDuration: `${GUARD_DURATION_MS}ms` }}>
      <div className="guard-banner">
        <div className="guard-ribbon">
          <span className="guard-user" data-followed={message.followedUser}
            style={{ color: message.highlight?.followColor ?? message.highlight?.color }}
            data-highlighted={message.highlighted} data-self={message.isSelf}>{user}</span>
          <span className="guard-action">开通了</span>
          <strong>{name}</strong>
        </div>
        <div className="guard-details">
          <SourceLabel colorIndex={message.sourceColorIndex} label={message.sourceLabel} />
          {count && <span className="guard-count">×{count}</span>}
        </div>
        <img className="guard-badge" src={badge} alt="" draggable={false} />
      </div>
      <div className="guard-ship" aria-hidden="true">
        <img src={ship} alt="" draggable={false} />
        {Array.from({ length: 22 + (3 - message.guardLevel) * 6 }, (_, index) => (
          <i key={index} className="guard-spray" style={{
            "--reach": `${(index % 3 ? 3.8 : 1.3) + (index % 7) * 0.55}em`,
            "--lift": `${-0.7 - (index % 6) * 0.19}em`,
            animationDuration: `${1060 - (index % 5) * 110}ms`,
            animationDelay: `${-index * 382}ms`,
          } as CSSProperties} />
        ))}
        {glints.slice(0, 2 + (3 - message.guardLevel) * 3).map(([left, top], index) => (
          <i key={left} className="guard-glint" style={{
            left: `${left}%`, top: `${top}%`, animationDelay: `${-index * 535}ms`,
          }} />
        ))}
      </div>
    </div>
  );
});
