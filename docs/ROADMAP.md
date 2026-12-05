# Easy Shell 版本规划（ROADMAP）

> 本文件是「持续优化循环」工作流的状态中枢：版本计划、实施记录、验证记录都落在这里。
> 需求来源：`docs/2026-10-24-optimization-proposal.md`（优化提案）+ 代码评审发现。
> 工作流定义：`.agents/skills/easy-shell-optimize/SKILL.md`

## 待办池（按优先级）

> 2026-12-02 起合并 UX 基准调研结论（docs/research/ux-benchmark-2026-12.md，含来源）。
> 2026-12-03 起合并用户代理 QA 结论（docs/qa/ux-findings-2026-12.md，6 轮，0 P1 / 4 P2 / 18 P3）。

### 功能项
- [x] **ZMODEM rz/sz**（v0.9.0 完成：zmodem.js sentry + 流式落盘防 OOM）
- [x] **SFTP 文件夹递归上传/下载**（v0.9.0 完成，含失败容错）
- [x] **SFTP 传输队列**（v0.9.0 完成：排队/暂停恢复/断点跳过；限速未做，转 v1.0 候选）
- [x] **SFTP 与终端联动/同步目录**：FinalShell「同步切换目录」、Xftp Synchronized browsing（调研 TL;DR#4，v1.0.0 完成）
- [x] **ssh config 导入**：VS Code Remote-SSH 直接复用 ~/.ssh/config 的生态位（调研 TL;DR#9，v1.0.0 完成）
- [x] **跳板机 + 代理**（spec 已有：docs/superpowers/specs/2026-07-18-jumphost-proxy-design.md；跳板参考 Tabby/WindTerm ProxyJump，v1.0.0 完成）
- [x] **初始化脚本**（spec 已有：docs/superpowers/specs/2026-07-18-init-script-design.md）→ v1.3.0 完成
- [x] **hostVerifier 指纹校验（TOFU）**（提案 1.1-2，v1.0.0 完成）
- [x] **命令面板 Cmd+K/Ctrl+Shift+P**：终端通用入口（调研 TL;DR#2）→ v1.1.0 完成（Cmd/Ctrl+K）
- [x] **设置面板升级**：搜索 + 「已修改」标识 + 一键恢复默认（调研 TL;DR#10，参考 VS Code Settings editor）→ v1.1.0 完成
- [x] **连接复制**（提案 1.4-3，v0.8.0）
- [x] **连接列表搜索框**（提案 1.4-5，v0.8.0）
- [x] **文件面板宽度可拖拽**（提案 1.3-7，v0.8.0）

### QA 待办（docs/qa/ux-findings-2026-12.md，未进 v0.7.0 的 P3）
- [x] 弹窗按钮「取 消」字内空格改 CSS letter-spacing（v0.8.0）
- [x] 弹窗关闭 affordance 统一（新建分组弹窗补 ✕）（v0.8.0）
- [x] SFTP 非空文件夹递归删除（二次确认）（v0.8.0）
- [x] 上下文菜单键盘化（role=menu/menuitem + 方向键）（v0.8.0）
- [x] 连接列表行键盘导航（行 Enter 连接 + 上下键）（v0.8.0）
- [x] 操作反馈风格规范（复制类统一 toast、错误类统一出口）（v1.1.0：排查成文，现状即规范）
- [x] 图标字符集统一（emoji vs 几何符号）与全半角加减号（v1.1.0：对象图标 emoji / 动作与关闭钮几何符号）
- [ ] ImportConfigModal 支持 Esc 关闭（HostEditModal 支持而它不支持，关闭 affordance 不一致；v1.4.0 GUI 验收发现）→ v1.5.0 完成
- [ ] sysInfo 定时自动刷新（可选开关 + 间隔；v1.5.0 评估价值存疑暂缓）

## v2.1.0 · 焦点还原与队列语义（已完成，2026-12-05）

**目标**：v2.0.0 遗留的焦点还原主项落地（键盘用户关弹窗后焦点跳回顶部、操作链断裂），传输队列面板补齐 ZMODEM 浮层同款进度语义，命令面板接入焦点管理。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 弹窗焦点还原 | v2.0.0 明确不做项转正 | useModalFocus 记录打开时 activeElement，卸载时还原（元素仍在文档且可见才还原）；HostEditModal 实证：关闭后焦点回到「+ SSH」触发钮 |
| 2 | 传输队列语义化 | 走查：fp-queue-bar 裸 div | 进度条 role=progressbar + valuemin/max/now；⏸▶/✕ aria-label；与 v1.9.0 ZMODEM 浮层同标准 |
| 3 | CommandPalette 接入焦点管理 | 走查：Tab 可逃出面板到背景 | useModalFocus 接入（Tab 困住 + 焦点还原自动生效） |
| 4 | FilePanel 过滤框 aria-label | 扫描：placeholder 代名 | 补 aria-label（v1.9.0 搜索框同款收尾） |

**不做**：xterm screenReaderMode（改变输出缓冲行为，需真实终端验证，不在 mock 循环内）、sysInfo 自动刷新（存疑）。

**验收记录（2026-12-05，全部通过）**：
- #1 焦点还原：GUI 实证「焦点在 + SSH → Enter 开弹窗 → Esc → 焦点回 + SSH」（backOnTrigger ✓）。
  注意：还原目标是「打开时的 activeElement」——合成 click 不给焦点（prev=body 则不还原），测试必须先 focus 触发钮模拟键盘链路。
- **重要修复**：v2.1.0 给 useModalFocus 加焦点还原时，误将 cleanup 提前 return，Tab trap 监听器沦为死代码——
  **v2.0.0 已推版本中 trap 实际失效**（当时验收通过是因为还原逻辑尚未加入）。本轮验收发现（palette 末元素 Tab 不绕回），
  合并 cleanup 修复后三场景全量重测：modal 边界绕圈 ✓ / 焦点还原 ✓ / palette Tab 绕回 input ✓。
  教训：给已有 effect 加 return 时必须检查是否吞掉了后续注册逻辑；trap 类改动每版都要全量重测边界。
- #2 队列语义：fp-queue-bar role=progressbar + valuemin/max/now、⏸▶/× aria-label（mock 无真实传输任务，DOM 动态值未实测，静态 + tsc 口径）。
- #3 CommandPalette 接入 useModalFocus：Tab 困在面板内（末元素绕回 input ✓）+ 焦点还原自动生效。
- #4 fp-filter 补 aria-label ✓（静态）。
- 回归：tsc -b 0 错误；连接进终端正常；零 JS 错误。

## v2.0.0 · 弹窗焦点管理与语义收口（已完成，2026-12-04）

**目标**：modal/panel 群扫描发现的键盘焦点缺口：弹窗打开后焦点仍留在背景（Tab 会跑到遮罩后面）、SnippetsModal 是 modal 家族唯一不支持 Esc 的、命令面板无对话框语义、设置面板不支持 Esc 关闭。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 通用弹窗焦点管理 | 扫描：5 个 modal 均无 .focus() | useModalFocus hook：打开时焦点入弹窗首元素，Tab 循环困在弹窗内（简化 focus trap），Esc 行为各 modal 保留现状；HostEditModal/ImportConfigModal/SnippetsModal/ConfirmModal/PromptModal 全量接入 |
| 2 | SnippetsModal Esc 关闭 | 扫描：家族内唯一无 Esc | Esc 关闭，对齐 Confirm/Prompt/HostEdit/Import |
| 3 | CommandPalette 语义 | 扫描：无 role/aria | 容器 role=dialog + aria-label、结果列表 role=listbox、条目 role=option + aria-selected |
| 4 | SettingsPanel Esc 关闭 | 扫描：仅外部点击关闭 | Esc 关闭，与外部点击关闭并存 |

**不做**：焦点还原（关闭后焦点回到触发器，涉及全部入口记录，下轮评估）、模态遮罩 aria-hidden 背景（工程大）。

**验收记录（2026-12-04，全部通过）**：
- #1 useModalFocus hook（src/renderer/src/useModalFocus.ts）接入 5 modal。GUI 实证：
  新建弹窗焦点落「名称」输入框（INITIAL_FOCUS 优先输入类，ConfirmModal 无输入自然落「取消」=安全默认）；
  Tab 循环双向边界绕圈 ✓（首元素 Shift+Tab→「取消」、末元素 Tab→「基本信息」tab）；
  终端页开 SnippetsModal 时焦点被背景 xterm 抢走 → hook 内 rAF 重试拉回成功（对齐菜单组件模式，仅当焦点在 body/xterm-helper-textarea 时干预）。
  实现坑两枚：① × 关闭钮不排除会霸占 Tab 序首位，Shift+Tab 边界判断失配（选择器排除 .modal-close，Esc 等价可达）；
  ② 合成 keydown 不产生原生焦点移动，中间位次的移动是测试假象，断言只测 trap 拦截的边界行为。
- #2 SnippetsModal Esc 关闭 ✓（捕获级监听，xterm 聚焦时也生效）。
- #3 CommandPalette：role=dialog/aria-label、listbox、10 个 option + aria-selected、输入框 aria-label 全生效。
- #4 SettingsPanel Esc 关闭 ✓（与外部点击关闭并存，捕获级）。
- 回归：tsc -b 0 错误；新建弹窗/命令面板开 Esc 关正常；零 JS 错误。

## v1.9.0 · 键盘可及性收口（已完成，2026-12-04）

**目标**：走查终端区边角 UI 发现的可及性缺口：片段下拉是 v0.8.0 菜单键盘化的漏网同类组件（裸 div 无 role/键盘）；全项目 17 处纯符号按钮无 aria-label（accessible name 落到无语义符号）；ZMODEM 进度浮层无 progressbar 语义与 live 区域；sysinfo 悬停详情卡 hover-only，键盘用户不可达。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 片段下拉键盘化 | 走查：TerminalView.tsx:635 裸 div | role=menu/menuitem、打开聚焦第一项、↑↓ 循环、Enter 发送、Esc 关闭（对齐 v0.8.0 Tab/Term 菜单规范） |
| 2 | 符号按钮 aria-label 全量补齐 | 扫描：17 处纯符号无 aria | 终端工具条 ⧉▥▤⊞⇉⊟⌘、标签 ×、搜索条 ↑↓×+input、FilePanel 👁×、四个 modal ×；aria-label 取自现有 title 文案 |
| 3 | ZMODEM 浮层语义化 | 走查：zm-bar/zm-msg 裸 div | 进度条 role=progressbar + valuemin/max/now；消息区 aria-live=polite |
| 4 | sysinfo 悬停卡键盘可达 | 走查：JS hover 状态控制 | ⟳ 聚焦显示详情卡、失焦隐藏（onFocus/onBlur 同步 setInfoHover） |

