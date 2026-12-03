import { Client, ConnectConfig } from 'ssh2'
import { SocksClient } from 'socks'
import net from 'net'
import stream from 'stream'
import fs from 'fs'
import crypto from 'crypto'
import type { SSHConnection, ProxyConfig, TestResult } from '../shared/types'

interface Session {
  id: string
  connectionId: string
  /** 连接名快照（日志文件名用；重命名不影响已开会话） */
  connName: string
  client: Client
  stream: NodeJS.ReadWriteStream | null
}

interface PooledConnection {
  client: Client
  sessionIds: Set<string>
  ready: boolean
  readyPromise: Promise<void>
}

const sessions = new Map<string, Session>()
const pools = new Map<string, PooledConnection>()

// TOFU 主机指纹存取由 ipc 层注入（store 实现，接口名与 store 导出对齐），sshManager 保持纯连接层
export interface HostKeyVerifier {
  getHostFingerprint(host: string, port: number): string | null
  setHostFingerprint(host: string, port: number, fp: string): void
}

let hostKeyVerifier: HostKeyVerifier | null = null

export function setHostKeyVerifier(v: HostKeyVerifier | null): void {
  hostKeyVerifier = v
}

export interface ConnectOptions {
  /** 指纹变更确认后重连：直接更新记录的指纹并放行 */
  ackHostKeyChange?: boolean
}

// 输出/关闭回调由 ipc 层注入，用来把数据推给渲染进程。
// 输出透传原始字节：按 chunk 独立 toString 会把跨 chunk 的多字节 UTF-8 字符解成乱码
let outputSink: (sessionId: string, data: Uint8Array) => void = () => {}
let closeSink: (sessionId: string) => void = () => {}

export function setSinks(
  onOutput: (sessionId: string, data: Uint8Array) => void,
  onClosed: (sessionId: string) => void
): void {
  outputSink = onOutput
  closeSink = onClosed
}

// 会话日志挂钩（提案 1.2-8）：由 ipc 层注入 sessionLogManager 实现，sshManager 保持纯连接层
let logAppendSink: (sessionId: string, connName: string, data: Uint8Array) => void = () => {}
let logCloseSink: (sessionId: string) => void = () => {}

export function setLogSinks(
  onAppend: (sessionId: string, connName: string, data: Uint8Array) => void,
  onClose: (sessionId: string) => void
): void {
  logAppendSink = onAppend
  logCloseSink = onClose
}

export function buildConfig(
  conn: SSHConnection,
  sock?: stream.Duplex
): ConnectConfig {
  const cfg: ConnectConfig = {
    host: conn.host,
    port: conn.port || 22,
    username: conn.username,
    readyTimeout: conn.timeout && conn.timeout > 0 ? conn.timeout : 10000,
    keepaliveInterval:
      conn.heartbeat && conn.heartbeat > 0 ? conn.heartbeat : 5000,
    keepaliveCountMax: 3
  }
  if (sock) cfg.sock = sock
  if (conn.authType === 'privateKey' && conn.privateKeyPath) {
    const key = conn.privateKeyPath.trim()
    // 支持直接粘贴私钥内容，也支持填文件路径
    if (key.startsWith('-----BEGIN')) {
      cfg.privateKey = key
    } else {
      cfg.privateKey = fs.readFileSync(key)
    }
    if (conn.passphrase) cfg.passphrase = conn.passphrase
  } else {
    cfg.password = conn.password || ''
  }
  return cfg
}

// owner 用于校验归属：老 client 的异步 close/error 不能误杀同 id 的新建 pool
function destroyPool(connectionId: string, owner?: Client): void {
  const pool = pools.get(connectionId)
  if (!pool) return
  if (owner && pool.client !== owner) return

  for (const sessionId of [...pool.sessionIds]) {
    const s = sessions.get(sessionId)
    if (s?.stream) {
      s.stream.removeAllListeners('close')
      try {
        ;(s.stream as unknown as { close: () => void }).close()
      } catch {
        /* ignore */
      }
    }
    finalizeSession(sessionId)
  }

  try {
    pool.client.end()
  } catch {
    /* ignore */
  }
  pools.delete(connectionId)
}

