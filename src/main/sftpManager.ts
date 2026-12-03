import { Client, SFTPWrapper } from 'ssh2'
import type { OpenMode } from 'ssh2'
import path from 'path'
import { promises as fsp } from 'fs'
import type { SftpFileEntry, SftpProgress, SftpTask } from '../shared/types'

interface SftpChannel {
  sftp: SFTPWrapper
  cancelled: boolean
}

const channels = new Map<string, SftpChannel>()

// 进度推送回调由 ipc 层注入
let progressSink: (sessionId: string, p: SftpProgress) => void = () => {}

export function setProgressSink(
  fn: (sessionId: string, p: SftpProgress) => void
): void {
  progressSink = fn
}

// 进度节流：fastPut/fastGet 的 step 回调频率极高（约每 64KB 一次），
// 不节流会对渲染层造成 IPC 洪泛。终态（done）必达。
const PROGRESS_INTERVAL = 100
const lastEmitAt = new Map<string, number>()

function emitProgress(sessionId: string, p: SftpProgress): void {
  const now = Date.now()
  if (!p.done && now - (lastEmitAt.get(sessionId) ?? 0) < PROGRESS_INTERVAL) {
    return
  }
  lastEmitAt.set(sessionId, now)
  progressSink(sessionId, p)
  if (p.done) lastEmitAt.delete(sessionId)
}

// ---------- 传输限速（v1.2.0） ----------
// 0 = 不限速（走 fastPut/fastGet 高速路径）；> 0 = KB/s，走分块 + 每秒窗口节流
let speedLimitKB = 0

export function setSpeedLimit(kb: number): void {
  speedLimitKB = kb > 0 ? kb : 0
}

/** 测试诊断：读当前限速值 */
export function getSpeedLimit(): number {
  return speedLimitKB
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

// 限速分块大小：每块传输后按「每秒预算窗口」决定是否等待
const THROTTLE_CHUNK = 64 * 1024

// 每写满一个预算窗口（speedLimitKB KB）检查耗时，不足 1s 则补足到整秒
async function throttleWait(windowBytes: number, windowStart: number): Promise<void> {
  const budget = speedLimitKB * 1024
  if (budget <= 0 || windowBytes < budget) return
  const elapsed = Date.now() - windowStart
  if (elapsed < 1000) await sleep(1000 - elapsed)
}

// ---------- SFTPWrapper 回调 promise 包装（限速分块路径用） ----------
function sftpOpen(sftp: SFTPWrapper, p: string, flags: OpenMode): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    sftp.open(p, flags, (err, handle) =>
      err ? reject(new Error(err.message)) : resolve(handle)
    )
  )
}

function sftpClose(sftp: SFTPWrapper, handle: Buffer): Promise<void> {
  return new Promise((resolve) => sftp.close(handle, () => resolve()))
}

function sftpRead(
  sftp: SFTPWrapper,
  handle: Buffer,
  buf: Buffer,
  position: number
): Promise<number> {
  return new Promise((resolve, reject) =>
    sftp.read(handle, buf, 0, buf.length, position, (err, bytesRead) =>
      err ? reject(new Error(err.message)) : resolve(bytesRead)
    )
  )
}

function sftpWrite(
  sftp: SFTPWrapper,
  handle: Buffer,
  buf: Buffer,
  length: number,
  position: number
): Promise<void> {
  return new Promise((resolve, reject) =>
    sftp.write(handle, buf, 0, length, position, (err) =>
      err ? reject(new Error(err.message)) : resolve()
    )
  )
}

function sftpStatSize(sftp: SFTPWrapper, p: string): Promise<number> {
  return new Promise((resolve, reject) =>
    sftp.stat(p, (err, st) =>
      err ? reject(new Error(err.message)) : resolve(st.size)
    )
  )
}

// 幂等：已存在的通道先关闭再开
export function open(sessionId: string, client: Client): Promise<void> {
  close(sessionId)
  return new Promise((resolve, reject) => {
    client.sftp((err, sftp) => {
      if (err) return reject(new Error('打开文件通道失败: ' + err.message))
      channels.set(sessionId, { sftp, cancelled: false })
      sftp.on('close', () => channels.delete(sessionId))
      resolve()
    })
  })
}

