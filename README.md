<p align="center">
  <img src="drift/public/icon.png" width="96" height="96" alt="Drift 应用图标" />
</p>

<h1 align="center">Drift</h1>

<p align="center">
  <a href="https://github.com/proudzhao/Drift/releases/latest"><img alt="最新正式版" src="https://img.shields.io/github/v/release/proudzhao/Drift?style=plastic&amp;logo=github&amp;logoColor=white&amp;color=0d9488" /></a>
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/badge/license-MIT-0077a8?style=plastic" /></a>
  <a href="#下载安装"><img alt="macOS：Apple Silicon 和 Intel" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%2B%20Intel-222222?style=plastic&amp;logo=apple&amp;logoColor=white" /></a>
  <a href="#下载安装"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-0078d4?style=plastic" /></a>
  <a href="#视频弹幕"><img alt="视频弹幕：Chrome 106 或更高版本" src="https://img.shields.io/badge/Chrome-106%2B-26834a?style=plastic&amp;logo=googlechrome&amp;logoColor=white" /></a>
</p>

<p align="center">
  让 B 站弹幕飘过桌面。最多同时看 5 个直播间，也能跟随 Chrome 里的视频进度。
</p>

<p align="center">
  <strong><a href="#下载安装">下载</a> · <a href="#视频弹幕">设置 Chrome 视频弹幕</a> · <a href="#观看直播弹幕">连接直播间</a> · <a href="#默认快捷键">默认快捷键</a></strong>
</p>

![Drift 桌面弹幕样式示意：普通弹幕、醒目留言（SC）、小花花礼物和舰长上舰动画](assets/video_mode.png)

<p align="center"><sub>直播弹幕示例：普通弹幕、醒目留言（SC）、礼物和上舰动画。视频跟随模式不显示直播互动消息。</sub></p>

## 下载安装