// HTTP 代理 CONNECT 隧道：向代理发 CONNECT host:port，成功后 socket 即为到目标的数据通道
function httpProxyChannel(
  proxy: ProxyConfig,
  destHost: string,
  destPort: number
): Promise<stream.Duplex> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxy.port, proxy.host)
    let settled = false
    socket.setTimeout((10000), () => {
      if (!settled) {
        settled = true
        socket.destroy()
        reject(new Error('代理连接超时'))
      }
    })
    socket.once('error', (e) => {
      if (!settled) {
        settled = true
        reject(new Error(`代理连接失败: ${e.message}`))
      }
    })
    socket.once('connect', () => {
      const auth =
        proxy.username
          ? `Proxy-Authorization: Basic ${Buffer.from(`${proxy.username}:${proxy.password || ''}`).toString('base64')}\r\n`
          : ''
      socket.write(
        `CONNECT ${destHost}:${destPort} HTTP/1.1\r\nHost: ${destHost}:${destPort}\r\n${auth}\r\n`
      )
    })
    let head = ''
    const onData = (chunk: Buffer): void => {
      head += chunk.toString('latin1')
      const idx = head.indexOf('\r\n\r\n')
      if (idx === -1) return
      socket.removeListener('data', onData)
      socket.setTimeout(0)
      const statusLine = head.slice(0, head.indexOf('\r\n'))
      const code = parseInt(statusLine.split(' ')[1] || '0', 10)
      if (code >= 200 && code < 300) {
        settled = true
        // 若响应头里带了目标机首包数据（少见），先把剩余字节塞回流
        const rest = head.slice(idx + 4)
        const leftover = rest.length ? Buffer.from(rest, 'latin1') : null
        const wrapped: stream.Duplex = new stream.Duplex({
          read() {}, // push 驱动：socket data 事件喂数据
          write(chunk, _enc, cb) {
            socket.write(chunk, cb)
          }
        })
        if (leftover) wrapped.push(leftover)
        socket.on('data', (d) => wrapped.push(d))
        socket.once('close', () => wrapped.destroy())
        wrapped.on('close', () => socket.destroy())
        wrapped.on('error', () => socket.destroy())
        socket.on('error', () => wrapped.destroy())
        resolve(wrapped)
      } else {
        settled = true
        socket.destroy()
        reject(new Error(`代理连接失败: ${statusLine}`))
      }
    }
    socket.on('data', onData)
  })
}

// SOCKS5 / HTTP 代理通道
async function proxyChannel(
  proxy: ProxyConfig,
  destHost: string,
  destPort: number
): Promise<stream.Duplex> {
  if (proxy.type === 'http') {
    return httpProxyChannel(proxy, destHost, destPort)
  }
  const { socket } = await SocksClient.createConnection({
    proxy: {
      host: proxy.host,
      port: proxy.port,
      type: 5
    },
    command: 'connect',
    destination: { host: destHost, port: destPort },
    timeout: 10000
  })
  return socket
}

// 经跳板机到目标：先建立跳板 SSH（跳板自身的跳板/代理配置忽略，只支持一级），
// 再通过跳板的 forwardOut 拿到到目标机的数据通道
async function jumpForward(
  jumpConn: SSHConnection,
  destHost: string,
  destPort: number,
  opts?: ConnectOptions
): Promise<stream.Duplex> {
  const jumpClient = await acquireClient(jumpConn, undefined, opts)
  return new Promise((resolve, reject) => {
    jumpClient.forwardOut(
      destHost,
      destPort,
      destHost,
      destPort,
      (err, chan) => {
        if (err) {
          reject(new Error(`跳板机转发失败: ${err.message}`))
        } else {
          resolve(chan)
        }
      }
    )
  })
}

