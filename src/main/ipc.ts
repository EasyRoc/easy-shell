import { ipcMain, BrowserWindow, dialog, app, shell } from 'electron'
import * as store from './store'
import * as ssh from './sshManager'
import * as sftp from './sftpManager'
import * as sysInfo from './sysInfoCollector'
import * as sshConfig from './sshConfigImporter'
import * as sessionLog from './sessionLogManager'
import { registerZmodemIpc } from './zmodemManager'
import * as fs from 'fs'
import type { SSHConnection } from '../shared/types'

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  // ZMODEM sz 接收落盘通道
  registerZmodemIpc(getWindow)
  // 会话日志：生产目录注入 userData/session-logs，输出流经 sshManager 的挂钩写入
  sessionLog.__setDeps({
    rootDir: () => app.getPath('userData') + '/session-logs'
  })
  ssh.setLogSinks(sessionLog.append, sessionLog.close)
  ipcMain.on('sessionLog:setEnabled', (_e, v: boolean) => sessionLog.setEnabled(!!v))
  ipcMain.handle('sessionLog:openDir', async () => {
    const dir = app.getPath('userData') + '/session-logs'
    // 目录可能还不存在（未写过日志）：建好再打开
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
  })
  // SSH 输出/关闭事件推给渲染进程
  ssh.setSinks(
    (sessionId, data) => {
      getWindow()?.webContents.send(`ssh:output:${sessionId}`, data)
    },
    (sessionId) => {
      getWindow()?.webContents.send(`ssh:closed:${sessionId}`)
    }
  )

  // SFTP 进度推给渲染进程
  sftp.setProgressSink((sessionId, p) => {
    getWindow()?.webContents.send(`sftp:progress:${sessionId}`, p)
  })

  // SFTP 传输队列状态推给渲染进程
  sftp.setTaskSink((tasks) => {
    getWindow()?.webContents.send('sftp:tasks', tasks)
  })

  // TOFU 主机指纹校验（store 作为指纹存取实现）
  ssh.setHostKeyVerifier(store)

  // 传输限速（KB/s，0 = 不限）
  ipcMain.on('sftp:setSpeedLimit', (_e, kb: number) => sftp.setSpeedLimit(Number(kb) || 0))

  // ---------- 连接 CRUD ----------
  ipcMain.handle('connections:list', () => store.listConnections())
  ipcMain.handle(
    'connections:create',
    (_e, conn: Omit<SSHConnection, 'id' | 'createdAt'>) =>
      store.createConnection(conn)
  )
  ipcMain.handle(
    'connections:update',
    (_e, id: string, patch: Partial<SSHConnection>) =>
      store.updateConnection(id, patch)
  )
  ipcMain.handle('connections:remove', (_e, id: string) =>
    store.removeConnection(id)
  )

  // ---------- v1.5.0 导出 / 导入备份 ----------
  // 导出：save dialog 选路径 → 明文 JSON 写盘（includeSecrets=false 剔除密码/私钥）
  ipcMain.handle(
    'connections:export',
    async (_e, includeSecrets: boolean) => {
      const win = getWindow()
      const r = await dialog.showSaveDialog(win!, {
        title: '导出连接备份',
        defaultPath: `easy-shell-connections-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (r.canceled || !r.filePath) return { ok: false, canceled: true }
      try {
        const payload = store.buildExportPayload(!!includeSecrets)
        fs.writeFileSync(r.filePath, JSON.stringify(payload, null, 2), 'utf-8')
        return {
          ok: true,
          path: r.filePath,
          connections: payload.connections.length,
          groups: payload.groups.length,
          includeSecrets: !!includeSecrets
        }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    }
  )
  // 导入：open dialog 选文件 → 合并（按 id 去重，不覆盖现有数据）
  ipcMain.handle('connections:import', async () => {
    const win = getWindow()
    const r = await dialog.showOpenDialog(win!, {
      title: '导入连接备份',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (r.canceled || r.filePaths.length === 0) return { ok: false, canceled: true }
    try {
      const payload = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf-8'))
      const result = store.mergeImport(payload)
      if (result.imported > 0) getWindow()?.webContents.send('connections:changed')
      return { ok: true, ...result }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

  // ---------- 分组 ----------
  ipcMain.handle('groups:list', () => store.listGroups())
  ipcMain.handle('groups:create', (_e, name: string) => store.createGroup(name))
  ipcMain.handle('groups:remove', (_e, id: string) => store.removeGroup(id))

  // ---------- SSH ----------
  ipcMain.handle(
    'ssh:connect',
    async (
      _e,
      connectionId: string,
      cols: number,
      rows: number,
      opts?: { ackHostKeyChange?: boolean }
    ) => {
      const conn = store.getConnection(connectionId)
      if (!conn) throw new Error('连接不存在')
      // 跳板机：从已保存连接中解析（跳板自身的跳板/代理忽略，只支持一级）
      const jumpConn = conn.jumpHostId
        ? store.getConnection(conn.jumpHostId) ?? undefined
        : undefined
      if (conn.jumpHostId && !jumpConn) {
        throw new Error('跳板机连接不存在或已被删除')
      }
      const result = await ssh.connect(conn, cols, rows, jumpConn, opts)
      // 记录最近连接时间
      store.updateConnection(connectionId, { lastConnectedAt: Date.now() })
      // 系统信息 1 小时内采过则跳过（手动「刷新」走 ssh:collectInfo，不受限）
      const SYSINFO_TTL = 60 * 60 * 1000
      if (
        !conn.sysInfo ||
        Date.now() - conn.sysInfo.collectedAt > SYSINFO_TTL
      ) {
        sysInfo.collectSystemInfo(conn).then(() => {
          getWindow()?.webContents.send('connections:changed')
        })
      }
      return result
    }
  )
  ipcMain.on('ssh:input', (_e, sessionId: string, data: string) =>
    ssh.input(sessionId, data)
  )
  ipcMain.on(
    'ssh:resize',
    (_e, sessionId: string, cols: number, rows: number) =>
      ssh.resize(sessionId, cols, rows)
  )
  ipcMain.on('ssh:disconnect', (_e, sessionId: string) =>
    ssh.disconnect(sessionId)
  )
  ipcMain.handle(
    'ssh:test',
    (_e, conn: Partial<SSHConnection>) => {
      // 测试连接同路径支持跳板/代理：跳板按 id 从已保存连接解析
      const jumpConn = conn.jumpHostId
        ? store.getConnection(conn.jumpHostId) ?? undefined
        : undefined
      return ssh.testConnection(conn, jumpConn)
    }
  )
  ipcMain.handle('ssh:collectInfo', async (_e, connectionId: string) => {
    const conn = store.getConnection(connectionId)
    if (!conn) throw new Error('连接不存在')
    const result = await sysInfo.collectSystemInfo(conn)
    getWindow()?.webContents.send('connections:changed')
    return result
  })

  // ---------- SFTP ----------
  ipcMain.handle('sftp:open', async (_e, sessionId: string) => {
    const client = ssh.getClient(sessionId)
    if (!client) throw new Error('SSH 会话不存在')
    return sftp.open(sessionId, client)
  })
  ipcMain.handle('sftp:close', (_e, sessionId: string) =>
    sftp.close(sessionId)
  )
  ipcMain.handle('sftp:list', (_e, sessionId: string, path: string) =>
    sftp.list(sessionId, path)
  )
  ipcMain.handle(
    'sftp:realpath',
    (_e, sessionId: string, path: string) => sftp.realpath(sessionId, path)
  )
  ipcMain.handle('sftp:mkdir', (_e, sessionId: string, path: string) =>
    sftp.mkdir(sessionId, path)
  )
  ipcMain.handle(
    'sftp:remove',
    (_e, sessionId: string, path: string, isDir: boolean) =>
      sftp.remove(sessionId, path, isDir)
  )
  ipcMain.handle(
    'sftp:rename',
    (_e, sessionId: string, oldPath: string, newPath: string) =>
      sftp.rename(sessionId, oldPath, newPath)
  )
  ipcMain.handle(
    'sftp:upload',
    (_e, sessionId: string, localPaths: string[], remoteDir: string) =>
      sftp.upload(sessionId, localPaths, remoteDir)
  )
  ipcMain.handle(
    'sftp:download',
    async (_e, sessionId: string, remotePath: string, defaultName: string) => {
      const win = getWindow()
      if (!win) throw new Error('窗口不存在')
      const result = await dialog.showSaveDialog(win, {
        defaultPath: defaultName
      })
      if (result.canceled || !result.filePath) return null
      await sftp.download(sessionId, remotePath, result.filePath)
      return result.filePath
    }
  )
  ipcMain.handle('sftp:cancel', (_e, sessionId: string) =>
    sftp.cancel(sessionId)
  )
  // ZMODEM 帧流二进制上行
  ipcMain.handle(
    'ssh:inputBinary',
    (_e, sessionId: string, data: Uint8Array) => ssh.inputBinary(sessionId, data)
  )
  // ---------- SFTP 传输队列 ----------
  ipcMain.handle(
    'sftp:enqueueUpload',
    (_e, sessionId: string, localPaths: string[], remoteDir: string) =>
      sftp.enqueueUpload(sessionId, localPaths, remoteDir)
  )
  ipcMain.handle(
    'sftp:enqueueDownload',
    (_e, sessionId: string, remotePath: string, localDest: string) =>
      sftp.enqueueDownload(sessionId, remotePath, localDest)
  )
  ipcMain.handle('sftp:listTasks', () => sftp.listTasks())
  ipcMain.handle('sftp:pauseTask', (_e, id: string) => sftp.pauseTask(id))
  ipcMain.handle('sftp:resumeTask', (_e, id: string) => sftp.resumeTask(id))
  ipcMain.handle('sftp:cancelTask', (_e, id: string) => sftp.cancelTask(id))
  ipcMain.handle('sftp:clearFinishedTasks', () => sftp.clearFinishedTasks())
  // 队列化下载：先选保存路径（不启动传输），路径入 enqueueDownload
  ipcMain.handle('sftp:pickSavePath', async (_e, defaultName: string) => {
    const win = getWindow()
    if (!win) throw new Error('窗口不存在')
    const result = await dialog.showSaveDialog(win, { defaultPath: defaultName })
    return result.canceled || !result.filePath ? null : result.filePath
  })
  // v1.6.0 批量下载：选一次目标目录
  ipcMain.handle('sftp:pickDirectory', async () => {
    const win = getWindow()
    if (!win) throw new Error('窗口不存在')
    const result = await dialog.showOpenDialog(win, {
      title: '选择保存目录',
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]
  })
  // ---------- ssh config 导入 ----------
  ipcMain.handle('sshconfig:preview', () => sshConfig.readSshConfig())
  ipcMain.handle(
    'sshconfig:import',
    (_e, hosts: import('../shared/types').SshConfigHost[]) =>
      sshConfig.importHosts(hosts)
  )
}
