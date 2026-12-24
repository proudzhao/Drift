import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_VERTICAL_PANEL } from "../../types/config";
import type { AppearanceConfig, MessageDisplayConfig } from "../../types/config";
import type { VerticalFlowStatus } from "../../types/verticalFlow";
import { Button, SegmentedControl, Toggle } from "../ui";
import { ControlSlider } from "./ControlSlider";
import { ColorSelector, DanmakuPreview, FontSelector } from "./DanmakuAppearance";
import {
  DataValue,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  StatusBanner,
  StatusDot,
} from "./settings-ui";

type DisplaySettingsProps = {
  appearance: AppearanceConfig;
  displayConfigError?: string | null;
  messageDisplay: MessageDisplayConfig;
  onResetAppearance: () => void;
  onUpdateAppearance: (appearance: Partial<AppearanceConfig>) => void;
  onUpdateMessageDisplay: (messageDisplay: Partial<MessageDisplayConfig>) => void;
  verticalFlowStatus: VerticalFlowStatus;
};

const MESSAGE_FLOW_OPTIONS: Array<{
  label: string;
  value: AppearanceConfig["messageFlow"];
}> = [
  { label: "横向滚动", value: "horizontal" },
  { label: "纵向聊天流", value: "vertical" },
];

const VERTICAL_OVERFLOW_OPTIONS: Array<{
  label: string;
  value: AppearanceConfig["verticalOverflowPolicy"];
}> = [
  { label: "实时优先", value: "realtime" },
  { label: "完整优先", value: "complete" },
];

const DENSITY_LABELS: Record<AppearanceConfig["density"], string> = {
  low: "低",
  medium: "中",
  high: "高",
};

const DENSITY_OPTIONS: Array<{
  label: string;
  value: AppearanceConfig["density"];
}> = [
  { label: DENSITY_LABELS.low, value: "low" },
  { label: DENSITY_LABELS.medium, value: "medium" },
  { label: DENSITY_LABELS.high, value: "high" },
];