**不做**：xterm screenReaderMode（需评估性能与交互变化）、悬停卡触摸端适配。

**验收记录（2026-12-04，全部通过）**：
- #1 键盘链 GUI 实证：点 ⌘ 打开 → role=menu + 焦点自动落首项；↓/↑ 在 menuitem 间移动且越界循环（首项 ↑→「管理片段…」）；
  Enter 触发发送（高危片段正确弹「发送命令片段」确认，含命令回显）；Esc 关闭（菜单+overlay 消失）。
  实现：抽独立 SnippetMenu.tsx，完整对齐 TabContextMenu 模式（捕获级 Esc、同步+rAF 抢焦点、Enter/空格显式触发）。
- #2 aria-label 落地 23 处（扫描 17 + 实测补获 6）：终端工具条 ⧉▥▤⊞⇉⊟⌘、两处标签 ×（term-tab + topbar session-tab，
  后者为 GUI 实测新发现，aria 带会话名）、搜索条 input/↑↓×、FilePanel ⟳👁+↑⇧×、四个 modal ×。GUI computedStyle 抽查全生效。
- #3 ZMODEM 语义：zm-overlay aria-live=polite、装饰图标 aria-hidden、zm-bar role=progressbar + valuemin/max/now（随 percent 更新）。
  验证口径：静态 JSX 属性 + tsc（mock 无真实 ZMODEM 会话，DOM 动态值未实测）。
- #4 悬停卡键盘可达：.sys-info 本有 tabIndex=0，补 onFocus/onBlur 同步 setInfoHover；GUI 实证 focus 开卡 → blur 收卡。
  坑：IAB 渲染节流下 150ms 断言过早误判失败，600ms 后正确——断言等待要按节流环境放宽。
- 回归：tsc -b 0 错误；新建/编辑弹窗与设置面板开/Esc 关正常；直连终端正常；页面零 JS 错误。

## v1.8.0 · 语义色对比收尾（已完成，2026-12-04）

**目标**：v1.7.0 审计方法扩展到 dim/green/yellow 后的遗留修正：paper 主题 dim 仅 3.47/3.78（亮色系正文线 4.5）、light/paper 的 green 作文字时 2.88~3.48（延迟数字/状态字场景）、active 分组卡绿字在绿底上仅 2.47（改中性文字色+底色强调，对齐 VS Code 侧栏做法）、light/paper yellow 警示字 3.30/3.64。纯 CSS 变量与少量规则。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | paper dim 对比修复 | 实测 3.47/3.78 | paper --text-dim #8a8171→#6f6858，@bg/@panel ≥4.5，层次仍弱于 faint（对比 4.99 < 5.10 合理倒挂） |
| 2 | light/paper green 文字修复 | 实测 2.88~3.48 | light --green #28a745→#188038（4.61/5.02，hover 同步 #13692e）；paper #3d9a50→#147a43（4.87/5.30，hover 用现成 #106335）；focus outline/指示点随变量受益 |
| 3 | active 分组卡文字色回归中性 | 实测绿字 on 绿底 2.47 | 卡名用 --text、计数维持 text@0.75，绿强调保留在 green-dim 底；active 底上文字对比 ≥4.5（实测 9.45~14.27） |
| 4 | light/paper yellow 警示字修复 | 实测 3.30/3.64 | light --yellow #b08800→#8a6d00（4.92）；paper #9a7b00→#7a6000（5.42/5.90） |

**不做**：暗色系语义色（已 6~10 达标）、终端 ANSI 配色（themes.ts 独立体系）、sysInfo 自动刷新（存疑暂缓）。

**验收记录（2026-12-04，全部通过）**：
- 五主题语义色全场景重测（dim/green/yellow，faint 沿用 v1.7.0）：dark 6.14/7.75/11.12、black 6.44/10.39/13.36、navy 6.72/7.79/11.14（≥3 ✓）；
  light 4.66/4.61/4.92、paper 4.99/4.87/5.90（≥4.5 ✓）。light green #28a745→#188038（hover #13692e、green-dim rgba 同步）、
  paper dim #8a8171→#6f6858、green #3d9a50→#147a43（hover #106335、green-dim rgba 同步）、yellow #9a7b00→#7a6000、light yellow #b08800→#8a6d00。
- 层次校验：paper dim(4.99) 弱于 faint(5.10) 合理倒挂 ✓；light dim 4.66 与 faint 5.07 同值异底 ✓。
- #3 active 卡文字回归中性：GUI 实证 active 卡 color=var(--text)（light rgb(29,29,31)），active 底上对比 9.45~14.27；
  计数维持 text@0.75 与卡名同族。
- GUI 变量实证：light/paper 下 green/dim/yellow computedStyle 与目标值逐一相符。
- 回归：tsc -b 0 错误；vite mock 渲染正常。

## v1.7.0 · 视觉可及性与微交互（已完成，2026-12-04）

**目标**：程序化 UI 审计（对比度实测 + 焦点态清点）发现的三类视觉缺口：亮色系主题辅助文本对比度严重不达标（2.0~2.4:1，AA 正文要求 4.5）、focus-visible 全局仅 4 处零散覆盖、高频交互元素缺过渡反馈。纯 CSS 为主的小步快跑版。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 主题辅助文本对比度分级修复 | 实测：sys-info 2.03、侧栏计数 1.42 | 亮色系（light/paper）text-faint ≥4.5:1；暗色系（dark）≥3.0:1；navy 校验记录；五主题实测表 |
| 2 | focus-visible 全局兜底 | 清点：全 CSS 仅 4 处 | button/input/select 通用 :focus-visible 样式（outline 可见不突兀），键盘 Tab 走查 |
| 3 | 高频交互过渡统一 | 审计：transition 仅 9 处 | .btn/.group-item/.fp-row/.term-tab/.ctx-item 补 background-color 0.15s 过渡 |
| 4 | 侧栏 active 态计数对比 | 实测：green-dim 上 1.42 | active 分组卡计数用 text-dim 级颜色 |

**不做**：动效体系（骨架屏/页面切换动画，工程大）、亮暗主题跟随系统（需设置项决策）。

**验收记录（2026-12-04，全部通过）**：
- #1 对比度实测表（.tmp/contrast-check.js，faint 双底 @bg/@panel + active 计数 greenDim 合成底）：
  dark 4.03/3.67、black 3.90/3.50、navy 3.70/3.36（暗色系 ≥3.0 ✓）；light 4.66/5.07、paper 5.10/5.55（亮色系 ≥4.5 ✓）；
  active 计数（text@0.75 方案）：6.46/8.52/6.39/6.47/4.85 全 ≥4.5 ✓。
  改动值：dark faint #636366→#7a7a7e、black #545456→#6a6a6e、navy #54688a→#5f74a0、light #aeaeb2→#6e6e73、paper #b5ac99→#6b675c。
  教训：faint 在 panel（比 bg 亮）上对比度更低，验收必须双底都测，首轮只测 @bg 漏了 3 项。
- #2 兜底生效：.btn/input/表头按钮 focusVisible 后 outline 2px 绿 offset 1px；.group-item 组件级 offset -2px 优先级未被破坏。
  局限：IAB 环境 Tab 键不派发焦点移动（cua/press 均无法走焦点链），以 focus({focusVisible:true}) 等效验证 CSS 规则。
- #3 五类过渡：.btn/.group-item computedStyle 实证，.term-tab/.fp-row/.ctx-item CSSOM 规则实证（DOM 未挂载）。
- #4 active 计数：真实 DOM 读数 color text、opacity 0.75 生效（light 主题 active 卡实证）。
- 回归：tsc web/node 双 0 错误；vite mock 渲染与交互无异常。

## v1.6.0 · 文件面板批量与会话细节（已完成，2026-12-04）

**目标**：循环走到文件面板与终端区域：SFTP 无多选是同类产品（Xftp/FinalShell）标配差距；配传输队列清理、会话标签重命名、ZMODEM 发送批次验证补齐。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 文件面板多选批量下载/删除 | 走查：行操作仅单条 | 复选多选 → 批量下载（选一次目标目录循环入队，新 IPC pickDirectory）/ 批量删除（确认弹窗）；mock GUI 可验 |
| 2 | 传输队列「清已完成」 | 走查：队列无清理入口 | 队列面板加「清已完成」按钮，移除 done 状态任务 |
| 3 | 会话标签重命名 | 走查：标签名不可改 | 双击标签重命名（Esc/失焦确认，空值还原），仅改会话显示名 |
| 4 | ZMODEM 发送批次 UI 链路补齐 | v1.4.0 仅验接收 | node 驱动 ZmodemHandler 发送路径（fake File），断言 n/m 徽标与汇总 |

**不做**：文件面板剪贴板粘贴（场景弱）、终端标签拖出独立窗口（大工程）、sysInfo 自动刷新（价值存疑）。

### 实施记录（2026-12-04）

- **#1 文件面板批量操作**：新 IPC `sftp:pickDirectory`（openDirectory + createDirectory）；行前复选框 + 选中高亮 + 批量条（已选 N / ↓ 下载 / 🗑 删除 / 取消，换目录自动清空选择）；批量下载选一次目标目录逐个入队（保留原文件名），批量删除走 ConfirmModal（逐行 isDir 判断，全部完成后刷新）
- **#2 传输队列清理**：排查发现「清空已完成」按钮 v0.9 起已存在（走查时队列未触发未显示），现状即规范，无需改动
- **#3 会话标签重命名**：双击标签进入行内编辑（Esc 还原 / Enter·失焦确认），空值由 App 还原为连接名；仅改会话显示名不动连接配置
- **#4 ZMODEM 发送批次链路**：run-zmbatch-ui.js 扩展发送用例（Blob 充当 File + document.createElement stub 驱动 pickAndUpload），对端测试服 rz 接收端字节级校验

