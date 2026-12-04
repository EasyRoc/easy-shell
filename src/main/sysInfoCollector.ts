import { Client } from 'ssh2'
import type { SSHConnection, SysInfoPartition } from '../shared/types'
import * as store from './store'
import * as ssh from './sshManager'

interface SysInfoResult {
  os: string
  cpuCores: number
  memTotal: string
  diskTotal: string
  cpuUsage: number | null
  memUsed: string
  memUsage: number | null
  uptime: string
  partitions: SysInfoPartition[]
  collectedAt: number
}

// 在 client 上执行一条命令，返回 stdout 文本；失败抛错
function execOn(client: Client, cmd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    client.exec(cmd, (err, stream) => {
      if (err) return reject(err)
      let out = ''
      let errOut = ''
      stream.on('data', (d: Buffer) => {
        out += d.toString('utf-8')
      })
      stream.stderr?.on('data', (d: Buffer) => {
        errOut += d.toString('utf-8')
      })
      stream.on('close', (code: number) => {
        if (code !== 0) {
          return reject(new Error(errOut.trim() || `命令退出码 ${code}`))
        }
        resolve(out)
      })
    })
  })
}

function parseOs(text: string): string {
  const m = text.match(/PRETTY_NAME="?([^"\n]+)"?/)
  return m ? m[1].trim() : '-'
}

function parseCpu(text: string): number {
  const n = parseInt(text.trim(), 10)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function parseMem(text: string): string {
  const line = text.split('\n').find((l) => l.startsWith('Mem:'))
  if (!line) return '-'
  const mb = parseInt(line.split(/\s+/)[1], 10)
  if (!Number.isFinite(mb)) return '-'
  const gb = mb / 1024
  return gb >= 1 ? `${Math.round(gb)}G` : `${mb}M`
}

function parseDisk(text: string): string {
  const lines = text.trim().split('\n')
  if (lines.length < 2) return '-'
  const parts = lines[1].split(/\s+/)
  return parts[1] || '-'
}

// /proc/stat 双采样差值算 CPU 使用率：idle(含 iowait) 增量 / 总增量
// 输入是两次 `grep '^cpu ' /proc/stat` 的拼接输出
export function parseCpuUsage(text: string): number | null {
  const samples = text
    .split('\n')
    .filter((l) => l.startsWith('cpu '))
    .map((l) => l.trim().split(/\s+/).slice(1).map(Number))
  if (samples.length < 2) return null
  const sum = (a: number[]): number => a.reduce((x, y) => x + (Number.isFinite(y) ? y : 0), 0)
  const idleOf = (a: number[]): number => (a[3] ?? 0) + (a[4] ?? 0) // idle + iowait
  const dTotal = sum(samples[1]) - sum(samples[0])
  const dIdle = idleOf(samples[1]) - idleOf(samples[0])
  if (!Number.isFinite(dTotal) || dTotal <= 0 || dIdle < 0) return null
  return Math.min(100, Math.max(0, Math.round((1 - dIdle / dTotal) * 100)))
}

// free -m 输出 → { used, total }（MB）
export function parseMemUsage(text: string): { used: number; total: number } | null {
  const line = text.split('\n').find((l) => l.startsWith('Mem:'))
  if (!line) return null
  const cols = line.split(/\s+/)
  const total = parseInt(cols[1], 10)
  const used = parseInt(cols[2], 10)
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(used) || used < 0) return null
  return { used, total }
}

// MB → 人性化（'6.2G' / '512M'）
function fmtMb(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1).replace(/\.0$/, '')}G` : `${Math.round(mb)}M`
}

// df -hP 输出 → 真实块设备分区列表（过滤 tmpfs/overlay 等伪文件系统）
export function parsePartitions(text: string): SysInfoPartition[] {
  const out: SysInfoPartition[] = []
  for (const line of text.trim().split('\n').slice(1)) {
    const cols = line.split(/\s+/)
    if (cols.length < 6) continue
    const [fs, , size, used, usePctRaw, mount] = cols
    if (!fs.startsWith('/dev/')) continue
    const pct = parseInt(usePctRaw, 10)
    if (!Number.isFinite(pct)) continue
    out.push({ fs, mount, size, used, usePct: pct })
  }
  return out
}

// /proc/uptime 秒 → 人性化（'3 天 2 小时' / '5 小时 12 分' / '8 分'）
export function humanizeUptime(text: string): string {
  const sec = parseFloat(text.trim().split(/\s+/)[0])
  if (!Number.isFinite(sec) || sec <= 0) return '-'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d} 天 ${h} 小时`
  if (h > 0) return `${h} 小时 ${m} 分`
  return `${m} 分`
}

async function runCollect(client: Client): Promise<SysInfoResult> {
  const [osRaw, cpuRaw, memRaw, diskRaw, cpuSampleRaw, partRaw, uptimeRaw] = await Promise.all([
    execOn(client, 'cat /etc/os-release').catch(() => ''),
    execOn(client, 'nproc').catch(() => ''),
    execOn(client, 'free -m').catch(() => ''),
    execOn(client, 'df -h /').catch(() => ''),
    // 单次 exec 内做 /proc/stat 双采样（间隔 0.5s），差值算使用率
    execOn(client, "grep '^cpu ' /proc/stat && sleep 0.5 && grep '^cpu ' /proc/stat").catch(() => ''),
    execOn(client, 'df -hP').catch(() => ''),
    execOn(client, 'cat /proc/uptime').catch(() => '')
  ])
  const mem = memRaw ? parseMemUsage(memRaw) : null
  return {
    os: osRaw ? parseOs(osRaw) : '-',
    cpuCores: cpuRaw ? parseCpu(cpuRaw) : 0,
    memTotal: mem ? fmtMb(mem.total) : memRaw ? parseMem(memRaw) : '-',
    diskTotal: diskRaw ? parseDisk(diskRaw) : '-',
    cpuUsage: cpuSampleRaw ? parseCpuUsage(cpuSampleRaw) : null,
    memUsed: mem ? fmtMb(mem.used) : '-',
    memUsage: mem ? Math.round((mem.used / mem.total) * 100) : null,
    uptime: uptimeRaw ? humanizeUptime(uptimeRaw) : '-',
    partitions: partRaw ? parsePartitions(partRaw) : [],
    collectedAt: Date.now()
  }
}

// 复用现有连接执行采集；没有则建临时连接
export async function collectSystemInfo(
  conn: SSHConnection
): Promise<{ ok: boolean; error?: string }> {
  let client: Client | null = ssh.getClientByConnectionId(conn.id)
  let ownClient = false
  if (!client) {
    client = new Client()
    ownClient = true
    await new Promise<void>((resolve, reject) => {
      const cfg = ssh.buildConfig(conn)
      client!.once('ready', () => resolve())
      client!.once('error', (err) =>
        reject(new Error(err.message || '连接失败'))
      )
      try {
        client!.connect(cfg)
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)))
      }
    })
  }
  try {
    const info = await runCollect(client)
    store.updateConnection(conn.id, { sysInfo: info })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  } finally {
    if (ownClient) {
      try {
        client.end()
      } catch {
        /* ignore */
      }
    }
  }
}
