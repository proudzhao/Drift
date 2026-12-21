import { useEffect, useRef, type ReactNode } from "react";
import { Menu, Moon, Sun } from "lucide-react";
import "../../styles/control-mist.css";
import type { UiTheme } from "../../types/config";
import { IconButton, Tooltip, TooltipProvider } from "../ui";
import { getSettingsTabLabel, type SettingsTab } from "./settingsNavigation";
import { SettingsSidebar } from "./SettingsSidebar";

type ControlShellProps = {
  activeTab: SettingsTab;
  children: ReactNode;
  collapsed: boolean;
  footer: ReactNode;
  isThemeSaving: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onTabChange: (tab: SettingsTab) => void;
  onThemeToggle: () => void | Promise<void>;
  status: ReactNode;
  theme: UiTheme;
  themeError: string;
  updateNotice?: ReactNode;
};

export function ControlShell({
  activeTab,
  children,
  collapsed,
  footer,
  isThemeSaving,
  onCollapsedChange,
  onTabChange,
  onThemeToggle,
  status,
  theme,
  themeError,
  updateNotice,
}: ControlShellProps) {
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const desktop = window.matchMedia?.("(min-width: 540px)");
    const closeDrawer = () => drawer.current?.close();
    desktop?.addEventListener("change", closeDrawer);
    return () => desktop?.removeEventListener("change", closeDrawer);
  }, []);

  const themeActionLabel =
    theme === "dark" ? "切换到亮色主题" : "切换到暗色主题";

  return (
    <TooltipProvider delayDuration={300}>
      <main data-theme={theme} className="drift-control-shell drift-theme-transition flex h-screen overflow-hidden bg-[var(--drift-ui-workspace)] text-drift-ink">
        <SettingsSidebar
          activeTab={activeTab}
          collapsed={collapsed}
          onCollapsedChange={onCollapsedChange}
          onTabChange={onTabChange}
        />
        <dialog
          aria-label="设置导航"
          className="mist-drawer"
          onClick={(event) => {
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}
          ref={drawer}
        >
          <SettingsSidebar
            activeTab={activeTab}
            collapsed={false}
            onCollapsedChange={() => drawer.current?.close()}
            onTabChange={(tab) => {
              drawer.current?.close();
              onTabChange(tab);
            }}
          />
        </dialog>
        <section className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden">
          <header className="mist-header drift-theme-transition flex items-center gap-3">
            <IconButton aria-label="打开导航" className="mist-menu" onClick={() => drawer.current?.showModal()}>
              <Menu aria-hidden="true" size={18} />
            </IconButton>
            <h1 className="drift-theme-transition m-0 shrink-0 text-xl font-semibold text-drift-ink">
              {getSettingsTabLabel(activeTab)}
            </h1>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="drift-theme-transition min-w-0 flex-1 truncate text-xs text-[var(--drift-ui-muted)]">
                {status}
              </div>
              {themeError ? (
                <span
                  className="drift-theme-transition min-w-0 truncate text-xs text-[var(--drift-ui-danger)]"
                  title={themeError}
                  role="alert"
                >
                  {themeError}
                </span>
              ) : null}
              <Tooltip content={themeActionLabel}>
                <IconButton
                  aria-label={themeActionLabel}
                  disabled={isThemeSaving}
                  onClick={onThemeToggle}
                  size="sm"
                  variant="ghost"
                >
                  {theme === "dark" ? (
                    <Sun aria-hidden="true" size={14} />
                  ) : (
                    <Moon aria-hidden="true" size={14} />
                  )}
                </IconButton>
              </Tooltip>
            </div>
          </header>
          {updateNotice ?? null}
          <div className="drift-theme-transition row-start-3 min-h-0 overflow-hidden bg-drift-surface-dark text-drift-ink">
            {children}
          </div>
          <footer className="drift-theme-transition row-start-4 border-t border-drift-line px-4 py-2 text-center text-[10px] text-[var(--drift-ui-subtle)]">
            {footer}
          </footer>
        </section>
      </main>
    </TooltipProvider>
  );
}
