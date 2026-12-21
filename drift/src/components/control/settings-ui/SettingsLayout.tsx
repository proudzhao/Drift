import type { HTMLAttributes, ReactNode } from "react";
import { classNames } from "../../../utils/classNames";

export function SettingsPage({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={classNames(
        "mist-page drift-theme-transition settings-scroll-list box-border grid h-full min-h-0 content-start gap-3 overflow-y-auto py-4 text-drift-ink",
        className,
      )}
      {...props}
    />
  );
}

type SettingsSectionProps = HTMLAttributes<HTMLElement> & {
  actions?: ReactNode;
  description?: ReactNode;
  title: ReactNode;
};

export function SettingsSection({
  actions,
  children,
  className,
  description,
  title,
  ...props
}: SettingsSectionProps) {
  const ariaLabel = typeof title === "string" ? title : undefined;
  return (
    <section
      aria-label={ariaLabel}
      className={classNames("mist-group grid min-w-0 grid-cols-1 gap-2", className)}
      {...props}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid gap-0.5">
          <h2 className="drift-theme-transition m-0 text-[14px] font-semibold text-drift-ink">
            {title}
          </h2>
          {description ? (
            <p className="drift-theme-transition m-0 text-[11px] leading-4 text-[var(--drift-ui-subtle)]">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="min-w-0 max-w-full">{actions}</div> : null}
      </header>
      <div className="mist-group-body drift-theme-transition min-w-0 rounded-lg bg-[var(--drift-ui-raised)]">
        {children}
      </div>
    </section>
  );
}

type SettingsRowProps = HTMLAttributes<HTMLDivElement> & {
  control: ReactNode;
  description?: ReactNode;
  descriptionLayout?: "separate" | "inline";
  htmlFor?: string;
  label: ReactNode;
};

export function SettingsRow({
  className,
  control,
  description,
  descriptionLayout = "separate",
  htmlFor,
  label,
  ...props
}: SettingsRowProps) {
  const labelNode = (
    <span className="drift-theme-transition text-[13px] font-medium text-drift-ink">{label}</span>
  );
  const labelElement = htmlFor ? (
    <label htmlFor={htmlFor}>{labelNode}</label>
  ) : (
    labelNode
  );
  return (
    <div
      className={classNames(
        "mist-row drift-theme-transition grid min-w-0 items-center gap-3 px-3 py-2",
        className,
      )}
      data-description-layout={descriptionLayout}
      {...props}
    >
      <div className="settings-row-metadata grid min-w-0 gap-0.5">
        {labelElement}
        {description != null ? (
          <span className="text-[11px] leading-4 text-[var(--drift-ui-subtle)]">{description}</span>
        ) : null}
      </div>
      <div className="mist-row-control min-w-0">
        {control}
      </div>
    </div>
  );
}

export function Toolbar({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={classNames(
        "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2",
        className,
      )}
      role="toolbar"
      {...props}
    />
  );
}

export function DataValue({
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={classNames(
        "drift-data-text drift-theme-transition min-w-0 truncate text-[12px] text-[var(--drift-ui-ink-soft)]",
        className,
      )}
      {...props}
    />
  );
}