export function close(sessionId: string): void {
  const ch = channels.get(sessionId)
  if (ch) {
    try {
      ch.sftp.end()
    } catch {
      /* ignore */
    }
    channels.delete(sessionId)
  }
}

function get(sessionId: string): SftpChannel {
  const ch = channels.get(sessionId)
  if (!ch) throw new Error('文件通道未打开')
  return ch
}

// 服务端展开为绝对路径（'.' → 家目录；供终端目录跟随定位 cwd）
export function realpath(sessionId: string, path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    get(sessionId).sftp.realpath(path, (err, abs) => {
      if (err) return reject(new Error(err.message))
      resolve(abs)
    })
  })
}

export function list(sessionId: string, dir: string): Promise<SftpFileEntry[]> {
  return new Promise((resolve, reject) => {
    get(sessionId).sftp.readdir(dir, (err, entries) => {
      if (err) return reject(new Error(err.message))
      resolve(
        entries.map((f) => ({
          name: f.filename,
          isDir: f.attrs.isDirectory(),
          size: f.attrs.size,
          mtime: f.attrs.mtime
        }))
      )
    })
  })
}

export function mkdir(sessionId: string, dir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    get(sessionId).sftp.mkdir(dir, (err) =>
      err ? reject(new Error(err.message)) : resolve()
    )
  })
}

// 递归删除：目录先清空内容再删自身（SFTP 协议无递归删除，逐层处理）
export async function remove(
  sessionId: string,
  target: string,
  isDir: boolean
): Promise<void> {
  const sftp = get(sessionId).sftp
  if (!isDir) {
    await new Promise<void>((resolve, reject) =>
      sftp.unlink(target, (err) => (err ? reject(new Error(err.message)) : resolve()))
    )
    return
  }
  const entries = await new Promise<SftpFileEntry[]>((resolve, reject) =>
    sftp.readdir(target, (err, list) =>
      err
        ? reject(new Error(err.message))
        : resolve(
            list.map((f) => ({
              name: f.filename,
              isDir: f.attrs.isDirectory(),
              size: f.attrs.size,
              mtime: f.attrs.mtime
            }))
          )
    )
  )
  for (const e of entries) {
    await remove(sessionId, joinRemote(target, e.name), e.isDir)
  }
  await new Promise<void>((resolve, reject) =>
    sftp.rmdir(target, (err) => (err ? reject(new Error(err.message)) : resolve()))
  )
}

export function rename(
  sessionId: string,
  oldPath: string,
  newPath: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    get(sessionId).sftp.rename(oldPath, newPath, (err) =>
      err ? reject(new Error(err.message)) : resolve()
    )
  })
}

function joinRemote(dir: string, name: string): string {
  return dir.endsWith('/') ? dir + name : dir + '/' + name
}

// 单文件 fastPut + 进度（emitProgress 走旧事件通道；onFile 供队列任务更新）。
// 限速开启时改走分块节流路径。
function putFile(
  ch: SftpChannel,
  sessionId: string,
  localPath: string,
  remotePath: string,
  name: string,
  onFile?: (name: string, pct: number) => void
): Promise<void> {
  if (speedLimitKB > 0) return throttledPutFile(ch, sessionId, localPath, remotePath, name, onFile)
  return new Promise((resolve, reject) => {
    ch.sftp.fastPut(
      localPath,
      remotePath,
      {
        step: (transferred: number, _chunk: number, total: number) => {
          const pct = total > 0 ? Math.round((transferred / total) * 100) : 0
          emitProgress(sessionId, {
            file: name,
            percent: pct,
            done: false
          })
          onFile?.(name, pct)
        }
      },
      (err) => {
        if (err) {
          emitProgress(sessionId, {
            file: name,
            percent: 0,
            done: true,
            error: err.message
          })
          onFile?.(name, 0)
          return reject(new Error(`上传 ${name} 失败: ${err.message}`))
        }
        emitProgress(sessionId, { file: name, percent: 100, done: true })
        onFile?.(name, 100)
        resolve()
      }
    )
  })
}