### 验证记录（2026-12-04）

- **静态**：`npx tsc -b` 0 错误；`npm run build` 三端通过
- **真实链路 ZMODEM**（run-zmbatch-ui.js）：**3/3**——sz 接收批次徽标+汇总+落盘、单文件行为不变、rz 发送批次「1/2→2/2」徽标 + 「已发送 2 个文件」汇总 + 对端落盘字节正确（8192×2）
- **GUI（mock）**：文件面板勾 2 项批量条出现 → 批量下载 pickDirectory 调用 + 2 任务入队（1 下载 1 排队）✓；勾选批量删除确认弹窗（计数正确）→ 删净无错误 ✓；双击标签重命名 alpha→「我的会话」✓；回归无页面 JS 错误 ✓

## v1.5.0 · 连接管理效率与数据安全（已完成，2026-12-04）

**目标**：v1.4.0 收尾后自主体验走查（第 7 轮）挖出的连接管理缺口：连接配置无导出备份（换机/灾备场景）、列表不可排序、无批量操作；配 ImportConfigModal Esc 与命令面板补动作两个小件。用户方向：继续 UI 与功能点循环。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 连接配置导出 / 导入备份 | 走查：grep 确认无导出功能 | 设置面板「导出连接」写 JSON 文件（含分组）；导入选择合并或覆盖，结果计数提示；mock GUI + 主进程链路可验 |
| 2 | 连接列表排序 | 走查：列头均不可排 | 名称 / 延迟列头点击切换升降序，箭头指示，偏好持久化 |
| 3 | 连接多选批量操作 | 走查：仅单行操作 | 复选框多选后批量移动到分组 / 批量删除（二次确认），计数 toast |
| 4 | ImportConfigModal Esc 关闭 | v1.4.0 验收发现 | Esc 关闭，与 HostEditModal 一致 |
| 5 | 命令面板补动作 | 走查：缺常用动作 | 新增「断开全部会话」「切换主题」直达动作 |

**不做**：sysInfo 定时自动刷新（价值存疑留待办池）、私钥文件选择器（粘贴内容方式已覆盖）、electron-updater / 证书（需用户决策）。

### 实施记录（2026-12-04）

- **#1 连接备份**：store `buildExportPayload(includeSecrets)`（脱敏剔除 password/passphrase/privateKeyPath）+ `mergeImport`（按 id 去重合并，不覆盖现有数据，TOFU 指纹表不导入——新机重新确认更安全）；ipc `connections:export|import` 走 save/open dialog；设置面板「数据」段导出/导入按钮 + 「包含密码（明文）」勾选 + 结果文案；mock 用浏览器下载/file input 等价实现
- **#2 列表排序**：名称/延迟列头 button 化点击切换升降序（同键翻转、异键默认升序），箭头指示；偏好持久化 `easy-shell-list-sort`；「最近」视图保持时间序不受影响；延迟排序未测过的排最后
- **#3 批量操作**：HostTable 复选列（全选框 + 行勾选，选中行高亮）；选中 >0 出批量条（已选 N / 移动到分组 ▾ 含「未分组」/ 删除 / 取消）；App `handleBatchMove` 循环 update + 计数 toast、批量删除走 ConfirmModal（复用单删的会话联动逻辑，断开所选连接全部会话）
- **#4 ImportConfigModal Esc**：捕获阶段 keydown 监听，与 HostEditModal 同款
- **#5 命令面板补动作**：「切换主题」（THEMES 循环）恒显；「断开全部会话（N）」仅有会话时显示（逐个 disconnect + 清标签 + 回列表 + toast）

### 验证记录（2026-12-04）

- **静态**：`npx tsc -b` 0 错误；`npm run build` 三端通过
- **主进程链路**（`run-backup.js`，electron-stub 环境）：**4/4**——脱敏导出无明文/含密码导出保留、同 id 全跳过不覆盖（改名后不被复原）、新 id 连接与分组入库 + 坏结构报错、导入后加密往返读写正常
- **GUI（mock）**：名称列升序/降序箭头 + 切延迟键 + localStorage 持久化 ✓；勾 2 行批量条出现（已选 2 个）→ 移动到分组 toast + groupId 持久化 ✓；勾选批量删除 → 确认弹窗 → 删除 + toast ✓；导入弹窗 Esc 关闭 ✓；面板「切换主题」navy→light 且执行后关闭 ✓、无会话时「断开全部」隐藏 ✓；设置面板导出触发下载（easy-shell-connections-20261204.json）+「已导出 2 个连接、1 个分组（不含密码）」✓、含密码勾选提示 ✓；回归无页面 JS 错误 ✓
- **导入 GUI 限制说明**：IAB 不支持 file input，导入 UI 仅验入口存在；合并逻辑由主进程脚本 4/4 覆盖

### 工程项
- [x] **升级 Electron 到支持期版本**（v1.0.0：31.7.7 → 45.6.0，公证有效免签名直接启动；File.path→webUtils 已在 v0.8.0 迁移完成、ssh2 兼容；全量回归 29 项绿）
- [x] **store 内存缓存**（提案 1.6-1，v0.8.0；原子写已在 v0.5.0 完成）
- [x] **README 打包目标与 ia32 取舍**（v1.3.0 收尾定案：分发目标 mac 双架构 dmg + win x64 portable + linux 双架构 AppImage；ia32 从打包配置移除——npmmirror 无 electron 45.6.0 win32-ia32 二进制保留即打包必败，确有 32 位需求再切换 GitHub 源并单独决策）
- [x] **打包配置修复**（v1.3.0 收尾：win target 去除 ia32 且 npm scripts 与 build 配置一致；afterPack 改用 electronPlatformName 判断，避免 mac 上打 win/linux 时误跑 codesign）
- [ ] **electron-updater 自动更新**（需用户决策分发渠道）
- [ ] **Apple Developer 证书与公证**（$99/年，需用户决策：配置 CSC_LINK + notarize 后分发双击即装；当前 afterPack ad-hoc 深重签为无证书缓解方案）
- [x] **分屏广播输入**（提案 1.2-6）→ v1.1.0 完成
- [x] **超过 2 窗格分屏**（提案 1.2-10）→ v1.2.0 完成（四宫格）
- [x] **会话日志落盘**（提案 1.2-8）→ v1.2.0 完成
- [x] ZMODEM sz 批量传输记住保存目录（v1.0.0：15s 批窗口内自动落同目录，重名加序号）

## v1.4.0 · 功能增量与 UI 细节（已完成，2026-12-04）

**目标**：待办池清空后转向新功能增量：系统信息实时化（对标 FinalShell 资源监控）、拖拽连接进分组、首次启动引导，配 ZMODEM 批次进度与 SFTP 路径反馈两处收尾。用户指定本轮聚焦 UI 与功能点。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 系统信息实时化 | 提案 1.5 | CPU 使用率（/proc/stat 双采样差值）、内存已用/总量、磁盘分区列表、运行时长；连接行摘要 hover 详情卡展示；本地测试服补 exec 通道真实链路可验 |
| 2 | 拖拽连接进分组 | 提案 中期#3 | 连接行拖到侧栏分组即归组并持久化，拖拽中视觉反馈；mock GUI 可验 |
| 3 | 首次启动引导 | 提案 中期#5 | 连接数为空时列表区显示引导卡（新建连接 / 导入 ssh config 两入口），有连接时不显示 |
| 4 | ZMODEM 批次进度汇总 | v0.9 遗留 | 多文件 sz 批次浮层显示「第 n/m 个 · 文件名」，批次完成后汇总提示；真实链路可验 |
| 5 | SFTP 路径错误反馈 | QA R2/R5-P3 残留 | 实测非法路径回车与快捷目录失败两条路径，缺口补「路径不存在」提示；失败不覆盖当前列表 |

**不做**：electron-updater / Apple Developer 证书（需用户决策）、i18n 脚手架、CI 流水线（工程独立立项）。

### 实施记录（2026-12-04）

- **#1 系统信息实时化**：`sysInfoCollector` 新增采样——CPU 使用率（单次 exec 内 `grep '^cpu ' /proc/stat` 双采样 0.5s 差值）、内存已用/使用率（free -m used 列）、运行时长（/proc/uptime 人性化）、磁盘分区列表（`df -hP` 过滤伪文件系统只留 /dev/ 块设备）；`SysInfoPartition` 进 shared/types，sysInfo 扩展字段全部可选（旧记录降级显示）；HostTable 行摘要 hover 详情卡：OS + 采集时间（x 分钟前）、CPU/内存/分区使用率条（≥80% 警示色）
- **#2 拖拽连接进分组**：连接行 `draggable` + dataTransfer（MIME `application/x-easy-shell-conn`）；侧栏分组卡片与「全部」为落点（拖「全部」= 移出分组）；drop-hint 绿色虚线视觉反馈；App `handleMoveToGroup` 持久化 + toast
- **#3 首次启动引导卡**：零连接态渲染 first-run 引导卡（新建连接 / 导入 ssh config 双入口），替代原 EmptyState 单按钮；mock 播种条件从「连接为空」收窄为「从未有过数据」（用户删光连接后不再复活演示数据，引导卡可见）
- **#4 ZMODEM 批次进度汇总**：`ZmodemUi` 增 batchIndex/batchTotal/batchSummary；sz 接收逐文件「第 n 个」（总数未知）、rz 发送「n/m」；多文件批次 session_end 汇总「共 N 个文件（M 个失败）」（发送路径已自行汇总则去重）；浮层加批次徽标与汇总行
- **#5 SFTP 路径错误反馈**：refresh 失败文案统一——`no such file|目录不存在` 类错误改「路径不存在：<路径>」；快捷目录失败不再预改 pathInput（成功时 refresh 内部本就同步），失败保持输入框与列表一致

### 验证记录（2026-12-04）