function acquireClient(
  conn: SSHConnection,
  jumpConn?: SSHConnection,
  opts?: ConnectOptions
): Promise<Client> {
  let pool = pools.get(conn.id)
  if (!pool) {
    const client = new Client()
    let readyResolve!: () => void
    let readyReject!: (err: Error) => void
    const readyPromise = new Promise<void>((resolve, reject) => {
      readyResolve = resolve
      readyReject = reject
    })

    // TOFU 指纹校验：首连记录、匹配放行、变更拒绝（拒绝的错误会被改写为
    // HOST_KEY_CHANGED:<oldFp>:<newFp>，渲染层据此弹中间人风险确认）
    let deniedChange: { oldFp: string; newFp: string } | null = null
    const attachVerifier = (cfg: ConnectConfig): ConnectConfig => {
      if (!hostKeyVerifier) return cfg
      cfg.hostHash = 'sha256'
      cfg.hostVerifier = ((
        fp: string,
        verify: (ok: boolean) => void
      ): void => {
        const old = hostKeyVerifier!.getHostFingerprint(conn.host, conn.port || 22)
        if (!old || old === fp) {
          if (!old) hostKeyVerifier!.setHostFingerprint(conn.host, conn.port || 22, fp)
          verify(true)
        } else if (opts?.ackHostKeyChange) {
          hostKeyVerifier!.setHostFingerprint(conn.host, conn.port || 22, fp)
          verify(true)
        } else {
          deniedChange = { oldFp: old, newFp: fp }
          verify(false)
        }
      }) as ConnectConfig['hostVerifier']
      return cfg
    }

    pool = {
      client,
      sessionIds: new Set(),
      ready: false,
      readyPromise
    }
    pools.set(conn.id, pool)

    client.once('ready', () => {
      pool!.ready = true
      readyResolve()
    })
    client.once('error', (err) => {
      if (deniedChange && err.message.includes('Host denied')) {
        readyReject(
          new Error(
            `HOST_KEY_CHANGED:${deniedChange.oldFp}:${deniedChange.newFp}`
          )
        )
      } else {
        readyReject(new Error(err.message || '连接失败'))
      }
      destroyPool(conn.id, client)
    })
    client.once('close', () => {
      destroyPool(conn.id, client)
    })

    // 跳板/代理：先拿到底层通道，再在其上建立 SSH
    const sockPromise: Promise<stream.Duplex> | null = jumpConn
      ? jumpForward(jumpConn, conn.host, conn.port || 22, opts)
      : conn.proxy
        ? proxyChannel(conn.proxy, conn.host, conn.port || 22)
        : null

    const start = async (): Promise<void> => {
      if (sockPromise) {
        const sock = await sockPromise
        // 目标连接失败/断开时同步清理底层通道
        sock.once('close', () => destroyPool(conn.id, client))
        client.connect(attachVerifier(buildConfig(conn, sock)))
      } else {
        client.connect(attachVerifier(buildConfig(conn)))
      }
    }
    start().catch((e) => {
      const err = e instanceof Error ? e : new Error(String(e))
      readyReject(err)
      destroyPool(conn.id, client)
    })
  }

  return pool.readyPromise.then(() => pool!.client)
}

export function connect(
  conn: SSHConnection,
  cols: number,
  rows: number,
  jumpConn?: SSHConnection,
  opts?: ConnectOptions
): Promise<{ sessionId: string }> {
  return new Promise((resolve, reject) => {
    const sessionId = crypto.randomUUID()

    acquireClient(conn, jumpConn, opts)
      .then((client) => {
        const pool = pools.get(conn.id)
        if (!pool) {
          return reject(new Error('连接池不存在'))
        }

        client.shell(
          { term: 'xterm-256color', cols: cols || 80, rows: rows || 24 },
          (err, stream) => {
            if (err) {
              return reject(new Error('打开终端失败: ' + err.message))
            }

            const session: Session = {
              id: sessionId,
              connectionId: conn.id,
              connName: conn.name || conn.host,
              client,
              stream
            }
            sessions.set(sessionId, session)
            pool.sessionIds.add(sessionId)

            stream.on('data', (data: Buffer) => {
              outputSink(
                sessionId,
                new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
              )
              logAppendSink(
                sessionId,
                session.connName,
                new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
              )
            })
            stream.stderr?.on('data', (data: Buffer) => {
              outputSink(
                sessionId,
                new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
              )
              logAppendSink(
                sessionId,
                session.connName,
                new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
              )
            })
            stream.on('close', () => {
              finalizeSession(sessionId)
            })
            // 初始化脚本：等提示符就绪后逐行发送（spec 2026-07-18；仅模拟输入不校验结果）
            const init = conn.initScript
            if (init?.enabled && init.content.trim()) {
              const lines = init.content
                .replace(/\r\n/g, '\n')
                .split('\n')
                .map((l) => l.trim())
                .filter((l) => l !== '')
              setTimeout(() => {
                // 发送前会话可能已断开/换流：校验归属，避免写进新会话的流
                const cur = sessions.get(sessionId)
                if (!cur || cur.stream !== stream) return
                for (const line of lines) stream.write(line + '\n')
              }, 500)
            }
            resolve({ sessionId })
          }
        )
      })
      .catch(reject)
  })
}