按系统选择安装包，或[查看发布说明和全部安装包](https://github.com/proudzhao/Drift/releases/tag/v1.2.2)。

| 系统 | 直接下载 | 安装方式 |
| --- | --- | --- |
| Windows x64 | [EXE（推荐）](https://github.com/proudzhao/Drift/releases/download/v1.2.2/drift-1.2.2-windows-x64-setup.exe) · [MSI](https://github.com/proudzhao/Drift/releases/download/v1.2.2/drift-1.2.2-windows-x64.msi) | 二选一，运行安装程序。 |
| Mac · Apple 芯片 | [DMG（Apple Silicon）](https://github.com/proudzhao/Drift/releases/download/v1.2.2/drift-1.2.2-darwin-aarch64.dmg) | 打开磁盘镜像，将 Drift 拖到「应用程序」。 |
| Mac · Intel 处理器 | [DMG（Intel）](https://github.com/proudzhao/Drift/releases/download/v1.2.2/drift-1.2.2-darwin-x64.dmg) | 打开磁盘镜像，将 Drift 拖到「应用程序」。 |

**Chrome 扩展已随应用打包**，无需另下插件或编译源码。只看直播弹幕可以跳过扩展设置。

<details>
<summary>macOS 提示「无法验证开发者」或「应用已损坏」？</summary>

> 当前版本尚未进行 macOS Developer ID 签名和 Apple 公证。macOS 可能会提示“无法验证开发者”或“应用已损坏，无法打开”。如果你确认安装包来自本仓库 Releases 页面，可以将应用拖入“应用程序”后执行：
>
> ```bash
> xattr -dr com.apple.quarantine /Applications/drift.app
> ```

</details>

## 视频弹幕

使用 **Google Chrome 106 或更高版本**。只需首次手动加载扩展，不需要 Chrome 开发者账号，也不需要连接直播间。

### 首次设置

1. 启动已安装的 Drift。macOS 请从「应用程序」打开，不要从磁盘镜像启动；Windows 请用运行 Chrome 的同一个用户打开 Drift。
2. 进入「设置 → 连接 → 视频弹幕」，点击「启用助手」。看到「本机助手 已注册」和「扩展文件 已就绪」后，点击「复制路径」。
3. 在 Chrome 地址栏打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」。
4. 在文件选择窗口中，macOS 按 `⌘⇧G`，Windows 点击地址栏，粘贴刚才复制的路径，按回车并选择该目录。确认扩展名称为「Drift · B 站视频弹幕」。

<img src="assets/video_settings.png" alt="视频弹幕设置：本机助手已注册，扩展文件已就绪，路径右侧可复制" width="720" />

「已就绪」表示本机文件已准备好，是否加载成功请在 Chrome 扩展页确认。请保留 Drift 准备的目录，不要选择源码中的 `drift/chrome-extension` 或 `local` 子目录。

### 开始与停止

保持 Drift 运行，在 Chrome 打开 B 站普通视频页（`www.bilibili.com/video/BV…`）。播放后，点击 Chrome 工具栏的「扩展程序」，选择 **Drift · B 站视频弹幕**，开始跟随当前标签页。可以将它固定到工具栏，方便下次点击。

暂停视频时弹幕也会暂停；拖动进度或切换分 P 后，Drift 会清空旧弹幕，按新的播放位置继续显示。

Drift 也可跟随番剧和影视播放页（`/bangumi/play/ep…`、`ss…`），支持同页切集、顶部、底部及反向弹幕。若切集时整个页面重新加载，请再次点击扩展。登录 Drift 的 B 站账号后会优先使用该登录状态获取弹幕，未登录也可使用。扩展不读取 Chrome 登录凭据；实际显示数量受平台返回、弹幕类型和轨道密度限制。

再次点击扩展图标或关闭视频标签页即可停止。如果已连接直播间，跟随期间直播连接会保留；停止后恢复显示新到的直播弹幕，不补刷之前的消息。

### 更新与移除

- **移动应用：** 如果原位置已没有 Drift，在「视频弹幕」页点击「重新注册助手」，让 Chrome 使用当前应用。若旧副本仍在，请先用旧副本取消注册，再在新位置启用助手。
- **更新：** 如果 Drift 提示「扩展文件 有更新」，先点击「更新扩展文件」，再到 `chrome://extensions/` 点击该扩展卡片上的「重新加载」。
- **移除：** 先停止跟随，在 Chrome 中移除扩展，再回到 Drift 的「视频弹幕」页点击「取消注册」。取消注册只移除助手注册，不会删除扩展目录。

## 观看直播弹幕

在 Drift 的「设置 → 连接 → 直播间」中输入房间号，点击「连接」。常看的房间可以保存并分组。

「常用直播间」会显示主播头像、直播标题和开播状态。停留在直播间页面时，状态每分钟自动刷新一次，也可以点击搜索框旁的刷新按钮。

要同时看多个直播间，点击「多选」，勾选房间后点击「连接已选房间」，最多同时连接 5 个。

<img src="assets/settings.png" alt="直播间设置：常用直播间列表显示主播头像、直播标题、开播状态和连接状态" width="720" />

**编辑模式**下，拖动窗口调整位置，拖动四角改变大小。底部工具栏可以查看弹幕历史和统计。

![编辑模式：拖动区域、四角缩放和底部工具栏](assets/edit_mode.png)

点击「完成」后，鼠标可以穿透悬浮窗操作下方应用。多房间弹幕带有来源标签，顶部显示各房间的在线观看人数。想重新调整位置时，用下方快捷键切回编辑模式。

![直播弹幕示例：深夜电台与游戏实况的消息和同接人数](assets/normal_mode.png)

> 独占全屏游戏可能遮住悬浮窗。可以尝试「无边框窗口」或「窗口化全屏」。

## 默认快捷键

| 操作 | Windows | macOS |
| --- | --- | --- |
| 切换编辑模式 | `Ctrl + Alt + K` | `⌘ + ⌥ + K` |
| 显示或隐藏弹幕窗口 | `Ctrl + Alt + J` | `⌘ + ⌥ + J` |
| 打开发送弹幕窗口 | `Ctrl + Alt + Enter` | `⌘ + ⌥ + Enter` |

如果快捷键与其他应用冲突，可以在设置窗口的“快捷键”页修改。

## 设置说明

设置窗口包含以下页面：

- 直播间：连接或断开直播间，查看主播名称，管理常用直播间、自定义分组和搜索。
- 视频弹幕：启用 Chrome 助手、准备和更新扩展文件。
- 弹幕显示：调整字号、透明度、滚动速度、显示密度、用户名显示和消息类型开关。
- 过滤规则：添加高级过滤规则，用于隐藏或高亮指定弹幕。
- 快捷键：修改编辑模式、弹幕窗口显示/隐藏、发送弹幕窗口快捷键。
- 诊断：测试 B 站 API 链路，打开日志目录，导出诊断报告，启用 Mock 弹幕测试。
- 账号：扫码登录 B 站，查看账号状态，校验登录态，退出登录。
- 关于：查看当前版本，手动检查更新。

检查更新和下载优先访问 GitHub。连接失败时，Drift 会尝试通过第三方 GH-Proxy（`gh-proxy.org`、`gh-proxy.com`）获取公开更新文件。代理可见请求 IP 和文件路径，不会收到 B 站登录信息。更新包仍由 Drift 验证签名。可在「关于」关闭启动时自动检查。

## 登录与发送弹幕

发送弹幕需要先登录 B 站，并且当前已经连接直播间。

推荐流程：

1. 打开设置窗口的“账号”页。
2. 点击扫码登录，并使用 B 站客户端扫码确认。
3. 回到“直播间”页连接直播间。
4. 使用发送弹幕快捷键打开发送窗口。
5. 输入普通文本弹幕后按 Enter 或点击发送。
6. 点击关闭按钮或按 `Esc` 关闭发送窗口。

发送说明：

- Drift 只支持普通文本弹幕发送。
- 单条弹幕长度限制为 60 个 Unicode 字符。
- 本地会限制连续发送频率，避免误触造成高频发送。

## macOS 钥匙串密码提示说明

在 macOS 上使用扫码登录、校验登录状态、发送弹幕或退出登录时，系统可能会弹出“Drift 想要访问钥匙串”之类的密码窗口。这是 macOS Keychain 的系统安全机制，不是 Drift 自己绘制的密码框，也不是在索要你的密码。

Drift 使用钥匙串保存 B 站登录后得到的 Cookie 信息，目的是避免把敏感登录凭据明文写入配置文件。保存项使用：

```text
Service: com.proudzhao.drift.bilibili.auth
Account: bilibili-cookie-bundle
```

需要强调：

- Drift 不会读取、保存或上传你的 macOS 登录密码。
- macOS 密码只由系统钥匙串窗口接收，用于确认你允许 Drift 访问它自己保存的 B 站登录凭据。
- Drift 的诊断报告和日志不会输出完整 Cookie、`SESSDATA`、`bili_jct`、`refresh_token` 或完整请求头。
- 如果你拒绝钥匙串访问，Drift 仍可匿名接收弹幕，但账号状态、登录态请求和发送弹幕可能不可用。

如果你不想继续保留登录状态，可以在设置窗口“账号”页点击退出登录，Drift 会删除本机保存的 B 站登录凭据。

## 诊断与反馈

如果连接失败、登录状态异常或发送弹幕失败，可以在设置窗口“诊断”页：

1. 点击“测试 API”检查当前直播间相关 B 站接口。
2. 点击“打开日志目录”查看本机日志。
3. 点击“导出诊断报告”生成文本报告。

诊断报告会包含应用版本、系统信息、最近日志、当前配置、B 站认证状态和弹幕发送状态。报告会做脱敏处理，不会包含完整 Cookie、CSRF 或弹幕正文。

## 本地开发

项目基于 Tauri、React、TypeScript 和 Rust。

环境要求：

- Node.js
- npm
- Rust
- Tauri 所需系统依赖

安装依赖：

```bash
cd drift
npm install
```

启动开发模式：

```bash
npm run tauri dev
```

## 本地构建

完成上方依赖安装后，在 `drift/` 目录中执行。要试用 macOS 视频弹幕，请构建包含本地扩展的 `.app`，无需配置更新签名：

```bash
npm run tauri -- build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

将 `src-tauri/target/release/bundle/macos/drift.app` 复制到「应用程序」，然后按「首次设置」启用助手。默认的开发模式不启用视频跟随。

Windows x64 本地测试可在 `drift/` 中构建 NSIS 安装包（不签名，不用于正式发布）：

```powershell
npm run tauri -- build --bundles nsis --no-sign
```

安装 `src-tauri/target/release/bundle/nsis/` 中的 `.exe` 后按「首次设置」操作。卸载或更换安装路径前先停止跟随并在设置中取消注册。

常规构建：

```bash
npm run tauri build
```

## 项目结构

```text
Drift/
├── drift/
│   ├── chrome-extension/ # Chrome 扩展源码，由 macOS 和 Windows 构建打包
│   ├── src/              # React / TypeScript 前端
│   ├── src-tauri/        # Tauri / Rust 后端
│   ├── package.json
│   └── vite.config.ts
├── .github/workflows/    # GitHub Actions 发布流程
├── assets/               # README 截图资源
└── README.md
```