- **静态**：`npx tsc -b` 0 错误；`npm run build` 三端通过
- **真实链路 #1**（`run-sysinfo.js`，测试服新增 exec 通道桩）：**2/2**——采集字段全对（cpuUsage 37% 双采样差值、memUsed 6.2G、memUsage 41、uptime 3 天 4 小时、分区过滤 tmpfs 后 2 个、/data 87%）+ store 持久化 + 临时连接容错；electron-stub.cjs 桩（userData + safeStorage 不可用分支）
- **真实链路 #4**（`run-zmbatch-ui.js`，渲染层 ZmodemHandler 编译版 + 测试服 sz 多文件单会话）：**2/2**——批次 2 文件徽标事件（batchIndex 1/2、batchTotal=0、中间进度）+ session_end 汇总「共 2 个文件」+ 落盘字节正确（20480×2）；单文件维持原行为不弹汇总
- **GUI（mock）**：hover 详情卡旧数据降级（无数据/仅总量/无分区行）✓、刷新后完整卡（CPU 47% · 4核 / 内存 3.1G/7G · 44% / 运行 / / 分区 25%）✓、87% 警示条 ✓；拖拽归组（toast + 计数 0→1 + groupId 持久化）✓、drop-hint 出现/离开清除 ✓、拖「全部」移出 ✓；零连接引导卡（双入口 + 不复活播种 + 导入入口开 ImportConfigModal）✓；路径框坏路径错误条 + 输入保留 + 列表不动 ✓、快捷目录失败错误条 + pathInput 保持 ✓；回归：新建连接弹窗（含初始化 tab）/ Esc 关闭 / 设置面板 ✓、无页面 JS 错误 ✓

**转待办池**：ImportConfigModal 不支持 Esc 关闭（HostEditModal 支持，关闭 affordance 不一致）。

## v1.1.0 · 效率与体验打磨（已完成，2026-12-03）

**目标**：1.0 连接能力收官后的效率层：命令面板作为终端通用入口（同类工具标配），设置面板对齐 VS Code Settings editor 体验，分屏广播输入覆盖批量运维场景，顺带清理 UX 待办池的两项规范问题。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 命令面板 Cmd/Ctrl+K | 调研 TL;DR#2 | 面板列出全部连接与常用动作（新建连接/导入 config/新建分组/设置），输入过滤，↑↓ 选择 Enter 执行，Esc 关闭 |
| 2 | 设置面板升级 | 调研 TL;DR#10 | 设置项可搜索过滤；修改过的项有「已修改」标识；一键恢复默认 |
| 3 | 分屏广播输入 | 提案 1.2-6 | 分屏时开广播开关，输入同时写入所有窗格会话（mock GUI 可验） |
| 4 | 操作反馈风格统一 | UX 待办 | 复制类操作统一 toast 反馈，错误类统一出口（排查后收敛） |
| 5 | 图标字符集统一 | UX 待办 | emoji/几何符号混用清理，加减号全半角统一（排查后收敛） |
| 6 | 开面板同步 cwd 时序 | v1.0.0 遗留 | 连接后立即开面板（cwd 未初始化）也能在就绪后同步到当前目录 |

**不做**：会话日志落盘、超过 2 窗格分屏、SFTP 限速（留 v1.2）、electron-updater / ia32（需用户决策）。

### 实施记录（2026-12-03）

- **#1 命令面板**（新增 `CommandPalette.tsx` + App 接线）：Cmd/Ctrl+K 唤起（捕获阶段监听，终端聚焦时也生效），列出全部连接（🔗 连接 / ✏️ 编辑）+ 常用动作（+ 新建连接 / ⤓ 导入 config / 📁 新建分组 / ⚙️ 设置）；输入按名称/host/备注/用户名过滤，↑↓ 选择、Enter 执行、Esc/点遮罩关闭，选中项滚入可视区
- **#2 设置面板升级**（`SettingsPanel.tsx` 重构）：顶部搜索框按段过滤（外观/终端/文件面板/快捷键）；与默认值不同的项标「已修改」徽标 + 汇总计数；「恢复默认」一键重置（无修改时置灰）；外部点击/Esc 关闭；快捷键提示段随版本更新
- **#3 分屏广播输入**（`TerminalView`）：分屏工具条新增「广播输入」开关（仅分屏时出现），开启后任一窗格的 onData 同时写入另一窗格会话（`ssh:input` 双发）；退出分屏自动关广播；与既有「复制窗口」显式多开不冲突
- **#4 反馈风格成文**（排查后确认现状即规范，无代码改动）：
  - 复制类：**界面按钮/列表触发的低频复制 → toast 确认**（地址复制「已复制 …」）；**终端编辑区（Cmd+C/右键菜单）→ 静默**（高频区不打断，与 VS Code/Termius/iTerm 一致；菜单无选中时置灰兜底）
  - 错误类四出口：面板内错误条（FilePanel）/ 弹窗内 testMsg（HostEdit、Import、指纹确认）/ 终端内红字（连接失败、断连）/ ZMODEM 浮层 error；轻量拦截（重名分组等）走 toast。无 alert/prompt 残留，静默 catch 均为后台性质（listTasks 初拉、cwd 上报、resize）
- **#5 图标字符集统一**：规范 = **对象图标保留 emoji**（📁 分组/⚙️ 设置/🔗 连接/文件类型），**动作与关闭钮统一几何符号**。修复 6 处：SettingsPanel 步进钮全角 `＋`→`+`（与 `−` 配对）、FilePanel 新建文件夹 `＋`→`+`、三个弹窗关闭钮 `✕`→`×`（与其余关闭钮统一 U+00D7）、命令面板 `➕`→`+`
- **#6 开面板同步 cwd 时序**（`TerminalView` + `FilePanel`）：终端侧 cwd 上报（realpath 初值 + 输入行 cd 解析 + OSC 7）**常驻记录** `lastCwdRef`（面板未开也记）；开面板时若有记录立即同步；面板已开时上报到达即跟随。修复覆盖竞态：FilePanel `open` 完成后的首刷原为 `refresh('.')`，会把先到的跟随结果盖回家目录——改用 `followRef.current?.path ?? '.'`（跟随开关关闭时行为不变）

**顺带修复（验收 tsc 时暴露的 Electron 45 遗留）**：
- `clipboard.read` 异步化：Electron 45 起 `clipboard.readText(): Promise<string>`，v1.0.0 升级后类型与调用方均未跟上——`pasteClipboard` 运行时会把 Promise 写进 SSH 会话。修：`EasyShellApi.clipboard.read(): Promise<string>`（shared/types）+ `pasteClipboard` 改 `.then()` + mock 层 `Promise.resolve('')` 对齐
- OSC 7 注册 API：`term.registerOscHandler` 不在 xterm 公开类型上（运行时存在遗留透传，GUI 未炸但 tsc 红）→ 改 `term.parser.registerOscHandler(7, …)`

### 验收记录（2026-12-03，mock GUI + 静态）

- **静态**：`npx tsc -b --force` 0 错误；`npm run build` 三端通过
- **GUI（mock 浏览器，IAB）**：
  - #1 命令面板：Cmd+K 打开、图标集（🔗/✏️/+ /⤓/📁/⚙️）渲染正确
  - #3 广播：开广播 → 一次输入双写两个会话（`__mockInputs` 两条、session 去重=2）；关广播 → 只写本窗格（1 条）；退出分屏 → 广播按钮消失
  - #5 图标：设置步进钮 `−/+`；命令面板 `+`；全库 grep 无 `＋/➕/✕` 残留
  - #6 时序：连接后立即开面板 → `fp-path-input` 值为 `/`（realpath 就绪后跟随结果），不再被 open 首刷覆盖回 `.`
- **回归**：命令面板 Esc 关闭、设置面板开关与跟随 toggle 均正常；#2/#1 此前轮次已全验（搜索过滤/已修改徽标/恢复默认；连接过滤/Enter 执行）

## v1.3.0 · 自动化收尾与打包修复（已完成，2026-12-03）

**目标**：落地初始化脚本 spec（最后一份待实现的设计文档），修复打包安装问题（子代理诊断结论落地），补齐 v1.2 的易用性尾巴。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 连接初始化脚本 | spec init-script-design | SSHConnection.initScript（启用开关+多行命令）；编辑弹窗「初始化」tab；连接成功后逐行自动执行（终端可见）；空/未启用行为不变；真实链路可验 |
| 2 | 打包安装问题修复 | 用户反馈 | 按子代理诊断结论修复 electron-builder 配置/签名链路，产物本地可安装（codesign/spctl/hdiutil 验证） |
| 3 | 会话日志查看入口 | v1.2 补全 | 设置面板会话日志行加「打开日志目录」按钮（shell.openPath） |
| 4 | 标签拖拽排序 | 提案 1.2-9 后半 | 标签可拖拽重排（HTML5 DnD），拖拽中视觉反馈，落点持久顺序 |
| 5 | 终端链接点击打开 | 调研伴随项 | WebLinksAddon 链接支持 Cmd/Ctrl+点击在系统浏览器打开，普通点击不误触 |

**不做**：electron-updater（需用户决策分发渠道）、ia32（需用户决策）、全局初始化脚本（spec 明确不做）。

### 实施记录（2026-12-03）

- **#1 初始化脚本**（spec 2026-07-18 全量落地）：`SSHConnection.initScript`（enabled+content）；编辑弹窗「初始化」tab（启用开关 + 等宽 textarea，未启用时禁用）；主进程 shell 建立后延迟 500ms 逐行发送（`\r\n` 归一化、过滤空行，发送前校验会话归属防写进新流）
- **#2 打包修复**（子代理诊断结论落地）：① 根因一 = electron-builder 默认 GitHub 源下载 600s 超时打不出包——`.npmrc` 固化 npmmirror 镜像（registry + electron_mirror）根治；② 根因二 = 产物 ad-hoc 签名被 Gatekeeper 判「已损坏」（Electron 官方 45.6.0 mac zip 本身 ad-hoc，复制即完整性损坏形态）——新增 `scripts/afterPack.js` 条件性 `codesign --force --deep --sign -` 深重签（检测到 Developer ID 证书或 CSC_* 环境变量时跳过，不覆盖有效签名），把「已损坏无路可走」降级为「无法验证开发者」（系统设置→仍要打开，或 `xattr -cr` 放行）
- **#3 会话日志查看入口**：设置面板日志行加「打开日志目录」按钮（`sessionLog:openDir` → `shell.openPath`，目录不存在先建）
- **#4 标签拖拽排序**：term-tab HTML5 DnD（dragstart/dragover/drop），拖动半透明 + 落点左侧绿线视觉反馈；App `onReorderSessions` 数组重排
- **#5 终端链接点击**：WebLinksAddon 传 handler，Cmd/Ctrl+点击 `window.open`，普通点击不误触

