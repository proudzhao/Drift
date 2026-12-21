import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import iconUrl from "/icon.png";
import { Tooltip, TooltipProvider } from "../ui";
import { SETTINGS_NAV_GROUPS, type SettingsTab } from "./settingsNavigation";

type SettingsSidebarProps = {
  activeTab: SettingsTab;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onTabChange: (tab: SettingsTab) => void;
};

export function SettingsSidebar({
  activeTab,
  collapsed,
  onCollapsedChange,
  onTabChange,
}: SettingsSidebarProps) {
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <TooltipProvider delayDuration={300}>
      <aside
        className="drift-settings-sidebar settings-scroll-list box-border flex min-h-0 shrink-0 flex-col overflow-y-auto border-r border-drift-line bg-[var(--drift-ui-sidebar)]"
        data-collapsed={collapsed}
      >
        <div className="mist-brand flex shrink-0 items-center gap-2.5 text-xl tracking-tight">
          <img alt="" className="shrink-0" draggable={false} height={26} src={iconUrl} width={26} />
          <strong>Drift</strong>
        </div>
        <nav aria-label="设置分类" className="grow">
          {SETTINGS_NAV_GROUPS.map((group) => (
            <div className="mb-4" key={group.label}>
              <p className="mb-1 mt-0 px-2.5 text-[11px] text-[var(--drift-ui-muted)]">
                {group.label}
              </p>
              <div className="grid gap-0.5">
                {group.items.map(({ id, icon: Icon, label }) => (
                  <Tooltip content={label} key={id}>
                    <button
                      aria-current={id === activeTab ? "page" : undefined}
                      aria-label={label}
                      className="drift-theme-transition flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-drift border-0 bg-transparent text-left text-[13px] text-[var(--drift-ui-ink-soft)] hover:bg-[var(--drift-ui-hover)] focus-visible:outline-drift-signal"
                      onClick={() => onTabChange(id)}
                      type="button"
                    >
                      <Icon aria-hidden="true" size={16} strokeWidth={1.7} />
                      <span>{label}</span>
                    </button>
                  </Tooltip>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <button
          aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
          className="mist-collapse drift-theme-transition flex min-h-8 cursor-pointer items-center justify-center rounded-drift border-0 bg-transparent text-[var(--drift-ui-muted)] hover:bg-[var(--drift-ui-hover)]"
          onClick={() => onCollapsedChange(!collapsed)}
          type="button"
        >
          <CollapseIcon aria-hidden="true" size={16} />
        </button>
      </aside>
    </TooltipProvider>
  );
}
