# 🌌 Antigravity Wallpaper

<div align="center">

**为 Google Antigravity 2.0 桌面端打造的静态图片 & 动态视频壁纸引擎**

支持 **Wallpaper Engine 创意工坊自动扫描** · **客户端内实时调参 (`Ctrl+Alt+W`)** · **零第三方依赖** · **SHA-256 备份一键还原**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB.svg)](https://www.python.org/)
[![Target](https://img.shields.io/badge/Antigravity-2.0%20Desktop-8A2BE2.svg)](#兼容性与版本更新)
[![Dependencies](https://img.shields.io/badge/Dependencies-Zero-brightgreen.svg)](#项目架构)

</div>

---

## ✨ 核心特性

- **静态 & 动态壁纸双支持**
  - 静态图片：`.jpg` / `.jpeg` / `.png` / `.webp` / `.gif` / `.avif` / `.bmp`
  - 动态视频：`.mp4` / `.webm` / `.mov` / `.mkv` / `.ogg` / `.m4v`
- **原生流式协议 (`agy-wallpaper://`)**
  - 在 Electron 主进程注册支持 HTTP `Range (206 Partial Content)` 的本地流式协议，大体积高清视频丝滑循环播放、无内存膨胀，且严格隔离在本地壁纸目录内。
- **全界面智能磨砂融合**
  - 自动穿透主画布、消除输入框上方的渐变黑边、柔化右上角工具栏黑块，并将左侧项目侧边栏整合为统一磨砂玻璃面板。
  - 支持深/浅色主题切换自动同步，弹窗、菜单、代码块与输入区域保持清晰可读。
- **客户端内实时控制中心 (`Ctrl + Alt + W`)**
  - 无需重启 Antigravity，随时切换壁纸、导入本地素材、扫描 Wallpaper Engine，并实时拖动调节：壁纸不透明度、侧边栏磨砂不透明度、暗色遮罩强度、模糊度、亮度与视频倍速。
- **Wallpaper Engine 无缝联动**
  - 自动解析 Steam `libraryfolders.vdf` 及常见盘符，扫描创意工坊（`431960`）中的视频/图片壁纸并一键导入。
- **省电保护 & 安全可逆**
  - 窗口失焦或最小化时自动暂停视频渲染；安装前自动对原版 `app.asar` 计算 SHA-256 并本地备份，随时一键无损还原官方原版。
- **纯 Python 标准库零依赖**
  - 自研纯 Python ASAR 读写打包器 + Windows Per-Monitor 高分屏清晰 GUI，无需安装 Node.js 或任何 `pip` 第三方库。

---

## 🖼️ 效果预览

> 提示：你可以将自己的实际效果图保存到 `docs/preview.png` 并取消下方注释，即可在 GitHub 主页直接展示效果。
>
> `<!-- ![Antigravity Wallpaper Preview](docs/preview.png) -->`

---

## 🚀 快速开始

### 环境要求
- **系统**：Windows 10 / 11（已实机验证 Antigravity `2.40.0` ~ `2.42.0`；亦支持 macOS / Linux CLI）
- **Python**：Python 3.10 及以上（无需安装任何第三方依赖）

### 方式一：图形界面（推荐）
1. 前往 [Releases](../../releases) 下载最新压缩包 `Antigravity-Wallpaper-v1.0.0.zip` 并解压（或直接 `git clone` 本仓库）。
2. **完全退出 Antigravity 2.0**（请确认右下角系统托盘图标也已退出）。
3. 双击运行 **`run.bat`**（或在终端执行 `python gui.py`）。
4. 点击 **「安装 / 更新补丁」**（自动备份原版 `app.asar` 至 `~/.antigravity-wallpaper/backups/`）。
5. 在 **「我的壁纸库」** 导入本地图片/视频，或在 **「Wallpaper Engine 扫描导入」** 中点击扫描并导入已订阅壁纸。
6. 重新启动 Antigravity 2.0，按 **`Ctrl + Alt + W`**（或点击右下角 **「壁纸」** 按钮）即可实时切换与微调。

### 方式二：命令行 CLI
```powershell
# 1. 只读检测当前安装的 Antigravity 兼容性
python main.py verify

# 2. 退出 Antigravity 2.0 后安装补丁
python main.py install

# 3. 扫描并导入 Steam Wallpaper Engine 创意工坊壁纸
python main.py scan-we
python main.py scan-we --pick 1

# 4. 或导入任意本地图片 / 视频壁纸
python main.py import "D:\Videos\wallpaper.mp4"

# 5. 查看状态 / 一键还原官方原版
python main.py status
python main.py uninstall
```

---

## 🎛️ 应用内快捷键与参数说明

启动 Antigravity 2.0 后，按 **`Ctrl + Alt + W`**（macOS 为 `Cmd + Option + W`）或点击右下角悬浮的 **「壁纸」** 按钮即可呼出侧滑控制面板：

| 设置项 | 说明 |
| :--- | :--- |
| **显示模式** | `全局显示`（主页与对话页全程展示）/ `主页高亮`（对话页自动淡化）/ `暂时关闭` |
| **壁纸不透明度** | 调节底层图片/视频的整体可见度（`5% ~ 100%`） |
| **侧边栏/面板不透明度** | 调节左侧边栏与面板的磨砂底色浓度（`0% ~ 90%`，拉到 `0%` 完全通透） |
| **暗色遮罩强度** | 叠加柔和暗色滤镜，确保浅色壁纸下文字依然清晰可读 |
| **背景模糊 / 亮度** | 实时调节高斯模糊（`0 ~ 24px`）与画面亮度（`40% ~ 140%`） |
| **视频播放速度** | 仅动态视频显示，支持 `0.25x ~ 2.00x` 倍速调节 |
| **失焦自动暂停** | 切换窗口或最小化时自动暂停视频播放，降低 GPU/CPU 占用 |

---

## 🏗️ 项目架构

```mermaid
flowchart LR
    A["gui.py / main.py<br/>管理界面 & CLI"] --> B["agy_wallpaper/asar.py<br/>纯 Python ASAR 读写器"]
    A --> C["agy_wallpaper/wallpaper_engine.py<br/>Wallpaper Engine 扫描器"]
    B --> D["app.asar<br/>Antigravity 2.0 客户端"]
    D --> E["dist/wallpaperBackend.js<br/>agy-wallpaper:// 206 流式协议 & IPC"]
    D --> F["dist/preload.js (内联)<br/>wallpaperOverlay.js 渲染层 & Ctrl+Alt+W 面板"]
    E <--> G["~/.antigravity-wallpaper/<br/>壁纸库 / config.json / 原版备份"]
    F <--> E
```

### 目录结构
```text
.
├── agy_wallpaper/
│   ├── asar.py                  # 纯 Python Electron ASAR 解析与重打包
│   ├── config.py                # 配置与本地壁纸库管理
│   ├── patcher.py               # SHA-256 备份、幂等注入与双向还原引擎
│   ├── wallpaper_engine.py      # Steam Wallpaper Engine (431960) 扫描导入
│   └── payload/
│       ├── wallpaperBackend.js  # 主进程流式协议与 IPC 处理器
│       └── wallpaperOverlay.js  # 沙盒兼容预加载渲染层与控制面板
├── gui.py                       # 高分屏适配的 Tkinter 图形化管理器
├── main.py                      # 命令行工具
├── run.bat                      # Windows 双击启动器
├── build_release.py             # 一键构建脱敏发布包
├── test_patcher.py              # 基于临时副本的自动化回环测试
└── LICENSE                      # MIT License
```

---

## ❓ 常见问题（FAQ）

<details>
<summary><b>1. Antigravity 官方自动更新后壁纸消失了怎么办？</b></summary>

官方更新会覆盖 `resources/app.asar`，但你的壁纸库和参数配置独立保存在 `~/.antigravity-wallpaper/` 中不会丢失。只需退出 Antigravity 后再次运行 `run.bat` 并点击 **「安装 / 更新补丁」** 即可自动备份新版本并恢复壁纸。
</details>

<details>
<summary><b>2. Wallpaper Engine 的 <code>scene.pkg</code> 场景壁纸如何导入？</b></summary>

- **视频类 / 图片类壁纸**：工具可直接扫描并无损导入。
- **场景类壁纸（仅含 `scene.pkg`）**：扫描器会先提供其静态预览图；如需完整动态效果，可隐藏桌面图标后用 OBS / Windows 录屏录制一段循环 `.mp4`，或使用 RePKG 解包提取原图，再通过「选择本地图片 / 视频」导入。
</details>

<details>
<summary><b>3. 导入的 MP4 视频黑屏或无法播放？</b></summary>

Electron 内置 Chromium 对 **H.264 (AVC) MP4** 与 **VP8 / VP9 WebM** 兼容性最好。若个别视频使用 HEVC (H.265) 编码，使用剪映或 FFmpeg 转为 H.264 MP4 即可正常播放。
</details>

<details>
<summary><b>4. 如何彻底还原官方原版？</b></summary>

完全退出 Antigravity 2.0 后，在 `run.bat` 中点击 **「还原官方原版」**（或运行 `python main.py uninstall`），即可通过 SHA-256 校验恢复备份的原始 `app.asar`。
</details>

---

## ⚠️ 免责声明

本项目为社区开源的本地客户端美化工具，与 Google / Antigravity 官方无任何隶属关系。所有操作均 100% 在本地离线完成，不收集或上传任何用户数据。使用前工具会自动备份原始文件，请按需使用并自行承担修改客户端资源的风险。

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源。
