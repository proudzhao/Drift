<p align="center">
  <img src="drift/public/icon.png" width="76" height="76" alt="Drift 应用图标" />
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
  <strong>悬浮于桌面，不打扰专注。</strong><br />
  轻量级 B 站桌面弹幕工具，支持多直播间合流与视频弹幕实时同步。
</p>

<p align="center">
  <strong><a href="#下载安装">下载</a> · <a href="#直播弹幕">连接直播间</a> · <a href="#视频弹幕">设置 Chrome</a> · <a href="#编辑与快捷键">编辑与快捷键</a> · <a href="#常见问题">常见问题</a></strong>
</p>

<p align="center">
  <a href="assets/video_mode.png"><img src="assets/video_mode.png" width="640" alt="直播弹幕：普通消息、醒目留言、礼物和舰长上舰动画" /></a><br />
  <sub>直播互动示例 · 醒目留言（SC）、礼物和上舰动画。所有截图均使用模拟数据，点击可看原图。</sub>
</p>

## 下载安装

**当前稳定版：[Drift v1.3.5](https://github.com/proudzhao/Drift/releases/tag/v1.3.5)** · 随附 Chrome 扩展 1.3.0

| 系统 | 下载 |
| --- | --- |
| Windows x64 安装版 | [EXE（推荐）](https://github.com/proudzhao/Drift/releases/download/v1.3.5/drift-1.3.5-windows-x64-setup.exe) · [MSI](https://github.com/proudzhao/Drift/releases/download/v1.3.5/drift-1.3.5-windows-x64.msi) |
| Windows x64 便携版 | [ZIP（免安装）](https://github.com/proudzhao/Drift/releases/download/v1.3.5/drift-1.3.5-windows-x64-portable.zip) |
| macOS | [DMG（Apple 芯片）](https://github.com/proudzhao/Drift/releases/download/v1.3.5/drift-1.3.5-darwin-aarch64.dmg) · [DMG（Intel）](https://github.com/proudzhao/Drift/releases/download/v1.3.5/drift-1.3.5-darwin-x64.dmg) |

- **Windows 安装版**：任选 EXE 或 MSI，按提示安装。
- **Windows 便携版**：将 ZIP 完整解压到可写目录，打开 `Drift` 文件夹并运行 `drift.exe`。请保留 `portable.flag` 和随附文件。设置与记录保存在同目录的 `data` 文件夹，登录凭据仍由 Windows 凭据管理器保管。
- **macOS**：按芯片类型下载并打开 DMG，将 Drift 拖入「应用程序」后启动。

<details>
<summary>Windows 提示「已保护你的电脑」？</summary>

如果 Microsoft Defender SmartScreen 提示安装包是「无法识别的应用」，请点击「更多信息」，核对文件名。仅在确认安装包来自本仓库 Releases 且文件名与所选版本一致后，才点击「仍要运行」继续安装。

如果系统明确检测到恶意软件，或你无法确认安装包来源，请停止安装。不要关闭系统防护。

</details>

<details>
<summary>macOS 提示「无法验证开发者」或「应用已损坏」？</summary>

Drift 尚未通过 Developer ID 签名和 Apple 公证。仅在确认安装包来自本仓库 Releases 后，才可在终端移除该应用的隔离标记：

```bash
xattr -dr com.apple.quarantine /Applications/drift.app
```

</details>

## 直播弹幕

在「设置 → 连接 → 直播间」输入房间号，点击**连接**。无需安装扩展。常看的房间可以保存、分组和搜索；点「多选 → 连接已选房间」可同时连接最多 5 个房间。

也可以在 Chrome 打开 B 站直播间，点击 [Drift 扩展](#视频弹幕)直接连接。未匹配常用房间的连接会显示在「临时连接」中，点击主播头像可打开直播间。关闭网页不会断开连接，请在 Drift 的「直播间」页断开或重试。

<details>
<summary>查看直播间列表与多房弹幕示例</summary>

<p align="center">
  <a href="assets/settings.png"><img src="assets/settings.png" width="480" alt="常用直播间列表：主播头像、开播状态、标题和连接状态" /></a><br />
  <sub>停留在此页时，开播状态每分钟刷新，也可手动刷新。点击头像可打开直播间。</sub>
</p>
<p align="center">
  <a href="assets/normal_mode.png"><img src="assets/normal_mode.png" width="600" alt="深夜电台和游戏实况的消息带有不同颜色的来源标签，顶部显示同接人数" /></a><br />
  <sub>顶部显示各房间的同接人数，彩色标签区分消息来源。</sub>
</p>

</details>

<details>
<summary>屏蔽消息、高亮关键词或关注特定用户</summary>

在「设置 → 显示 → 过滤规则」中点击**新增规则**。例如，屏蔽含“抽奖”的弹幕，为“点歌”设置高亮颜色，或按 UID 突出显示某位观众的发言。无需连接直播间，点击**规则测试**就能查看示例弹幕会命中哪些规则。

<p align="center">
  <a href="assets/filter_settings.png"><img src="assets/filter_settings.png" width="480" alt="过滤规则：按类型筛选屏蔽、关键词高亮和关注高亮规则，可离线测试和批量管理" /></a>
</p>

</details>

**本地记录**：在「直播间」开启后，Drift 按日期和房间号保存弹幕到 TXT 文件，并标记连接、断开和重连时间，方便区分断线和无人发言的时段。

**发送弹幕**：在「账号」扫码登录 B 站，连接直播间后用[快捷键](#编辑与快捷键)打开发送窗口。按 `Enter` 发送，`Esc` 关闭。仅支持普通文本，每条最多 60 个字符，连续发送有频率限制。

> **macOS 为什么请求访问钥匙串？**<br />
> Drift 使用系统钥匙串保存 B 站登录凭据，不会读取你的 Mac 密码。拒绝访问后仍可匿名看弹幕，但可能无法登录或发送弹幕。

## 视频弹幕

适用于 **Chrome 106+**。随附扩展可连接直播间，也能跟随普通视频、番剧和影视。观看视频无需先连接直播间。

**已安装旧版扩展？** 在 Drift「设置 → 连接 → 视频弹幕」点击**更新扩展文件**，再到 `chrome://extensions/` 重新加载扩展，确认版本为 `1.3.0`。

1. 启动 Drift，进入「设置 → 连接 → 视频弹幕」，点击**启用助手**。看到「已注册」和「已就绪」后点击**复制路径**。Windows 请用运行 Chrome 的同一用户启动 Drift。
2. 打开 `chrome://extensions/`，开启**开发者模式**，点击**加载已解压的扩展程序**。在文件选择框粘贴路径（Mac 按 `⌘ ⇧ G`，Windows 点击地址栏），选择该目录。
3. 保持 Drift 运行，在 B 站页面点击扩展 **Drift · B 站视频弹幕**。

- **直播间**：显示 ✓ 表示请求已受理或房间已在连接中，实际状态以 Drift「直播间」页为准。此时会停止视频跟随，恢复直播显示。
- **视频页**：点击开始跟随，再次点击或关闭标签页即可停止。

暂停、拖动进度、切换分 P 或同页切集时，弹幕会同步调整。整页刷新后请再点一次扩展。跟随期间保留直播连接，停止后只显示新到的直播消息。

<details>
<summary>查看设置截图、弹幕获取说明与扩展维护方法</summary>

<p align="center">
  <a href="assets/video_settings.png"><img src="assets/video_settings.png" width="480" alt="视频弹幕设置：本机助手已注册、扩展文件已就绪及复制路径按钮" /></a>
</p>

- **加载**：「已就绪」仅表示本机文件已备好，请在 Chrome 扩展页确认加载成功。保留复制路径指向的目录，不要选源码目录。
- **数量**：支持滚动、顶部、底部和反向弹幕。匿名也可使用，在 Drift 登录通常能获取更多弹幕；实际显示量受平台返回、类型和轨道密度限制。扩展不读取 Chrome 登录凭据。
- **更新**：提示「有更新」时，点击「更新扩展文件」，再在 Chrome 扩展页点击「重新加载」。
- **移动**：旧副本还在时，先用它取消注册，再在新位置启用助手；原位置已无应用时点击「重新注册助手」。
- **移除**：停止跟随，在 Chrome 移除扩展，再回到 Drift 取消注册。此操作不会删除扩展目录。

</details>

## 编辑与快捷键

| 操作 | Windows | macOS |
| --- | --- | --- |
| 切换编辑模式 | `Ctrl + Alt + K` | `⌘ ⌥ K` |
| 显示 / 隐藏弹幕 | `Ctrl + Alt + J` | `⌘ ⌥ J` |
| 打开发送窗口 | `Ctrl + Alt + Enter` | `⌘ ⌥ Enter` |

进入编辑模式后，拖动弹幕框调整位置，拖动四角缩放。工具条可以单独拖走。点击**完成**恢复鼠标穿透。快捷键可在设置中修改。

<p align="center">
  <a href="assets/edit_mode.png"><img src="assets/edit_mode.png" width="600" alt="编辑模式：弹幕框四角可缩放，独立工具条位于框外" /></a>
</p>

- **弹幕显示**：横向滚动与纵向聊天流分别记住大小和位置。可选本机字体、预览普通弹幕颜色，调整字号、速度、密度和透明度，也可选择是否显示用户名及各类消息。
- **纵向聊天流**：自定义背景颜色、透明度、圆角、边框和顶部渐隐。消息多时，选「实时优先」跟上现场，或「完整优先」尽量看全。
- **历史与统计**：回看最近 10,000 条消息，查看弹幕与同接趋势、SC 金额、礼物、各级上舰、观众排行和热词。可对比直播间，复制简略或详细摘要。

<p align="center">
  <a href="assets/vertical.png"><img src="assets/vertical.png" width="284" alt="纵向聊天流：半透明背景上的普通弹幕、礼物和醒目留言" /></a>
  <a href="assets/stats.png"><img src="assets/stats.png" width="284" alt="弹幕统计：消息趋势、发言人数、同接和互动概览" /></a><br />
  <sub>纵向聊天流 · 弹幕统计</sub>
</p>

<details>
<summary>调试显示效果：模拟弹幕与渲染性能</summary>

在「设置 → 诊断」开启 **Mock 弹幕**，即可在编辑工具条选择场景、消息比例和时长，或单发指定礼物、金额的 SC 和不同等级的上舰消息。模拟消息不会发往直播间。打开**性能**查看帧率、队列、入场延迟和丢弃率。

<p align="center">
  <a href="assets/mock.png"><img src="assets/mock.png" width="284" alt="Mock 弹幕：模拟场景、消息配比、发送速率和运行时长" /></a>
  <a href="assets/performance.png"><img src="assets/performance.png" width="284" alt="渲染性能：帧率、可用轨道、等待队列和延迟等模拟数据" /></a>
</p>

</details>

## 常见问题

<details>
<summary>游戏里看不到弹幕，或连接、登录、发送失败？</summary>

独占全屏可能遮住弹幕，请改用无边框窗口或窗口化全屏。连接、登录或发送异常时，在「诊断」中测试 API、打开日志目录或导出诊断报告。报告含版本、系统、配置、近期日志和认证、发送状态，不含完整 Cookie、CSRF 或弹幕正文。反馈前请检查内容。

</details>

<details>
<summary>macOS 为什么请求访问钥匙串？</summary>

Drift 用系统钥匙串保存 B 站登录凭据（服务 `com.proudzhao.drift.bilibili.auth`，账户 `bilibili-cookie-bundle`）。密码只由系统接收，Drift 不读取、保存或上传系统密码。拒绝后仍可匿名观看，但登录和发送可能不可用。在「账号」退出登录会删除本机凭据。

</details>

<details>
<summary>如何检查更新？会使用第三方镜像吗？</summary>

在「关于」可手动检查更新或关闭启动检查。

- **安装版**：检查和下载优先访问 GitHub，失败后尝试 GH-Proxy（`gh-proxy.org`、`gh-proxy.com`）。代理可见 IP 和公开文件路径，不会收到 B 站登录信息。Drift 仍会验证更新包签名。
- **Windows 便携版**：发现更新后手动下载新版 ZIP，不会自动运行安装程序。退出 Drift，备份并保留原有的 `data` 文件夹，再用新版压缩包中的文件更新程序。

</details>

<details>
<summary>开发者：源码结构与本地构建</summary>

安装 Node.js、npm、Rust 和 Tauri 2 系统依赖后运行：

```bash
cd drift
npm ci
npm run tauri dev
```

[React / TypeScript 前端](drift/src/) · [Tauri / Rust 后端](drift/src-tauri/) · [Chrome 扩展](drift/chrome-extension/) · [发布流程](.github/workflows/) · [截图](assets/)

常规构建运行 `npm run tauri build`。默认开发模式不启用视频跟随；如需本地试用，在 `drift/` 下按平台构建测试包，安装后按[视频弹幕](#视频弹幕)设置助手。更换路径或卸载前先停止跟随并取消注册。

**macOS**：将 `src-tauri/target/release/bundle/macos/drift.app` 复制到「应用程序」。

```bash
npm run tauri -- build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

**Windows x64**：运行 `src-tauri/target/release/bundle/nsis/` 下的 EXE。未签名安装包仅供本地测试。

```powershell
npm run tauri -- build --bundles nsis --no-sign
```

</details>
