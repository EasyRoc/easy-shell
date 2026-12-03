# Easy Shell 体验基准调研：主流 SSH/终端产品（2026-12）

> 调研对象：Easy Shell v0.4.0（Electron 31 + React + xterm.js + ssh2）
> 调研方法：仅依据可公开访问的官方文档、官方产品页、GitHub README/Issue、权威 UX 研究，全部结论附来源 URL。
> 诚实声明：
> - `termius.com/features` 返回 404、`support.termius.com` 连接超时，Termius 的信息仅取自其官网首页可验证内容，未验证的部分在矩阵中标注「?」。
> - `netsarang.com` 直连超时，Xshell/Xftp 信息改从同官方的 `xshell.com` 域获取。
> - Apple HIG 与 Material 3（m3.material.io）页面为 JS 渲染单页应用，抓不到正文，本文不引用其原文；设计规范部分改用可验证的 NN/g、Atlassian Design System 与 Windows Terminal 实际行为。
> - 「?」= 该产品具备与否本次未能核实（来源不可达或抓取页面未提及），不代表不存在。

---

## 1. TL;DR：对 Easy Shell 最有价值的 10 条结论

1. **终端内搜索是行业标配而 Easy Shell 缺失**：iTerm2 支持含正则的页面查找（https://iterm2.com/features.html）、Windows Terminal 默认 `Ctrl+Shift+F` 打开搜索（https://learn.microsoft.com/en-us/windows/terminal/customize-settings/actions）、VS Code 集成终端默认 `⌘F` / `Ctrl+F`（https://code.visualstudio.com/docs/terminal/basics）。
2. **命令面板已是终端类产品的通用入口**：Windows Terminal `Ctrl+Shift+P`（https://learn.microsoft.com/en-us/windows/terminal/command-palette）、Warp macOS `⌘P` / Win/Linux `Ctrl+Shift+P`（https://docs.warp.dev/terminal/command-palette）、WindTerm 也将 Command palette 列为正式特性（https://github.com/kingToolbox/WindTerm）。
3. **rz/sz（ZMODEM）在国内用户中是硬需求**：FinalShell 官方页明确列出「支持rz,sz (zmodem)」（https://www.hostbuf.com/t/988.html）；Tabby 与 electerm 仓库各有 33 个标题含 zmodem 的 issue（含「使用 lrzsz 传输文件问题」「rz上传文件没反应」等中文诉求）；trzsz 项目诞生动机就是「rz/sz 方便但不兼容 tmux」（https://github.com/trzsz/trzsz）。
4. **成熟 SFTP 的主流形态是「终端与文件面板同屏 + 目录同步切换」**：FinalShell 官方页：「终端，sftp同屏显示，同步切换目录」（https://www.hostbuf.com/t/988.html）；Xftp 同款能力叫 Synchronized browsing：「Synchronized browsing keeps two servers aligned side-by-side」（https://www.xshell.com/en/xftp）。
5. **传输队列的成熟三件套是：后台化 + 暂停/恢复 + 限速**：WinSCP 队列支持 Suspend/Resume/全部暂停恢复/上下移动排序/KB/s 限速（https://winscp.net/eng/docs/ui_queue），Xftp 列出「Resume downloads / Pause transfers / Resume for failed transfers」（https://www.xshell.com/en/xftp-all-features）。
6. **终端复制粘贴的事实标准**：Windows 上 `Ctrl+Shift+C/V`（Windows Terminal 默认同时兼容 `Ctrl+C/V`），macOS 上 `Cmd+C/V`，Linux 上 `Ctrl+Shift+C/V`——见 Windows Terminal 默认键位（https://learn.microsoft.com/en-us/windows/terminal/customize-settings/actions）与 VS Code 文档（https://code.visualstudio.com/docs/terminal/basics）。
7. **危险操作确认的正确做法是「动词按钮 + 具体后果」，并警惕确认疲劳**：NN/g（Jakob Nielsen, 2018）："Use a confirmation dialog before committing to actions with serious consequences"，按钮应 "provide response options that summarize what will happen"（https://www.nngroup.com/articles/confirmation-dialog/）；Windows Terminal 对「关闭所有标签」默认弹确认（confirmCloseAllTabs）（https://learn.microsoft.com/en-us/windows/terminal/customize-settings/actions）。
8. **空状态的成熟模式 = 标题 + 说明 + 主行动按钮**：Atlassian Empty State 组件规范："Use a primary action button to recommend the best next step"（https://atlassian.design/components/empty-state/examples）。
9. **ssh config 导入有明确生态位**：VS Code Remote-SSH 直接读写标准 `~/.ssh/config`（Host/HostName/User/IdentityFile），并支持命令面板里 "Add New SSH Host" 生成条目（https://code.visualstudio.com/docs/remote/ssh）。
10. **设置面板的主流组织方式**：搜索框 + 分组导航 + 「已修改」可视标识 + 齿轮一键恢复默认 + `@modified` 之类过滤器（VS Code Settings editor，https://code.visualstudio.com/docs/getstarted/settings）；Tabby 则把插件与主题的安装直接内嵌在设置页中（https://github.com/Eugeny/tabby）。

