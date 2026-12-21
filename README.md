# Drift

Drift 把 B 站弹幕显示在透明置顶的桌面窗口里。你可以一边听直播一边做别的事，也可以用 Chrome 看视频，让桌面弹幕跟随播放进度。视频仍由浏览器播放。

> **当前源码版本为 v0.9.3，尚未发布安装包。** 已发布的 v0.9.2 安装包不含视频弹幕功能。请先按[本地构建](#本地构建)生成应用，再按下方步骤启用扩展。Windows x64 视频弹幕仍在测试阶段，尚未实机验证。

> 小提示：独占全屏游戏通常会遮住桌面悬浮窗口。如果想在游戏时显示弹幕，建议把游戏显示模式调整为“无边框窗口”或“窗口化全屏”。

## 功能特性

- 最多同时连接 5 个 B 站直播间，在同一窗口查看弹幕和各房间的在线观看人数。
- 跟随 Chrome 中的 B 站视频，暂停、拖动进度或切换分 P 时同步调整弹幕。
- 透明、置顶、无边框弹幕窗口。
- 鼠标穿透显示模式，不影响操作桌面和其他应用。
- 支持 B 站扫码登录，登录凭据保存在系统安全存储中。登录并连接直播间后，可通过快捷键打开发送窗口发送普通文本弹幕。

## 界面预览

普通显示模式：

![Drift 普通显示模式](assets/normal_mode.png)

编辑模式：

![Drift 编辑模式](assets/edit_mode.png)

设置页面：

<img src="assets/settings.png" alt="Drift 设置页面" width="400"/>

## 下载安装

前往 Releases 页面下载：

[Download Drift](https://github.com/proudzhao/Drift/releases)

macOS 用户下载 `.dmg` 文件：

- Apple Silicon：下载 `aarch64.dmg`
- Intel Mac：下载 `x64.dmg`

Windows 用户下载 `.exe` 或 `.msi` 安装包。

> 当前版本尚未进行 macOS Developer ID 签名和 Apple 公证。macOS 可能会提示“无法验证开发者”或“应用已损坏，无法打开”。如果你确认安装包来自本仓库 Releases 页面，可以将应用拖入“应用程序”后执行：
>
> ```bash
> xattr -dr com.apple.quarantine /Applications/drift.app
> ```

## 观看直播弹幕

1. 启动 Drift。
2. 打开设置窗口。
3. 在“直播间”页输入 B 站直播间房间号。
4. 点击“连接”。
5. 弹幕会显示在透明悬浮窗口中。
6. 调整好窗口区域后，点击“完成”进入鼠标穿透显示模式。

## 跟随 B 站视频（Google Chrome）

扩展随应用提供，无需单独下载或注册 Chrome 开发者账号。请使用 Chrome 106 或更高版本。已在 Apple Silicon 上验证，Intel Mac 尚未实测。

### 首次设置

1. macOS 将 `drift.app` 放到「应用程序」并打开，不要直接从磁盘镜像启动。Windows 请先安装测试版，使用与 Chrome 相同的用户正常启动 Drift。
2. 进入「设置 → 连接 → 视频弹幕」，点击「启用助手」。看到「本机助手 已注册」和「扩展文件 已就绪」后，点击「复制路径」。
3. 在 Chrome 地址栏打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」。
4. 在文件选择窗口中，macOS 按 `⌘⇧G`，Windows 点击地址栏，粘贴刚才复制的路径，按回车并选择该目录。确认扩展名称为「Drift · B 站视频弹幕」。

请保留 Drift 准备的扩展目录。不要选择仓库里的 `drift/chrome-extension` 或 `local` 子目录。

### 开始与停止

保持 Drift 运行，在 Chrome 打开 B 站普通视频页（`www.bilibili.com/video/BV…`），播放后点击扩展图标。只有点击后才会跟随当前标签页，不需要先连接直播间。暂停视频时弹幕也会暂停，拖动进度后旧弹幕会清空。

再次点击扩展图标或关闭视频标签页即可停止。如果已连接直播间，跟随期间直播连接会保留；停止后恢复显示新到的直播弹幕，不补刷之前的消息。

### 更新与移除

- **移动应用：** 如果原位置已没有 Drift，在「视频弹幕」页点击「重新注册助手」，让 Chrome 使用当前应用。若旧副本仍在，请先用旧副本取消注册，再在新位置启用助手。
- **更新：** 如果 Drift 提示「扩展文件 有更新」，先点击「更新扩展文件」，再到 `chrome://extensions/` 点击该扩展卡片上的「重新加载」。
- **移除：** 先停止跟随，在 Chrome 中移除扩展，再回到 Drift 的「视频弹幕」页点击「取消注册」。取消注册只移除助手注册，不会删除扩展目录。

## 默认快捷键

```text
切换编辑模式
macOS: Command+Option+K
Windows / Linux: Control+Alt+K

显示或隐藏弹幕窗口
macOS: Command+Option+J
Windows / Linux: Control+Alt+J

打开发送弹幕窗口
macOS: Command+Option+Enter
Windows / Linux: Control+Alt+Enter
```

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

## 登录与发送弹幕

发送弹幕需要先登录 B 站，并且当前已经连接直播间。

推荐流程：

1. 打开设置窗口的“账号”页。
2. 点击扫码登录，并使用 B 站客户端扫码确认。
3. 回到“直播间”页连接直播间。
4. 使用发送弹幕快捷键打开发送窗口。
5. 输入普通文本弹幕后按 Enter 或点击发送。
6. 点击“x”按钮 或 按下 Esc 按键关闭发送窗口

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
