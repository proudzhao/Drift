import { invoke } from "@tauri-apps/api/core";
import { FolderOpen, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../ui";
import { SettingsPage, SettingsRow, SettingsSection, StatusBanner, StatusDot } from "./settings-ui";

type Action = "status" | "enable" | "repair" | "openFolder" | "unregister";
type Setup = {
  registered: boolean;
  canRepair: boolean;
  files: "missing" | "ready" | "outdated" | "conflict" | "unavailable";
  folder: string;
};

const fileLabels = {
  missing: "未准备",
  ready: "已就绪",
  outdated: "有更新",
  conflict: "文件冲突",
  unavailable: "缺少应用资源",
};

function setup(action: Action) {
  return invoke<Setup | null>("chrome_video_setup", { action });
}

export function VideoSettings({ loggedIn = false }: { loggedIn?: boolean }) {
  const [state, setState] = useState<Setup | null>();
  const [pending, setPending] = useState<Action | null>("status");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let current = true;
    setup("status").then(
      (result) => { if (current) setState(result); },
      (reason) => { if (current) setError(String(reason)); },
    ).finally(() => { if (current) setPending(null); });
    return () => { current = false; };
  }, []);

  async function perform(action: Action) {
    setCopied(false);
    setPending(action);
    setError("");
    setNotice("");
    try {
      setState(await setup(action));
      if (action === "enable") {
        setNotice(state?.registered
          ? "扩展文件已更新。请在 Chrome 中重新加载扩展。"
          : "助手已注册。请在 Chrome 中加载扩展，已加载过则点击重新加载。");
      } else if (action === "repair") {
        setNotice("助手已重新注册到当前 Drift，扩展文件未更改。");
      } else if (action === "unregister") {
        setNotice("助手已取消注册。扩展文件已保留，如需移除扩展请在 Chrome 中操作。");
      }
    } catch (reason) {
      if (action === "status" || action === "repair") setState(undefined);
      setError(String(reason));
    } finally {
      setPending(null);
    }
  }

  async function copyFolder(folder: string) {
    try {
      await navigator.clipboard.writeText(folder);
      setCopied(true);
    } catch {
      setError("无法复制路径，请选中目录路径手动复制。");
    }
  }

  const busy = pending !== null;
  const ready = state?.files === "ready";
  const blocked = state?.files === "conflict" || state?.files === "unavailable";
  const refresh = (
    <Button disabled={busy} onClick={() => perform("status")} size="sm" variant="ghost">
      <RefreshCw aria-hidden size={12} />重新检查
    </Button>
  );

  return (
    <SettingsPage>
      <StatusBanner
        title="连接 B 站直播间或跟随视频"
        description={loggedIn
          ? "优先使用 Drift 的 B 站登录状态获取弹幕，登录失效时改为匿名获取。"
          : "当前匿名获取。登录 B 站可获取更完整的视频弹幕。"}
        tone="signal"
      />
      {error ? <StatusBanner actions={refresh} title="操作失败" description={error} tone="danger" /> : null}
      {notice ? <StatusBanner title="设置已更新" description={notice} tone="success" /> : null}
      {state === undefined && busy ? <StatusBanner title="正在检查助手和扩展文件…" /> : null}
      {state === null ? (
        <StatusBanner title="当前版本不支持视频弹幕" description="请使用包含 Chrome 助手的 macOS 或 Windows 版 Drift。" />
      ) : null}
      {state ? (
        <>
          <SettingsSection title="1 · 准备 Chrome 助手" actions={error ? null : refresh}>
            <SettingsRow
              label="本机助手"
              description={state.canRepair ? "原位置找不到 Drift。重新注册后，Chrome 将使用当前应用。" : (
                <StatusDot label={state.registered ? "已注册" : "未注册"} tone={state.registered ? "success" : "neutral"} />
              )}
              control={state.canRepair ? (
                <Button disabled={busy} onClick={() => perform("repair")} size="sm" variant="primary">重新注册助手</Button>
              ) : state.registered ? (
                <Button disabled={busy} onClick={() => perform("unregister")} size="sm">取消注册</Button>
              ) : (
                <Button disabled={busy || blocked} onClick={() => perform("enable")} size="sm" variant="primary">启用助手</Button>
              )}
            />
            <SettingsRow
              label="扩展文件"
              description={<StatusDot label={fileLabels[state.files]} tone={ready ? "success" : blocked ? "danger" : "neutral"} />}
              control={state.registered && !ready && !blocked ? (
                <Button disabled={busy} onClick={() => perform("enable")} size="sm" variant="primary">更新扩展文件</Button>
              ) : (
                <Button disabled={busy || !ready} onClick={() => perform("openFolder")} size="sm">
                  <FolderOpen aria-hidden size={13} />打开扩展目录
                </Button>
              )}
            />
            <div className="flex items-center gap-2 border-t border-drift-line px-3 py-2 text-[12px] leading-4 text-[var(--drift-ui-muted)]">
              <span className="min-w-0 flex-1 select-text break-all">{state.folder}</span>
              <Button disabled={busy || !ready} onClick={() => copyFolder(state.folder)} size="sm" variant="ghost">
                {copied ? "已复制" : "复制路径"}
              </Button>
            </div>
          </SettingsSection>
          {blocked ? (
            <StatusBanner title={fileLabels[state.files]} tone="warning" description={state.files === "conflict"
              ? "无法安全更新。请先备份并移走上面的扩展目录，再重新检查。"
              : "请重新安装 Drift，恢复随应用提供的扩展文件。"} />
          ) : null}
          <SettingsSection title="2 · 在 Chrome 中加载扩展" description="Drift 只能检查本机文件，扩展是否已加载请在 Chrome 中确认。">
            <ol className="m-0 grid list-decimal gap-1.5 py-3 pl-7 pr-3 text-[12px] leading-4 text-[var(--drift-ui-ink-soft)]">
              <li>在 Chrome 地址栏输入 <code className="select-text text-drift-ink">chrome://extensions</code>，打开「开发者模式」。</li>
              <li>点击「加载已解压的扩展程序」，{state.folder.startsWith("/") ? "按 ⌘⇧G 粘贴上方目录路径" : "将上方路径粘贴到文件夹选择窗口的地址栏并按回车"}，选择该文件夹。更新后点击扩展卡片上的重新加载按钮。</li>
              <li>打开 B 站直播间，点击「Drift」扩展发起连接。关闭网页不会断开，请在 Drift 的「直播间」页查看状态或断开。</li>
              <li>播放 B 站普通视频、番剧或影视，点击「Drift」扩展开始跟随。再次点击或关闭标签页即可停止并返回直播。</li>
            </ol>
          </SettingsSection>
        </>
      ) : null}
    </SettingsPage>
  );
}
