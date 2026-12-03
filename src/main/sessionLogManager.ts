// 会话日志落盘（提案 1.2-8）：终端输出按「连接名-日期」追加写入本地文件，排障场景用。
// 开关由渲染层设置面板控制（IPC 同步），对已开会话即时生效；
// 依赖（根目录/时钟）可注入，便于脱离 Electron 直接 node 验证。
import * as fs from 'fs'
import * as path from 'path'

export interface LogDeps {
  /** 日志根目录（生产 = userData/session-logs） */
  rootDir(): string
  now(): Date
}

const defaultDeps: LogDeps = {
  // 占位实现：生产路径（userData/session-logs）由 ipc 层启动时注入，模块自身不依赖 electron
  rootDir: () => '/tmp/easy-shell-session-logs',
  now: () => new Date()
}

let deps: LogDeps = defaultDeps

let enabled = false

// sessionId → 写上下文（日期变化时换新文件）
interface LogCtx {
  stream: fs.WriteStream
  filePath: string
  day: string
}
const ctxs = new Map<string, LogCtx>()

function ymd(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// 连接名进文件名：替换路径分隔符与控制字符，防越目录
export function sanitizeName(name: string): string {
  return (name || 'session').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80)
}

/** 测试注入依赖 */
export function __setDeps(d: Partial<LogDeps>): void {
  deps = { ...defaultDeps, ...d }
}

/** 测试复位（关闭全部句柄） */
export function __reset(): void {
  setEnabled(false)
  deps = defaultDeps
}

/** 开关切换；关闭时结束全部写流（flush 后落盘） */
export function setEnabled(v: boolean): void {
  enabled = v
  if (!v) {
    for (const [id, ctx] of [...ctxs]) {
      ctx.stream.end()
      ctxs.delete(id)
    }
  }
}

export function isEnabled(): boolean {
  return enabled
}

function ensureStream(sessionId: string, connName: string): LogCtx | null {
  if (!enabled) return null
  const day = ymd(deps.now())
  const cur = ctxs.get(sessionId)
  if (cur && cur.day === day) return cur
  if (cur) {
    cur.stream.end()
    ctxs.delete(sessionId)
  }
  const dir = deps.rootDir()
  fs.mkdirSync(dir, { recursive: true })
  const filePath = path.join(dir, `${sanitizeName(connName)}-${day}.log`)
  const stream = fs.createWriteStream(filePath, { flags: 'a' })
  // 日志属旁路能力：磁盘错误只警告并停止该会话写入，绝不影响主进程/主流程
  stream.on('error', (err) => {
    console.warn('[session-log] 写入失败，停止该会话日志:', err.message)
    ctxs.delete(sessionId)
  })
  const ctx: LogCtx = { stream, filePath, day }
  ctxs.set(sessionId, ctx)
  return ctx
}

/** 追加一段终端输出；未开启时静默忽略 */
export function append(sessionId: string, connName: string, data: Uint8Array): void {
  const ctx = ensureStream(sessionId, connName)
  if (!ctx) return
  ctx.stream.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
}

/** 会话结束：flush 并移除句柄 */
export function close(sessionId: string): void {
  const ctx = ctxs.get(sessionId)
  if (ctx) {
    ctx.stream.end()
    ctxs.delete(sessionId)
  }
}

/** 测试用：等待全部写流 flush 完成 */
export function __drain(): Promise<void> {
  const pending = [...ctxs.values()].map(
    (ctx) => new Promise<void>((resolve) => ctx.stream.end(resolve))
  )
  ctxs.clear()
  return Promise.all(pending).then(() => undefined)
}
