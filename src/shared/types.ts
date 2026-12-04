// 主进程与渲染进程共享的类型定义

export type AuthType = 'password' | 'privateKey'

export type ProxyConfig = {
  type: 'socks5' | 'http'
  host: string
  port: number
  username?: string
  password?: string
}

/** 磁盘分区信息（df -hP 采集，只保留真实块设备挂载点） */
export interface SysInfoPartition {
  fs: string     // 设备名，如 /dev/vda1
  mount: string  // 挂载点，如 /
  size: string   // 如 '39G'
  used: string   // 如 '8.2G'
  usePct: number // 使用率百分比 0-100
}

export interface SSHConnection {
  id: string
  name: string
  groupId: string | null
  host: string
  port: number
  authType: AuthType
  username: string
  password?: string
  privateKeyPath?: string
  passphrase?: string
  remark?: string
  timeout?: number // 毫秒
  heartbeat?: number // 毫秒
  favorite?: boolean
  lastConnectedAt?: number
  lastLatency?: number | null // 最近一次测延迟结果（毫秒），null 表示上次失败/未测
  /** 跳板机：另一个已保存连接的 id（与 proxy 互斥，只支持一级） */
  jumpHostId?: string | null
  /** 代理设置（与跳板机互斥） */
  proxy?: ProxyConfig | null
  /** 连接初始化脚本：shell 就绪后逐行自动执行（仅模拟输入，不校验结果） */
  initScript?: {
    enabled: boolean
    content: string // 多行文本，每行一条命令
  } | null
  sysInfo?: {
    os: string        // 如 'Ubuntu 22.04'
    cpuCores: number  // 如 8
    memTotal: string  // 如 '15G'
    diskTotal: string // 如 '39G'
    // —— v1.4.0 实时化新增（旧记录无这些字段，详情卡按缺失降级显示）——
    cpuUsage?: number | null  // CPU 使用率百分比 0-100，null=采样失败
    memUsed?: string          // 如 '6.2G'
    memUsage?: number | null  // 内存使用率百分比 0-100
    uptime?: string           // 如 '3 天 2 小时'
    partitions?: SysInfoPartition[]
    collectedAt: number
  } | null
  createdAt: number
}

export interface ConnectionGroup {
  id: string
  name: string
  createdAt: number
}

export interface ConnectResult {
  sessionId: string
}

// 终端输出块：真实链路透传二进制（多字节 UTF-8 字符可能被 chunk 边界切断，
// 由 xterm 内部做增量解码），mock 链路为字符串
export type TerminalChunk = string | Uint8Array

export interface TestResult {
  ok: boolean
  latency?: number
  error?: string
}

export interface SftpFileEntry {
  name: string
  isDir: boolean
  size: number
  mtime: number // 秒级时间戳
}

export interface SftpProgress {
  file: string
  percent: number // 0-100
  done: boolean
  error?: string
}

// SFTP 传输队列任务（v0.9.0）
export interface SftpTask {
  id: string
  sessionId: string
  kind: 'upload' | 'download'
  /** 列表展示名（目录名或文件名） */
  label: string
  /** 当前正在传的文件名（递归时逐文件更新） */
  file: string
  percent: number // 0-100
  status: 'queued' | 'running' | 'paused' | 'done' | 'error' | 'cancelled'
  error?: string
  createdAt: number
}

// ssh config 导入预览条目（v1.0.0）
export interface SshConfigHost {
  /** Host 别名（作连接名） */
  name: string
  /** HostName，缺省用 name */
  host: string
  user?: string
  port: number
  identityFile?: string
  proxyJump?: string
  /** 已存在相同 host+port+user 的连接 */
  duplicate: boolean
}