---

## 2. 竞品功能与交互基准

### 2.1 各产品被官方文档/README 证实的体验亮点

**Termius**（来源：https://termius.com/ ；features 页 404、支持站超时，以下仅为首页可验证内容）
- One-click connect："No more re-entering IPs, ports, or password. Everything is saved, so you connect instantly."（对应 Easy Shell 已有的连接管理）
- 主机打标签（UI 示例中主机带 "ssh, aws, api" 标签）与分组（如 "Database Central"）
- Encrypted Vault 加密同步、Session logs（查看主机上最近的终端会话）
- Keychain/Keygen：硬件密钥（FIDO2）、生物识别（Touch ID/Windows Hello）

**FinalShell**（来源：https://www.hostbuf.com/t/988.html ，官方中文页）
- 「多标签，批量服务器管理」「支持登录ssh和Windows远程桌面」「均支持代理服务器」
- 「服务器网络，性能实时监控，无需安装服务器插件」「内存，Cpu性能监控，Ping延迟丢包」
- 「sftp支持，通过各种优化技术，加载更快，切换，打开目录无需等待」
- 「终端，sftp同屏显示，同步切换目录」「打包传输，自动压缩解压」「支持rz,sz (zmodem)」
- 「命令自动提示，智能匹配，输入更快捷」；「云端同步」

**Xshell**（来源：https://www.xshell.com/en/xshell ）
- "Session manager, quick command manager, tab manager, and file manager" 四面板
- "auto-generate scripts from your terminal I/O"（脚本录制）、"Build buttons for frequent commands"（快速命令）、"trigger actions on terminal patterns"（触发器）
- "draft multi-line input in the compose pane"（多行输入草稿区）
- "Pick from multiple themes including dark, define per-session color schemes, and create highlight rules"
- 文件传输由配套 Xftp 承担（本次抓取的页面未提及 Xshell 内置 ZMODEM）

**Xftp**（来源：https://www.xshell.com/en/xftp 、https://www.xshell.com/en/xftp-all-features ）
- Synchronized browsing、拖拽 "with real-time progress"、"Compare and sync folders at the click of a button"、目录过滤规则
- "Resume downloads / Pause transfers / Resume for failed transfers"、"Direct editing and automatic transfers of remote files"、"Change permissions"、传输调度（定时）

**Tabby**（来源：https://github.com/Eugeny/tabby README）
- "Multiple nested split panes"、"Tabs on any side"、"Quake console" 全局呼出热键
- "Automatic jump host management"（跳板机自动管理）、Agent forwarding、Login scripts
- "Progress detection"、"Notification on process completion"（命令完成通知）
- "Bracketed paste, multiline paste warnings"、可选 "RMB paste and copy-on-select (PuTTY style)"
- "Fully configurable shortcuts and multi-chord shortcuts"、"Direct file transfer from/to SSH sessions via Zmodem"、"Integrated encrypted container for SSH secrets"、插件/主题直接在设置页安装

**Warp**（来源：https://docs.warp.dev/ 、https://docs.warp.dev/terminal/command-palette ）
- Command palette：macOS `⌘P`、Win/Linux `Ctrl+Shift+P`，支持 `workflows:`、`files:`、`actions:` 等过滤前缀
- 现在定位为 Agentic Development Environment（Agent/云自动化），本地终端的现代编辑体验是基础卖点

