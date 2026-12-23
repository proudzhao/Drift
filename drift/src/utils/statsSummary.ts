import { PRICE_TIERS, type DanmakuStatsSnapshot as Stats } from "./danmakuStats";

const format = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format;
const time = (timestamp: number) => new Date(timestamp).toTimeString().slice(0, 8);
const levels = { 1: "总督", 2: "提督", 3: "舰长" };
const guardLevels = [3, 2, 1] as const;

export function priceTierLabel(index: number) {
  const price = PRICE_TIERS[index];
  return index === PRICE_TIERS.length - 1 ? `¥${price}+` : `¥${price || 1}–${PRICE_TIERS[index + 1] - 1}`;
}

function scAmount(stats: Stats) {
  return stats.kindCounts.super_chat && !stats.sc.priced ? "—" : `¥${format(stats.sc.amount)}`;
}

export function statsSummary(stats: Stats, label: string, rooms?: Record<number, Stats>) {
  const { trend, sc, gifts, kindCounts, guards, highestSC, highestGuard } = stats;
  const seconds = Math.max(0, Math.floor((stats.updatedAt - stats.startedAt) / 1000));
  const duration = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
  const missing = kindCounts.super_chat - sc.priced;
  const unknown = kindCounts.guard - guards[1].count - guards[2].count - guards[3].count;
  const header = [
    `Drift · ${label}${stats.mockCount ? `（含模拟 ${format(stats.mockCount)} 条）` : ""}`,
    `${time(stats.startedAt)} – ${time(stats.updatedAt)} · ${duration}`, "",
  ];
  const audience = [`普通弹幕：${format(kindCounts.danmaku)} 条`, `发言人数：${format(stats.speakers)} 人`];
  const peakOnline = `峰值同接${rooms ? "合计" : ""}：${trend.peakOnline === null ? "—" : `${format(trend.peakOnline)} 人`}`;
  const peakMessages = `峰值弹幕：${format(trend.peakCount)} 条/分钟`;
  const chats = `醒目留言：${scAmount(stats)}（${format(kindCounts.super_chat)} 条${missing ? `，${missing} 条金额未知` : ""}）`;
  const giftCount = `礼物：${format(gifts.count)} 件`;
  const warning = stats.limited ? ["统计达到容量上限，部分数据可能不完整。"] : [];
  const brief = [
    ...header, ...audience, peakOnline, peakMessages, "", chats, giftCount,
    guardLevels.map(level => `${levels[level]} ${format(guards[level].count)} 次`).join(" · ") +
      (unknown ? ` · 等级未知 ${unknown} 次` : ""),
    ...warning,
  ];
  const detailed = [
    ...header, "【消息与观众】", `总消息：${format(stats.totalMessages)} 条`, ...audience,
    `人均发言：${stats.speakers ? `${format(kindCounts.danmaku / stats.speakers)} 条` : "—"}`,
    `粉丝牌占比：${stats.knownMedals ? `${Math.round(100 * stats.medalSpeakers / stats.knownMedals)}%（已知 ${format(stats.knownMedals)} 人）` : "—"}`,
    `近 1 分钟消息：${format(stats.lastMinuteMessages)} 条`, `近 5 分钟消息：${format(stats.lastFiveMinuteMessages)} 条`,
    peakOnline, peakMessages + (trend.peakCount ? `（${time(trend.peakAt)} 起）` : ""),
    "", "【醒目留言】", chats,
  ];
  if (sc.priced) {
    detailed.push(`已知金额：${format(sc.priced)} 条 · ${format(sc.users)} 人`,
      `单条均价：¥${format(sc.amount / sc.priced)}`, `人均金额：${sc.users ? `¥${format(sc.amount / sc.users)}` : "—"}`,
      `最高金额：¥${format(sc.highest)}${highestSC ? `（${time(highestSC.timestamp)}）` : ""}`,
      ...sc.tiers.flatMap((count, index) => count ? [`${priceTierLabel(index)}：${format(count)} 条`] : []));
  }
  detailed.push("", "【礼物】", giftCount, `送礼：${format(kindCounts.gift)} 次 · ${format(gifts.users)} 人 · ${format(gifts.types)} 种`);
  if (gifts.popular.length) {
    detailed.push("热门礼物（按件数）", ...gifts.popular.map(({ name, count }, index) => `${index + 1}. ${name} · ${format(count)} 件`));
  }
  detailed.push("", "【大航海】", `上舰：${format(kindCounts.guard)} 次`,
    ...guardLevels.map(level => `${levels[level]}：${format(guards[level].count)} 次 · ${format(guards[level].users)} 人`));
  if (unknown) detailed.push(`等级未知：${format(unknown)} 次`);
  if (highestGuard?.level) detailed.push(`最高等级：${levels[highestGuard.level]}（${time(highestGuard.timestamp)}）`);
  if (rooms && Object.keys(rooms).length > 1) {
    detailed.push("", "【分房统计 · 不含模拟】");
    for (const [roomId, room] of Object.entries(rooms)) {
      detailed.push(`房间 ${roomId}：弹幕 ${format(room.kindCounts.danmaku)} 条 · 已知 SC ${scAmount(room)} · 礼物 ${format(room.gifts.count)} 件 · 上舰 ${format(room.kindCounts.guard)} 次`);
    }
  }
  return { 简略版: brief.join("\n"), 详细版: [...detailed, ...warning].join("\n") };
}