// preload 暴露给渲染进程的 API 形状
export interface EasyShellApi {
  platform: string
  /** 把渲染层 File 对象解析为本地绝对路径（Electron webUtils；浏览器 mock 恒为空串） */
  filePathForFile(file: File): string
  clipboard: {
    /** Electron 45 起 clipboard API 异步化；mock 恒为空串 */
    read(): Promise<string>
    write(text: string): void
  }
  sessionLog: {
    /** 会话日志落盘开关（设置变更时同步主进程，对已开会话即时生效） */
    setEnabled(v: boolean): void
    /** 在系统文件管理器中打开日志目录 */
    openDir(): void
  }
  connections: {
    list(): Promise<SSHConnection[]>
    create(conn: Omit<SSHConnection, 'id' | 'createdAt'>): Promise<SSHConnection>
    update(id: string, patch: Partial<SSHConnection>): Promise<SSHConnection | null>
    remove(id: string): Promise<void>
    /** v1.5.0 导出备份（dialog 选路径写 JSON）；includeSecrets=false 剔除敏感字段 */
    exportBackup(includeSecrets: boolean): Promise<
      | { ok: true; path: string; connections: number; groups: number; includeSecrets: boolean }
      | { ok: false; canceled: true }
      | { ok: false; error: string }
    >
    /** v1.5.0 导入备份（dialog 选文件，合并导入按 id 去重） */
    importBackup(): Promise<
      | { ok: true; imported: number; skipped: number; groupsImported: number }
      | { ok: false; canceled: true }
      | { ok: false; error: string }
    >
  }
  groups: {
    list(): Promise<ConnectionGroup[]>
    create(name: string): Promise<ConnectionGroup>
    remove(id: string): Promise<void>
  }
  ssh: {
    connect(
      connectionId: string,
      cols?: number,
      rows?: number,
      opts?: { ackHostKeyChange?: boolean }
    ): Promise<ConnectResult>
    input(sessionId: string, data: string): void
    /** ZMODEM 帧流二进制上行 */
    inputBinary(sessionId: string, data: Uint8Array): void
    resize(sessionId: string, cols: number, rows: number): void
    disconnect(sessionId: string): void
    test(conn: Partial<SSHConnection>): Promise<TestResult>
    collectInfo(connectionId: string): Promise<{ ok: boolean; error?: string }>
    onConnectionsChanged(cb: () => void): () => void
    onOutput(sessionId: string, cb: (data: TerminalChunk) => void): () => void
    onClosed(sessionId: string, cb: () => void): () => void
  }
  sftp: {
    open(sessionId: string): Promise<void>
    close(sessionId: string): Promise<void>
    /** 传输限速（KB/s，0 = 不限速）；设置变更时同步主进程 */
    setSpeedLimit(kb: number): void
    list(sessionId: string, path: string): Promise<SftpFileEntry[]>
    /** 服务端展开路径为绝对路径（'.' → 家目录），用于终端目录跟随 */
    realpath(sessionId: string, path: string): Promise<string>
    mkdir(sessionId: string, path: string): Promise<void>
    remove(sessionId: string, path: string, isDir: boolean): Promise<void>
    rename(sessionId: string, oldPath: string, newPath: string): Promise<void>
    upload(sessionId: string, localPaths: string[], remoteDir: string): Promise<void>
    download(sessionId: string, remotePath: string, defaultName: string): Promise<string | null>
    cancel(sessionId: string): Promise<void>
    onProgress(sessionId: string, cb: (p: SftpProgress) => void): () => void
    // 传输队列
    enqueueUpload(
      sessionId: string,
      localPaths: string[],
      remoteDir: string
    ): Promise<SftpTask[]>
    enqueueDownload(
      sessionId: string,
      remotePath: string,
      localDest: string
    ): Promise<SftpTask[]>
    listTasks(): Promise<SftpTask[]>
    pauseTask(id: string): Promise<void>
    resumeTask(id: string): Promise<void>
    cancelTask(id: string): Promise<void>
    clearFinishedTasks(): Promise<void>
    /** 弹保存框选路径（不启动传输）；取消返回 null。配合 enqueueDownload 使用 */
    pickSavePath(defaultName: string): Promise<string | null>
    /** v1.6.0 批量下载选目标目录（取消返回 null） */
    pickDirectory(): Promise<string | null>
    onTasks(cb: (tasks: SftpTask[]) => void): () => void
  }
  sshConfig: {
    /** 读 ~/.ssh/config 生成导入预览（文件不存在时 hosts 为空） */
    preview(): Promise<{ hosts: SshConfigHost[]; path: string }>
    /** 导入选中的 hosts（ProxyJump 映射为跳板连接），返回导入数 */
    import(hosts: SshConfigHost[]): Promise<{ imported: number }>
  }
  zmodem: {
    /** sz 收到 offer：弹保存框开落盘流，取消返回 null */
    begin(name: string): Promise<{ token: string; path: string } | null>
    /** 逐块落盘，返回累计字节数 */
    chunk(token: string, data: Uint8Array): Promise<number>
    /** 单文件收完，返回落盘信息 */
    end(token: string): Promise<{ path: string; received: number } | null>
    /** 取消：丢弃半截文件 */
    abort(token: string): Promise<void>
  }
}
