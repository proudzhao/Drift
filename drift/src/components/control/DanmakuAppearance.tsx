import { invoke } from "@tauri-apps/api/core";
import { Check, ChevronDown, Pipette } from "lucide-react";
import { useRef, useState } from "react";
import type { AppearanceConfig } from "../../types/config";
import { danmakuColor, danmakuFont } from "../../utils/danmakuAppearance";
import { Button, Input } from "../ui";
import { SettingsRow } from "./settings-ui";

const presets = [
  ["白色", "#ffffff"], ["浅蓝", "#94dfff"], ["薄荷绿", "#92f5ce"],
  ["浅黄", "#ffe690"], ["淡紫", "#cfbaff"], ["淡粉", "#ffb7d6"],
] as const;

type SelectorProps = { value: string; onChange: (value: string) => void };

export function FontSelector({ value, onChange }: SelectorProps) {
  const [open, setOpen] = useState(false);
  const [fonts, setFonts] = useState<string[]>();
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const label = value === "system" ? "系统默认" : value;

  async function loadFonts() {
    if (loading) return;
    setLoading(true);
    try {
      setFonts(await invoke<string[]>("list_system_fonts"));
    } catch {
      setFonts([]);
    } finally {
      setLoading(false);
    }
  }

  function close() {
    setOpen(false);
    setQuery("");
    trigger.current?.focus();
  }

  const matches = fonts?.filter(name => name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    }}>
      <SettingsRow
        label="弹幕字体"
        control={
          <button
            ref={trigger}
            type="button"
            aria-label={`弹幕字体：${label}`}
            aria-expanded={open}
            className="drift-button flex w-[min(220px,52cqi)] cursor-pointer items-center justify-between gap-2 rounded-drift border border-drift-border bg-white px-2.5 py-1.5 text-xs text-drift-text"
            onClick={() => {
              if (open) return close();
              setOpen(true);
              if (!fonts) void loadFonts();
            }}
          >
            <span className="truncate" title={label}>{label}</span>
            <ChevronDown size={14} className={open ? "shrink-0 rotate-180" : "shrink-0"} />
          </button>
        }
      />
      {open && (
        <div className="mx-3 mb-3 grid gap-2 rounded-drift border border-[var(--drift-ui-line)] p-2 text-xs">
          <Input autoFocus type="search" aria-label="搜索本机字体" placeholder="搜索本机字体"
            value={query} onChange={event => setQuery(event.currentTarget.value)} />
          <div className="settings-scroll-list max-h-44 overflow-y-auto" key={query}>
            {["system", ...(matches ?? [])].map(name => (
              <button
                type="button" key={name} aria-pressed={value === name}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--drift-ui-line)] aria-pressed:text-drift-primary"
                onClick={() => { onChange(name); close(); }}
              >
                <span className="truncate" style={{ fontFamily: danmakuFont(name) }}>
                  {name === "system" ? "系统默认" : name}
                </span>
                {value === name && <Check size={14} className="shrink-0" />}
              </button>
            ))}
          </div>
          <div role="status" className="text-[11px] text-[var(--drift-ui-subtle)]">
            {loading ? "正在读取本机字体…" : !fonts?.length ? (
              <div className="flex items-center justify-between gap-2">
                未能读取本机字体<Button size="sm" onClick={loadFonts}>重试</Button>
              </div>
            ) : !matches?.length ? "未找到匹配的字体" : value !== "system" && !fonts.includes(value)
              ? "当前字体不在列表中，不可用时将使用系统字体" : null}
          </div>
        </div>
      )}
    </div>
  );
}

export function ColorSelector({ value, onChange }: SelectorProps) {
  const color = danmakuColor(value);
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && !/^#?[\da-f]{6}$/i.test(draft);
  return (
    <SettingsRow
      label="弹幕颜色"
      description="普通弹幕正文"
      control={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="flex items-center gap-1.5">
            {presets.map(([label, hex]) => (
              <button
                key={hex} type="button" title={label} aria-label={label} aria-pressed={color === hex}
                className="grid size-5 cursor-pointer place-items-center rounded-full border border-black/15 text-slate-800 aria-pressed:ring-2 aria-pressed:ring-drift-primary aria-pressed:ring-offset-1"
                style={{ backgroundColor: hex }} onClick={() => onChange(hex)}
              >
                {color === hex && <Check size={13} />}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <label className="relative grid size-6 place-items-center rounded-md border border-black/15 focus-within:ring-2 focus-within:ring-drift-primary"
              style={{ backgroundColor: color }} title="自定义颜色">
              <Pipette size={14} className="text-white mix-blend-difference" />
              <input type="color" aria-label="自定义弹幕颜色" className="absolute inset-0 size-full cursor-pointer opacity-0"
                value={color} onChange={event => onChange(event.currentTarget.value)} />
            </label>
            <div className="w-20">
              <Input inputSize="sm" aria-label="弹幕颜色 HEX" className="font-mono" spellCheck={false}
                value={draft ?? color.toUpperCase()} invalid={invalid} aria-invalid={invalid}
                onChange={event => {
                  const text = event.currentTarget.value.trim();
                  setDraft(text);
                  if (/^#?[\da-f]{6}$/i.test(text)) onChange(`#${text.replace(/^#/, "").toLowerCase()}`);
                }}
                onBlur={() => setDraft(null)}
                onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
            </div>
          </div>
        </div>
      }
    />
  );
}

export function DanmakuPreview({ appearance }: { appearance: AppearanceConfig }) {
  const vertical = appearance.messageFlow === "vertical";
  return (
    <div className="mx-3 my-2 overflow-hidden rounded-xl bg-linear-to-br from-slate-700 to-slate-900" aria-label="弹幕效果预览" role="img">
      <div className="px-4 py-3" style={{ backgroundColor: vertical
        ? `${appearance.verticalBackgroundColor}${Math.round(appearance.verticalBackgroundOpacity * 255).toString(16).padStart(2, "0")}`
        : undefined }}>
        <div className="mb-1 text-[10px] text-white/70">效果预览</div>
        <div className="break-words leading-snug" style={{
          fontFamily: danmakuFont(appearance.fontFamily), fontSize: appearance.fontSize,
          fontWeight: vertical ? 400 : 650, opacity: appearance.opacity,
          color: danmakuColor(appearance.color), textShadow: vertical ? undefined : "0 1px 3px #000",
        }}>
          {(vertical || appearance.showUsername) && <span className="danmaku-user-prefix">Drift: </span>}
          让弹幕飘过你的桌面
        </div>
      </div>
    </div>
  );
}