// 限速上传：本地分块读 → SFTP 分块写，每写满一个预算窗口补足到整秒
async function throttledPutFile(
  ch: SftpChannel,
  sessionId: string,
  localPath: string,
  remotePath: string,
  name: string,
  onFile?: (name: string, pct: number) => void
): Promise<void> {
  const sftp = ch.sftp
  const total = (await fsp.stat(localPath)).size
  const rh = await fsp.open(localPath, 'r')
  let wh: Buffer | null = null
  try {
    wh = await sftpOpen(sftp, remotePath, 'w')
    const buf = Buffer.alloc(THROTTLE_CHUNK)
    let pos = 0
    let windowBytes = 0
    let windowStart = Date.now()
    while (!ch.cancelled && pos < total) {
      const { bytesRead } = await rh.read(buf, 0, THROTTLE_CHUNK, pos)
      if (bytesRead === 0) break
      await sftpWrite(sftp, wh, buf, bytesRead, pos)
      pos += bytesRead
      windowBytes += bytesRead
      const pct = total > 0 ? Math.round((pos / total) * 100) : 0
      emitProgress(sessionId, { file: name, percent: pct, done: false })
      onFile?.(name, pct)
      await throttleWait(windowBytes, windowStart)
      if (Date.now() - windowStart >= 1000) {
        windowBytes = 0
        windowStart = Date.now()
      }
    }
    if (ch.cancelled) throw new Error(`上传 ${name} 已取消`)
    emitProgress(sessionId, { file: name, percent: 100, done: true })
    onFile?.(name, 100)
  } catch (e) {
    emitProgress(sessionId, {
      file: name,
      percent: 0,
      done: true,
      error: e instanceof Error ? e.message : String(e)
    })
    onFile?.(name, 0)
    throw e
  } finally {
    await rh.close()
    if (wh) await sftpClose(sftp, wh)
  }
}

// 幂等建远程目录：已存在且确为目录则视为成功
async function mkdirpRemote(sessionId: string, p: string): Promise<void> {
  const sftp = get(sessionId).sftp
  await new Promise<void>((resolve, reject) => {
    sftp.mkdir(p, (err) => {
      if (!err) return resolve()
      sftp.stat(p, (err2, st) => {
        if (!err2 && st.isDirectory()) return resolve()
        reject(new Error(`创建远程目录 ${p} 失败: ${err.message}`))
      })
    })
  })
}

// 队列任务的递归选项：probe 在文件边界检查暂停/取消；onFile 更新任务进度；
// skipExisting = 已存在同尺寸文件时跳过（暂停恢复后续传不重传）
interface TaskOpts {
  probe(): boolean
  onFile(name: string, pct: number): void
  skipExisting: boolean
}

function remoteStat(
  sftp: SFTPWrapper,
  p: string
): Promise<{ size: number } | null> {
  return new Promise((resolve) => sftp.stat(p, (err, st) => resolve(err ? null : st)))
}

// 递归上传：目录逐层建远端目录后逐个 fastPut。
// 单文件失败不中断全局：错误收集进 failed，其余文件继续传。
async function uploadEntry(
  sessionId: string,
  ch: SftpChannel,
  localPath: string,
  remoteDir: string,
  failed: string[],
  opts?: TaskOpts
): Promise<void> {
  if (ch.cancelled || (opts && opts.probe())) return
  const name = path.basename(localPath)
  let st
  try {
    st = await fsp.stat(localPath)
  } catch (e) {
    failed.push(`${name} (${(e as Error).message})`)
    return
  }
  if (st.isDirectory()) {
    const remotePath = joinRemote(remoteDir, name)
    try {
      await mkdirpRemote(sessionId, remotePath)
    } catch (e) {
      failed.push(`${remotePath}/ (${(e as Error).message})`)
      return
    }
    const children = await fsp.readdir(localPath)
    for (const c of children) {
      if (ch.cancelled || (opts && opts.probe())) return
      await uploadEntry(sessionId, ch, path.join(localPath, c), remotePath, failed, opts)
    }
  } else {
    if (opts && opts.skipExisting) {
      const remoteSt = await remoteStat(get(sessionId).sftp, joinRemote(remoteDir, name))
      if (remoteSt && remoteSt.size === st.size) {
        opts.onFile(name, 100)
        return
      }
    }
    try {
      await putFile(
        ch,
        sessionId,
        localPath,
        joinRemote(remoteDir, name),
        name,
        opts?.onFile
      )
    } catch (e) {
      failed.push(`${name} (${(e as Error).message})`)
    }
  }
}