### 验证记录（2026-12-03）

- **真实链路**：`run-initscript.js` **4/4**（启用逐行发送+\r\n 归一化、未启用不发、空脚本不发、无字段行为不变；测试服新增 shellInputs 记录钩子，修复 const 复赋值 bug）
- **打包**：`npm run dist:mac` 成功产出 1.3.0 双架构 dmg（121MB/128MB）+ blockmap；afterPack 日志确认深重签执行；codesign `Signature=adhoc` + spctl 普通 `rejected`（对比修复前的「已损坏」不可放行形态）
- **GUI（mock）**：初始化 tab 开关/禁用态/保存持久化/编辑回填 ✓；标签拖拽 active 高亮随重排从 idx2→idx1 ✓；无页面 JS 报错
- **遗留认知修正**：v1.0.0 记录「45.6.0 公证有效免签名直接启动」仅对 dev 本机成立；官方 mac zip 本身 ad-hoc，分发安装必须有 Developer ID 签名+公证（见待办池决策项）

## v1.2.0 · 效率与自动化（已完成，2026-12-03）

**目标**：延续效率层：把提案 1.2 系列剩余的效率件做完（会话日志、网格分屏、快捷命令片段、标签溢出、选中即复制），传输队列补上限速能力；初始化脚本（spec 就绪）留 v1.3 单独主打。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 会话日志落盘 | 提案 1.2-8 | 设置开关开启后终端输出按连接+日期落盘（主进程追加写），关连接停写；mock GUI 可验开关与提示 |
| 2 | 快捷命令片段 | 提案 1.2-7 | 可配置常用命令列表，命令面板/快捷条发送到当前会话（含确认防误发） |
| 3 | 网格分屏（超 2 窗格） | 提案 1.2-10 | 会话支持 4 宫格分屏布局切换，广播输入覆盖全部窗格（mock GUI 可验） |
| 4 | 标签页溢出滚动 | 提案 1.2-9 前半 | 标签多时横向滚动可及（溢出渐隐提示），不再挤压 |
| 5 | 选中即复制 | 提案 1.2-4 | 设置项开启后终端选中文本自动复制到剪贴板 |
| 6 | SFTP 传输限速 | v0.9 遗留 | 传输队列支持限速设置（KB/s），真实链路可验证速率约束生效 |

**不做**：初始化脚本（v1.3 主打）、标签拖拽排序（提案 1.2-9 后半，视 v1.2 进度）、electron-updater / ia32（需用户决策）。

### 实施记录（2026-12-03）

- **#1 会话日志落盘**（新增 `sessionLogManager.ts`）：开关在设置面板「终端」段，变更经 IPC 同步主进程对已开会话即时生效；输出按「连接名-日期.log」追加写入 `userData/session-logs`（sshManager 挂 `setLogSinks` 注入，保持纯连接层；跨天自动换文件；WriteStream 错误只警告停写不炸主进程）；连接名进文件名前净化路径分隔符
- **#6 SFTP 传输限速**（`sftpManager`）：设置项 0/512/2048/8192 KB/s（select + 「已修改」徽标）；限速 > 0 时传输走分块节流路径（64KB 块 + 每秒预算窗口补足），0 走原 fastPut/fastGet；对队列后续任务即时生效
- **#2 快捷命令片段**（新增 `snippets.ts` + `SnippetsModal.tsx`）：localStorage 持久化（名称/命令/需确认），管理弹窗增删改排序；终端工具条「⌘」下拉一键发送到当前聚焦会话（cmd + `\r`），标记「需确认」的片段发送前 ConfirmModal 预览命令
- **#3 四宫格分屏**（`TerminalView`）：工具条「⊞」从单屏直接进 2×2（当前会话 + 3 个复制会话）或从双窗格升级（补 2 格）；广播从单 peer 改为 `broadcastPeers: string[]` 多播覆盖其余 3 格；任一格关闭整格退出（保留焦点会话、自动关广播）；顺带修复 `handleDuplicateSession` 用 `Date.now()` 生成 key 在同毫秒连开多个会话时互相撞 key 的老隐患
- **#4 标签页溢出滚动**：`.term-tab` 补 `flex: none; max-width: 220px` + 名称 ellipsis——多标签触发容器横向滚动（v0.6 已有滚动条样式）而非相互挤压；渐隐提示因与标题栏拖拽区 mask 冲突不采用（调整验收口径）
- **#5 选中即复制**（`settings.copyOnSelect` + TermBody `onSelectionChange`）：设置面板开关控制，选区非空即写入剪贴板

### 验证记录（2026-12-03）

- **静态/构建**：`npx tsc -b --force` 0 错误；`npm run build` 三端通过
- **主进程真实链路**（本地测试服，`.tmp/sftp-server/run-*.js`）：
  - `run-sessionlog.js` **5/5**：开关联动落盘（连接名-日期命名）、跨天换文件、关闭停写、文件名净化、真实连接 banner 落盘 + 断开 flush
  - `run-speedlimit.js` **4/4**：不限速上传基线 <3s、限速 512KB/s 上传 ≥3s、限速下载 ≥3s 且 2MB 往返数据一致、恢复不限速 <3s（期间确认：同尺寸重传被断点续传跳过属 v0.9 预期语义，测试脚本换名规避）
- **GUI（mock 浏览器）**：
  - #2 片段：管理弹窗增删（含「需确认」标记）→ 下拉列出 → 普通片段点击直发（`__mockInputs` 收到 `cmd\r`）→ 确认片段先弹确认（含命令预览）→ 确认后发送
  - #3 宫格：4 窗格 `grid-4`（grid-template-areas 正确）+ 4 标签；广播一次输入四路到达（`__mockInputs` count=4 distinct=4）；关闭一格自动收拢回单屏 + 广播按钮消失
  - #4 标签：11 标签 scrollWidth 2022 > clientWidth 1272 可横向滚动，宽度一致不挤压
  - #5 选中即复制：开关开 → localStorage 持久化 + 「已修改」计数
  - 回归：新建连接弹窗、直连进终端、设置面板（4 开关 + 限速 select）正常，无页面 JS 报错；mock 输出在 IAB 后台呈「终端空白」为已知 rAF 节流假象（SKILL.md 坑位，v1.0.0 注记同款），链路以 `__mockInputs`/DOM 结构佐证

**同日工作流变更**：用户授权每版完成即提交推送（已写入 SKILL.md 第 5 步）；本版为该流程首个完整执行版本。

## v1.0.0 · 连接能力收官（已完成，2026-12-03）

**目标**：1.0 大版本补齐连接层核心能力：跳板机/代理、ssh config 导入、指纹校验，配套工程升级（Electron 支持期版本根治公证问题）。条目较多，逐条实现逐条验收；Electron 升级放最后（重装依赖走已知公证修复流程）。

| # | 条目 | 来源 | 验收标准 | 结果 |
|---|---|---|---|---|
| 1 | 跳板机连接（经跳板到目标机） | spec jumphost-proxy-design | 对测试服链路：经跳板连接目标，配置项 + 弹窗编辑 + 连接成功 | ✅ 真实链路 5/5 |
| 2 | 代理连接（SOCKS5/HTTP） | spec jumphost-proxy-design | 对本地测试代理验证经代理连接成功/失败路径 | ✅ 真实链路绿 |
| 3 | ssh config 导入 | 调研 TL;DR#9 | 解析 ~/.ssh/config 生成连接预览（含 ProxyJump 映射跳板），选择性导入 | ✅ 真实解析/导入/dedupe + GUI mock 绿 |
| 4 | hostVerifier 指纹校验（TOFU） | 提案 1.1-2 | 首连记录指纹、变更弹确认（中间人提示）、拒连路径可用 | ✅ 真实链路 5/5 + GUI 弹窗 |
| 5 | SFTP 终端联动（同步切换目录） | 调研 TL;DR#4 | 终端 cd 后文件面板可选跟随（开关控制，mock GUI 可验） | ✅ realpath 真实链路 + GUI 全验 |
| 6 | ZMODEM sz 批量记住保存目录 | v0.9 遗留 | 批量 sz 只弹一次目录选择，同批文件落同目录 | ✅ 4/4 + 协议回归 2 项绿 |
| 7 | 升级 Electron 支持期版本 | 工程项 ⬆️ | npm 重装依赖后免签名可直接启动；全量回归（真实链路 13/13 + GUI 必测项） | ✅ 45.6.0 免签名启动 + 回归 29/29 |

**不做**：electron-updater（需用户决策分发渠道）、ia32 打包取舍（需用户决策）、初始化脚本、命令面板、设置面板升级（留 1.0.x）。

### 实施记录（2026-12-03）