export function DisplaySettings({
  appearance,
  displayConfigError,
  messageDisplay,
  onResetAppearance,
  onUpdateAppearance,
  onUpdateMessageDisplay,
  verticalFlowStatus,
}: DisplaySettingsProps) {
  const isVerticalFlow = appearance.messageFlow === "vertical";
  const isVerticalQueueNormal =
    !verticalFlowStatus.active || verticalFlowStatus.backlog === 0;
  const verticalQueueLabel = isVerticalQueueNormal
    ? "纵向队列正常"
    : `积压 ${verticalFlowStatus.backlog} 条 · ${verticalFlowStatus.speedMultiplier}× ${verticalFlowStatus.speedMultiplier > 1 ? "加速" : "常速"}`;
  const messageTypeOptions: Array<{
    checked: boolean;
    label: string;
    onChange: (checked: boolean) => void;
  }> = [
    {
      checked: messageDisplay.showDanmaku,
      label: "普通弹幕",
      onChange: (checked) => onUpdateMessageDisplay({ showDanmaku: checked }),
    },
    {
      checked: messageDisplay.showGift,
      label: "礼物消息",
      onChange: (checked) => onUpdateMessageDisplay({ showGift: checked }),
    },
    {
      checked: messageDisplay.showGuard,
      label: "上舰消息",
      onChange: (checked) => onUpdateMessageDisplay({ showGuard: checked }),
    },
    {
      checked: messageDisplay.showSuperChat,
      label: "醒目留言",
      onChange: (checked) =>
        onUpdateMessageDisplay({ showSuperChat: checked }),
    },
  ];

  return (
    <SettingsPage>
      {displayConfigError ? (
        <StatusBanner title={displayConfigError} tone="danger" />
      ) : null}

      <SettingsSection title="外观">
        <SettingsRow
          control={
            <SegmentedControl
              ariaLabel="消息流模式"
              className="w-full grid-cols-2"
              onChange={(messageFlow) => onUpdateAppearance({ messageFlow })}
              options={MESSAGE_FLOW_OPTIONS}
              value={appearance.messageFlow}
            />
          }
          label="消息流模式"
          description="横向和纵向分别记住窗口位置与大小"
        />
        <FontSelector value={appearance.fontFamily} onChange={fontFamily => onUpdateAppearance({ fontFamily })} />
        <ControlSlider
          label="字号"
          max={32}
          min={14}
          onChange={(value) => onUpdateAppearance({ fontSize: value })}
          suffix="px"
          value={appearance.fontSize}
        />
        <ControlSlider
          label={isVerticalFlow ? "弹幕不透明度" : "透明度"}
          max={100}
          min={30}
          onChange={(value) => onUpdateAppearance({ opacity: value / 100 })}
          suffix="%"
          value={Math.round(appearance.opacity * 100)}
        />
        <ColorSelector value={appearance.color} onChange={color => onUpdateAppearance({ color })} />
        <SettingsRow label="本人弹幕描边" htmlFor="self-color" control={
          <label className="flex cursor-pointer items-center gap-2">
            <DataValue>{appearance.selfColor.toUpperCase()}</DataValue>
            <input id="self-color" aria-label="本人弹幕描边" type="color" value={appearance.selfColor}
              className="h-7 w-10 cursor-pointer rounded-md bg-transparent"
              onChange={event => onUpdateAppearance({ selfColor: event.currentTarget.value })} />
          </label>
        } />
        <DanmakuPreview appearance={appearance} />
        <ControlSlider
          description={isVerticalFlow ? "仅横向模式生效" : undefined}
          disabled={isVerticalFlow}
          label="滚动速度"
          max={24}
          min={6}
          onChange={(value) => onUpdateAppearance({ scrollDuration: value })}
          suffix="秒"
          value={appearance.scrollDuration}
        />
        <SettingsRow
          control={
            <SegmentedControl
              ariaLabel="显示密度"
              className="w-full grid-cols-3"
              onChange={(density) => onUpdateAppearance({ density })}
              options={DENSITY_OPTIONS}
              value={appearance.density}
            />
          }
          label="显示密度"
        />
        <SettingsRow
          description={
            isVerticalFlow ? "纵向聊天流始终显示用户名" : undefined
          }
          control={
            <Toggle
              aria-label="显示用户名"
              checked={isVerticalFlow || appearance.showUsername}
              disabled={isVerticalFlow}
              onCheckedChange={(checked) =>
                onUpdateAppearance({ showUsername: checked })
              }
            />
          }
          label="显示用户名"
        />
        {isVerticalFlow ? (
          <>
            <SettingsRow
              control={
                <SegmentedControl
                  ariaLabel="过载策略"
                  className="w-full grid-cols-2"
                  onChange={(verticalOverflowPolicy) =>
                    onUpdateAppearance({ verticalOverflowPolicy })
                  }
                  options={VERTICAL_OVERFLOW_OPTIONS}
                  value={appearance.verticalOverflowPolicy}
                />
              }
              label="过载策略"
              description={appearance.verticalOverflowPolicy === "realtime"
                ? "自动加速，跳过等待满 3 秒的普通弹幕"
                : "根据积压平滑加速，不因超时跳过弹幕"}
            />
            <SettingsRow
              control={
                <div className="grid justify-items-end gap-1">
                  <StatusDot
                    label={verticalQueueLabel}
                    tone={isVerticalQueueNormal ? "success" : "signal"}
                  />
                  {verticalFlowStatus.droppedTotal > 0 ? (
                    <StatusDot
                      label={`本次运行已丢弃 ${verticalFlowStatus.droppedTotal} 条`}
                      tone="warning"
                    />
                  ) : null}
                </div>
              }
              label="队列状态"
            />
          </>
        ) : null}
      </SettingsSection>

      {isVerticalFlow && (
        <SettingsSection title="纵向面板">
          <SettingsRow
            label="背景颜色"
            htmlFor="vertical-background-color"
            control={
              <label className="flex cursor-pointer items-center justify-end gap-2">
                <DataValue>{appearance.verticalBackgroundColor.toUpperCase()}</DataValue>
                <input
                  id="vertical-background-color"
                  aria-label="背景颜色"
                  className="h-7 w-10 cursor-pointer rounded-md bg-transparent"
                  type="color"
                  value={appearance.verticalBackgroundColor}
                  onChange={(event) => onUpdateAppearance({ verticalBackgroundColor: event.currentTarget.value })}
                />
              </label>
            }
          />
          <ControlSlider
            label="背景不透明度"
            min={0}
            max={100}
            suffix="%"
            value={Math.round(appearance.verticalBackgroundOpacity * 100)}
            onChange={(value) => onUpdateAppearance({ verticalBackgroundOpacity: value / 100 })}
          />
          <ControlSlider
            label="面板圆角"
            min={0}
            max={24}
            suffix="px"
            value={appearance.verticalRadius}
            onChange={(verticalRadius) => onUpdateAppearance({ verticalRadius })}
          />
          <SettingsRow
            label="面板边框"
            description={appearance.verticalBackgroundOpacity === 0 ? "背景全透明时自动隐藏" : undefined}
            control={
              <Toggle
                aria-label="面板边框"
                checked={appearance.verticalBorder}
                disabled={appearance.verticalBackgroundOpacity === 0}
                onCheckedChange={(verticalBorder) => onUpdateAppearance({ verticalBorder })}
              />
            }
          />
          <SettingsRow
            label="顶部渐隐"
            control={
              <Toggle
                aria-label="顶部渐隐"
                checked={appearance.verticalTopFade}
                onCheckedChange={(verticalTopFade) => onUpdateAppearance({ verticalTopFade })}
              />
            }
          />
          <div className="p-3">
            <Button onClick={() => onUpdateAppearance(DEFAULT_VERTICAL_PANEL)}>恢复默认面板外观</Button>
          </div>
        </SettingsSection>
      )}

      <SettingsSection title="内容">
        {messageTypeOptions.map((option) => (
          <SettingsRow
            control={
              <Toggle
                aria-label={option.label}
                checked={option.checked}
                onCheckedChange={option.onChange}
              />
            }
            key={option.label}
            label={option.label}
          />
        ))}
      </SettingsSection>

      <SettingsSection title="弹幕窗口">
        <div className="grid grid-cols-2 gap-2 p-3 max-[519px]:grid-cols-1">
          <Button onClick={() => invoke("show_window", { label: "main" })}>
            显示弹幕窗口
          </Button>
          <Button onClick={() => invoke("hide_window", { label: "main" })}>
            隐藏弹幕窗口
          </Button>
        </div>
      </SettingsSection>

      <SettingsSection title="重置">
        <div className="p-3">
          <Button onClick={onResetAppearance}>恢复默认显示设置</Button>
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}
