import { Check, Play, Square } from "lucide-react";
import { MOCK_KINDS } from "../data/mockDanmaku";
import type { LiveMessageKind } from "../types/danmaku";
import { classNames } from "../utils/classNames";
import { Button } from "./ui";

const KIND_LABELS: Record<LiveMessageKind, string> = {
  danmaku: "普通弹幕",
  gift: "礼物",
  super_chat: "SC",
  guard: "舰长",
};

export type MockDanmakuPanelProps = {
  active: boolean;
  className?: string;
  kinds: readonly LiveMessageKind[];
  rate: number;
  totalGenerated: number;
  onStart: () => void;
  onStop: () => void;
  onRateChange: (rate: number) => void;
  onKindsChange: (kinds: readonly LiveMessageKind[]) => void;
};

export function MockDanmakuPanel({
  active,
  className,
  kinds,
  rate,
  totalGenerated,
  onStart,
  onStop,
  onRateChange,
  onKindsChange,
}: MockDanmakuPanelProps) {
  const ActionIcon = active ? Square : Play;

  return (
    <section
      aria-label="Mock 弹幕控制"
      className={classNames(
        "drift-theme-transition overlay-mock-panel pointer-events-auto absolute bottom-14 left-3 z-[2] box-border grid select-none gap-2 rounded-drift border border-[var(--drift-ui-border)] bg-[var(--drift-ui-overlay-glass)] text-[11px] text-[var(--drift-ui-ink)] shadow-[0_12px_32px_var(--drift-ui-overlay-shadow)]",
        className,
      )}
    >
      <header className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
        <span
          className={classNames(
            "size-1.5 shrink-0 rounded-full",
            active ? "bg-[var(--drift-ui-success)]" : "bg-[var(--drift-ui-disabled)]",
          )}
        >
          <span className="sr-only">{active ? "运行中" : "已停止"}</span>
        </span>
        <strong className="font-semibold">Mock 弹幕</strong>
        <span className="drift-data-text truncate text-[10px] text-[var(--drift-ui-overlay-auxiliary)]">
          已生成 {totalGenerated.toLocaleString()} 条
        </span>
        <Button
          aria-label={active ? "停止 Mock" : "启动 Mock"}
          className={classNames(
            "ml-auto shrink-0 !gap-1 !shadow-none hover:brightness-110",
            active
              ? "!border-[var(--drift-ui-border)] !bg-[var(--drift-ui-raised)] !text-[var(--drift-ui-ink)]"
              : "!border-transparent !bg-[var(--drift-ui-signal-text)] !text-[var(--drift-ui-on-signal)]",
          )}
          onClick={active ? onStop : onStart}
          size="sm"
        >
          <ActionIcon aria-hidden size={10} fill="currentColor" />
          {active ? "停止" : "启动"}
        </Button>
      </header>

      <div
        aria-label="模拟消息类型（可多选）"
        className="grid grid-cols-[1.5fr_1fr_0.85fr_1fr] gap-1"
        role="group"
      >
        {MOCK_KINDS.map((kind) => {
          const selected = kinds.includes(kind);
          const last = selected && kinds.length === 1;
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={selected}
              disabled={last}
              title={last ? "至少保留一种消息类型" : undefined}
              className="drift-theme-transition flex h-7 cursor-pointer items-center justify-center gap-0.5 whitespace-nowrap rounded-md border border-[var(--drift-ui-border)] bg-[var(--drift-ui-raised)] text-[var(--drift-ui-ink-soft)] enabled:hover:border-[var(--drift-ui-signal)] focus-visible:outline-[var(--drift-ui-signal)] disabled:cursor-default aria-pressed:border-[var(--drift-ui-signal)] aria-pressed:bg-[var(--drift-ui-overlay-selected)] aria-pressed:text-[var(--drift-ui-signal-text)]"
              onClick={() => onKindsChange(
                selected ? kinds.filter((item) => item !== kind) : [...kinds, kind],
              )}
            >
              {selected && <Check aria-hidden size={11} strokeWidth={2.5} />}
              {KIND_LABELS[kind]}
            </button>
          );
        })}
      </div>

      <label className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-[var(--drift-ui-overlay-auxiliary)]">
        速率
        <input
          aria-label="Mock 弹幕速率"
          aria-valuetext={`${rate} 条/秒`}
          className="overlay-mock-slider w-full min-w-0 accent-[var(--drift-ui-signal)] focus-visible:outline-[var(--drift-ui-signal)]"
          max="200"
          min="5"
          onChange={(event) => onRateChange(Number(event.currentTarget.value))}
          step="5"
          type="range"
          value={rate}
        />
        <span className="drift-data-text min-w-[56px] text-right font-medium text-[var(--drift-ui-ink)]">
          {rate} 条/秒
        </span>
      </label>
    </section>
  );
}