// ---------- 传输队列（v0.9.0） ----------
// 所有上传/下载都入队串行执行；任务状态经 taskSink 推给渲染层统一展示。
// 暂停在文件边界生效（fastPut/fastGet 单文件内不打断），恢复时已传文件按同尺寸跳过。

interface InternalTask extends SftpTask {
  localPath?: string
  remoteDir?: string
  remotePath?: string
  localDest?: string
  failed: string[]
}

const tasks = new Map<string, InternalTask>()
const taskOrder: string[] = []
let taskSeq = 0
let pumpRunning = false
let taskSink: (tasks: SftpTask[]) => void = () => {}

export function setTaskSink(fn: (tasks: SftpTask[]) => void): void {
  taskSink = fn
}

function toPublic(t: InternalTask): SftpTask {
  const { localPath, remoteDir, remotePath, localDest, failed, ...rest } = t
  return rest
}

function emitTasks(): void {
  taskSink(taskOrder.map((id) => toPublic(tasks.get(id)!)))
}

// 进度节流：fastPut/fastGet step 高频回调，任务进度 100ms/次；终态必达
const TASK_EMIT_INTERVAL = 100
const lastTaskEmitAt = new Map<string, number>()
function emitTaskProgress(t: InternalTask): void {
  const now = Date.now()
  if (t.status === 'running' && now - (lastTaskEmitAt.get(t.id) ?? 0) < TASK_EMIT_INTERVAL) {
    return
  }
  lastTaskEmitAt.set(t.id, now)
  emitTasks()
}

function enqueue(
  sessionId: string,
  kind: 'upload' | 'download',
  params: { label: string; localPath?: string; remoteDir?: string; remotePath?: string; localDest?: string }[]
): InternalTask[] {
  get(sessionId) // 通道未打开直接报错
  const created = params.map((p) => {
    const t: InternalTask = {
      id: `task${++taskSeq}`,
      sessionId,
      kind,
      label: p.label,
      file: '',
      percent: 0,
      status: 'queued',
      failed: [],
      createdAt: Date.now(),
      localPath: p.localPath,
      remoteDir: p.remoteDir,
      remotePath: p.remotePath,
      localDest: p.localDest
    }
    tasks.set(t.id, t)
    taskOrder.push(t.id)
    return t
  })
  emitTasks()
  void pump()
  return created
}

export function enqueueUpload(
  sessionId: string,
  localPaths: string[],
  remoteDir: string
): SftpTask[] {
  return enqueue(
    sessionId,
    'upload',
    localPaths.map((p) => ({ label: path.basename(p), localPath: p, remoteDir }))
  )
}

export function enqueueDownload(
  sessionId: string,
  remotePath: string,
  localDest: string
): SftpTask[] {
  return enqueue(sessionId, 'download', [
    {
      label: path.basename(remotePath) || remotePath,
      remotePath,
      localDest
    }
  ])
}

export function pauseTask(id: string): void {
  const t = tasks.get(id)
  if (t && (t.status === 'queued' || t.status === 'running')) {
    t.status = 'paused'
    emitTasks()
  }
}

export function resumeTask(id: string): void {
  const t = tasks.get(id)
  if (t && t.status === 'paused') {
    t.status = 'queued'
    t.failed = []
    emitTasks()
    void pump()
  }
}

export function cancelTask(id: string): void {
  const t = tasks.get(id)
  if (t && t.status !== 'done' && t.status !== 'cancelled') {
    t.status = 'cancelled'
    emitTasks()
  }
}

export function clearFinishedTasks(): void {
  for (const id of [...taskOrder]) {
    const t = tasks.get(id)!
    if (t.status === 'done' || t.status === 'error' || t.status === 'cancelled') {
      tasks.delete(id)
      taskOrder.splice(taskOrder.indexOf(id), 1)
    }
  }
  emitTasks()
}

export function listTasks(): SftpTask[] {
  return taskOrder.map((id) => toPublic(tasks.get(id)!))
}

