import { app, safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import type { SSHConnection, ConnectionGroup } from '../shared/types'

interface StoreData {
  connections: SSHConnection[]
  groups: ConnectionGroup[]
  /** TOFU 主机指纹表：`${host}:${port}` → sha256 hex */
  hostFingerprints: Record<string, string>
}

function dataFile(): string {
  return path.join(app.getPath('userData'), 'connections.json')
}

// 内存缓存：进程内持有最近一次数据，避免每次操作都读盘（写操作仍同步落盘）
let cache: StoreData | null = null

function load(): StoreData {
  if (cache) return cache
  try {
    const raw = fs.readFileSync(dataFile(), 'utf-8')
    const data = JSON.parse(raw) as StoreData
      cache = {
        connections: Array.isArray(data.connections)
          ? data.connections.map(decryptConnection)
          : [],
        groups: Array.isArray(data.groups) ? data.groups : [],
        hostFingerprints: data.hostFingerprints ?? {}
      }
  } catch {
    cache = { connections: [], groups: [], hostFingerprints: {} }
  }
  return cache
}

function save(data: StoreData): void {
  cache = data
  const file = dataFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // 原子写：先写临时文件再替换，防止写一半崩溃损坏数据文件
  const tmp = `${file}.tmp`
  fs.writeFileSync(
    tmp,
    JSON.stringify(
      { ...data, connections: data.connections.map(encryptConnection) },
      null,
      2
    ),
    'utf-8'
  )
  fs.renameSync(tmp, file)
}

function genId(): string {
  return crypto.randomUUID()
}

// ---------- 凭据加密 ----------
// password / passphrase / 粘贴的私钥内容用 safeStorage 加密落盘（macOS Keychain、Windows DPAPI）。
// 无前缀的旧明文数据照常读出，下次保存时自动升级为密文；
// safeStorage 不可用（部分 Linux 无 keyring）时回退明文。

const ENC_PREFIX = 'enc:v1:'

type SecretKey = 'password' | 'passphrase' | 'privateKeyPath'

function encryptField(value: string): string {
  if (!safeStorage.isEncryptionAvailable()) return value
  try {
    return ENC_PREFIX + safeStorage.encryptString(value).toString('base64')
  } catch {
    return value
  }
}

function decryptField(value: string): string {
  if (!value.startsWith(ENC_PREFIX)) return value
  try {
    return safeStorage.decryptString(
      Buffer.from(value.slice(ENC_PREFIX.length), 'base64')
    )
  } catch {
    // 解密失败（如系统密钥变化）：返回空串，避免把密文当明文误用
    return ''
  }
}

function encryptConnection(conn: SSHConnection): SSHConnection {
  const out = { ...conn }
  const rec = out as unknown as Record<SecretKey, string | undefined>
  for (const k of ['password', 'passphrase'] as const) {
    const v = rec[k]
    if (typeof v === 'string') rec[k] = encryptField(v)
  }
  // 私钥只有「粘贴的 PEM 内容」需要加密；文件路径要原样读文件，保留明文
  if (
    typeof out.privateKeyPath === 'string' &&
    out.privateKeyPath.startsWith('-----BEGIN')
  ) {
    out.privateKeyPath = encryptField(out.privateKeyPath)
  }
  return out
}

function decryptConnection(conn: SSHConnection): SSHConnection {
  const out = { ...conn }
  const rec = out as unknown as Record<SecretKey, string | undefined>
  for (const k of ['password', 'passphrase'] as const) {
    const v = rec[k]
    if (typeof v === 'string') rec[k] = decryptField(v)
  }
  if (
    typeof out.privateKeyPath === 'string' &&
    out.privateKeyPath.startsWith(ENC_PREFIX)
  ) {
    out.privateKeyPath = decryptField(out.privateKeyPath)
  }
  return out
}

// ---------- v1.5.0 导出 / 导入备份 ----------

export interface ExportPayload {
  app: 'easy-shell'
  version: 1
  exportedAt: number
  connections: Array<Partial<SSHConnection> & Pick<SSHConnection, 'id' | 'host'>>
  groups: ConnectionGroup[]
}

export interface ImportResult {
  imported: number
  skipped: number
  groupsImported: number
}

const SECRET_KEYS = ['password', 'passphrase', 'privateKeyPath'] as const

/** 构建导出内容（内存数据已是明文形态）。includeSecrets=false 剔除敏感字段。 */
export function buildExportPayload(includeSecrets: boolean): ExportPayload {
  const data = load()
  const connections = data.connections.map((c) => {
    if (includeSecrets) return { ...c }
    const out = { ...c } as Record<string, unknown>
    for (const k of SECRET_KEYS) delete out[k]
    return out as ExportPayload['connections'][number]
  })
  return {
    app: 'easy-shell',
    version: 1,
    exportedAt: Date.now(),
    connections,
    groups: data.groups
  }
}

/** 合并导入：按 id 去重（已存在跳过），不删除不覆盖现有数据；TOFU 指纹表不导入（新机重新确认更安全） */
export function mergeImport(payload: ExportPayload): ImportResult {
  if (!payload || payload.app !== 'easy-shell' || !Array.isArray(payload.connections)) {
    throw new Error('不是有效的 Easy Shell 备份文件')
  }
  const data = load()
  const knownConn = new Set(data.connections.map((c) => c.id))
  const knownGroup = new Set(data.groups.map((g) => g.id))
  let imported = 0
  let skipped = 0
  let groupsImported = 0
  for (const g of Array.isArray(payload.groups) ? payload.groups : []) {
    if (!g?.id || !g.name || knownGroup.has(g.id)) continue
    data.groups.push({ id: g.id, name: g.name, createdAt: g.createdAt ?? Date.now() })
    knownGroup.add(g.id)
    groupsImported++
  }
  for (const c of payload.connections) {
    if (!c?.id || !c.host) {
      skipped++
      continue
    }
    if (knownConn.has(c.id)) {
      skipped++
      continue
    }
    data.connections.push(
      encryptConnection({ ...c, createdAt: c.createdAt ?? Date.now() } as SSHConnection)
    )
    knownConn.add(c.id)
    imported++
  }
  save(data)
  return { imported, skipped, groupsImported }
}

// ---------- 连接 ----------

export function listConnections(): SSHConnection[] {
  return load().connections
}

export function createConnection(
  conn: Omit<SSHConnection, 'id' | 'createdAt'>
): SSHConnection {
  const data = load()
  const full: SSHConnection = { ...conn, id: genId(), createdAt: Date.now() }
  data.connections.push(full)
  save(data)
  return full
}

export function updateConnection(
  id: string,
  patch: Partial<SSHConnection>
): SSHConnection | null {
  const data = load()
  const idx = data.connections.findIndex((c) => c.id === id)
  if (idx === -1) return null
  data.connections[idx] = { ...data.connections[idx], ...patch, id }
  save(data)
  return data.connections[idx]
}

export function removeConnection(id: string): void {
  const data = load()
  data.connections = data.connections.filter((c) => c.id !== id)
  // 清除其它连接对被删连接的跳板引用（spec：删除跳板机自动解引用）
  for (const c of data.connections) {
    if (c.jumpHostId === id) c.jumpHostId = null
  }
  save(data)
}

export function getConnection(id: string): SSHConnection | null {
  return load().connections.find((c) => c.id === id) ?? null
}

// ---------- 分组 ----------

export function listGroups(): ConnectionGroup[] {
  return load().groups
}

export function createGroup(name: string): ConnectionGroup {
  const data = load()
  const group: ConnectionGroup = { id: genId(), name, createdAt: Date.now() }
  data.groups.push(group)
  save(data)
  return group
}

export function removeGroup(id: string): void {
  const data = load()
  data.groups = data.groups.filter((g) => g.id !== id)
  // 组内连接移到"未分组"
  data.connections = data.connections.map((c) =>
    c.groupId === id ? { ...c, groupId: null } : c
  )
  save(data)
}

// 供测试脚本在直接改写数据文件后失效缓存（正常使用无需调用）
// ---------- TOFU 主机指纹 ----------
function fpKey(host: string, port: number): string {
  return `${host}:${port || 22}`
}

export function getHostFingerprint(host: string, port: number): string | null {
  return load().hostFingerprints[fpKey(host, port)] ?? null
}

export function setHostFingerprint(
  host: string,
  port: number,
  fingerprint: string
): void {
  const data = load()
  data.hostFingerprints[fpKey(host, port)] = fingerprint
  save(data)
}

export function resetStoreCacheForTest(): void {
  cache = null
}