**iTerm2**（来源：https://iterm2.com/features.html ）
- Split Panes、Hotkey Window（"A terminal is always a keypress away."）
- 页内搜索（支持正则）、Autocomplete（`Cmd-;`）、Paste History
- "taggable and searchable profiles database"、Triggers、Shell Integration（`⇧⌘↑/↓` 在提示符间跳转）

**Windows Terminal**（来源：https://learn.microsoft.com/en-us/windows/terminal/ 及 actions/command-palette 子页）
- 多标签/多窗格、GPU 渲染、Tab tearout（拖出成新窗口）、广播输入（broadcast input）
- 全部动作可自定义键位并入命令面板；"restartConnection"——文档明确说 "useful for scenarios like ssh, where you might want to restart a connection without closing the pane"（对应 Easy Shell 的断线重连按钮，可升级为快捷键+自动重连）
- 关闭多标签默认弹确认对话框（confirmCloseAllTabs）

**VS Code 集成终端**（来源：https://code.visualstudio.com/docs/terminal/basics 、https://code.visualstudio.com/docs/remote/ssh ）
- 终端标签带名称/图标/颜色/分组；分屏组；`⌘\` 分屏
- `copyOnSelection`、多行粘贴警告（enableMultiLinePasteWarning）默认有来源依据
- Shell integration：命令装饰、`⌘↑/↓` 命令间跳转；拖文件进终端=输入转义后的路径
- Remote-SSH 以标准 ssh config 文件为主机库

**WindTerm**（来源：https://github.com/kingToolbox/WindTerm README）
- "Session dialog and session tree"（会话树管理）
- "Integrated sftp, scp client" + 集成本地文件管理器；XModem/YModem/ZModem
- SSH ProxyCommand/ProxyJump、agent forwarding、多种自动登录
- Command palette、Command sender、Sync Input（同步输入）、Free Type Mode、tmux integration

**electerm**（来源：https://github.com/electerm/electerm README）
- 终端/ssh/sftp/ftp/telnet/serial/RDP/VNC 一体；"Double click to directly edit (small) remote files."
- "Support Zmodem(rz, sz), and Trzsz(trz/tsz)"、"tunnel, connection hopping"（连接跳转=跳板链）
- "Global/session proxy"、快速命令/触发器、书签同步到 gist/gitee/webdav
- 全局呼出热键（默认 `ctrl + 2`）、多语言（含中文）

### 2.2 竞品功能矩阵

图例：✅ 有明确来源支持；⚠️ 部分/间接证据；❌ 有来源表明不具备或不适用；? 本次未能核实。

| 能力 | Termius | FinalShell | Xshell(+Xftp) | Tabby | Warp | iTerm2 | Windows Terminal | VS Code 终端 | WindTerm | electerm |
|---|---|---|---|---|---|---|---|---|---|---|
| 连接管理（分组/树/批量） | ✅ 组+标签 | ✅ 批量管理 | ✅ Session manager | ✅ connection manager | ❌ 定位本地终端 | ✅ profiles 库 | ⚠️ profiles 非 SSH 主机 | ✅ Remote-SSH | ✅ session tree | ✅ bookmarks |
| 主机标签 | ✅ | ? | ? | ? | ❌ | ✅ taggable | ❌ | ? | ? | ? |
| 导入 ssh config | ? | ? | ? | ? | ❌ | ? | ❌ | ✅ | ? | ? |
| 终端分屏 | ? | ? | ? | ✅ 嵌套 | ? | ✅ | ✅ | ✅ | ? | ? |
| 终端内搜索 | ? | ? | ? | ? | ? | ✅ 正则 | ✅ Ctrl+Shift+F | ✅ ⌘F | ? | ? |
| 命令面板 | ? | ? | ? | ? | ✅ ⌘P | ? | ✅ Ctrl+Shift+P | ✅ | ✅ | ? |
| 快捷键自定义 | ? | ? | ? | ✅ multi-chord | ? | ? | ✅ 全部动作 | ✅ keybindings | ? | ? |
| SFTP/文件面板 | ?（官方站未达） | ✅ 同屏 | ✅（Xftp 配套） | ⚠️ README 仅在 web app 明确 SFTP | ❌ | ❌ | ❌ | ⚠️ 拖文件=路径输入 | ✅ sftp/scp+本地管理器 | ✅ |
| 传输队列/并发 | ? | ?（打包传输） | ✅（Xftp） | ? | ❌ | ❌ | ❌ | ❌ | ? | ? |
| 断点续传 | ? | ? | ✅（Xftp） | ? | ❌ | ❌ | ❌ | ❌ | ? | ✅（经 trzsz） |
| 同步浏览 | ? | ✅ 同步切换目录 | ✅（Xftp） | ? | ❌ | ❌ | ❌ | ❌ | ? | ? |
| ZMODEM rz/sz | ? | ✅ | ⚠️ 由 Xftp 承担 | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ X/Y/ZModem | ✅ +trzsz |
| 会话日志 | ✅ | ? | ? | ⚠️ save-output 插件 | ? | ? | ⚠️ exportBuffer | ? | ? | ? |
| 跳板机/连接链 | ? | ⚠️ 代理 | ? | ✅ 自动管理 | ❌ | ? | ❌ | ⚠️ 经 ssh config | ✅ ProxyJump | ✅ connection hopping |
| 远程文件直接编辑 | ? | ? | ✅（Xftp） | ? | ❌ | ❌ | ❌ | ❌ | ? | ✅ 双击小文件 |
| 服务器监控 | ? | ✅ 免插件 | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ? | ? |

### 2.3 连接管理的主流做法（小结）

1. **树/分组 + 标签并行**：WindTerm 用会话树，Termius/iTerm2 用「分组 + 可搜索标签」，两者互补：分组管结构、标签管横向筛选。
2. **搜索内置于连接列表**：iTerm2 明确主打 "searchable profiles database"；Easy Shell 已有分组/收藏/最近使用，缺搜索框与标签。
3. **导入是增长钩子**：VS Code Remote-SSH 完全复用标准 `~/.ssh/config`（Add New SSH Host → "pick a config file to use"），降低迁移成本是同类产品获取新用户的惯用入口。
4. **连接凭据与配置分离并加密**：Tabby "Integrated encrypted container for SSH secrets"、Termius Encrypted Vault——密码/密钥单独加密存储是安全类产品的共同叙事。

### 2.4 rz/sz ZMODEM 的国内需求依据（证据链）

- FinalShell 官方页将「支持rz,sz (zmodem)」与「终端，sftp同屏显示」并列为卖点（https://www.hostbuf.com/t/988.html）——面向国内运维用户的产品把它放在第一屏。
- Tabby 仓库标题含 zmodem 的 issue 共 33 个，其中包括大文件损坏、OOM、WSL/串口触发失败、希望 sz 自动开始等真实使用问题（https://github.com/Eugeny/tabby/issues?q=zmodem+in%3Atitle ，检索于 2026-12，含 #11590、#11540、#7769）。
- electerm 仓库 zmodem 相关 issue 亦 33 个，含中文标题「使用 lrzsz 传输文件问题」#2850、「rz上传文件没反应」#2316、「是否考虑增加YModem传输协议，以便于嵌入式开发调试」#4428（https://github.com/electerm/electerm/issues?q=zmodem ，检索于 2026-12）。
- trzsz 项目动机原文："lrzsz (rz / sz) is convenient to use, but unfortunately it's not compatible with tmux…so trzsz (trz / tsz) was developed"，并支持目录传输与断点续传（https://github.com/trzsz/trzsz）。
- 结论：对国内目标用户，rz/sz 支持（含对 trzsz 的兼容）是 FinalShell/electerm 类用户的强预期；Easy Shell 明确没有，属于补齐型需求而非锦上添花。

---

## 3. 快捷键约定汇总表

均为文档中可验证的默认值。约定：macOS / Windows(通常同样适用 Linux)。

| 动作 | macOS | Windows/Linux | 来源 |
|---|---|---|---|
| 复制 | `Cmd+C` | `Ctrl+Shift+C`（WT 同时默认 `Ctrl+C`、`Ctrl+Ins`） | VS Code terminal basics；WT Actions |
| 粘贴 | `Cmd+V` | `Ctrl+Shift+V`（WT 同时默认 `Ctrl+V`、`Shift+Ins`） | 同上 |
| 多行粘贴警告 | 默认告警（VS Code enableMultiLinePasteWarning；Tabby "multiline paste warnings"） | 同左 | VS Code / Tabby README |
| 终端内搜索 | `Cmd+F` | `Ctrl+Shift+F` | VS Code `⌘F`；WT `Ctrl+Shift+F`；iTerm2 有页内搜索 |
| 字号增大/减小 | `Cmd+=` / `Cmd+-`（Easy Shell 已有） | `Ctrl+=` / `Ctrl+-` | WT Actions（ctrl+plus / ctrl+minus） |
| 字号复位 | `Cmd+0` | `Ctrl+0` | WT Actions（ctrl+0） |
| 新建标签/终端 | `Cmd+T`（iTerm2 生态惯例）；VS Code 为 `Ctrl+Shift+\`` | `Ctrl+Shift+T`（WT）；`Ctrl+Shift+\``（VS Code） | WT Actions；VS Code basics |
| 切换标签 | `Ctrl+Tab` / `Ctrl+Shift+Tab`；VS Code mac `⇧⌘]` / `⇧⌘[` | `Ctrl+Tab` / `Ctrl+Shift+Tab`；VS Code `Ctrl+PageDown` / `Ctrl+PageUp` | WT Actions；VS Code basics |
| 跳到第 N 个标签 | — | `Ctrl+Alt+1..8`（WT） | WT Actions |
| 分屏（自动方向） | — | `Alt+Shift+D`（WT duplicate auto）；VS Code mac `⌘\`、Win `Ctrl+Shift+5` | WT Actions；VS Code basics |
| 定向分屏 | — | `Alt+Shift+Plus`(右) / `Alt+Shift+-`(下)（WT） | WT Actions |
| 窗格焦点移动 | `⌥⌘←/→`（VS Code mac） | `Alt+←/→/↑/↓`（WT、VS Code） | WT Actions；VS Code basics |
| 调整窗格大小 | — | `Alt+Shift+←/→/↑/↓`（WT） | WT Actions |
| 关闭窗格/标签 | — | `Ctrl+Shift+W`（WT closePane） | WT Actions |
| 复制当前标签 | — | `Ctrl+Shift+D`（WT duplicateTab） | WT Actions |
| 打开设置 | `Cmd+,` | `Ctrl+,` | WT Actions（ctrl+,）、VS Code（⌘,/Ctrl+,） |
| 命令面板 | `⌘P`（Warp） | `Ctrl+Shift+P`（WT、Warp） | Warp docs；WT command palette |
| 重连当前连接 | 无默认（WT restartConnection 未默认绑定，文档点名 SSH 场景） | 同左 | WT Actions |
| 全局呼出窗口 | iTerm2 Hotkey Window、Tabby Quake（均可自定义）；electerm 默认 `Ctrl+2` | 同左 | iTerm2 features；Tabby README；electerm README |
| 全选 | `Cmd+A`（VS Code mac） | Windows/Linux 无默认（避免与 shell 冲突），可自定义 | VS Code basics |
| 滚动到顶/底 | — | `Ctrl+Shift+Home/End`（WT） | WT Actions |

要点：
- **Windows 侧必须用 `Ctrl+Shift+X` 形态**避免与 shell/程序冲突，且成熟产品会「双默认」（如 WT 同时绑 `Ctrl+Shift+C` 与 `Ctrl+C`）；macOS 侧用 `Cmd` 系。
- **可选行为化习惯**：copyOnSelection（VS Code 提供）、右键粘贴/选中即复制（Tabby "PuTTY style"）——建议做成开关而不是强改默认。

---

## 4. SFTP/文件传输交互最佳实践清单

1. **同屏布局**：终端与文件面板同屏显示、目录同步切换（FinalShell 官方卖点；Xftp Synchronized browsing）。Easy Shell 已有右侧 SFTP 面板，缺「跟随终端 cd」的同步开关。
2. **传输队列后台化**：多任务并行不阻塞浏览；队列条目按操作聚合，显示总体进度+单文件进度+平均速度（WinSCP ui_queue）。
3. **队列可操作**：暂停/恢复/全部暂停恢复/等待中任务排序（上下移）/限速 KB/s/空队列后自动动作（WinSCP Suspend、Resume、Move up/down、Speed、Once Empty）。
4. **需要用户介入时可视化标记**：后台任务遇到密码/冲突/错误时，在队列行上打标并双击处理，而非打断用户（WinSCP queue 需输入时 "the queue line visually flags it"）。
5. **断点续传与失败重试**：「Resume downloads / Resume for failed transfers」（Xftp）；ZMODEM 场景经 trzsz 也支持断点续传（trzsz README）。
6. **拖拽 + 实时进度**："Drag & drop between local and remote hosts with real-time progress"（Xftp）。Easy Shell 已有拖拽上传，缺实时进度反馈与多文件队列化。
7. **双击直接编辑远程小文件**：下载→本地编辑→自动回传闭环（Xftp "Direct editing and automatic transfers of remote files"；electerm "Double click to directly edit (small) remote files."）。
8. **权限与属性就地编辑**：chmod 面板（Xftp "Change permissions"）、上传时设置权限、保留时间戳（WinSCP "Preserve timestamp checkbox"）。
9. **排序/过滤/搜索**："Search and filter directories effortlessly, or define filter rules to screen out noise"（Xftp）。
10. **文件夹比较/同步**："Compare and sync folders at the click of a button"（Xftp）。
11. **打包传输**：服务端压缩打包后传输、自动解压（FinalShell「打包传输，自动压缩解压」）——弱网大目录的有效手段。
12. **传输调度**：定时任务（Xftp Transfer Scheduling）——属高级能力，后期考虑。

---

## 5. 对 Easy Shell 的具体建议（按改造成本分组）

### 5.0 可直接复用的设计模式（有出处的）

- **危险操作确认**（NN/g, 2018）：确认框用于「后果严重/不可逆」操作；按钮用动词短语（"删除连接" 而非 "确定"），写清后果（删除的是「连接及其保存的密码」还是仅「记录」）；不要所有删除都弹窗，高频确认会训练用户无脑点确认（"if you warn people too much, they stop paying attention"）。来源：https://www.nngroup.com/articles/confirmation-dialog/ ；Windows Terminal 对「关闭多标签」这种批量动作默认确认，对单个动作不确认（https://learn.microsoft.com/en-us/windows/terminal/customize-settings/actions）。→ 对应 Easy Shell：删除连接/分组（批量删才确认+动词按钮）、清屏（不确认、可撤销撤销不了但成本低）、SFTP 删除（文件级确认，注明不可恢复）。
- **空状态**（Atlassian Empty State）：标题必填 + 一句说明 + 一个主行动按钮（"新建连接"），可选次级行动（"导入 ssh config"）。来源：https://atlassian.design/components/empty-state/examples 。→ 对应：连接列表空态、SFTP 面板未连接态、搜索无结果态。
- **命令面板（Cmd+K 形态）**：单一入口聚合「动作 + 目标对象」；支持前缀过滤分类（Warp 的 `workflows:` `actions:`；WT 的嵌套命令与 iterateOn 展开每个连接为一条命令）。来源：https://docs.warp.dev/terminal/command-palette 、https://learn.microsoft.com/en-us/windows/terminal/command-palette 。→ 对应 Easy Shell：可把「连接列表」做成面板的一等公民（WT 的 iterable commands 就是给每个 profile 生成一条 newTab 命令）。
- **设置面板组织**（VS Code Settings editor）：左侧分类导航 + 顶部搜索 + 「已修改」标识 + 齿轮菜单（重置/复制 ID）+ 高频项置顶（"Commonly Used"）；Tabby 把插件/主题安装也放进设置页。来源：https://code.visualstudio.com/docs/getstarted/settings 、https://github.com/Eugeny/tabby 。→ 对应 Easy Shell 设置面板（主题/字号/回滚行数）向「可搜索 + 分组 + 恢复默认」演进。

### 5.1 低成本（1~2 天量级，纯前端/已有能力串联）

1. **终端内搜索**：参考 iTerm2（正则搜索）/WT（`Cmd+F`、`Ctrl+Shift+F`）。→ 对应终端模块（xterm.js 有官方 search addon）。这是矩阵里三大终端全部具备、Easy Shell 缺失的最高频功能。
2. **快捷键最小集 + 快捷键说明页**：按第 3 节约定实现 复制/粘贴/搜索/字号/切标签/分屏焦点，并在设置里展示速查表。参考 WT「所有动作进命令面板 + 全可改键」的终态，先做固定默认值。→ 对应快捷键体系（当前空白）。
3. **多行粘贴警告 + copyOnSelection 开关**：参考 VS Code enableMultiLinePasteWarning/copyOnSelection、Tabby "multiline paste warnings"。→ 对应终端右键菜单/设置。
4. **危险操作确认规范化**：按 NN/g 原则改删除连接/删除文件确认文案，批量删除才加确认。→ 对应连接管理、SFTP 右键菜单。
5. **空状态改造**：连接列表/SFTP 未连接态按「标题+说明+主按钮」重写。→ 对应连接列表与 SFTP 面板。
6. **连接列表搜索框 + 排序记忆**：参考 iTerm2 searchable profiles。→ 对应连接管理（已有分组/收藏/最近，缺搜索）。
7. **SFTP 列表排序/过滤**：名称/大小/时间排序 + 简单过滤输入。参考 Xftp "Search and filter directories"。→ 对应 SFTP 文件列表（当前明确没有排序/过滤）。

### 5.2 中成本（一周量级，需要新交互/新协议逻辑）

8. **ZMODEM rz/sz（+trzsz 识别）**：参考 FinalShell（官方卖点）、Tabby/electerm 的实现与大量 issue 教训（大文件损坏、进度提示、自动开始 sz）。→ 对应终端模块（拦截 ZMODEM 帧转为文件传输 UI）；需求依据见 2.4。
9. **传输队列 + 暂停/恢复 + 限速**：参考 WinSCP ui_queue（暂停/恢复/排序/限速/需输入标记）、Xftp Resume/Pause。→ 对应 SFTP 模块（当前仅单传输进度条，明确没有队列）。
10. **同步浏览开关**：参考 FinalShell「同步切换目录」、Xftp Synchronized browsing。→ 对应 SFTP 面板与终端的联动。
11. **命令面板**：`Cmd+K`/`Ctrl+Shift+P` 聚合「连接、命令、设置项、SFTP 动作」；连接即命令（参考 WT iterateOn：每个连接生成一条「连接到 XX」）。→ 对应全局壳（当前明确没有）。
12. **ssh config 导入**：解析 `~/.ssh/config` 的 Host/HostName/Port/User/IdentityFile/ProxyJump 批量建连接，之后可双向导入导出。参考 VS Code Remote-SSH（完全复用标准文件）。→ 对应连接管理（当前编辑弹窗已有占位区，导入是独立入口更合适）。
13. **跳板机（跳板链）**：参考 Tabby "Automatic jump host management"、WindTerm ProxyJump、electerm connection hopping。→ 对应编辑弹窗的「跳板机」占位 tab（ssh2 可直连 socket 转发，不需要外部 ssh 进程）。
14. **双击编辑远程小文件**：下载→临时文件→编辑→回传。参考 Xftp Direct editing、electerm 双击小文件。→ 对应 SFTP 面板。
15. **断线自动重连（可关）+ `restartConnection` 快捷键**：参考 WT restartConnection 文档点名 SSH 场景、Tabby serial "Automatic reconnection"。→ 对应终端「原位重连按钮」的升级。

### 5.3 高成本（数周量级，架构级）

16. **会话恢复**：重启后恢复上次标签集与布局（"Remembers your tabs"——Tabby；"Restore your Workspace"——Termius）。→ 对应主窗口生命周期。
17. **服务器实时监控面板**：免插件 CPU/内存/网络/磁盘监控。参考 FinalShell「无需安装服务器插件」（其做法依赖定时采样）；Easy Shell 已有连接后系统信息采集（OS/CPU/内存/硬盘），可演进为周期采样面板。→ 对应连接后的系统信息模块。
18. **快速命令 + 触发器**：保存常用命令为按钮/下拉，正则触发自动响应（输密码、确认提示）。参考 Xshell Quick commands/Triggers、electerm quick commands/triggers、iTerm2 Triggers。→ 对应新模块（与「初始化」占位 tab 的场景契合）。
19. **传输调度与打包传输**：定时传输、服务端 tar+压缩传输。参考 Xftp Transfer Scheduling、FinalShell「打包传输，自动压缩解压」。→ 对应 SFTP 模块的远期形态。

---

## 6. 参考来源列表

| # | 来源 | 用途 |
|---|---|---|
| 1 | https://iterm2.com/features.html | iTerm2 特性：分屏/热键窗口/正则搜索/补全/粘贴历史/可标签可搜索 profiles/触发器/shell integration |
| 2 | https://termius.com/ | Termius 首页：one-click connect、主机标签、Vault、session logs（features 页 404、支持站超时） |
| 3 | https://www.hostbuf.com/t/988.html | FinalShell 官方特性：批量管理、免插件监控、sftp 同屏同步目录、打包传输、rz/sz、命令自动提示 |
| 4 | https://www.xshell.com/en/xshell | Xshell 官方特性：四管理面板、脚本录制、快速命令、触发器、compose pane、主题/高亮规则 |
| 5 | https://www.xshell.com/en/xftp | Xftp 官方特性：Synchronized browsing、队列并发、拖拽实时进度、文件夹同步、过滤 |
| 6 | https://www.xshell.com/en/xftp-all-features | Xftp 全特性：断点续传/暂停、远程文件直接编辑、改权限、传输调度 |
| 7 | https://github.com/Eugeny/tabby （README，经 api.github.com 获取） | Tabby 特性：嵌套分屏、跳板机自动管理、Zmodem、multi-chord 快捷键、加密容器、插件装在设置页 |
| 8 | https://github.com/Eugeny/tabby/issues?q=zmodem+in%3Atitle | ZMODEM 需求证据：33 个标题级 issue |
| 9 | https://docs.warp.dev/terminal/command-palette | Warp 命令面板：⌘P / Ctrl+Shift+P、过滤前缀 |
| 10 | https://docs.warp.dev/ | Warp 产品定位 |
| 11 | https://learn.microsoft.com/en-us/windows/terminal/ | Windows Terminal 总览：标签/窗格/GPU/主题/自定义动作/tab tearout |
| 12 | https://learn.microsoft.com/en-us/windows/terminal/customize-settings/actions | WT 全部默认键位 + close-all 确认 + restartConnection(SSH 场景) |
| 13 | https://learn.microsoft.com/en-us/windows/terminal/command-palette | WT 命令面板：Ctrl+Shift+P、嵌套命令、iterateOn |
| 14 | https://code.visualstudio.com/docs/terminal/basics | VS Code 终端：键位/分屏/搜索/复制粘贴/标签组/多行粘贴警告 |
| 15 | https://code.visualstudio.com/docs/getstarted/settings | VS Code Settings editor：搜索/分组/@modified/恢复默认 |
| 16 | https://code.visualstudio.com/docs/remote/ssh | Remote-SSH 复用标准 ssh config |
| 17 | https://winscp.net/eng/docs/ui_queue | WinSCP 传输队列：暂停/恢复/排序/限速/需输入标记 |
| 18 | https://winscp.net/eng/docs/ui_transfer | WinSCP 传输设置：上传权限/保留时间戳 |
| 19 | https://github.com/kingToolbox/WindTerm （README，经 api.github.com 获取） | WindTerm：会话树、sftp/scp+本地管理器、X/Y/ZModem、ProxyJump、命令面板、Sync Input |
| 20 | https://github.com/electerm/electerm （README，经 api.github.com 获取） | electerm：双击编辑远程文件、rz/sz+trzsz、connection hopping、书签同步 |
| 21 | https://github.com/electerm/electerm/issues?q=zmodem | ZMODEM 需求证据：33 个 issue，含中文诉求 |
| 22 | https://github.com/trzsz/trzsz | trzsz 动机（rz/sz 与 tmux 不兼容）与断点续传/目录支持 |
| 23 | https://www.nngroup.com/articles/confirmation-dialog/ | NN/g 确认对话框原则（Jakob Nielsen, 2018） |
| 24 | https://atlassian.design/components/empty-state/examples | Atlassian 空状态组件规范 |
| 25 | https://github.com/electerm/electerm/issues/2850 ｜ https://github.com/electerm/electerm/issues/2316 ｜ https://github.com/electerm/electerm/issues/4428 | 中文 ZMODEM 诉求样例 |

未获取成功（如实说明）：`termius.com/features`（404）、`support.termius.com`（超时）、`netsarang.com`（超时，改用 xshell.com）、`web.archive.org`（超时）、Apple HIG 与 m3.material.io（SPA 正文抓取失败，未引用）。