async function pump(): Promise<void> {
  if (pumpRunning) return
  pumpRunning = true
  try {
    while (true) {
      const task = taskOrder.map((id) => tasks.get(id)!).find((t) => t.status === 'queued')
      if (!task) break
      task.status = 'running'
      task.failed = []
      task.file = ''
      task.percent = 0
      emitTasks()
      const failed: string[] = task.failed
      const ch = channels.get(task.sessionId)
      if (!ch) {
        task.status = 'error'
        task.error = '文件通道未打开'
      } else {
        const opts: TaskOpts = {
          probe: () => task.status === 'paused' || task.status === 'cancelled',
          onFile: (name, pct) => {
            task.file = name
            task.percent = pct
            emitTaskProgress(task)
          },
          skipExisting: true
        }
        try {
          if (task.kind === 'upload') {
            await uploadEntry(task.sessionId, ch, task.localPath!, task.remoteDir!, failed, opts)
          } else {
            await downloadEntry(task.sessionId, ch, task.remotePath!, task.localDest!, failed, opts)
          }
          // 暂停/取消保持原状态（probe 命中后 entry 直接返回）
          if (task.status === 'running') {
            if (failed.length > 0) {
              const verb = task.kind === 'upload' ? '上传' : '下载'
              task.status = 'error'
              task.error = `部分文件${verb}失败（${failed.length} 个）: ${failed.join('; ')}`
            } else {
              task.status = 'done'
              task.percent = 100
            }
          }
        } catch (e) {
          task.status = 'error'
          task.error = (e as Error).message
        }
      }
      task.file = ''
      lastTaskEmitAt.delete(task.id)
      emitTasks()
    }
  } finally {
    pumpRunning = false
  }
}

// 直连语义包装（测试脚本/内部调用用）：这批任务全部终态后返回；有错误聚合抛出
async function waitTasks(ids: string[]): Promise<void> {
  while (true) {
    const ts = ids.map((id) => tasks.get(id)!)
    if (ts.every((t) => t.status === 'done' || t.status === 'error' || t.status === 'cancelled')) {
      const errs = ts.filter((t) => t.error).map((t) => t.error!)
      if (errs.length > 0) throw new Error(errs.join('; '))
      return
    }
    await new Promise((r) => setTimeout(r, 120))
  }
}

export async function upload(
  sessionId: string,
  localPaths: string[],
  remoteDir: string
): Promise<void> {
  const created = enqueueUpload(sessionId, localPaths, remoteDir)
  await waitTasks(created.map((t) => t.id))
}

export async function download(
  sessionId: string,
  remotePath: string,
  localPath: string
): Promise<void> {
  const created = enqueueDownload(sessionId, remotePath, localPath)
  await waitTasks(created.map((t) => t.id))
}

// 单文件 fastGet + 进度
function getFile(
  ch: SftpChannel,
  sessionId: string,
  remotePath: string,
  localPath: string,
  name: string,
  onFile?: (name: string, pct: number) => void
): Promise<void> {
  if (speedLimitKB > 0) return throttledGetFile(ch, sessionId, remotePath, localPath, name, onFile)
  return new Promise((resolve, reject) => {
    ch.sftp.fastGet(
      remotePath,
      localPath,
      {
        step: (transferred: number, _chunk: number, total: number) => {
          const pct = total > 0 ? Math.round((transferred / total) * 100) : 0
          emitProgress(sessionId, {
            file: name,
            percent: pct,
            done: false
          })
          onFile?.(name, pct)
        }
      },
      (err) => {
        if (err) {
          emitProgress(sessionId, {
            file: name,
            percent: 0,
            done: true,
            error: err.message
          })
          onFile?.(name, 0)
          return reject(new Error(`下载 ${name} 失败: ${err.message}`))
        }
        emitProgress(sessionId, { file: name, percent: 100, done: true })
        onFile?.(name, 100)
        resolve()
      }
    )
  })
}

