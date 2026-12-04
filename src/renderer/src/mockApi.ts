import type {
  EasyShellApi,
  SSHConnection,
  ConnectionGroup,
  SftpFileEntry,
  SftpProgress,
  SftpTask
} from '../../shared/types'

// 仅在纯浏览器环境（无 Electron preload）下使用的 UI 调试 mock。
// 数据存 localStorage，SSH 为模拟输出，方便不开 Electron 也能预览界面。

const KEY = 'easy-shell-mock'

interface MockData {
  connections: SSHConnection[]
  groups: ConnectionGroup[]
}

function load(): MockData {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || '{}') as MockData
    return {
      connections: d.connections ?? [],
      groups: d.groups ?? []
    }
  } catch {
    return { connections: [], groups: [] }
  }
}

function save(d: MockData): void {
  localStorage.setItem(KEY, JSON.stringify(d))
}

const delay = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms))

// ---------- mock 文件系统 ----------
interface MockNode {
  isDir: boolean
  size: number
  mtime: number
  children?: Record<string, MockNode>
}

const now = Math.floor(Date.now() / 1000)
const MOCK_FS: Record<string, MockNode> = {
  Documents: {
    isDir: true,
    size: 4096,
    mtime: now - 86400,
    children: {
      'report.pdf': { isDir: false, size: 245760, mtime: now - 3600 },
      pics: {
        isDir: true,
        size: 4096,
        mtime: now - 7200,
        children: {
          'photo.jpg': { isDir: false, size: 1048576, mtime: now - 1800 }
        }
      }
    }
  },
  app: {
    isDir: true,
    size: 4096,
    mtime: now - 43200,
    children: {
      'server.js': { isDir: false, size: 8192, mtime: now - 4000 },
      'package.json': { isDir: false, size: 1024, mtime: now - 4000 },
      logs: { isDir: true, size: 4096, mtime: now - 100, children: {} }
    }
  },
  'notes.txt': { isDir: false, size: 2048, mtime: now - 600 },
  'backup.tar.gz': { isDir: false, size: 15728640, mtime: now - 172800 }
}

function resolveDir(dir: string): Record<string, MockNode> {
  const parts = dir.split('/').filter((p) => p && p !== '.')
  let cur: Record<string, MockNode> = MOCK_FS
  for (const p of parts) {
    const node = cur[p]
    if (!node || !node.isDir || !node.children) throw new Error('目录不存在: ' + dir)
    cur = node.children
  }
  return cur
}

function toEntries(nodes: Record<string, MockNode>): SftpFileEntry[] {
  return Object.entries(nodes).map(([name, n]) => ({
    name,
    isDir: n.isDir,
    size: n.size,
    mtime: n.mtime
  }))
}

function mockProgress(
  sessionId: string,
  file: string,
  listeners: Map<string, Set<(p: SftpProgress) => void>>
): void {
  let pct = 0
  const timer = setInterval(() => {
    pct += 10
    const done = pct >= 100
    listeners.get(sessionId)?.forEach((cb) =>
      cb({ file, percent: Math.min(pct, 100), done })
    )
    if (done) clearInterval(timer)
  }, 100)
}

const progressListeners = new Map<string, Set<(p: SftpProgress) => void>>()

// mock 传输队列：与主进程行为对齐（串行、文件级进度、暂停/恢复/取消）
interface MockTask extends SftpTask {
  speed: number
}
const mockTasks: MockTask[] = []
let mockTaskSeq = 0
let mockPumpRunning = false
// 指纹变更已确认的 host（模拟 TOFU ack 状态）
const mockHostKeyAcked = new Set<string>()
const mockTaskListeners = new Set<(tasks: SftpTask[]) => void>()

function mockEmitTasks(): void {
  const snapshot = mockTasks.map((t) => ({ ...t, speed: undefined }) as SftpTask)
  mockTaskListeners.forEach((cb) => cb(snapshot))
}

async function mockPump(): Promise<void> {
  if (mockPumpRunning) return
  mockPumpRunning = true
  try {
    while (true) {
      const t = mockTasks.find((x) => x.status === 'queued')
      if (!t) break
      t.status = 'running'
      t.file = ''
      t.percent = 0
      mockEmitTasks()
      await new Promise<void>((resolve) => {
        let pct = 0
        const timer = setInterval(() => {
          if (t.status === 'paused' || t.status === 'cancelled') {
            clearInterval(timer)
            resolve()
            return
          }
          pct = Math.min(100, pct + t.speed)
          t.file = t.label
          t.percent = pct
          mockEmitTasks()
          if (pct >= 100) {
            clearInterval(timer)
            resolve()
          }
        }, 150)
      })
      if (t.status === 'running') {
        t.status = 'done'
        t.percent = 100
      }
      mockEmitTasks()
    }
  } finally {
    mockPumpRunning = false
  }
}

