import { useEffect, useRef, useState, type RefObject } from "react";
import { Activity, RotateCcw, X } from "lucide-react";
import type { RenderLoad, RenderPerformance } from "../utils/renderPerformance";
import { IconButton } from "./ui";

type SamplingOptions = {
  enabled: boolean;
  metrics: RenderPerformance;
  readLoad: () => RenderLoad;
  stage: RefObject<HTMLElement | null>;
  mode: "横向弹幕" | "纵向聊天" | "视频弹幕";
};

type Sample = RenderLoad & ReturnType<RenderPerformance["sample"]>;
type MetricRow = readonly [string, number | string | null | undefined, ReturnType<typeof severity>?, string?];

function severity(value: number | null | undefined, warning: number, danger: number) {
  if (value == null) return;
  return value >= danger ? "danger" : value >= warning ? "warning" : "success";
}

export function useRenderPerformance({ enabled, metrics, readLoad, stage, mode }: SamplingOptions) {
  const load = useRef(readLoad);
  load.current = readLoad;
  const [sample, setSample] = useState<Sample>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setSample(undefined);
    if (!enabled) return;
    let frames = 0;
    let animation = 0;
    let last = performance.now();
    let inspected = last;
    let visible = 0;
    metrics.active = true;
    metrics.reset(last);
    const tick = (now: number) => {
      frames++;
      const publish = now - last >= 1000;
      if (mode !== "纵向聊天" && stage.current && (publish || now - inspected >= 200)) {
        visible = metrics.inspect(stage.current);
        inspected = now;
      }
      if (publish) {
        const current = load.current();
        if (mode === "纵向聊天" && stage.current) {
          const bounds = stage.current.getBoundingClientRect();
          visible = Array.from(stage.current.querySelectorAll("[data-message-id]")).filter(element => {
            const rect = element.getBoundingClientRect();
            return rect.top < bounds.bottom && rect.bottom > bounds.top;
          }).length;
        }
        setSample({ ...current, ...metrics.sample(now, frames), visible: stage.current ? visible : current.visible });
        frames = 0;
        last = now;
      }
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(animation);
      metrics.active = false;
      metrics.reset(0);
    };
  }, [enabled, metrics, stage, mode, revision]);
  return enabled ? { mode, sample, onReset: () => setRevision(value => value + 1) } : null;
}

export type PerformancePanel = NonNullable<ReturnType<typeof useRenderPerformance>>;

export function RenderPerformanceDrawer({ mode, sample, onReset, onClose }: PerformancePanel & { onClose: () => void }) {
  const vertical = mode === "纵向聊天";
  const rows: MetricRow[] = [
    ["FPS", sample?.fps.toFixed(1), sample && severity(-sample.fps, -50, -30), "窗口动画帧率采样"],
    ["当前屏幕弹幕", sample?.visible],
    vertical
      ? ["当前倍率", sample?.multiplier != null ? `${sample.multiplier}×` : null, undefined, "相对当前密度基础速度的上屏倍率"]
      : ["可用轨道", sample?.available, undefined, "按普通横向弹幕的安全入场间距计算"],
    ["等待队列", sample?.pending],
    ...(vertical ? [["队首等待", sample?.waitingMs != null ? `${sample.waitingMs} ms` : null, severity(sample?.waitingMs, 1000, 3000), "当前最早待上屏消息的等待时间"] as const] : []),
    ["每秒接收", sample?.received],
    ["每秒上屏", sample?.started],
    ["平均入场延迟", sample?.delay != null ? `${Math.round(sample.delay)} ms` : null, severity(sample?.delay, 200, 500), "近 10 秒从进入调度器到上屏的平均时间"],
    ["弹幕丢弃率", sample?.dropped != null ? `${sample.dropped.toFixed(1)}%` : null, severity(sample?.dropped, 1, 5), "近 10 秒丢弃数 ÷（上屏数 + 丢弃数）"],
    vertical
      ? ["过期跳过", sample?.expired, undefined, "本次监测中实时优先因超时跳过的普通消息数，不含容量淘汰"]
      : ["轨道冲突次数", sample?.available == null ? null : sample.conflicts, sample?.available == null ? undefined : severity(sample.conflicts, 1, 5), "本次监测采样到的弹幕边界重叠，持续重叠只计一次"],
  ];
  return (
    <aside className="overlay-drawer overlay-performance z-[2]" aria-label="渲染性能">
      <header className="overlay-drawer-header">
        <strong className="flex items-center gap-1.5"><Activity size={15} />渲染性能</strong>
        <span className="ml-auto mr-2 text-[11px] text-[var(--drift-ui-muted)]">{mode}</span>
        <IconButton size="sm" aria-label="重置性能数据" title="重置性能数据" onClick={onReset}><RotateCcw size={14} /></IconButton>
        <IconButton size="sm" aria-label="关闭渲染性能" onClick={onClose}><X size={15} /></IconButton>
      </header>
      <dl className="overlay-drawer-scroll m-0 min-h-0 overflow-y-auto">
        {rows.map(([name, value, tone, hint]) => (
          <div key={name} title={hint}>
            <dt>{name}</dt>
            <dd style={{ color: tone && `var(--drift-ui-${tone})` }}>{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