function finalizeSession(sessionId: string): void {
  const s = sessions.get(sessionId)
  if (!s) return

  const pool = pools.get(s.connectionId)
  cleanup(sessionId)
  closeSink(sessionId)
  logCloseSink(sessionId)

  // 只操作归属同一个 client 的 pool：老 session 晚到的 close 不能动新连接的 pool
  if (pool && pool.client === s.client) {
    pool.sessionIds.delete(sessionId)
    if (pool.sessionIds.size === 0) {
      try {
        s.client.end()
      } catch {
        /* ignore */
      }
      pools.delete(s.connectionId)
    }
  } else {
    try {
      s.client.end()
    } catch {
      /* ignore */
    }
  }
}

export function input(sessionId: string, data: string): void {
  sessions.get(sessionId)?.stream?.write(data)
}

// 二进制上行（ZMODEM 帧流）：直接写字节，不做编码转换（utf8 会破坏 >0x7f 的帧字节）
export function inputBinary(sessionId: string, data: Uint8Array): void {
  sessions
    .get(sessionId)
    ?.stream?.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
}

export function resize(sessionId: string, cols: number, rows: number): void {
  const stream = sessions.get(sessionId)?.stream
  if (stream && 'setWindow' in stream) {
    ;(stream as { setWindow: (r: number, c: number) => void }).setWindow(
      rows,
      cols
    )
  }
}

export function disconnect(sessionId: string): void {
  const s = sessions.get(sessionId)
  if (!s) return

  if (s.stream) {
    s.stream.removeAllListeners('close')
    try {
      ;(s.stream as unknown as { close: () => void }).close()
    } catch {
      /* ignore */
    }
  }
  finalizeSession(sessionId)
}

function cleanup(sessionId: string): void {
  sessions.delete(sessionId)
}

export function disconnectAll(): void {
  for (const id of [...sessions.keys()]) disconnect(id)
  pools.clear()
}

export function getClient(sessionId: string): Client | null {
  return sessions.get(sessionId)?.client ?? null
}

export function getClientByConnectionId(connectionId: string): Client | null {
  const pool = pools.get(connectionId)
  if (pool?.ready) return pool.client
  for (const s of sessions.values()) {
    if (s.connectionId === connectionId) return s.client
  }
  return null
}

// 测试连接：建连成功即断开，返回耗时（支持跳板/代理，与实际连接同路径）
export function testConnection(
  conn: Partial<SSHConnection>,
  jumpConn?: SSHConnection
): Promise<TestResult> {
  return new Promise((resolve) => {
    const start = Date.now()
    const client = new Client()
    let done = false
    const finish = (result: TestResult): void => {
      if (done) return
      done = true
      try {
        client.end()
      } catch {
        /* ignore */
      }
      resolve(result)
    }
    client.once('ready', () => {
      finish({ ok: true, latency: Date.now() - start })
    })
    client.once('error', (err) => {
      finish({ ok: false, error: err.message || '连接失败' })
    })
    const full = conn as SSHConnection
    const sockPromise: Promise<stream.Duplex> | null = jumpConn
      ? jumpForward(jumpConn, full.host, full.port || 22)
      : full.proxy
        ? proxyChannel(full.proxy, full.host, full.port || 22)
        : null
    if (sockPromise) {
      sockPromise
        .then((sock) => client.connect(buildConfig(full, sock)))
        .catch((e) => finish({ ok: false, error: e.message || String(e) }))
    } else {
      try {
        client.connect(buildConfig(full))
      } catch (e) {
        finish({ ok: false, error: e instanceof Error ? e.message : String(e) })
      }
    }
  })
}
