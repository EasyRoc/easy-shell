// v0.9.0 ZMODEM sz 接收落盘：渲染层逐块推数据，这里流式写文件。
// 分块过 IPC 落盘（每块 1~2KB 级），渲染层与主进程都不攒整个文件，规避 Tabby 大文件 OOM 教训。
// v1.0.0 批量 sz 记住目录：窗口内的后续 offer 直接落同一目录（重名自动加序号），只弹一次保存框。
import { ipcMain, BrowserWindow, dialog } from 'electron'
import fs from 'fs'
import path from 'path'

interface ZmodemSink {
  stream: fs.WriteStream
  path: string
  name: string
  received: number
}

const sinks = new Map<string, ZmodemSink>()
let seq = 0

// 批量窗口：最近一次 sz 落盘后 15s 内到达的 offer 视为同批，复用目录不再弹框
const BATCH_WINDOW_MS = 15_000
let batchDir: string | null = null
let batchAt = 0

// 目标路径重名时自动加序号（sz 自动落盘不弹覆盖确认，避免静默覆盖）
export function uniquePath(dir: string, name: string): string {
  const candidate = path.join(dir, name)
  if (!fs.existsSync(candidate)) return candidate
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let i = 1; ; i++) {
    const p = path.join(dir, `${stem} (${i})${ext}`)
    if (!fs.existsSync(p)) return p
  }
}

// 批内返回复用目录并刷新窗口，批外返回 null
export function reuseBatchDir(): string | null {
  if (batchDir && Date.now() - batchAt < BATCH_WINDOW_MS) {
    batchAt = Date.now()
    return batchDir
  }
  return null
}

// 记住本次落盘目录为新的批量窗口起点
export function rememberBatch(filePath: string): void {
  batchDir = path.dirname(filePath)
  batchAt = Date.now()
}

// 按最终路径开落盘流
export function openSink(
  filePath: string,
  name: string
): { token: string; path: string } {
  const token = `zm${++seq}`
  sinks.set(token, {
    stream: fs.createWriteStream(filePath),
    path: filePath,
    name,
    received: 0
  })
  return { token, path: filePath }
}

// 渲染层每收到一块数据推一次，返回累计字节数
export function writeSink(token: string, data: Uint8Array): number {
  const sink = sinks.get(token)
  if (!sink) throw new Error('传输已失效')
  sink.stream.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
  sink.received += data.byteLength
  return sink.received
}

// 单文件收完：关流并返回落盘信息
export function finishSink(token: string): Promise<{ path: string; received: number } | null> {
  const sink = sinks.get(token)
  if (!sink) return Promise.resolve(null)
  sinks.delete(token)
  return new Promise((resolve) => {
    sink.stream.end(() => resolve({ path: sink.path, received: sink.received }))
  })
}

// 用户取消 / 会话中断：丢弃半截文件
export function dropSink(token: string): void {
  const sink = sinks.get(token)
  if (!sink) return
  sinks.delete(token)
  sink.stream.destroy()
}

export function registerZmodemIpc(getWindow: () => BrowserWindow | null): void {
  // sz 收到 offer 时调用：批内直接落盘；批外弹保存框（可改名）。取消返回 null → 渲染层 skip
  ipcMain.handle('zmodem:begin', async (_e, name: string) => {
    const win = getWindow()
    if (!win) throw new Error('窗口不存在')
    const reuse = reuseBatchDir()
    if (reuse) {
      return openSink(uniquePath(reuse, name), name)
    }
    const result = await dialog.showSaveDialog(win, { defaultPath: name })
    if (result.canceled || !result.filePath) return null
    rememberBatch(result.filePath)
    return openSink(result.filePath, name)
  })
  ipcMain.handle('zmodem:chunk', (_e, token: string, data: Uint8Array) =>
    writeSink(token, data)
  )
  ipcMain.handle('zmodem:end', (_e, token: string) => finishSink(token))
  ipcMain.handle('zmodem:abort', (_e, token: string) => dropSink(token))
}
