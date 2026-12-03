// zmodem.js 0.1.10 用到的 API 面（官方无类型，手写声明）
declare module 'zmodem.js' {
  export interface ZmodemDetection {
    // 注意：Detection 无公开 type，方向以 confirm() 返回的 zsession.type 为准
    confirm(): ZmodemSession
    deny(): void
  }

  export interface ZmodemXferDetails {
    name: string
    size: number
    mtime: number | Date
    files_remaining?: number
    bytes_remaining?: number
  }

  export interface ZmodemXfer {
    get_details(): ZmodemXferDetails
    get_offset(): number
    /** on_input 传函数 = 流式模式，不攒 payload（内存上限关键） */
    accept(opts?: { on_input?: (payload: number[]) => void; offset?: number }): Promise<void>
    skip(): void
    on(evt: string, cb: (arg?: unknown) => void): void
    send(chunk: Uint8Array | number[]): void
    end(chunk?: Uint8Array | number[]): Promise<void>
  }

  export interface ZmodemSession {
    type: 'send' | 'receive'
    /** 仅 receive 会话需要；send 会话直接 send_offer */
    start(): void
    on(evt: string, cb: (arg?: unknown) => void): void
    send_offer(params: Record<string, unknown>): Promise<ZmodemXfer | undefined>
    close(): Promise<void>
    abort(): void
    has_ended(): boolean
  }

  export interface ZmodemSentryOptions {
    to_terminal(octets: Uint8Array): void
    sender(octets: number[]): void
    on_detect(d: ZmodemDetection): void
    on_retract(): void
  }

  export interface ZmodemSentry {
    consume(input: Uint8Array | number[]): void
  }

  const Zmodem: {
    Sentry: new (opts: ZmodemSentryOptions) => ZmodemSentry
  }
  export default Zmodem
}