// 限速下载：SFTP 分块读 → 本地分块写，每写满一个预算窗口补足到整秒
async function throttledGetFile(
  ch: SftpChannel,
  sessionId: string,
  remotePath: string,
  localPath: string,
  name: string,
  onFile?: (name: string, pct: number) => void
): Promise<void> {
  const sftp = ch.sftp
  const total = await sftpStatSize(sftp, remotePath)
  let rh: Buffer | null = null
  const wh = await fsp.open(localPath, 'w')
  try {
    rh = await sftpOpen(sftp, remotePath, 'r')
    const buf = Buffer.alloc(THROTTLE_CHUNK)
    let pos = 0
    let windowBytes = 0
    let windowStart = Date.now()
    while (!ch.cancelled && pos < total) {
      const bytesRead = await sftpRead(sftp, rh, buf, pos)
      if (bytesRead === 0) break
      await wh.write(buf.subarray(0, bytesRead))
      pos += bytesRead
      windowBytes += bytesRead
      const pct = total > 0 ? Math.round((pos / total) * 100) : 0
      emitProgress(sessionId, { file: name, percent: pct, done: false })
      onFile?.(name, pct)
      await throttleWait(windowBytes, windowStart)
      if (Date.now() - windowStart >= 1000) {
        windowBytes = 0
        windowStart = Date.now()
      }
    }
    if (ch.cancelled) throw new Error(`下载 ${name} 已取消`)
    emitProgress(sessionId, { file: name, percent: 100, done: true })
    onFile?.(name, 100)
  } catch (e) {
    emitProgress(sessionId, {
      file: name,
      percent: 0,
      done: true,
      error: e instanceof Error ? e.message : String(e)
    })
    onFile?.(name, 0)
    throw e
  } finally {
    if (rh) await sftpClose(sftp, rh)
    await wh.close()
  }
}

// 递归下载：远程目录逐层建本地目录后逐个 fastGet。
// 单文件失败不中断全局：错误收集进 failed，其余文件继续下。
async function downloadEntry(
  sessionId: string,
  ch: SftpChannel,
  remotePath: string,
  localPath: string,
  failed: string[],
  opts?: TaskOpts
): Promise<void> {
  if (ch.cancelled || (opts && opts.probe())) return
  const sftp = ch.sftp
  const name = remotePath.split('/').pop() || remotePath
  let isDir = false
  let remoteSize = 0
  try {
    const st = await new Promise<{ isDirectory(): boolean; size: number }>((resolve, reject) =>
      sftp.stat(remotePath, (err, s) => (err ? reject(err) : resolve(s)))
    )
    isDir = st.isDirectory()
    remoteSize = st.size
  } catch (e) {
    failed.push(`${name} (${(e as Error).message})`)
    return
  }
  if (isDir) {
    try {
      await fsp.mkdir(localPath, { recursive: true })
    } catch (e) {
      failed.push(`${localPath}/ (${(e as Error).message})`)
      return
    }
    const entries = await new Promise<{ filename: string }[]>((resolve, reject) =>
      sftp.readdir(remotePath, (err, list) =>
        err ? reject(new Error(err.message)) : resolve(list)
      )
    ).catch((e: Error) => {
      failed.push(`${remotePath}/ (${e.message})`)
      return [] as { filename: string }[]
    })
    for (const e of entries) {
      if (ch.cancelled || (opts && opts.probe())) return
      await downloadEntry(
        sessionId,
        ch,
        joinRemote(remotePath, e.filename),
        path.join(localPath, e.filename),
        failed,
        opts
      )
    }
  } else {
    try {
      // 暂停恢复续传：本地已有同尺寸文件则跳过
      if (opts && opts.skipExisting) {
        const localSt = await fsp.stat(localPath).catch(() => null)
        if (localSt && localSt.size === remoteSize) {
          opts.onFile(name, 100)
          return
        }
      }
      await fsp.mkdir(path.dirname(localPath), { recursive: true })
      await getFile(ch, sessionId, remotePath, localPath, name, opts?.onFile)
    } catch (e) {
      failed.push(`${name} (${(e as Error).message})`)
    }
  }
}

// 取消：标记并销毁通道以中断当前传输；渲染端后续操作前需重新 open
export function cancel(sessionId: string): void {
  const ch = channels.get(sessionId)
  if (ch) {
    ch.cancelled = true
    try {
      ch.sftp.end()
    } catch {
      /* ignore */
    }
    channels.delete(sessionId)
  }
}
