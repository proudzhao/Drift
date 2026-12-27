import { useCallback, useEffect, useRef, useState } from "react";
import { Channel, invoke, Resource } from "@tauri-apps/api/core";
import type { DownloadEvent } from "@tauri-apps/plugin-updater";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { getUpdateErrorMessage } from "../../utils/updateErrorMessage";

const DEFAULT_RELEASE_URL = "https://github.com/proudzhao/Drift/releases/latest";

type AppVersion = {
  version: string;
};

type UpdateInfo = AppVersion & { rid: number; body: string | null };

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "not_available"
  | "downloading"
  | "installing"
  | "installed"
  | "portable"
  | "error";

export type AppUpdateState = {
  status: AppUpdateStatus;
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  notes: string;
  downloadedBytes: number;
  totalBytes?: number;
  error: string;
  checkedAt?: number;
  portable?: boolean;
  portableDownloadUrl?: string;
};

export const INITIAL_APP_UPDATE_STATE: AppUpdateState = {
  status: "idle",
  currentVersion: "",
  latestVersion: "",
  releaseUrl: DEFAULT_RELEASE_URL,
  notes: "",
  downloadedBytes: 0,
  error: "",
  portable: false,
  portableDownloadUrl: "",
};

type UseAppUpdateOptions = {
  checkOnStartup?: boolean;
  fallbackReleaseUrl?: string;
};

type AppVersionInfo = AppVersion & { portable?: boolean };
type PortableUpdateInfo = { version: string; downloadUrl: string };

