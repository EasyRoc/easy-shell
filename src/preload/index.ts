import {
  contextBridge,
  clipboard,
  ipcRenderer,
  webUtils,
  IpcRendererEvent
} from 'electron'
import type {
  EasyShellApi,
  SSHConnection,
  SftpProgress,
  SftpTask
} from '../shared/types'

const api: EasyShellApi = {
  platform: process.platform,
  filePathForFile: (file: File) => webUtils.getPathForFile(file),
  clipboard: {
    read: () => clipboard.readText(),
    write: (text: string) => clipboard.writeText(text)
  },
  sessionLog: {
    setEnabled: (v: boolean) => ipcRenderer.send('sessionLog:setEnabled', v),
    openDir: () => ipcRenderer.invoke('sessionLog:openDir')
  },
  connections: {
    list: () => ipcRenderer.invoke('connections:list'),
    create: (conn) => ipcRenderer.invoke('connections:create', conn),
    update: (id, patch) => ipcRenderer.invoke('connections:update', id, patch),
    remove: (id) => ipcRenderer.invoke('connections:remove', id),
    exportBackup: (includeSecrets) =>
      ipcRenderer.invoke('connections:export', includeSecrets),
    importBackup: () => ipcRenderer.invoke('connections:import')
  },
  groups: {
    list: () => ipcRenderer.invoke('groups:list'),
    create: (name) => ipcRenderer.invoke('groups:create', name),
    remove: (id) => ipcRenderer.invoke('groups:remove', id)
  },
  ssh: {
    connect: (connectionId: string, cols?: number, rows?: number, opts?: { ackHostKeyChange?: boolean }) =>
      ipcRenderer.invoke('ssh:connect', connectionId, cols ?? 80, rows ?? 24, opts),
    input: (sessionId, data) => ipcRenderer.send('ssh:input', sessionId, data),
    inputBinary: (sessionId, data) =>
      ipcRenderer.invoke('ssh:inputBinary', sessionId, data),
    resize: (sessionId, cols, rows) =>
      ipcRenderer.send('ssh:resize', sessionId, cols, rows),
    disconnect: (sessionId) => ipcRenderer.send('ssh:disconnect', sessionId),
    test: (conn: Partial<SSHConnection>) =>
      ipcRenderer.invoke('ssh:test', conn),
    collectInfo: (connectionId) =>
      ipcRenderer.invoke('ssh:collectInfo', connectionId),
    onConnectionsChanged: (cb) => {
      const listener = (): void => cb()
      ipcRenderer.on('connections:changed', listener)
      return () => ipcRenderer.removeListener('connections:changed', listener)
    },
    onOutput: (sessionId, cb) => {
      const channel = `ssh:output:${sessionId}`
      const listener = (_e: IpcRendererEvent, data: string): void => cb(data)
      ipcRenderer.on(channel, listener)
      return () => ipcRenderer.removeListener(channel, listener)
    },
    onClosed: (sessionId, cb) => {
      const channel = `ssh:closed:${sessionId}`
      const listener = (): void => cb()
      ipcRenderer.on(channel, listener)
      return () => ipcRenderer.removeListener(channel, listener)
    }
  },
  sftp: {
    open: (sessionId) => ipcRenderer.invoke('sftp:open', sessionId),
    close: (sessionId) => ipcRenderer.invoke('sftp:close', sessionId),
    setSpeedLimit: (kb: number) => ipcRenderer.send('sftp:setSpeedLimit', kb),
    list: (sessionId, path) => ipcRenderer.invoke('sftp:list', sessionId, path),
    realpath: (sessionId, path) =>
      ipcRenderer.invoke('sftp:realpath', sessionId, path),
    mkdir: (sessionId, path) =>
      ipcRenderer.invoke('sftp:mkdir', sessionId, path),
    remove: (sessionId, path, isDir) =>
      ipcRenderer.invoke('sftp:remove', sessionId, path, isDir),
    rename: (sessionId, oldPath, newPath) =>
      ipcRenderer.invoke('sftp:rename', sessionId, oldPath, newPath),
    upload: (sessionId, localPaths, remoteDir) =>
      ipcRenderer.invoke('sftp:upload', sessionId, localPaths, remoteDir),
    download: (sessionId, remotePath, defaultName) =>
      ipcRenderer.invoke('sftp:download', sessionId, remotePath, defaultName),
    cancel: (sessionId) => ipcRenderer.invoke('sftp:cancel', sessionId),
    onProgress: (sessionId, cb) => {
      const channel = `sftp:progress:${sessionId}`
      const listener = (_e: IpcRendererEvent, p: SftpProgress): void => cb(p)
      ipcRenderer.on(channel, listener)
      return () => ipcRenderer.removeListener(channel, listener)
    },
    enqueueUpload: (sessionId, localPaths, remoteDir) =>
      ipcRenderer.invoke('sftp:enqueueUpload', sessionId, localPaths, remoteDir),
    enqueueDownload: (sessionId, remotePath, localDest) =>
      ipcRenderer.invoke('sftp:enqueueDownload', sessionId, remotePath, localDest),
    listTasks: () => ipcRenderer.invoke('sftp:listTasks'),
    pauseTask: (id) => ipcRenderer.invoke('sftp:pauseTask', id),
    resumeTask: (id) => ipcRenderer.invoke('sftp:resumeTask', id),
    cancelTask: (id) => ipcRenderer.invoke('sftp:cancelTask', id),
    clearFinishedTasks: () => ipcRenderer.invoke('sftp:clearFinishedTasks'),
    pickSavePath: (defaultName) =>
      ipcRenderer.invoke('sftp:pickSavePath', defaultName),
    pickDirectory: () => ipcRenderer.invoke('sftp:pickDirectory'),
    onTasks: (cb) => {
      const listener = (_e: IpcRendererEvent, tasks: SftpTask[]): void => cb(tasks)
      ipcRenderer.on('sftp:tasks', listener)
      return () => ipcRenderer.removeListener('sftp:tasks', listener)
    }
  },
  zmodem: {
    begin: (name) => ipcRenderer.invoke('zmodem:begin', name),
    chunk: (token, data) => ipcRenderer.invoke('zmodem:chunk', token, data),
    end: (token) => ipcRenderer.invoke('zmodem:end', token),
    abort: (token) => ipcRenderer.invoke('zmodem:abort', token)
  },
  sshConfig: {
    preview: () => ipcRenderer.invoke('sshconfig:preview'),
    import: (hosts) => ipcRenderer.invoke('sshconfig:import', hosts)
  }
}

contextBridge.exposeInMainWorld('easyShell', api)