import { useId, useState } from "react";
import type { DanmakuStatsSnapshot } from "../utils/danmakuStats";

const windows = { "5 分": 5, "30 分": 30, "1 小时": 60, 本次: 0 };
type Range = keyof typeof windows;
type Trend = DanmakuStatsSnapshot["trend"];
const format = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 }).format;
const axis = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 }).format;

export function StatsTrendChart({ trend, startedAt }: { trend: Trend; startedAt: number }) {
  const gradient = useId();
  const [range, setRange] = useState<Range>("30 分");
  const [online, setOnline] = useState(false);
  const [cursor, setCursor] = useState<number>();
  const full = range === "本次" && trend.session.length > 0;
  const points = full ? trend.session : trend.recent.slice(-windows[range]);
  const values = points.map(point => point[online ? 1 : 0]);
  const known = values.filter((value): value is number => value !== null);
  const peak = Math.max(0, ...known);
  const average = known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : 0;
  const maximum = Math.max(1, peak);
  const minimum = online && known.length ? Math.max(0, Math.min(...known) - Math.ceil(maximum * 0.02)) : 0;
  const last = values.length - 1;
  const unit = online ? "人" : "条/分";
  const stride = full ? trend.stride : 1;
  const stamp = (index: number) => {
    const minute = full ? index * stride : trend.minute - last + index;
    return new Date(startedAt + minute * 60_000).toTimeString().slice(0, 5);
  };
  const position = (index: number) => last ? index / last * 100 : 50;
  const height = (value: number) => 100 - (value - minimum) / (maximum - minimum) * 100;
  const active = Math.min(cursor ?? values.indexOf(peak), last);
  const value = values[active];
  const segments: { start: number; end: number; path: string }[] = [];
  values.forEach((sample, index) => {
    if (sample === null) return;
    const coords = `${position(index)} ${height(sample)}`;
    const previous = segments[segments.length - 1];
    if (!previous || previous.end !== index - 1) segments.push({ start: index, end: index, path: `M${coords}` });
    else {
      previous.path += ` L${coords}`;
      previous.end = index;
    }
  });
  const ticks = [...new Set([0, Math.round(last / 3), Math.round(last * 2 / 3), last])];
  const change = online && values[0] !== null && values[last] !== null && last > 0 ? values[last] - values[0] : null;
  const readout = `${stamp(active)} · ${value == null ? "暂无数据" : `${format(value)} ${unit}`}`;

  return <section className="stats-trend" aria-label="趋势分析">
    <div className="stats-trend-tools">
      <select aria-label="趋势指标" value={online ? "online" : "danmaku"}
        onChange={event => { setOnline(event.target.value === "online"); setCursor(undefined); }}>
        <option value="danmaku">弹幕趋势</option><option value="online">同接趋势</option>
      </select>
      <div className="stats-choices">{(Object.keys(windows) as Range[]).map(label =>
        <button key={label} type="button" aria-pressed={range === label}
          onClick={() => { setRange(label); setCursor(undefined); }}>{label}</button>)}</div>
    </div>
    {!known.length ? <p className="stats-empty">暂无同接数据</p> : <>
      <div className="stats-plot" tabIndex={0} role="slider" aria-label={online ? "每分钟同接" : "每分钟普通弹幕"}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={active} aria-valuetext={readout}
        onPointerMove={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width) setCursor(Math.max(0, Math.round((event.clientX - rect.left) / rect.width * last)));
        }}
        onPointerLeave={() => setCursor(undefined)} onBlur={() => setCursor(undefined)}
        onKeyDown={event => {
          if (event.key === "ArrowLeft") setCursor(Math.max(0, active - 1));
          else if (event.key === "ArrowRight") setCursor(Math.min(last, active + 1));
          else if (event.key === "Home") setCursor(0);
          else if (event.key === "End") setCursor(last);
          else return;
          event.preventDefault();
        }}>
        {[maximum, (maximum + minimum) / 2, minimum].map((label, index) =>
          <small className="stats-gridline" key={index} style={{ top: `${index * 50}%` }}><span>{axis(label)}</span></small>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity=".02" />
          </linearGradient></defs>
          {segments.map(({ start, end, path }) => <g key={start}>
            <path d={`${path} L${position(end)} 100 L${position(start)} 100 Z`} fill={`url(#${gradient})`} />
            <path d={path} stroke="currentColor" fill="none" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </g>)}
        </svg>
        {segments.filter(group => group.start === group.end).map(({ start }) =>
          <i key={start} style={{ left: `${position(start)}%`, top: `${height(values[start]!)}%` }} />)}
        {value !== null && <i style={{ left: `${position(active)}%`, top: `${height(value)}%` }} />}
        <b className="stats-readout" style={{ left: `${position(active)}%`, transform: `translateX(-${position(active)}%)` }}>{readout}</b>
        {ticks.map(index => <small className="stats-tick" key={index} data-interior={index !== 0 && index !== last}
          style={{ left: `${position(index)}%`, transform: `translateX(-${position(index)}%)` }}>{stamp(index)}</small>)}
      </div>
      <div className="stats-trend-meta">
        <small>均值 <b>{format(average)}</b> {unit}</small>
        {change !== null && <small>变化 <b>{change > 0 ? "+" : ""}{format(change)}</b> 人</small>}
        <small>峰值 <b>{format(peak)}</b> {unit}</small>
      </div>
      {stride > 1 && <small>每 {stride} 分钟取均值，峰值按图中各点计算。</small>}
    </>}
  </section>;
}
