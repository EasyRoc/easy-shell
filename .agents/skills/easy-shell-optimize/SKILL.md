---
name: easy-shell-optimize
description: Easy Shell 项目的持续优化循环工作流：版本规划 → 实现 → 验收测试 → 修复复测的闭环。凡用户要求「继续优化 easy-shell」「跑一轮优化循环」「规划/实现/验收下一个版本」「不间断优化」或要求对 easy-shell 做带测试验收的改进时使用。
---

# Easy Shell 持续优化循环

执行闭环：**规划版本 → 实现 → 验收测试 → 修复复测 → 收尾 → 规划下一版本**，循环直到用户喊停。中途不要停下来等确认；只有遇到需要用户决策的事（如是否发布、是否 commit）才汇报。

## 项目速览

- Electron 45 + electron-vite + React 18 + TypeScript。ssh2 跑在主进程，xterm.js 在渲染层。
- 目录：`src/main`（主进程）、`src/preload`、`src/renderer`、`src/shared/types.ts`（两端共享类型）。
- 需求池：`docs/2026-10-24-optimization-proposal.md`（优化提案，含已完成记录）。
- 版本计划与验收记录：`docs/ROADMAP.md`（本工作流的状态中枢，所有轮次状态都落在这里）。
- 浏览器 mock 预览：无 Electron 时 `src/renderer/src/api.ts` 自动落到 `mockApi.ts`（localStorage 数据 + 模拟 SSH 输出），供不开 Electron 做界面测试。
- **Electron 环境**：v1.0.0 已升级 45.6.0（支持期版本，公证有效），重装依赖后可直接启动，无需重签名。若二进制下载过慢，用 `ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" node install.js`（在 node_modules/electron 下）。
- 约定：renderer 不使用 StrictMode（避免 SSH 重复连接）；注释与提交信息用中文；用户未要求时不 commit。

## 第 0 步 · 盘点

1. `git status` 确认工作区干净（脏则先弄清遗留改动是什么，别盲目继续）。
2. 读 `docs/ROADMAP.md`：当前进行到哪个版本、已知问题、上一轮验证记录。
3. 需要实现细节时再读提案文档对应章节，不要每次全读。

## 第 1 步 · 规划版本

1. 从 ROADMAP「待办池」挑出下一个版本的范围：
   - 每版 5~9 个条目，安全/正确性问题优先级最高，穿插 1~2 个交互或功能增强项保持用户可感知。
   - 单条目要能在本轮内实现并验收；过大的拆成两版。
2. 把版本写入 ROADMAP：版本号、一句话目标、条目清单（每条附验收标准）、明确不做的范围。
3. 同步更新 TodoWrite 跟踪本版条目。

## 第 2 步 · 实现

1. 每完成一个条目跑一次 `npx tsc -b`，类型错误当轮清零，不积压到最后。
2. 跟随现有代码风格（中文注释、既有命名习惯），改动范围最小化，不顺手重构无关代码。
3. UI/交互改动必须能在浏览器 mock 模式下验证；纯主进程改动要写针对性验证脚本（例：单独编译模块后用 node 直连 127.0.0.1 验证错误路径）。
4. 涉及 `shared/types.ts` 的改动，主进程、preload、渲染层三处一起改齐。

## 第 3 步 · 验收

依次执行，结果记入 ROADMAP 本版本的验证表：

1. 静态：`npx tsc -b` 0 错误。
2. 构建：`npm run build` 三端（main/preload/renderer）通过。
3. 渲染层 GUI 实测（mock 模式）：
   - 启动：`npx vite --config vite.mock.config.ts`（固定端口 5199，strictPort）。
   - 用 `control-browser` / `web-gui-tester` 技能打开 http://localhost:5199，按本版每条验收标准逐条断言，关键状态截图留证。
   - 必测回归项：新建/编辑/删除连接、直连进终端、mock 输出渲染、设置面板生效、无页面 JS 报错。
4. 主进程改动：运行第 2 步准备的针对性脚本，验证成功与失败两条路径。
5. 全绿才算版本完成；任何红项进入第 4 步。

### GUI 测试已知坑（务必规避）

- **IAB 后台节流**：面板后台时 rAF/setTimeout 被深度节流，会造成 xterm 空白、toast 不消失、异步结果迟迟不渲染等假象。断言前把 tab `tabs.get(id)` 激活并等待；可疑时先测 `setTimeout(100)` 实际耗时，或用原版代码对照排除回归。
- **视图切换点击竞态**：playwright locator 点击「连接」等触发视图切换的按钮容易超时/报 target closed，改用 evaluate 原生 `btn.click()`，点击后等待再断言。
- **React 受控输入**：直接改 `input.value` 不生效，用 `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)` + `input` 事件。
- **空表单按钮是 disabled**：新建连接弹窗不填 host/username 时「测试连接」点击无效，别误判为功能故障。
- **弹窗按钮位置不统一**：ConfirmModal 的按钮在 `.prompt-actions`，HostEditModal 在 `.modal-footer`，别用单一选择器。
- **React 批量渲染跳过中间态**：节流下多次 setState 合并成一帧提交，中间 DOM 状态（如「先切换再关闭」）根本不出现。断言只看终态；对开/关类断言用**页内高频采样**（evaluate 里 setInterval 150ms 收集，返回汇总），别用外部逐次轮询。
- **HMR 累积重复监听**：多轮热更新后，无依赖数组的 effect 可能残留旧监听（一次快捷键触发两次动作）。验收前必须 `tab.reload()` 全量刷新，别在长会话页面直接断言。
- **IAB 后台 rAF 完全不触发**：比 setTimeout 节流更狠——组件里纯 `requestAnimationFrame` 的逻辑（聚焦、动画驱动）在后台标签里静默不执行。需要这类逻辑的组件要「先同步执行 + rAF 兜底重试」；测试时别用 rAF 依赖的等待，用 setTimeout 轮询。
- **合成键盘事件不触发按钮激活**：`dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))` 不会像真实按键那样触发 button 的原生激活（Enter→click）。断言键盘触发路径时，组件需显式处理 Enter/空格，或测试里直接调 `el.click()`。
- **mock 列表刷新是异步的**：mkdir/删除等操作后立刻断言列表会撞上刷新竞态（偶发「文件不存在」等假错误）。用页内轮询（150ms 间隔，上限 4s）等目标行出现/消失，别用固定 sleep。

## 第 4 步 · 修复循环

1. 失败项与测试中新发现的问题：修 → 只复跑受影响的验收项 → 直到全绿。
2. 顺带发现但不属于本版的问题，记入 ROADMAP「待办池」，不在本轮发散去修。

## 第 5 步 · 收尾并循环

1. ROADMAP 写入本版「实施记录 + 验证记录」（日期、条目、结果表），已知问题清转到待办池。
2. 有用户可见变化时同步 README 功能清单。
3. **版本提交**：验收全绿并回填后，`git add -A` 以中文提交信息（`feat: v1.2.0 · 主题一句话`）提交并 `git push` 到远程（用户 2026-12-03 明确授权每版完成即提交推送，覆盖本文件开头「未要求时不 commit」的旧约定）。
4. 回到第 1 步规划下一版本继续循环。用户喊停、或遇到必须用户决策的事（发布、破坏性变更）时停下并汇报当前状态。