function mockEnqueue(
  sessionId: string,
  kind: 'upload' | 'download',
  params: { label: string }[]
): Promise<SftpTask[]> {
  const created = params.map((p) => {
    const t: MockTask = {
      id: `mtask${++mockTaskSeq}`,
      sessionId,
      kind,
      label: p.label,
      file: '',
      percent: 0,
      status: 'queued',
      createdAt: Date.now(),
      speed: 12
    }
    mockTasks.push(t)
    return { ...t, speed: undefined } as SftpTask
  })
  mockEmitTasks()
  void mockPump()
  return Promise.resolve(created)
}

async function mockWaitTasks(ids: string[]): Promise<void> {
  while (true) {
    const ts = mockTasks.filter((t) => ids.includes(t.id))
    if (ts.every((t) => t.status === 'done' || t.status === 'error' || t.status === 'cancelled')) {
      const errs = ts.filter((t) => t.error).map((t) => t.error!)
      if (errs.length > 0) throw new Error(errs.join('; '))
      return
    }
    await new Promise((r) => setTimeout(r, 100))
  }
}

export function createMockApi(): EasyShellApi {
  // 仅「从未有过数据」时播种演示连接（调试用）；用户删光连接后不复活，
  // 让零连接态走 first-run 引导卡
  if (!localStorage.getItem('easy-shell-mock')) {
    save({
      groups: [],
      connections: [
        {
          id: crypto.randomUUID(),
          name: 'Ubuntu 生产机',
          groupId: null,
          host: '10.0.0.8',
          port: 22,
          authType: 'password',
          username: 'root',
          createdAt: Date.now(),
          sysInfo: {
            os: 'Ubuntu 22.04',
            cpuCores: 8,
            memTotal: '15G',
            diskTotal: '39G',
            cpuUsage: 23,
            memUsed: '6.2G',
            memUsage: 41,
            uptime: '3 天 2 小时',
            partitions: [
              { fs: '/dev/vda1', mount: '/', size: '39G', used: '8.2G', usePct: 22 },
              { fs: '/dev/vdb1', mount: '/data', size: '200G', used: '173G', usePct: 87 }
            ],
            collectedAt: Date.now() - 3600_000
          }
        },
        {
          id: crypto.randomUUID(),
          name: 'CentOS 测试机',
          groupId: null,
          host: '10.0.0.9',
          port: 22,
          authType: 'password',
          username: 'root',
          createdAt: Date.now(),
          sysInfo: null
        }
      ]
    })
  }
  return {
    platform: navigator.userAgent.includes('Mac') ? 'darwin' : 'win32',
    // 浏览器 mock 无法取本地真实路径，上传路径语义仅在 Electron 下有效
    filePathForFile: () => '',
    clipboard: {
      // 浏览器 mock 无法读剪贴板（Electron 45 异步化后签名对齐为 Promise）
      read: () => Promise.resolve(''),
      write: (text) => {
        void navigator.clipboard?.writeText(text).catch(() => {})
      }
    },
    sessionLog: {
      // mock 下无落盘；GUI 验收用 window.__sessionLogEnabled 记录开关状态
      setEnabled: (v) => {
        const w = window as unknown as { __sessionLogEnabled?: boolean }
        w.__sessionLogEnabled = v
      },
      // mock 下浏览器无目录概念
      openDir: () => {}
    },
    connections: {
      list: async () => load().connections,
      create: async (conn) => {
        const d = load()
        const full: SSHConnection = {
          ...conn,
          id: crypto.randomUUID(),
          createdAt: Date.now()
        }
        d.connections.push(full)
        save(d)
        return full
      },
      update: async (id, patch) => {
        const d = load()
        const i = d.connections.findIndex((c) => c.id === id)
        if (i === -1) return null
        d.connections[i] = { ...d.connections[i], ...patch, id }
        save(d)
        return d.connections[i]
      },
      remove: async (id) => {
        const d = load()
        d.connections = d.connections.filter((c) => c.id !== id)
        save(d)
      },
      // v1.5.0 mock 导出：浏览器下载 JSON（无 dialog）
      exportBackup: async (includeSecrets) => {
        const d = load()
        const payload = {
          app: 'easy-shell',
          version: 1,
          exportedAt: Date.now(),
          connections: d.connections.map((c) => {
            if (includeSecrets) return c
            const out = { ...c } as Record<string, unknown>
            for (const k of ['password', 'passphrase', 'privateKeyPath']) delete out[k]
            return out
          }),
          groups: d.groups
        }
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = `easy-shell-connections-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.json`
        a.click()
        URL.revokeObjectURL(a.href)
        return {
          ok: true as const,
          path: a.download,
          connections: payload.connections.length,
          groups: d.groups.length,
          includeSecrets
        }
      },
      // v1.5.0 mock 导入：file input 读 JSON 合并（按 id 去重）
      importBackup: async () => {
        const file = await new Promise<File | null>((resolve) => {
          const input = document.createElement('input')
          input.type = 'file'
          input.accept = '.json,application/json'
          input.onchange = () => resolve(input.files?.[0] ?? null)
          // 用户取消时无事件，10s 兜底
          setTimeout(() => resolve(null), 10_000)
          input.click()
        })
        if (!file) return { ok: false as const, canceled: true }
        try {
          const payload = JSON.parse(await file.text())
          if (payload?.app !== 'easy-shell' || !Array.isArray(payload.connections)) {
            throw new Error('不是有效的 Easy Shell 备份文件')
          }
          const d = load()
          const knownConn = new Set(d.connections.map((c) => c.id))
          const knownGroup = new Set(d.groups.map((g) => g.id))
          let imported = 0
          let skipped = 0
          let groupsImported = 0
          for (const g of payload.groups ?? []) {
            if (!g?.id || !g.name || knownGroup.has(g.id)) continue
            d.groups.push({ id: g.id, name: g.name, createdAt: g.createdAt ?? Date.now() })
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
            d.connections.push({ ...c, createdAt: c.createdAt ?? Date.now() })
            knownConn.add(c.id)
            imported++
          }
          save(d)
          return { ok: true as const, imported, skipped, groupsImported }
        } catch (e) {
          return { ok: false as const, error: e instanceof Error ? e.message : String(e) }
        }
      }
    },
    groups: {
      list: async () => load().groups,
      create: async (name) => {
        const d = load()
        const g: ConnectionGroup = {
          id: crypto.randomUUID(),
          name,
          createdAt: Date.now()
        }
        d.groups.push(g)
        save(d)
        return g
      },
      remove: async (id) => {
        const d = load()
        d.groups = d.groups.filter((g) => g.id !== id)
        d.connections = d.connections.map((c) =>
          c.groupId === id ? { ...c, groupId: null } : c
        )
        save(d)
      }
    },
    ssh: {
      connect: async (
        connectionId: string,
        _cols?: number,
        _rows?: number,
        opts?: { ackHostKeyChange?: boolean }
      ) => {
        await delay(600)
        // 指纹变更模拟（GUI 验收 TOFU 弹窗）：host=10.0.0.77 首连报
        // HOST_KEY_CHANGED，确认（ack）后放行并记住
        const conn = load().connections.find((c) => c.id === connectionId)
        if (conn && conn.host === '10.0.0.77') {
          if (!opts?.ackHostKeyChange && !mockHostKeyAcked.has(conn.host)) {
            throw new Error(`HOST_KEY_CHANGED:${'a'.repeat(64)}:${'b'.repeat(64)}`)
          }
          mockHostKeyAcked.add(conn.host)
        }
        return { sessionId: 'mock-' + crypto.randomUUID() }
      },
      // mock 记录键入（分屏广播等行为测试用：window.__mockInputs）
      input: (sessionId, data) => {
        const w = window as unknown as { __mockInputs?: string[] }
        w.__mockInputs = w.__mockInputs ?? []
        w.__mockInputs.push(`${sessionId} ${JSON.stringify(data)}`)
      },
      inputBinary: () => {},
      resize: () => {},
      disconnect: () => {},
      test: async () => {
        await delay(500)
        return { ok: true, latency: 42 }
      },
      collectInfo: async (connectionId) => {
        await delay(800)
        const d = load()
        const idx = d.connections.findIndex((c) => c.id === connectionId)
        if (idx === -1) return { ok: false, error: '连接不存在' }
        d.connections[idx] = {
          ...d.connections[idx],
          sysInfo: {
            os: 'Ubuntu 22.04',
            cpuCores: 4,
            memTotal: '7G',
            diskTotal: '19G',
            cpuUsage: 47,
            memUsed: '3.1G',
            memUsage: 44,
            uptime: '5 小时 12 分',
            partitions: [{ fs: '/dev/vda1', mount: '/', size: '19G', used: '4.6G', usePct: 25 }],
            collectedAt: Date.now()
          }
        }
        save(d)
        return { ok: true }
      },
      onConnectionsChanged: () => () => {},
      onOutput: (_sessionId, cb) => {
        const lines = [
          'Welcome to Ubuntu 22.04 LTS (mock)\r\n',
          'Last login: Sat Jul 18 13:00:00 2026\r\n',
          'root@mock-server:~# '
        ]
        let i = 0
        const timer = setInterval(() => {
          if (i < lines.length) cb(lines[i++])
          else clearInterval(timer)
        }, 300)
        return () => clearInterval(timer)
      },
      onClosed: () => () => {}
    },
    sftp: {
      open: async () => {
        await delay(300)
      },
      // mock 无真实传输；记录限速值供 GUI 验收断言
      setSpeedLimit: (kb) => {
        const w = window as unknown as { __speedLimitKB?: number }
        w.__speedLimitKB = kb
      },
      close: async () => {},
      list: async (_sessionId, path) => {
        await delay(200)
        return toEntries(resolveDir(path))
      },
      // mock 家目录即 MOCK_FS 根，绝对路径用 '/' 表示；规范化 '..' 段
      realpath: async (_sessionId, path) => {
        await delay(80)
        const abs = '/' + path.split('/').filter((p) => p && p !== '.').join('/')
        const stack: string[] = []
        for (const p of abs.split('/').filter(Boolean)) {
          if (p === '..') stack.pop()
          else stack.push(p)
        }
        return '/' + stack.join('/')
      },
      mkdir: async (_sessionId, path) => {
        await delay(150)
        const parts = path.split('/').filter((p) => p && p !== '.')
        const name = parts.pop()
        if (!name) throw new Error('路径无效')
        const parent = resolveDir(parts.join('/'))
        parent[name] = { isDir: true, size: 4096, mtime: now, children: {} }
      },
      remove: async (_sessionId, path, isDir) => {
        await delay(150)
        const parts = path.split('/').filter((p) => p && p !== '.')
        const name = parts.pop()
        if (!name) throw new Error('路径无效')
        const parent = resolveDir(parts.join('/'))
        const node = parent[name]
        if (!node) throw new Error('文件不存在')
        // 与主进程行为一致：目录递归删除（delete 整个子树）
        void isDir
        delete parent[name]
      },
      rename: async (_sessionId, oldPath, newPath) => {
        await delay(150)
        const parts = oldPath.split('/').filter((p) => p && p !== '.')
        const oldName = parts.pop()
        const newName = newPath.split('/').pop()
        if (!oldName || !newName) throw new Error('路径无效')
        const parent = resolveDir(parts.join('/'))
        const node = parent[oldName]
        if (!node) throw new Error('文件不存在')
        parent[newName] = node
        delete parent[oldName]
      },
      upload: async (sessionId, localPaths, remoteDir) => {
        const created = await mockEnqueue(
          sessionId,
          'upload',
          localPaths.map((p) => ({ label: p.split('/').pop() || p }))
        )
        // 任务入队后同步落假 FS（文件夹上传按相对路径逐层建目录，对齐主进程递归）
        for (const p of localPaths) {
          const parts = p.split('/').filter((s) => s && s !== '.')
          const name = parts.pop()
          if (!name) continue
          let dir = resolveDir(remoteDir)
          for (const seg of parts) {
            const cur = dir[seg]
            if (!cur || !cur.isDir || !cur.children) {
              dir[seg] = { isDir: true, size: 4096, mtime: now, children: {} }
            }
            dir = dir[seg].children as Record<string, MockNode>
          }
          dir[name] = { isDir: false, size: 102400, mtime: now }
        }
        await mockWaitTasks(created.map((t) => t.id))
      },
      download: async (sessionId, remotePath) => {
        const name = remotePath.split('/').pop() || remotePath
        const created = await mockEnqueue(sessionId, 'download', [{ label: name }])
        await mockWaitTasks(created.map((t) => t.id))
        return '/mock/downloads/' + name
      },
      cancel: async () => {},
      onProgress: (sessionId, cb) => {
        let set = progressListeners.get(sessionId)
        if (!set) {
          set = new Set()
          progressListeners.set(sessionId, set)
        }
        set.add(cb)
        return () => {
          set.delete(cb)
        }
      },
      // 传输队列（与主进程行为对齐）
      enqueueUpload: async (sessionId, localPaths, remoteDir) => {
        void remoteDir
        return mockEnqueue(
          sessionId,
          'upload',
          localPaths.map((p) => ({ label: p.split('/').pop() || p }))
        )
      },
      enqueueDownload: async (sessionId, remotePath, localDest) => {
        void localDest
        const name = remotePath.split('/').pop() || remotePath
        return mockEnqueue(sessionId, 'download', [{ label: name }])
      },
      listTasks: async () =>
        mockTasks.map((t) => ({ ...t, speed: undefined }) as SftpTask),
      pauseTask: async (id) => {
        const t = mockTasks.find((x) => x.id === id)
        if (t && (t.status === 'queued' || t.status === 'running')) t.status = 'paused'
        mockEmitTasks()
      },
      resumeTask: async (id) => {
        const t = mockTasks.find((x) => x.id === id)
        if (t && t.status === 'paused') t.status = 'queued'
        mockEmitTasks()
        void mockPump()
      },
      cancelTask: async (id) => {
        const t = mockTasks.find((x) => x.id === id)
        if (t && t.status !== 'done' && t.status !== 'cancelled') t.status = 'cancelled'
        mockEmitTasks()
      },
      clearFinishedTasks: async () => {
        for (let i = mockTasks.length - 1; i >= 0; i--) {
          const s = mockTasks[i].status
          if (s === 'done' || s === 'error' || s === 'cancelled') mockTasks.splice(i, 1)
        }
        mockEmitTasks()
      },
      // mock：无系统保存框，固定假路径
      pickSavePath: async (defaultName) => '/mock/downloads/' + defaultName,
      // mock 无 dialog：记录到 window 供 GUI 断言，返回模拟目录
      pickDirectory: async () => {
        const w = window as unknown as { __mockPickedDir?: string }
        w.__mockPickedDir = '/mock/downloads'
        return '/mock/downloads'
      },
      onTasks: (cb) => {
        mockTaskListeners.add(cb)
        return () => {
          mockTaskListeners.delete(cb)
        }
      }
    },
  zmodem: {
    // mock：不弹保存框，直接给 token 假落盘
    begin: async (name) => ({ token: 'mock-' + name, path: '/mock/downloads/' + name }),
    chunk: async () => 0,
    end: async (token) => ({ path: token, received: 0 }),
    abort: async () => {}
  },
  sshConfig: {
    // mock：固定预览样例（一条带 ProxyJump、一条重复）
    preview: async () => ({
      hosts: [
        {
          name: 'web-prod',
          host: '192.168.1.10',
          user: 'deploy',
          port: 22,
          identityFile: '/mock/.ssh/id_rsa',
          duplicate: false
        },
        {
          name: 'db-internal',
          host: '10.0.2.5',
          user: 'root',
          port: 2222,
          proxyJump: 'web-prod',
          duplicate: false
        },
        {
          name: 'Ubuntu 生产机',
          host: '10.0.0.8',
          user: 'root',
          port: 22,
          duplicate: true
        }
      ],
      path: '/mock/.ssh/config'
    }),
    import: async (hosts) => {
      const d = load()
      const ids = new Map<string, string>()
      let imported = 0
      for (const h of hosts) {
        if (h.duplicate) continue
        if (ids.has(h.name)) continue
        let jumpHostId: string | null = null
        if (h.proxyJump) {
          const jumpHost = hosts.find((x) => x.name === h.proxyJump)
          if (jumpHost && ids.has(jumpHost.name)) jumpHostId = ids.get(jumpHost.name)!
        }
        const full: SSHConnection = {
          ...({
            name: h.name,
            groupId: null,
            host: h.host,
            port: h.port,
            authType: h.identityFile ? 'privateKey' : 'password',
            privateKeyPath: h.identityFile,
            username: h.user || 'root',
            jumpHostId,
            remark: '导入自 ~/.ssh/config'
          } as Omit<SSHConnection, 'id' | 'createdAt'>),
          id: crypto.randomUUID(),
          createdAt: Date.now()
        }
        d.connections.push(full)
        ids.set(h.name, full.id)
        imported++
      }
      save(d)
      return { imported }
    }
  }
}
}
