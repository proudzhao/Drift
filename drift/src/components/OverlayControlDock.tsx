import { Activity, BarChart3, Beaker, Check, GripVertical, History } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type DockState = {
  mockActive: boolean | null;
  shortcut: string;
  showHistory: boolean;
  showStats: boolean;
  showPerformance?: boolean;
  showMock?: boolean;
};

type DockProps = DockState & {
  drawerOpen: boolean;
  detached?: boolean;
  onExit: () => void;
  onToggleHistory: () => void;
  onToggleStats: () => void;
  onTogglePerformance?: () => void;
  onShowMock?: () => void;
};

export function OverlayControlDock(props: DockProps) {
  const tools = [
    { text: "历史", label: "弹幕历史", icon: History, active: props.showHistory, toggle: props.onToggleHistory },
    { text: "统计", label: "弹幕统计", icon: BarChart3, active: props.showStats, toggle: props.onToggleStats },
    { text: "性能", label: "渲染性能", icon: Activity, active: props.showPerformance, toggle: props.onTogglePerformance },
    ...(props.mockActive === null ? [] : [{ text: "Mock", label: "Mock 弹幕", icon: Beaker, active: props.showMock, toggle: props.onShowMock }]),
  ];
  return (
    <nav
      aria-label="编辑工作台"
      className="drift-theme-transition overlay-control-dock pointer-events-auto box-border border-[var(--drift-ui-border)] bg-[var(--drift-ui-overlay-glass)] text-[var(--drift-ui-ink)]"
      data-drawer-open={props.drawerOpen}
      data-detached={Boolean(props.detached)}
    >
      {props.detached && (
        <span className="dock-grip" title="拖动工具条" onMouseDown={(event) => {
          if (event.button === 0) void getCurrentWindow().startDragging();
        }}>
          <GripVertical size={17} />
        </span>
      )}
      {tools.map(({ text, label, icon: Icon, active, toggle }) => (
        <button type="button" key={text} aria-label={label} title={label} aria-pressed={Boolean(active)} onClick={toggle}>
          <Icon size={17} aria-hidden="true" /><span>{text}</span>
          {text === "Mock" && props.mockActive && <i className="dock-dot" role="status" aria-label="Mock 运行中" title="Mock 运行中" />}
        </button>
      ))}
      <button type="button" className="dock-done" aria-label="完成编辑" title={`完成编辑 · ${props.shortcut}`} onClick={props.onExit}>
        <Check size={17} aria-hidden="true" /><span>完成</span>
      </button>
    </nav>
  );
}
