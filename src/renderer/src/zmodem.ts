// v0.9.0 ZMODEM rz/sz：渲染层 sentry 挂在 xterm 与 SSH 数据流之间。
// - 下行：SSH 输出先过 sentry（非 ZMODEM 数据透传到终端，ZMODEM 帧被拦截）
// - 上行：ZMODEM 会话期间帧走 sender（二进制通道），普通键入被抑制，会话结束恢复
// - sz（收）：offer → 保存框 → accept({ on_input }) 流式逐块落盘（不攒 payload，内存峰值≈单块 8KB）
// - rz（发）：右键菜单选文件 → 自动敲 rz 命令 → send_offer → File.slice 1MB 分块发送
import Zmodem from 'zmodem.js'
import type { Terminal } from '@xterm/xterm'
import type { ZmodemDetection, ZmodemSentry, ZmodemSession, ZmodemXfer } from 'zmodem.js'
import { api } from './api'

// 传输浮层给 React 的状态
export interface ZmodemUi {
  phase: 'transfer' | 'done' | 'error'
  type?: 'send' | 'receive'
  file: string
  percent: number
  message?: string
  /** v1.4.0 批次上下文：当前第 batchIndex 个（batchTotal=0 表示总数未知，如 sz 接收） */
  batchIndex?: number
  batchTotal?: number
  /** 批次结束的汇总文案（多文件收/发完成时） */
  batchSummary?: string
}

const UPLOAD_CHUNK_SIZE = 1024 * 1024 // 1MB/块：File.slice 流式读，不整读进内存

export class ZmodemHandler {
  private sentry: ZmodemSentry
  private session: ZmodemSession | null = null
  private pendingFiles: File[] | null = null
  // 未 end 的落盘 token：用户取消时统一 abort 丢弃半截文件
  private sinks = new Set<string>()
  // 终态提示 3 秒后自动清
  private uiTimer: ReturnType<typeof setTimeout> | null = null
  // v1.4.0 批次进度：一次 ZMODEM 会话内的多文件计数（batchTotal=0 表示总数未知）
  private batchIndex = 0
  private batchTotal = 0
  private batchFailed = 0
  // 发送路径已自行弹过汇总时，session_end 不再重复弹
  private summarized = false

  active = false

  constructor(
    private sessionId: string,
    private term: Terminal,
    private onUi: (ui: ZmodemUi | null) => void
  ) {
    this.sentry = new Zmodem.Sentry({
      to_terminal: (octets) => {
        this.term.write(octets as unknown as Uint8Array)
      },
      sender: (octets) => {
        api.ssh.inputBinary(this.sessionId, new Uint8Array(octets))
      },
      on_detect: (d) => {
        void this.handleDetect(d)
      },
      on_retract: () => {}
    })
  }

  /** SSH 下行数据入口（替代直接 term.write） */
  consume(bytes: Uint8Array): void {
    this.sentry.consume(bytes)
  }

  /** 右键菜单「ZMODEM 上传」：手势内选好文件，随后自动敲 rz 命令 */
  pickAndUpload(): void {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.onchange = () => {
      const files = Array.from(input.files ?? [])
      if (files.length === 0) return
      this.pendingFiles = files
      // 远端需装 lrzsz；没装时终端会显示 command not found，属正常反馈
      api.ssh.input(this.sessionId, 'rz\r')
    }
    input.click()
  }

  /** 用户点浮层取消 */
  cancel(): void {
    for (const token of this.sinks) void api.zmodem.abort(token)
    this.sinks.clear()
    try {
      this.session?.abort()
    } catch {
      /* 会话可能已结束 */
    }
    this.session = null
    this.active = false
    this.emitUi(null)
  }

  private emitUi(ui: ZmodemUi | null): void {
    if (this.uiTimer) {
      clearTimeout(this.uiTimer)
      this.uiTimer = null
    }
    if (ui && ui.phase !== 'transfer') {
      this.uiTimer = setTimeout(() => this.onUi(null), 3000)
    }
    this.onUi(ui)
  }

