import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { addHistoryRule, listenHistoryFilters } from "../../utils/historyFilter";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_APP_CONFIG, DEFAULT_VERTICAL_PANEL } from "../../types/config";
import type {
  AppConfig,
  AppearanceConfig,
  FilterConfig,
  MessageDisplayConfig,
} from "../../types/config";

type UseControlConfigParams = {
  configReady?: boolean;
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
};

export type AppConfigUpdater = (current: AppConfig) => AppConfig;

export function useControlConfig({
  configReady,
  config,
  onConfigChange,
}: UseControlConfigParams) {
  const latestConfigRef = useRef(config);
  const onConfigChangeRef = useRef(onConfigChange);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useLayoutEffect(() => {
    latestConfigRef.current = config;
    onConfigChangeRef.current = onConfigChange;
  }, [config, onConfigChange]);

  const saveConfig = useCallback((updater: AppConfigUpdater) => {
    const operation = saveQueueRef.current.then(async () => {
      const nextConfig = updater(latestConfigRef.current);
      if (nextConfig === latestConfigRef.current) return;
      const savedConfig = await invoke<AppConfig>("save_app_config", {
        config: nextConfig,
      });
      latestConfigRef.current = savedConfig;
      onConfigChangeRef.current(savedConfig);
    });
    saveQueueRef.current = operation.catch(() => undefined);
    return operation;
  }, []);

  useEffect(() => {
    if (!configReady) return;
    const subscription = listenHistoryFilters(async (uid, action) => {
      let result: ReturnType<typeof addHistoryRule>["result"] = "failed";
      await saveConfig(current => {
        const change = addHistoryRule(current.filter.rules, uid, action);
        result = change.result;
        if (change.rules === current.filter.rules) return current;
        return { ...current, filter: { ...current.filter, rules: change.rules } };
      });
      return result;
    }).catch(() => undefined);
    return () => { void subscription.then(stop => stop?.()); };
  }, [configReady, saveConfig]);

  async function updateAppearance(nextAppearance: Partial<AppearanceConfig>) {
    await saveConfig((current) => ({
      ...current,
      appearance: {
        ...current.appearance,
        ...nextAppearance,
      },
    }));
  }

  async function updateMessageDisplay(
    nextMessageDisplay: Partial<MessageDisplayConfig>,
  ) {
    await saveConfig((current) => ({
      ...current,
      messageDisplay: {
        ...current.messageDisplay,
        ...nextMessageDisplay,
      },
    }));
  }

  async function updateUpdateConfig(nextUpdate: Partial<AppConfig["update"]>) {
    await saveConfig((current) => ({
      ...current,
      update: {
        ...current.update,
        ...nextUpdate,
      },
    }));
  }

  async function saveFilterRules(rules: FilterConfig["rules"]) {
    await saveConfig(current => {
      if (JSON.stringify(current.filter.rules) !== JSON.stringify(config.filter.rules)) {
        throw new Error("过滤规则已更新，请重试");
      }
      return { ...current, filter: { ...current.filter, rules } };
    });
  }

  async function resetAppearance() {
    await updateAppearance({
      fontSize: 20,
      fontFamily: "system",
      opacity: 0.94,
      scrollDuration: 12,
      density: "high",
      showUsername: false,
      color: "white",
      selfColor: DEFAULT_APP_CONFIG.appearance.selfColor,
      messageFlow: "horizontal",
      verticalOverflowPolicy: "realtime",
      ...DEFAULT_VERTICAL_PANEL,
    });
  }

  return {
    resetAppearance,
    saveConfig,
    saveFilterRules,
    updateAppearance,
    updateMessageDisplay,
    updateUpdateConfig,
  };
}