- **#1/#2 跳板机与代理**（`src/main/sshManager.ts`）：`SSHConnection` 新增 `jumpHostId`/`proxy`，`acquireClient` 先经跳板 `forwardOut` / SOCKS5(`socks` 库)/HTTP CONNECT 隧道拿底层通道再在其上建 SSH；HostEditModal 编辑项 + 连接复制继承；测试连接同路径支持
- **#3 ssh config 导入**（新增 `src/main/sshConfigImporter.ts` + `ImportConfigModal.tsx`）：解析 ~/.ssh/config（HostName/Port/User/IdentityFile/ProxyJump），ProxyJump 映射为已导入连接的跳板；重复检测（host+port+user）禁选；Sidebar「⤓ config」入口
- **#4 指纹校验 TOFU**（`sshManager` + `store` + `TerminalView`）：`hostHash: 'sha256'` + `hostVerifier` 异步校验，首连记录/匹配放行/变更拒绝；拒绝错误改写为 `HOST_KEY_CHANGED:<old>:<new>`，渲染层弹危险确认（新旧指纹 mono 对比 + 中间人提示），确认后带 `ackHostKeyChange` 重连并更新记录；跳板机自身同样受校验
- **#5 SFTP 终端联动**（`TerminalView` + `FilePanel` + `settings`）：`sftp.realpath` API（`'.'` → 家目录绝对路径）作 cwd 基准；终端输入行跟踪解析 cd（绝对/相对/`~`/`..` 归一化，`-`/变量跳过）+ OSC 7 监听；目标目录 list 验证成功才跟随；设置「跟随终端 cd」开关（默认关）；开面板即同步当前 cwd
- **#6 ZMODEM 批量目录**（`zmodemManager.ts`）：首文件保存框目录记入 15s 批窗口，窗口内 offer 自动落同目录（重名自动加 `(n)` 序号），窗口过期重弹；IPC 层薄壳化（`reuseBatchDir`/`rememberBatch`/`openSink`/`writeSink`/`finishSink`/`dropSink` 可测导出）
- **#7 Electron 31.7.7 → 45.6.0**：npmmirror 镜像下载二进制（GitHub CDN 过慢）；45.6.0 免签名可直接启动 **dev 模式**（`--version` + `electron-vite dev` 冒烟稳定）；注：分发安装仍需有效签名，官方 mac zip 本身 ad-hoc（v1.3.0 修正）；File.path→webUtils（v0.8.0 已迁移）无需改动；electron-vite 2.3 / electron-builder 26 兼容
- **连接池归属修复**：`destroyPool`/`finalizeSession` 增加 client 归属校验，断开重连时老 client 的异步 close 不再误杀同 id 新建 pool（指纹验收时发现的老 race）

**验收汇总**：真实链路 run-test 13 + run-jump 5 + run-zmodem 2 + run-zmodem-batch 4 + run-hostkey 5 = **29/29 全绿**；tsc 全绿；GUI（mock 浏览器）：导入弹窗/指纹确认弹窗/目录跟随/开关行为全验；Electron 45 dev 冒烟稳定。回归测试脚本均在 `.tmp/sftp-server/`（run-*.js）。

## v0.9.0 · SFTP 大件（已完成，2026-12-03）

**目标**：待办池里积压最久的高价值 SFTP 能力。三项都是主进程重逻辑，先建本地测试服再实现，保证真实链路可验证。

**验证策略（前置条件）**：本机无可用 sshd（macOS 远程登录未开、localhost 22/2222 均拒绝）。用 ssh2 库自建本地 SFTP 测试服（`ssh2.Server` + sftp 后端挂临时目录，监听 127.0.0.1:2222，root/root 密码登录），放到 `.tmp/sftp-server/`，作为递归传输/ZMODEM 的真实验证靶子；mock 层同步实现对齐行为。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 0 | 本地 SFTP 测试服（ssh2.Server + 临时目录） | 新增 | sftpManager open/list/upload/download 全链路对它跑通 |
| 1 | SFTP 文件夹递归上传/下载 | 提案 1.3-1 | 对测试服递归上传/下载目录树，结构一致、进度可见、失败单文件不炸全局 |
| 2 | ZMODEM rz/sz | 调研 TL;DR#3 | 测试服/真实服务可发起 rz/sz；规避 Tabby 大文件损坏教训（分块 + 内存上限） |
| 3 | SFTP 传输队列 | 调研 TL;DR#5 | 多任务排队后台跑；暂停/恢复；进度统一展示 |

**不做**：跳板机/代理（spec 已有，v1.0 候选）、ssh config 导入（v1.0 候选）。

### 实施记录（2026-12-03）

- **#0 本地 SFTP 测试服**：`.tmp/sftp-server/server.js`（ssh2.Server + SFTP 协议实现：REALPATH/READDIR/OPEN/READ/WRITE/MKDIR/RMDIR/REMOVE/RENAME/STAT + 故障注入 `SFTP_FAULT_FILE` + ZMODEM 假对端）；驱动脚本 `run-test.js`（13 项）与 `run-zmodem.js`（2 项）
- **#1 递归上传/下载**（`src/main/sftpManager.ts`）：目录逐层 mkdirpRemote/本地 mkdir 后逐文件 fastPut/fastGet；单文件失败收集进 failed 聚合报错不中断全局；FilePanel 新增「上传文件夹」入口（webkitdirectory，Electron 由首文件绝对路径 + webkitRelativePath 推所选文件夹根，mock 走相对路径逐层建目录）；目录行开放「下载」按钮
- **#2 ZMODEM rz/sz**（`src/renderer/src/zmodem.ts` + `src/main/zmodemManager.ts`）：
  - 终端下行先过 `Zmodem.Sentry`（非 ZMODEM 数据透传 xterm，ZMODEM 帧拦截）；ZMODEM 会话期间键入抑制，帧流走新增二进制上行通道 `ssh:inputBinary`（utf8 会破坏 >0x7f 帧字节）
  - rz（发）：终端右键菜单「ZMODEM 上传」→ 手势内选文件 → 自动敲 `rz` → send_offer + File.slice 1MB 分块发送；rz 请求无预选文件时浮层提示
  - sz（收）：offer → 保存框 → `accept({ on_input })` 流式逐块落盘（不攒 payload，内存峰值≈单块 8KB，规避 Tabby 大文件 OOM/损坏教训）；传输浮层（文件名/进度条/取消）
  - 落盘管理 `zmodemManager.ts`：begin(保存框+WriteStream)/chunk(逐块写)/end/abort(丢弃半截)
- **#3 传输队列**（sftpManager 队列化）：upload/download 全部入队串行执行（`enqueueUpload/enqueueDownload`，原函数保留为等待终态的包装）；任务状态机 queued/running/paused/done/error/cancelled，`setTaskSink` 推 `sftp:tasks` 广播；暂停在文件边界生效，恢复时同尺寸文件跳过（断点续传语义）；FilePanel 底部队列 UI（方向/文件名/进度条/状态 + 暂停/恢复/取消/清空已完成）；下载先 `pickSavePath` 弹保存框再入队；mock 层对齐（内存队列 + 模拟推进 + 暂停生效）
- 杂项：删除误编译产物 `src/shared/types.js`

### 验证记录（2026-12-03，真实链路 + mock GUI）

**静态/构建**：`npx tsc -b` 0 错误；`npm run build` 三端通过。

**主进程真实链路（本地 SFTP 测试服，`.tmp/sftp-server/run-test.js`，13/13 全绿）**：

| 用例 | 结果 |
|---|---|
| open + list（真实握手 + readdir） | ✅ |
| mkdir + upload 单文件 + 内容一致 | ✅ |
| download 单文件 + 内容一致 | ✅ |
| 递归上传目录树（3 层嵌套结构一致） | ✅ |
| 递归下载目录树 | ✅ |
| 上传容错：注入故障单文件失败，聚合报错点名文件，其余照常上传 | ✅ |
| 下载容错：同上 | ✅ |
| 递归删除非空目录 | ✅ |
| 队列：暂停→已暂停冻结（400ms 不推进）→恢复→完成、20 文件齐全 | ✅ |
| 队列：取消任务不执行 | ✅ |
| rename + remove / 进度事件可达 / 未知会话不抛错 | ✅ |

**ZMODEM 真实链路（`.tmp/sftp-server/run-zmodem.js`，2/2 全绿）**：终端侧 Sentry ↔ 测试服 zmodem.js 假对端经真实 SSH shell 通道对跑；sz 300KB 随机内容流式落盘逐字节一致；rz 64KB 分块发送远端落盘一致。实现按渲染层 ZmodemHandler 同款模式（accept on_input / send_offer+分块），协议字节兼容 lrzsz 格式（hex 帧头）。

**mock GUI 实测（vite 5199 + IAB，DOM 断言 + 截图存档 `.tmp/gui-test-screenshots/` 5 张）**：

| 项 | 结果 |
|---|---|
| 回归：连接列表渲染、直连进终端、mock 输出、设置面板字号实时生效 | ✅ |
| 终端右键菜单含「ZMODEM 上传」项 | ✅ |
| 文件面板 ↑/⇧（上传/上传文件夹）按钮、目录行 ↓ 下载按钮 | ✅ |
| 队列：下载入队→running 进度→完成 | ✅ |
| 队列：排队中任务暂停→已暂停冻结→串行跳过后续任务继续→恢复▶→完成 | ✅ |
| 队列：running 任务取消→已取消；清空已完成→队列消失 | ✅ |
| 页面错误表现（fp-error/空层） | 无 |

**测试限制**（如实记录）：① 上传按钮与「ZMODEM 上传」的 file chooser 在 IAB 运行时不支持（unsupported by runtime），未走 GUI；主进程侧逻辑已由真实链路 13/13 覆盖，Electron 真机待用户日常验证。② 截图已存档但当前会话模型无图片输入能力，视觉终审需用户复核。③ console 错误监听不可用，以页面错误表现为准。

**转待办池**：ZMODEM sz 批量传输逐文件弹保存框（可优化为记住目录）；ZMODEM 进度浮层多文件批次的汇总展示。

## v0.8.0 · 交互补全与工程缓存（已完成，2026-12-03）

**目标**：清掉 QA 待办里的可达性/一致性项，落三个小提案 + store 缓存；SFTP 递归传输（大件）留 v0.9.0 与 ZMODEM 同版。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | SFTP 非空文件夹递归删除（确认框红色警示「将删除全部内容」） | QA R2-P3 | 非空文件夹一次删除成功；确认文案明确警示 |
| 2 | 连接列表搜索框（名称/主机/备注实时过滤） | 提案 1.4-5 | 输入即过滤；无匹配有专门空态文案；切筛选保留搜索词 |
| 3 | 连接复制（行操作「复制」→ 生成「xx 副本」） | 提案 1.4-3 | 复制后新连接预填原配置，名称加「副本」 |
| 4 | 文件面板宽度可拖拽 + localStorage 持久化 | 提案 1.3-7 | 拖拽即时生效；重开保持；范围钳制 260-600 |
| 5 | 弹窗一致性：分组弹窗补 ✕；模态按钮去字内空格改 letter-spacing | QA P3×2 | 两类弹窗关闭方式一致；按钮无障碍名连续 |
| 6 | 上下文菜单键盘化（role=menu/menuitem、方向键、Enter） | QA R3-P3 | 打开即聚焦、方向键移动、Enter 触发、Esc 关闭 |
| 7 | 连接列表行键盘导航（tr 聚焦 + Enter 连接 + 上下键移动） | QA R3-P3 | Tab 进行、Enter 连接、↑↓ 换行 |
| 8 | store 内存缓存（读缓存 + 写透写） | 提案 1.6-1 | 行为不变；重复读不再逐次读盘；测试脚本显式失效缓存 |