export function useAppUpdate({
  checkOnStartup = false,
  fallbackReleaseUrl = DEFAULT_RELEASE_URL,
}: UseAppUpdateOptions = {}) {
  const pendingUpdateRef = useRef<Resource | null>(null);
  const checkIdRef = useRef(0);
  const startupCheckStartedRef = useRef(false);
  const [state, setState] = useState<AppUpdateState>({
    ...INITIAL_APP_UPDATE_STATE,
    releaseUrl: fallbackReleaseUrl,
  });

  const closePendingUpdate = useCallback(async () => {
    const pendingUpdate = pendingUpdateRef.current;
    pendingUpdateRef.current = null;
    if (!pendingUpdate) return;

    try {
      await pendingUpdate.close();
    } catch {
      // The resource may already be consumed by the install path.
    }
  }, []);

  const loadCurrentVersion = useCallback(async () => {
    try {
      const result = await invoke<AppVersionInfo>("get_app_version");
      const portable = result.portable === true;
      setState((current) => ({
        ...current,
        currentVersion: result.version,
        portable,
        portableDownloadUrl: portable ? current.portableDownloadUrl : "",
        status: portable && current.status === "idle" ? "portable" : current.status,
      }));
      return result;
    } catch {
      return null;
    }
  }, []);

  const checkForUpdate = useCallback(async () => {
    const checkId = ++checkIdRef.current;
    await closePendingUpdate();
    if (checkId !== checkIdRef.current) return null;

    setState((current) => ({
      ...current,
      status: "checking",
      latestVersion: "",
      notes: "",
      downloadedBytes: 0,
      totalBytes: undefined,
      error: "",
      releaseUrl: fallbackReleaseUrl,
    }));

    try {
      const appVersion = await loadCurrentVersion();
      const currentVersion = appVersion?.version ?? "";
      if (appVersion?.portable) {
        try {
          const portableUpdate = await invoke<PortableUpdateInfo>(
            "get_portable_update",
          );
          setState((current) => ({
            ...current,
            status: "portable",
            currentVersion,
            latestVersion: portableUpdate.version,
            notes: "便携版不会使用安装器更新，请退出 Drift 后下载 ZIP 并解压到新目录。",
            downloadedBytes: 0,
            totalBytes: undefined,
            error: "",
            checkedAt: Date.now(),
            releaseUrl: fallbackReleaseUrl,
            portableDownloadUrl: portableUpdate.downloadUrl,
            portable: true,
          }));
        } catch {
          setState((current) => ({
            ...current,
            status: "portable",
            currentVersion,
            latestVersion: "",
            notes: "无法获取最新版本号，请打开官方 Release 页面手动选择 Windows x64 便携版 ZIP。",
            downloadedBytes: 0,
            totalBytes: undefined,
            error: "",
            checkedAt: Date.now(),
            releaseUrl: fallbackReleaseUrl,
            portableDownloadUrl: "",
            portable: true,
          }));
        }
        return null;
      }
      const update = await invoke<UpdateInfo | null>("check_app_update");
      if (checkId !== checkIdRef.current) {
        if (update) await new Resource(update.rid).close();
        return null;
      }
      const checkedAt = Date.now();

      if (!update) {
        setState((current) => ({
          ...current,
          status: "not_available",
          currentVersion: currentVersion || current.currentVersion,
          latestVersion: "",
          notes: "",
          downloadedBytes: 0,
          totalBytes: undefined,
          error: "",
          checkedAt,
          releaseUrl: fallbackReleaseUrl,
        }));
        return null;
      }

      pendingUpdateRef.current = new Resource(update.rid);
      setState((current) => ({
        ...current,
        status: "available",
        currentVersion: currentVersion || current.currentVersion,
        latestVersion: update.version,
        notes: update.body ?? "",
        downloadedBytes: 0,
        totalBytes: undefined,
        error: "",
        checkedAt,
        releaseUrl: fallbackReleaseUrl,
      }));
      return update;
    } catch {
      if (checkId !== checkIdRef.current) return null;
      setState((current) => ({
        ...current,
        status: "error",
        downloadedBytes: 0,
        totalBytes: undefined,
        error: getUpdateErrorMessage("check"),
        checkedAt: Date.now(),
        releaseUrl: fallbackReleaseUrl,
      }));
      return null;
    }
  }, [closePendingUpdate, fallbackReleaseUrl, loadCurrentVersion]);

  const handleDownloadEvent = useCallback((event: DownloadEvent) => {
    setState((current) => {
      if (event.event === "Started") {
        return {
          ...current,
          status: "downloading",
          downloadedBytes: 0,
          totalBytes: event.data.contentLength,
        };
      }

      if (event.event === "Progress") {
        return {
          ...current,
          status: "downloading",
          downloadedBytes: current.downloadedBytes + event.data.chunkLength,
        };
      }

      return {
        ...current,
        status: "installing",
      };
    });
  }, []);

  const installUpdate = useCallback(async () => {
    if (state.portable) {
      try {
        await openUrl(state.portableDownloadUrl || fallbackReleaseUrl);
        setState((current) => ({
          ...current,
          status: "portable",
          releaseUrl: fallbackReleaseUrl,
          error: "",
        }));
      } catch {
        setState((current) => ({
          ...current,
          status: "error",
          error: "无法打开官方 Release 下载页，请手动打开 GitHub Releases。",
          releaseUrl: fallbackReleaseUrl,
        }));
      }
      return;
    }
    const update = pendingUpdateRef.current;
    if (!update) {
      setState((current) => ({
        ...current,
        status: "error",
        error: "没有可安装的更新，请先检查更新。",
        releaseUrl: fallbackReleaseUrl,
      }));
      return;
    }

    if (isWindowsPlatform()) {
      const confirmed = window.confirm(
        "安装更新会关闭 Drift。请确认当前直播使用场景可以中断。",
      );
      if (!confirmed) {
        return;
      }
    }

    setState((current) => ({
      ...current,
      status: "downloading",
      downloadedBytes: 0,
      totalBytes: undefined,
      error: "",
      releaseUrl: fallbackReleaseUrl,
    }));

    pendingUpdateRef.current = null;
    try {
      const onEvent = new Channel<DownloadEvent>();
      onEvent.onmessage = handleDownloadEvent;
      await invoke("install_app_update", { rid: update.rid, onEvent });
      setState((current) => ({
        ...current,
        status: "installed",
        downloadedBytes: current.totalBytes ?? current.downloadedBytes,
        error: "",
        releaseUrl: fallbackReleaseUrl,
      }));
    } catch {
      setState((current) => ({
        ...current,
        status: "error",
        error: getUpdateErrorMessage("download_install"),
        releaseUrl: fallbackReleaseUrl,
      }));
    }
  }, [
    fallbackReleaseUrl,
    handleDownloadEvent,
    state.portable,
    state.portableDownloadUrl,
  ]);

  const restartApp = useCallback(async () => {
    try {
      await relaunch();
    } catch {
      setState((current) => ({
        ...current,
        status: "error",
        error: getUpdateErrorMessage("restart"),
        releaseUrl: fallbackReleaseUrl,
      }));
    }
  }, [fallbackReleaseUrl]);

  useEffect(() => {
    return () => {
      checkIdRef.current++;
      startupCheckStartedRef.current = false;
      void closePendingUpdate();
    };
  }, [closePendingUpdate]);

  useEffect(() => {
    if (!checkOnStartup || startupCheckStartedRef.current) return;

    startupCheckStartedRef.current = true;
    void checkForUpdate();
  }, [checkForUpdate, checkOnStartup]);

  return {
    checkForUpdate,
    installUpdate,
    loadCurrentVersion,
    restartApp,
    state,
  };
}

function isWindowsPlatform() {
  return /win/i.test(navigator.platform) || /windows/i.test(navigator.userAgent);
}
