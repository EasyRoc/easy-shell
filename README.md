# Easy Shell

一款简单好用的 SSH 桌面客户端，深色风格界面，支持连接管理、真实终端、文件管理和服务器信息查看。

## 功能

- **连接管理**：新建、编辑、删除 SSH 连接，支持收藏和"最近使用"排序；名称/延迟列头点击排序；复选框多选后批量移动分组、批量删除
- **连接备份**：设置面板一键导出全部连接与分组为 JSON 文件（可选是否包含密码），导入按 id 合并不覆盖现有数据，换机迁移不留死角
- **分组**：自定义分组，左侧树形结构快速筛选；连接可直接拖拽进分组（拖到「全部」移出分组）
- **多种登录方式**：密码登录、私钥登录（支持私钥口令）
- **跳板机与代理**：经跳板机（一级）或 SOCKS5/HTTP 代理连接目标服务器，编辑弹窗直接配置
- **ssh config 导入**：一键解析 `~/.ssh/config`，勾选导入为连接（ProxyJump 自动映射为跳板，重复条目自动识别）
- **主机指纹校验**：首次连接记录服务器指纹，指纹变更时弹窗提示中间人风险，确认后才继续连接
- **真实终端**：基于 xterm.js，多标签页同时开多个会话（标签可双击重命名），窗口大小变化自动适配；支持内容搜索、右键菜单、字号缩放
- **命令面板**：⌘/Ctrl+K 唤起，搜索连接、编辑或直接执行常用动作（新建连接、导入 config、新建分组、打开设置、切换主题、断开全部会话）
- **分屏与广播输入**：终端双窗格或四宫格分屏对比多机输出；开启广播后一次输入同时写入所有窗格的会话（批量运维）
- **快捷命令片段**：可配置的常用命令列表，终端工具条 ⌘ 下拉一键发送到当前会话；高危片段可设置发送前确认
- **会话日志**：可选开启，终端输出按「连接名-日期」自动写入本地日志目录（排障留档）
- **传输限速**：SFTP 上传下载可设 512/2048/8192 KB/s 限速，避免占满带宽
- **设置面板**：设置项可搜索过滤，修改过的项有「已修改」标识，一键恢复默认；含选中即复制开关
- **快捷键**：⌘/Ctrl+T 复制会话、W 关闭标签、1~9 切换标签、K 命令面板、, 打开设置（速查见设置面板）
- **测延迟**：一键测试服务器连通性和耗时
- **主题切换**：5 套配色方案（暗夜 / 纯黑 / 深蓝 / 明亮 / 纸白），终端配色跟随主题
- **SFTP 文件管理**：右侧弹出文件面板，浏览目录、上传下载、新建/重命名/删除，支持拖拽上传；复选多选后批量下载（一次选目录）与批量删除；列表可排序、过滤、显示隐藏文件；可开启「跟随终端 cd」自动切换目录
- **文件夹递归传输**：上传/下载文件夹自动递归整棵目录树（含上传文件夹按钮），单文件失败不中断整体
- **传输队列**：上传/下载统一排队后台执行，面板底部实时进度，支持暂停/恢复/取消，断点续传（已传文件自动跳过）
- **ZMODEM rz/sz**：终端内直接 `rz`/`sz` 传输文件（右键菜单或命令触发），分块流式传输不占大内存；批量 sz 自动记住目录，同批文件落同一目录；多文件批次浮层显示「第 n/m 个」并在完成时汇总
- **系统信息展示**：连接列表直接显示服务器的系统、CPU、内存、硬盘（连接后自动采集，支持手动刷新）；悬停查看详情卡：CPU/内存/各分区实时使用率、运行时长、采集时间
- **本地存储**：连接配置保存在本地 JSON 文件，不上传任何数据；首次启动提供「新建连接 / 导入 ssh config」引导

## 界面预览

| 连接列表（含系统信息） | 终端页 + 文件面板 |
|:---:|:---:|
| 左侧分组 + 右侧列表 | 多标签切换 + 右侧 SFTP |
| 多套主题可切换 | 快捷目录 / 路径跳转 / 拖拽上传 |

## 技术栈

- Electron 31 + electron-vite + React 18 + TypeScript 5.5
- ssh2（主进程负责真实 SSH 连接与 SFTP 通道）
- xterm.js（终端模拟器）
- JSON 文件本地存储（免数据库）

## 下载

去 [Releases](https://github.com/EasyRoc/easy-shell/releases) 页面下载最新版本：

| 平台 | 文件 |
| --- | --- |
| macOS (Apple Silicon M1/M2/M3/M4) | `Easy.Shell-*-arm64.dmg` |
| macOS (Intel) | `Easy.Shell-*.dmg`（无架构后缀即 x64） |
| Windows 64 位 | `Easy.Shell-*.exe`（portable 免安装版） |
| Linux 64 位 | `Easy.Shell-*.AppImage`（无架构后缀即 x64） |
| Linux (ARM64) | `Easy.Shell-*-arm64.AppImage` |

> 不确定选哪个？
> - Mac 用户：点左上角苹果 → "关于本机"，看处理器是"Apple"还是"Intel"
> - Windows 用户：设置 → 系统 → 关于，看"系统类型"
> - Linux 用户：`uname -m`，输出 `x86_64` 选无后缀版，`aarch64` 选 arm64 版
>
> macOS 包为 ad-hoc 签名（无开发者证书），首次打开如提示「已损坏」或「无法验证开发者」：
> 终端执行 `xattr -cr /Applications/Easy\ Shell.app`，或到 系统设置 → 隐私与安全性 → 仍要打开。

## 开发

```bash
# 安装依赖
npm install

# 启动开发模式（会自动弹出应用窗口）
npm run dev

# 构建
npm run build

# 打包当前平台
npm run pack
```

> 注意：如果你的 npm 开启了安装脚本拦截，Electron 可能装不完整（启动报 `Electron uninstall`）。
> 手动补一下：
> ```bash
> cd node_modules/electron && node install.js
> ```

开发模式下浏览器打开 http://localhost:5173 可以直接预览界面（mock 数据），调样式不用开 Electron。

## 目录结构

```
src/
├── main/                    # Electron 主进程
│   ├── index.ts             # 窗口创建、应用入口
│   ├── sshManager.ts        # SSH 会话管理
│   ├── sftpManager.ts       # SFTP 通道与传输队列管理
│   ├── zmodemManager.ts     # ZMODEM sz 接收落盘管理
│   ├── sysInfoCollector.ts  # 系统信息采集
│   ├── store.ts             # 连接与分组的 JSON 持久化
│   └── ipc.ts               # 主进程与界面的通信桥
├── preload/index.ts         # 安全暴露给界面的 API
├── shared/types.ts          # 共用类型定义
└── renderer/src/            # React 界面
    ├── App.tsx
    ├── zmodem.ts            # ZMODEM rz/sz（xterm sentry 集成）
    ├── theme.ts             # 主题管理
    ├── themes.ts            # 5 套主题配置
    └── components/
        ├── Sidebar.tsx       # 左侧分组树
        ├── HostTable.tsx     # 连接列表（含系统信息列）
        ├── HostEditModal.tsx # 编辑连接弹窗
        ├── TerminalView.tsx  # 终端页（多标签）
        ├── FilePanel.tsx     # SFTP 文件面板
        └── ThemePanel.tsx    # 主题切换面板
```

## 数据存在哪

连接和分组配置保存在系统用户目录下：

- **macOS**：`~/Library/Application Support/easy-shell/connections.json`
- **Windows**：`%APPDATA%\easy-shell\connections.json`

## 许可证

MIT