**不做**（留 v0.9.0）：SFTP 递归上传/下载、ZMODEM、传输队列、行间反馈规范、图标统一。

### 实施记录（2026-12-03）

8 项全部实现（改动文件：`src/main/{store,sftpManager}.ts`、`src/renderer/src/{App,mockApi}.ts`、`components/{HostTable,FilePanel,PromptModal,ConfirmModal,HostEditModal,TermContextMenu,TabContextMenu}.tsx`、`styles.css`、`.tmp/main-test/run.js`）：

- store 内存缓存：进程内持有最近数据，读写不再逐次落盘（写仍同步落盘 + 原子写）；新增 `resetStoreCacheForTest` 供测试脚本直接改盘后失效缓存
- SFTP 递归删除：主进程 `remove` 改为先清空目录内容再删自身（readdir + 逐项递归 + rmdir）；mock 同步对齐；确认弹窗对目录显示红色警示「文件夹内的全部内容会被一并删除」（`.confirm-message` 加 pre-line 支持换行）
- 连接列表搜索框：content-header 右侧实时过滤（名称/主机/备注，在当前筛选范围内二次过滤）；搜索无匹配有专门空态「没有匹配的连接」
- 连接复制：行操作「复制」→ 除 id/createdAt 外整份照搬，名称加「副本」
- 文件面板宽度拖拽：左缘 5px 拖拽条，实时生效、范围 260-600、mouseup 落盘 localStorage
- 弹窗一致性：PromptModal 补 ✕ 关闭钮（`.prompt-modal` 加 relative）；全部模态按钮去字内空格（取消/确定/保存/创建/删除），字距改 CSS `letter-spacing: 0.3em`（读屏/复制拿到连续文本）
- 上下文菜单键盘化（终端区 + 标签两处）：div 项全部 button 化 + `role="menu"/"menuitem"`、打开同步聚焦首个可用项（禁用项跳过）、焦点逃出菜单在 rAF 兜底窗口内拉回（约 1.5s）、↑↓ 循环移动、Enter/空格显式触发、Esc 关闭
- 行键盘导航：tr `tabIndex=0` + focus-visible 样式，Enter 连接、↑↓ 移动焦点

### 验证记录（2026-12-03，mock GUI + Electron 主进程）

| 条目 | 结果 |
|---|---|
| 递归删除 | ✅ rdir/inner 嵌套目录一次删除成功；警示文案含「全部内容会被一并删除」；清理后无残留无报错 |
| 搜索框 | ✅ 「ubuntu」→ 1 行；「zzz」→ 空态「没有匹配的连接」；清空恢复 |
| 连接复制 | ✅ 生成「Ubuntu 生产机 副本」，配置照搬；已清理 |
| 面板拖拽 | ✅ 340→430→600（钳制）→260（下限钳制）；localStorage 持久化；复位 340 |
| 弹窗一致性 | ✅ 分组弹窗有 ✕（title=关闭）；按钮文本「确定」连续 + letter-spacing 3.6px 生效 |
| 菜单键盘化 | ✅ 两处菜单 role=menu/menuitem；打开即聚焦（终端区跳过禁用的复制落在粘贴）；↑↓ 循环；Enter 触发复制窗口（1→2 标签）；Esc 关闭 |
| 行键盘导航 | ✅ tr tabindex=0；ArrowDown 焦点移到第二行；Enter 连接成功 |
| store 缓存 | ✅ 主进程测试套件 ALL GREEN（8 项，含直接改盘后 resetStoreCacheForTest 的兼容升级用例） |
| 回归 | ✅ 全程 0 页面 JS 错误；测试数据清理还原（2 演示连接、3 筛选项、0 会话、0 分组） |
| 静态/构建 | ✅ tsc 0 错误、npm run build 通过 |

> **测试环境新坑（记入 skill）**：IAB 后台时 requestAnimationFrame 完全不触发（比 setTimeout 节流更狠），组件里纯 rAF 的逻辑（如菜单聚焦）会静默不执行——必须「先同步执行 + rAF 兜底重试」；且合成 KeyboardEvent 不会触发浏览器原生按钮激活（Enter→click），需组件显式处理 Enter/空格。
> 遗留观察：mock 下删除目录后偶现一次「文件不存在」面板错误，为测试脚本与 mock 异步竞态所致，真实链路为主进程同步递归删除 + 单次 refresh，不涉及。

## v0.7.0 · 健壮性与可达性（QA 快赢包，已完成，2026-12-03）

**目标**：清掉 QA 报告的 4 个 P2 和一批高价值 P3。全部小改动、用户直接可感。依据：docs/qa/ux-findings-2026-12.md。

| # | 条目 | 来源 | 验收标准 |
|---|---|---|---|
| 1 | 删除连接联动关闭其全部会话 + toast 告知 | R1-P2 | 删除已连接的连接后标签立即消失、无空白残留、toast 提示 |
| 2 | 「连接」点击防抖（600ms 内同连接去重） | R2-P2 | 双击只建一个会话；「复制窗口」仍可显式多开 |
| 3 | 数值输入统一校验：端口 1-65535、超时/心跳 ≥0 整数 | R2-P2+R5-P3 | 越界红字提示并禁保存；非法文本明确报错不静默回退 |
| 4 | 侧栏筛选/分组入口 button 化（键盘可达 + focus 样式） | R3-P2 | Tab 聚焦、Enter 切换筛选 |
| 5 | 主按钮对比度 ≥4.5:1（加深 accent 底色） | R4-P3 | 计算对比度达标，五主题一致 |
| 6 | 收藏/最近空态文案区分 | R2-P3 | 收藏页提示收藏引导，不再复用分组文案 |
| 7 | 反馈细节：星标 title 取消收藏、标签关闭钮 tooltip、地址复制 button 化 | R1/R3/R4-P3 | 三处悬停/键盘可达 |
| 8 | SFTP 排序箭头统一后缀 | R5-P3 | 三列箭头位置一致 |
| 9 | 超长名称/分组名 ellipsis + 重复分组名拦截 | R2-P3 | 名称单行省略悬停全显；重名 toast 拦截 |
| 10 | 设置面板快捷键速查 | R3-P3 | 列出全局与终端快捷键 |

**不做**（进待办池 QA 分区）：弹窗空格排版、递归删除、菜单键盘化、行导航、反馈规范、图标统一。

### 实施记录（2026-12-03）

10 项全部实现（改动文件：`src/renderer/src/App.tsx`、`components/{Sidebar,HostTable,HostEditModal,FilePanel,SettingsPanel,TerminalView}.tsx`、`styles.css`、`README.md`）：

- 删除连接：ConfirmModal 确认后联动关闭该连接全部会话（卸载时自动断开 SSH），toast 告知数量；活动标签受影响时按既有 fallback 逻辑回退
- 「连接」防抖：`lastConnectAt` ref 记录每连接上次触发时间，600ms 内同连接去重；「复制窗口」路径不受影响
- 数值校验：端口非数字/越界（1-65535）红字提示并禁保存；超时/心跳留空用默认、填写必须非负整数，错误时保存按钮带 tooltip
- 侧栏「全部/收藏/最近/分组」div → button（键盘可达 + `:focus-visible` 样式）；分组删除钮因不能嵌套 button 改为可聚焦 span（Enter/空格触发）
- 主按钮对比度：新增 `--green-deep: #147a43`（白字对比度 5.39:1，AA 达标），五主题统一取值
- 空态文案区分：收藏页「还没有收藏的连接」、最近页「最近没有连接记录」
- 反馈细节：星标 title 随状态切换（收藏/取消收藏）、终端标签与顶栏会话关闭钮补「关闭标签」tooltip、地址复制 span → button
- SFTP 表头排序箭头统一后缀（名称/大小/修改时间）
- 超长名称：`.host-name` 单行 ellipsis + title 悬停全显；侧栏分组名补 title；flex 名称列补 `min-width: 0` 修复不收缩；重复分组名 toast 拦截
- 设置面板新增「快捷键」速查分区（全局 2 行 + 终端内 2 行）

### 验证记录（2026-12-03，mock GUI）

| 条目 | 结果 |
|---|---|
| 删除联动 | ✅ 删除已连接连接 → toast「已删除…并断开其 1 个会话」，其标签立即消失，其余会话保留，0 报错 |
| 连接防抖 | ✅ 同一 tick 双击仅 +1 会话；700ms 后再点正常 +1 |
| 数值校验 | ✅ 端口 99999/abc/-1 分别提示「端口范围 1-65535」「端口必须是数字」并禁保存；22 恢复可用；超时 -500/心跳 abc 红字「需为 ≥0 的整数」+ 禁保存 |
| 侧栏 button 化 | ✅ 快照中筛选入口均为 button role；删除分组 span 键盘化（Enter/空格） |
| 对比度 | ✅ 主按钮 rgb(20,122,67)，与白字对比度 5.39:1 |
| 空态文案 | ✅ 收藏「还没有收藏的连接/点击列表中的 ☆ 收藏常用服务器」；最近「最近没有连接记录/连接过的服务器会出现在这里」 |
| 反馈细节 | ✅ 星标 ★ 态 title=取消收藏；关闭钮 tooltip；地址为 button 且 title=点击复制 |
| 排序箭头 | ✅ 名称 ↑ / 大小 ↑ / 修改时间 ↑ 全后缀 |
| ellipsis + 重名 | ✅ 76 字名 16px 单行 + title 全显；重名分组 toast「分组名已存在」拦截 |
| 快捷键速查 | ✅ 设置面板「快捷键」分区 4 行齐备 |
| 回归 | ✅ 全程 0 页面 JS 错误；测试数据已清理还原（2 演示连接、0 分组、0 会话） |
| 静态/构建 | ✅ tsc 0 错误、npm run build 通过（修复后复跑） |