  private async handleDetect(d: ZmodemDetection): Promise<void> {
    const zsession = d.confirm()
    this.session = zsession
    this.active = true
    this.batchIndex = 0
    this.batchTotal = 0
    this.batchFailed = 0
    this.summarized = false
    zsession.on('session_end', () => {
      this.session = null
      this.active = false
      // 多文件批次：结束时给汇总（3s 自动清）；单文件维持原行为直接清
      if (this.batchIndex > 1 && !this.summarized) {
        const failed = this.batchFailed
        this.emitUi({
          phase: failed > 0 ? 'error' : 'done',
          file: '',
          percent: 100,
          batchSummary: `共 ${this.batchIndex} 个文件${
            failed > 0 ? `，${failed} 个失败` : ''
          }`
        })
      } else {
        this.emitUi(null)
      }
    })

    if (zsession.type === 'send') {
      // 对端 rz 在等我们发文件
      const files = this.pendingFiles
      this.pendingFiles = null
      if (!files || files.length === 0) {
        zsession.abort()
        this.emitUi({
          phase: 'error',
          file: '',
          percent: 0,
          message: '检测到 rz 请求：请用终端右键菜单「ZMODEM 上传（rz）」选择文件'
        })
        return
      }
      this.batchTotal = files.length
      await this.sendFiles(zsession, files)
    } else {
      // 对端 sz：我们收文件（总数未知，浮层显示「第 n 个」）
      zsession.start()
      zsession.on('offer', (xfer) => {
        void this.handleOffer(xfer as ZmodemXfer)
      })
    }
  }

  // sz 收单文件：保存框 → 流式落盘 + 进度
  private async handleOffer(xfer: ZmodemXfer): Promise<void> {
    const { name, size } = xfer.get_details()
    this.batchIndex++
    const batch = { batchIndex: this.batchIndex, batchTotal: this.batchTotal }
    const begun = await api.zmodem.begin(name)
    if (!begun) {
      xfer.skip()
      return
    }
    this.sinks.add(begun.token)
    let lastPct = -1
    try {
      await xfer.accept({
        on_input: (payload) => {
          if (!payload || payload.length === 0) return
          void api.zmodem
            .chunk(begun.token, new Uint8Array(payload))
            .then((received) => {
              const pct =
                size > 0 ? Math.min(100, Math.round((received / size) * 100)) : 0
              if (pct !== lastPct) {
                lastPct = pct
                this.emitUi({
                  phase: 'transfer',
                  type: 'receive',
                  file: name,
                  percent: pct,
                  ...batch
                })
              }
            })
        }
      })
      this.sinks.delete(begun.token)
      const end = await api.zmodem.end(begun.token)
      this.emitUi({
        phase: 'done',
        file: name,
        percent: 100,
        message: `已保存 ${end?.path ?? begun.path}`,
        ...batch
      })
    } catch (e) {
      this.sinks.delete(begun.token)
      this.batchFailed++
      await api.zmodem.abort(begun.token)
      this.emitUi({
        phase: 'error',
        file: name,
        percent: 0,
        message: (e as Error).message || String(e),
        ...batch
      })
    }
  }

  // rz 发文件：send_offer → File.slice 分块读发 → 全部发完 close
  private async sendFiles(zsession: ZmodemSession, files: File[]): Promise<void> {
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        const batch = { batchIndex: i + 1, batchTotal: files.length }
        this.emitUi({
          phase: 'transfer',
          type: 'send',
          file: f.name,
          percent: 0,
          ...batch
        })
        const xfer = await zsession.send_offer({
          name: f.name,
          size: f.size,
          mtime: new Date(f.lastModified),
          files_remaining: files.length - i,
          bytes_remaining: files.slice(i).reduce((s, x) => s + x.size, 0)
        })
        if (!xfer) {
          this.batchFailed++ // 对端 skip
          continue
        }
        let offset = 0
        // 空文件也要 end 一次收尾
        do {
          const buf = new Uint8Array(
            await f.slice(offset, offset + UPLOAD_CHUNK_SIZE).arrayBuffer()
          )
          const isLast = offset + buf.length >= f.size
          if (isLast) await xfer.end(buf)
          else xfer.send(buf)
          offset += buf.length
          this.emitUi({
            phase: 'transfer',
            type: 'send',
            file: f.name,
            percent: Math.min(100, Math.round((offset / Math.max(f.size, 1)) * 100)),
            ...batch
          })
        } while (offset < f.size)
      }
      await zsession.close()
      this.summarized = true
      this.emitUi({
        phase: 'done',
        file: '',
        percent: 100,
        message: `已发送 ${files.length} 个文件`,
        batchSummary: `已发送 ${files.length} 个文件`
      })
    } catch (e) {
      this.emitUi({
        phase: 'error',
        file: '',
        percent: 0,
        message: (e as Error).message || String(e)
      })
    }
  }
}
