# Antigravity Wallpaper

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![LINUX DO](https://img.shields.io/badge/Community-LINUX%20DO-1c1c1e)](https://linux.do)

在 Antigravity 中显示本机 **Wallpaper Engine** 的视频 / 网页壁纸，或导入自己的本地视频与图片作为动态背景。

纯 Node.js 实现，**零第三方依赖**（无需 `npm install`），不修改客户端安装文件。

![Antigravity Wallpaper 动态壁纸、光学输入框、实时用量与双像素桌宠](imgs/img2.png)

![毛玻璃控制面板与桌面挂件设置](imgs/img3.png)


## 特性

- **零依赖启动**：仅需 Node.js >= 22，克隆后即可直接运行。
- **自动发现 Steam 壁纸库**：读取 Windows Steam 注册表与 `libraryfolders.vdf`，自动扫描所有库中已下载的 Wallpaper Engine（App ID `431960`）Video / Web 壁纸。
- **本地壁纸导入与管理**：支持直接导入视频（`.mp4`、`.webm`、`.m4v`、`.mov`）和图片（`.jpg`、`.jpeg`、`.png`、`.webp`、`.gif`、`.bmp`），支持在面板内重命名、删除和打开目录。
- **壁纸色调自适应 & 光学界面融合**：自动采样当前动态/图片壁纸的主色调（`--ag-wp-accent`），联动烟熏黑曜石光学磨砂输入框（鼠标追踪棱镜微光 + 聚焦光晕）、通透半透明用户消息气泡、磨砂代码块与 Artifact 卡片、对话区独立底衬滑杆，以及 AI 生成时的输入框边界微光。
- **内嵌实时用量与 TPS 遥测**：无边框内嵌至输入框工具栏（不遮挡原生 `Turbo` 等按钮，窄屏自动渐进折叠），支持 Antigravity 本地 RPC 与只读渲染器 RPC 双链路探测（带 60 秒全局强制刷新冷却防风控）；点击展开单栏分段上下文条（悬停逐层查看明细）、5h/周配额池健康徽章与一键填入 `/compact`。
- **输入框上沿物理双像素桌宠**：Clawd 与紫色像素猫独立站立在输入框上边框，支持单独拎起悬空晃腿、重力落回压扁回弹、叠罗汉（拖拽或右键一键分开）、鼠标视线跟随、双击互动（紫猫趴团子 / Clawd 欢呼）、8 态可点击昼夜像素小摆件以及换壁纸欢呼联动。
- **长对话阅读与导览增强**：支持长代码块（>= 28 行）粘性吸顶折叠按钮、毛玻璃「一键回底」悬浮按钮与 `Alt+↑` / `Alt+↓` 轮次平滑跳转。
- **无侵入注入 & 零功耗休眠**：通过本地 CDP 调试端口实时注入，不改动客户端程序文件，窗口隐藏或暂停壁纸时自动 `0fps` 休眠，随时可一键移除。

## 环境要求

- Windows 10 / 11
- [Node.js](https://nodejs.org/) >= 22

## 快速开始

```powershell
git clone https://github.com/liutianba-X/antigravity-wallpaper.git
cd antigravity-wallpaper
```

### 方式一：生成桌面快捷方式（推荐日常使用）

运行一次以下命令，在桌面生成 **Antigravity (Wallpaper)** 快捷方式：

```powershell
npm run shortcut
```

之后**先完全退出已打开的 Antigravity**，再直接双击桌面快捷方式即可：它会自动静默拉起壁纸服务（无终端黑框）并带调试端口启动 Antigravity；当 Antigravity 完全退出后，壁纸服务也会自动退出，不留常驻进程。

如果 Antigravity 安装在非默认路径、需要配合代理，或需要手动指定 Steam / 壁纸库目录，可以在生成快捷方式时传入参数：

```powershell
npm run shortcut -- -Exe "D:\Apps\Antigravity\Antigravity.exe" -Proxy "http://127.0.0.1:7890" -Steam "D:\Steam" -Library "E:\SteamLibrary"
```

### 方式二：命令行直接启动

先从菜单/托盘完全退出 Antigravity，再运行：

```powershell
npm start -- --launch
```

如果客户端安装在其他路径：

```powershell
npm start -- --launch --exe "D:\Apps\Antigravity\Antigravity.exe"
```

### 单独启动 / 重启 / 停止壁纸服务（不拉起 Antigravity）

如果 Antigravity 已经以调试端口运行，或在 Steam 新下载了壁纸想快速刷新后台服务：

```powershell
# 一键重启后台壁纸服务（推荐，新增 Steam 壁纸后可直接执行）
npm run restart

# 一键停止后台壁纸服务
npm run stop

# 前台运行（可查看日志，自动连接已运行的 Antigravity，Ctrl+C 停止）
npm start
```

### 浏览器预览模式（不注入客户端）

```powershell
npm run preview
```

在浏览器打开 <http://127.0.0.1:32190> 即可预览壁纸和控制面板，按 `Ctrl+C` 停止。

预览页底部提供模拟聊天输入框，默认显示动态 Demo 用量、TPS 和双像素桌宠。右上角的 **Demo Usage / Live Usage** 按钮可切换真实本地数据；未连接 Antigravity RPC 时，用量显示离线状态。

## 使用说明

点击右下角圆形毛玻璃图标打开设置面板（点击面板外部或按 `Esc` 收起）：

- **切换壁纸**：在 Steam Workshop 的 Video / Web 壁纸和自定义壁纸之间切换，选择会自动保存并在下次启动时恢复。
- **暗色遮罩 & 对话区底衬**：分别调节全局壁纸暗度（0% ~ 95%）与中间对话区独立底衬（0% ~ 85%），既能保留周围壁纸通透感，又保证文字清晰可读。
- **导入 / 管理自定义壁纸**：点击「+ 导入视频 / 图片」选择本地文件，导入的文件存放在项目 `.local/custom` 目录中；选中自定义壁纸后可重命名或删除（不会影响 Steam Workshop 原文件）。
- **视频进度与声音控制**：播放视频壁纸时，面板中提供「视频控制」区域，可按需勾选显示/隐藏进度条并拖动跳转进度，同时支持一键开启声音与调节音量（默认静音循环，设置会自动保存）。
- **桌面挂件与光学美化**：控制面板的「桌面挂件」区提供独立开关，全部持久化保存：
  - `显示用量与 TPS`：在输入框工具栏无边框展示实时 TPS、缓存命中率与 512K 上下文环，点击展开单栏分段上下文条（悬停切片查看明细）、5h/周配额池与健康徽章、一键填入 `/compact` 及受 60 秒冷却保护的手动刷新。
  - `显示像素小桌宠`：Clawd 与紫色像素猫停在输入框上沿，支持「输入框右 / 输入框左 / 自由排布」与一键重置；可分别拎起拖拽、重力落回或叠罗汉（拖拽/右键即可分开），双击紫猫切换趴团子，点击旁边小摆件循环切换 8 种昼夜像素道具。
  - `挂件跟随壁纸色调` / `生成边界微光` / `长代码块折叠与吸顶` / `光学磨砂输入框` / `磨砂消息气泡与卡片`：按喜好自由组合。
- **长对话导览**：向上滚动查看历史消息时，输入框正上方浮现毛玻璃「一键回底」按钮；支持 `Alt+↑` / `Alt+↓` 在对话轮次间平滑跳转。
- **暂停 / 移除背景**：支持随时暂停/继续视频播放（保留当前进度），或一键移除/恢复背景层；隐藏窗口或暂停壁纸时所有动画与轮询自动休眠。

> 视频默认静音循环，可在控制面板随时开启声音（若首次自动播放被浏览器策略限制，点击音量图标即可恢复）。Web 壁纸运行在隔离 `iframe` 中，依赖 Wallpaper Engine 专用音频或属性 API 的部分网页壁纸可能无法完整运行。Scene 与 Application 类型暂未接入。

## Steam 壁纸库配置

查看自动扫描到的壁纸列表：

```powershell
npm run list
```

如果 Steam 安装目录或额外游戏库未被自动识别，可以手动指定（`--library` 可重复传入）：

```powershell
npm start -- --steam "D:\Steam"
npm start -- --library "E:\SteamLibrary"
npm start -- --library "E:\SteamLibrary\steamapps\workshop\content\431960"
```

## 原理与安全说明

- 本地壁纸服务仅监听 `127.0.0.1`（默认端口 `32190`），不会暴露到局域网或公网。
- 快捷方式与 `--launch` 会为 Antigravity 启用本机 CDP 调试端口（`--remote-debugging-port=9222 --remote-debugging-address=127.0.0.1`），用于向页面注入背景层与控制面板。
- 请注意：开启本机调试端口后，本机其他进程也可以访问 `127.0.0.1:9222`。如不再使用，直接以普通方式启动 Antigravity 即可恢复原状。

## 故障排查

访问 <http://127.0.0.1:32190/api/status> 查看服务状态；`connection.state` 为 `connected` 表示已成功连接到 Antigravity。

- **无法打开状态页或视频报错**：检查 `.local/service-error.log`，确认后台服务正在运行且 `32190` 端口未被占用。
- **状态一直显示 `waiting`**：从系统托盘完全退出 Antigravity，再通过桌面快捷方式或 `npm start -- --launch` 重新打开。
- **壁纸列表为空**：运行 `npm run list` 检查扫描结果，或用 `--library` 指定 Steam 库目录，也可以直接导入本地视频/图片。

## 开发与测试

```powershell
npm test
```

## 致谢与社区

- 设计灵感致谢 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) 与 [ATtacK030130/antigrative-dashboard](https://github.com/ATtacK030130/antigrative-dashboard)。
- 感谢 [LINUX DO](https://linux.do) 社区的交流与支持，欢迎在社区或 GitHub Issues 反馈建议。

## License

[MIT](./LICENSE)