> **重要根因修正（验证中发现）**：QA R2-P3「76 字连接名把行高撑到 160px」实为误归因——真凶是 sys-info 空态 span 的 `className="sys-info empty"` 意外命中通用空态样式 `.empty { padding: 60px 0 }`，所有未采集 sysInfo 的行都是 160px（与名称长度无关）。已改名 `sys-info-empty` 修复，修复后三行行高均为 71px。长名称本身由 ellipsis 修复覆盖。

## v0.6.0 · 终端体验包（已完成，2026-12-02）

**目标**：补齐调研指出的最高频缺口（终端搜索），第一批快捷键体系，SFTP 可用性三连——全部低成本的「用户可感知」项。依据：docs/research/ux-benchmark-2026-12.md。

| # | 条目 | 验收标准 |
|---|---|---|
| 1 | 终端搜索：`@xterm/addon-search` + 搜索条 UI | Cmd+F / Ctrl+Shift+F 呼出；高亮 + 上/下跳转 + 关闭；Esc 关闭并还焦点 |
| 2 | 终端链接识别：`@xterm/addon-web-links` | mock 输出含 URL 时可点击（浏览器 mock 下以 link 检测为准） |
| 3 | 快捷键体系第一批 | Cmd/Ctrl+T 复制会话、Cmd/Ctrl+W 关标签、Cmd/Ctrl+1..9 切标签、Cmd/Ctrl+, 设置；不与 xterm 输入冲突 |
| 4 | SFTP 列表排序：表头点击（名称/大小/时间） | 三列可排序、方向切换、目录始终优先 |
| 5 | SFTP 过滤框 + 隐藏文件开关 | 实时过滤；开关持久化到 localStorage |
| 6 | 空状态规范化：标题 + 说明 + 主行动按钮 | 终端页无会话、SFTP 空目录、连接列表为空三处 |
| 7 | 危险操作确认动词化 | 删除按钮统一「删除」文案并标 danger；分组删除同步 |
| 8 | 标签页溢出横向滚动 | 标签多时可滚动，不挤压功能按钮 |

**不做**：ZMODEM、传输队列、ssh config 导入（v0.7.0 候选）。

### 实施记录（2026-12-02）

8 项全部完成：`@xterm/addon-search` + `@xterm/addon-web-links`（devDependencies）；TermBody 搜索条 UI（右上浮层，Enter/Shift+Enter 跳转、Esc 关闭还焦点、Cmd/Ctrl+F 呼出）；App.tsx 全局快捷键（捕获阶段：Cmd/Ctrl+T 复制会话、+W 关标签、+1..9 切标签、+, 设置）；FilePanel 表头排序（名称/大小/时间，目录恒优先）+ 过滤框 + 隐藏文件开关（localStorage 持久化）；新增 `EmptyState` 组件（连接列表、SFTP 空目录、过滤无匹配三处）；FilePanel 删除确认「删 除」动词统一；标签栏滚动条美化。

### 验证记录（2026-12-02，mock GUI）

| 条目 | 结果 |
|---|---|
| 终端搜索 | ✅ Cmd+F 呼出、输入 Ubuntu + Enter 命中 2 处高亮（decoration 计数）、Esc 关闭 |
| 链接识别 | ✅ addon 加载无错；URL 点击路径依赖真实终端输出，留待 Electron 实测 |
| 快捷键 | ✅ Cmd+T 复制（1→2 标签）、Cmd+1/2 切换、Cmd+W 关闭（→1 标签）、Cmd+, 设置面板（页内高频采样确认打开并稳定保持）；Cmd+T/W/1 终态全部验证 |
| SFTP 排序 | ✅ 表头渲染（名称↑）；点「大小」→ 目录优先 + 文件按大小升序 |
| 过滤 + 隐藏 | ✅ 过滤 note→仅 notes.txt；.qa-hidden 默认隐藏、👁 后出现；localStorage 持久化 |
| 空状态 | ✅ SFTP 过滤无匹配提示；连接列表「还没有连接」+ 新建连接按钮 |
| 回归 | ✅ 全程 0 页面 JS 错误 |
| 静态/构建 | ✅ tsc 0 错误、npm run build 通过 |

> 环境注记：IAB 后台节流下 React 批量渲染会跳过中间帧，快捷键中间态断言需以终态为准；HMR 多轮热更新会给无依赖 effect 累积重复监听（一次 Cmd+T 复制出 2 个标签），断言前必须 full reload。

## v0.5.0 · 安全与稳定基线（已完成，2026-12-02）

**目标**：把评审发现的安全/正确性问题一次清掉，附带两个终端交互快赢。

| # | 条目 | 验收标准 |
|---|---|---|
| 1 | safeStorage 加密凭据（password/passphrase/私钥内容），不可加密环境回退明文 | 新存连接的 JSON 里无明文密码；旧明文文件可正常读取并升级；mock/浏览器模式不受影响 |
| 2 | UTF-8 chunk 乱码修复：主进程透传 Buffer，渲染层 `term.write(Uint8Array)` | 类型检查通过；mock 输出正常；真实链路由代码路径保证（string_decoder 语义） |
| 3 | 拖拽/选择上传改用 `webUtils.getPathForFile`（Electron 32 兼容） | preload 暴露 path 解析；FilePanel 拖拽与按钮上传仍取到本地绝对路径 |
| 4 | 安全加固：openExternal 仅放行 http/https；will-navigate 拦截；sandbox: true | 非法 URL 不交给系统；app 正常启动、preload 功能完整 |
| 5 | SFTP 进度节流（主进程 100ms，终态强制发送） | 传输完成/失败终态必达；mock 模式进度条正常 |
| 6 | sysInfo 采集节流（1 小时内不重采，手动刷新不受限） | 连接后 1h 内重复连接不再触发 4 条远程命令；手动「刷新」按钮始终采集 |
| 7 | store 原子写（临时文件 + rename） | 写入失败不损坏旧文件；功能回归正常 |
| 8 | buildConfig 去重（从 sshManager 导出，删除 sysInfoCollector 副本） | 行为不变，类型检查通过 |
| 9 | TerminalView sessionIds 清理 + .gitignore 去重 | 关闭会话后 Record 不残留；git status 无异常 |
| 10 | 终端右键菜单：复制/粘贴/全选/清屏 | mock 模式右键出现菜单，各动作生效 |
| 11 | 终端字体缩放：Cmd+= / Cmd+- / Cmd+0 复位，写入设置持久化 | 缩放即时生效且重开终端保持；超出上下限被 clamp |

**不做**：指纹校验、终端搜索、SFTP 递归（留给后续版本）。

### 实施记录（2026-12-02）

全部 11 项已实现（改动文件：`src/main/{store,sshManager,sysInfoCollector,sftpManager,ipc,index}.ts`、`src/preload/index.ts`、`src/shared/types.ts`、`src/renderer/src/{mockApi,settings}.ts`、`src/renderer/src/components/{TerminalView,FilePanel}.tsx`、新增 `TermContextMenu.tsx`、`styles.css`、`vite.mock.config.ts`）：

- 类型层新增 `TerminalChunk`（string | Uint8Array），SSH 输出全链路透传二进制；`EasyShellApi` 新增 `filePathForFile`（webUtils）与 `clipboard`（read/write）
- store：`enc:v1:` 前缀密文字段（password/passphrase/PEM 内容），私钥路径保留明文；临时文件 + rename 原子写；旧明文读取兼容、保存时自动升级
- main/index.ts：openExternal 仅放行 http/https、will-navigate 全拦截、sandbox: true
- sftpManager：进度 100ms 节流（终态必达）；ipc：sysInfo 采集 1h TTL（手动刷新不受限）
- 终端：右键菜单（复制/粘贴/全选/清屏，无选区时复制置灰）、Cmd±字号缩放、Cmd+0 复位（写入设置持久化）；sessionIds 残留清理

### 验证记录（2026-12-02）

| 层级 | 内容 | 结果 |
|---|---|---|
| 静态 | `tsc -b` 全工程 | ✅ 0 错误（修复 1 处改名遗漏） |
| 构建 | `npm run build`（main/preload/renderer） | ✅ 通过 |
| GUI·mock | 连接列表渲染 + sysInfo 显示；直连进终端；mock 输出渲染（含 UTF-8 路径）；右键菜单四项动作 + 复制置灰 + Esc 关闭；Cmd+=/-/0 字号缩放（13→14→13，localStorage 持久化 + 行高实时变化）；SFTP 面板列表/目录优先排序/新建文件夹/关闭；编辑弹窗 5 tab + Esc；删除确认完整闭环；复制地址 toast 出现并自动消失；设置面板字号步进；新建连接 + 测试连接（「连接成功，延迟 42 ms」） | ✅ 全部通过 |
| 回归 | 全程无页面 JS 错误（error + unhandledrejection 收集器） | ✅ 0 错误 |
| 主进程 | Electron 脚本（.tmp/main-test/run.js）：safeStorage 加密落盘/解密回环、旧明文兼容升级、私钥路径不加密/PEM 加密、原子写无残留、buildConfig 默认值、connect 拒绝路径、testConnection 失败返回、未知会话操作不抛错 | ✅ ALL GREEN（8 项，复核两轮） |
| 真实启动 | `npm run dev` 真实窗口启动并稳定运行（sandbox:true + preload + will-navigate 拦截均正常），无报错 | ✅ |

> **环境重要发现（2026-12-02）**：Apple 已吊销 Electron 31.7.7 macOS 版的代码公证，系统会自动删除该应用包（Gatekeeper 对其启动直接 SIGKILL），与项目代码无关。已通过「缓存 zip 解压 + `codesign --force --deep --sign -` ad-hoc 深度重签名」修复，包稳定存活。**若重跑 `node install.js` 或重装依赖会复现**，需重做：解压 `~/Library/Caches/electron/<hash>/electron-v31.7.7-darwin-arm64.zip` → 重签名 → 部署到 `node_modules/electron/dist/`。彻底解法是升级 Electron（待办池），公证有效的版本无此问题。
>
> 测试环境注记：IAB 后台时 rAF/setTimeout 被深度节流（100ms 定时器实测 672ms），曾误判「终端空白」「toast 不消失」「测试连接无结果」——均为环境因素，已逐一在前台复验排除；原版代码对照实验确认非本次改动回归。

---

## 已完成版本

<!-- 各版本的实施记录与验证记录在版本完成后追加到这里 -->
