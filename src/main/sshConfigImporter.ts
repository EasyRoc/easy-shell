// v1.0.0 ssh config 导入：解析 ~/.ssh/config 生成连接预览，选择性导入为连接
// 解析纯函数与文件读取分离，便于独立测试
import fs from 'fs'
import os from 'os'
import path from 'path'
import * as store from './store'
import type { SSHConnection, SshConfigHost } from '../shared/types'

/** 解析 ssh config 文本（Host/HostName/User/Port/IdentityFile/ProxyJump，忽略通配符条目） */
export function parseSshConfig(text: string): SshConfigHost[] {
  const out: SshConfigHost[] = []
  let cur: Partial<SshConfigHost> | null = null
  const existing = store.listConnections()

  const finish = (): void => {
    if (!cur || !cur.name) return
    const name = cur.name
    const host = cur.host || name
    const user = cur.user
    const port = cur.port || 22
    const duplicate = existing.some(
      (c) => c.host === host && (c.port || 22) === port && (!user || c.username === user)
    )
    out.push({
      name,
      host,
      user,
      port,
      identityFile: cur.identityFile,
      proxyJump: cur.proxyJump,
      duplicate
    })
    cur = null
  }

  for (const rawLine of text.split(/\r?\n/)) {
    // 去注释（# 后全部忽略，简单处理；ssh config 无引号内 # 场景）
    const line = rawLine.replace(/(^|\s)#.*$/, '').trim()
    if (!line) continue
    const eq = line.match(/^(\S+)\s*=\s*(.*)$/)
    const key = (eq ? eq[1] : line.split(/\s+/)[0]).toLowerCase()
    const value = (eq ? eq[2] : line.slice(key.length)).trim()
    switch (key) {
      case 'host':
        finish()
        // 通配符/排除模式不导入
        if (/[*?!]/.test(value)) cur = { name: '' }
        else cur = { name: value }
        break
      case 'hostname':
        if (cur) cur.host = value
        break
      case 'user':
        if (cur) cur.user = value
        break
      case 'port':
        if (cur) cur.port = parseInt(value, 10) || 22
        break
      case 'identityfile':
        if (cur) cur.identityFile = value.replace(/^~(?=\/|$)/, os.homedir())
        break
      case 'proxyjump':
        if (cur && value && value !== 'none') cur.proxyJump = value
        break
      default:
        break
    }
  }
  finish()
  return out
}

/** 解析 ProxyJump 值："host" / "user@host" / "user@host:port" */
export function parseProxyJump(
  v: string
): { host: string; user?: string; port: number } | null {
  if (!v || v === 'none') return null
  let user: string | undefined
  let hostPort = v
  const at = v.lastIndexOf('@')
  if (at !== -1) {
    user = v.slice(0, at)
    hostPort = v.slice(at + 1)
  }
  const colon = hostPort.indexOf(':')
  if (colon !== -1) {
    return {
      host: hostPort.slice(0, colon),
      user,
      port: parseInt(hostPort.slice(colon + 1), 10) || 22
    }
  }
  return { host: hostPort, user, port: 22 }
}

export function readSshConfig(): { hosts: SshConfigHost[]; path: string } {
  const cfgPath = path.join(os.homedir(), '.ssh', 'config')
  if (!fs.existsSync(cfgPath)) {
    return { hosts: [], path: cfgPath }
  }
  return { hosts: parseSshConfig(fs.readFileSync(cfgPath, 'utf-8')), path: cfgPath }
}

/** 导入选中的 hosts（含 ProxyJump → 跳板连接映射）；重复的跳过。返回导入数 */
export function importHosts(hosts: SshConfigHost[]): { imported: number } {
  // 预建本批 name → id 映射（ProxyJump 指向本批其他条目时引用之）
  const createdIds = new Map<string, string>()
  let imported = 0

  const ensureJump = (jumpValue: string): string | null => {
    const jump = parseProxyJump(jumpValue)
    if (!jump) return null
    // 1) 已保存连接里找同 host
    const existing = store
      .listConnections()
      .find((c) => c.host === jump.host && (!jump.user || c.username === jump.user))
    if (existing) return existing.id
    // 2) 本批已建/待建的同名条目
    const inBatch = hosts.find((h) => h.name === jumpValue || h.host === jump.host)
    if (inBatch && createdIds.has(inBatch.name)) return createdIds.get(inBatch.name)!
    // 3) 为跳板单独建一条精简连接
    const jumpConn: Omit<SSHConnection, 'id' | 'createdAt'> = {
      name: jump.host,
      groupId: null,
      host: jump.host,
      port: jump.port,
      authType: 'password',
      username: jump.user || 'root',
      remark: '由 ssh config ProxyJump 自动创建'
    }
    const full = store.createConnection(jumpConn)
    createdIds.set(full.name, full.id)
    imported++
    return full.id
  }

  for (const h of hosts) {
    const existing = store
      .listConnections()
      .some(
        (c) =>
          c.host === h.host && (c.port || 22) === h.port && (!h.user || c.username === h.user)
      )
    if (existing) continue
    const conn: Omit<SSHConnection, 'id' | 'createdAt'> = {
      name: h.name,
      groupId: null,
      host: h.host,
      port: h.port,
      authType: h.identityFile ? 'privateKey' : 'password',
      privateKeyPath: h.identityFile,
      username: h.user || 'root',
      jumpHostId: h.proxyJump ? ensureJump(h.proxyJump) : null,
      remark: '导入自 ~/.ssh/config'
    }
    const full = store.createConnection(conn)
    createdIds.set(full.name, full.id)
    imported++
  }
  return { imported }
}
