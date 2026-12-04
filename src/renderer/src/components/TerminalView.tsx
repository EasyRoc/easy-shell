import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { api } from '../api'
import { getCurrentTheme, useTheme } from '../theme'
import {
  DEFAULT_SETTINGS,
  getSettings,
  setSettings,
  subscribeSettings
} from '../settings'
import FilePanel from './FilePanel'
import TabContextMenu from './TabContextMenu'
import TermContextMenu from './TermContextMenu'
import ConfirmModal from './ConfirmModal'
import SnippetsModal from './SnippetsModal'
import SnippetMenu from './SnippetMenu'
import { Snippet, getSnippets, useSnippets } from '../snippets'
import { ZmodemHandler } from '../zmodem'
import type { ZmodemUi } from '../zmodem'

export interface TermSession {
  key: string
  connectionId: string
  name: string
  status: 'connecting' | 'connected' | 'closed' | 'error'
}

type SplitDirection = 'horizontal' | 'vertical'
type FocusedPane = 'primary' | 'secondary' | 'third' | 'fourth'

// sha256 hex 指纹按 4 字符分组便于人工比对（类似 OpenSSH 冒号分隔风格）
function groupFingerprint(fp: string): string {
  return (fp.match(/.{1,4}/g) ?? []).join(' ')
}

// POSIX 绝对路径归一化：处理 '.' / '..' 段
function normalizeAbs(p: string): string {
  const stack: string[] = []
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') stack.pop()
    else stack.push(seg)
  }
  return '/' + stack.join('/')
}

// 解析终端输入行是否为 cd 命令；返回目标绝对路径，null 表示不处理
// （'~' 以 realpath('.') 的家目录展开；'-' / 含 '$' 的路径无法可靠推断，跳过）
function resolveCd(
  line: string,
  cwd: string,
  home: string
): string | null {
  const m = /^\s*cd(?:\s+(\S+))?\s*(?:#.*)?$/.exec(line)
  if (!m) return null
  const arg = m[1]
  if (arg === undefined) return home
  if (arg === '-' || arg.includes('$')) return null
  const base = arg.startsWith('~') ? home + arg.slice(1) : arg
  return base.startsWith('/') ? normalizeAbs(base) : normalizeAbs(
    cwd.replace(/\/$/, '') + '/' + base
  )
}

// OSC 7 负载：file://host/path 或直接路径
function parseOsc7(data: string): string | null {
  let p = data
  if (p.startsWith('file://')) {
    try {
      p = decodeURIComponent(new URL(p).pathname)
    } catch {
      return null
    }
  }
  return p.startsWith('/') ? normalizeAbs(p) : null
}

interface SplitLayout {
  direction: SplitDirection
  ratio: number
  primaryKey: string
  secondaryKey: string
  /** v1.2.0 宫格模式：4 窗格均分（无拖拽分隔条），广播覆盖其余 3 格 */
  grid: boolean
  thirdKey?: string
  fourthKey?: string
  focusedPane: FocusedPane
}

interface Props {
  sessions: TermSession[]
  activeKey: string | null
  onSwitch: (key: string) => void
  onClose: (key: string) => void
  onBack: () => void
  onStateChange: (key: string, status: TermSession['status']) => void
  onReconnect?: (key: string) => void
  onDuplicateKey?: (key: string) => string | null
  onCloseOthers?: (key: string) => void
  onCloseAll?: () => void
  /** 标签拖拽重排（v1.3.0）：draggedKey 移到 targetKey 位置 */
  onReorderSessions?: (draggedKey: string, targetKey: string) => void
  /** v1.6.0 会话标签重命名（空值由调用方还原为默认名） */
  onRenameSession?: (key: string, name: string) => void
}

export default function TerminalView(props: Props): JSX.Element {
  const [sessionIds, setSessionIds] = useState<Record<string, string>>({})
  const [showFiles, setShowFiles] = useState(false)
  // v1.6.0 会话标签重命名编辑态
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  // 终端目录跟随：SessionPane 解析 cd 后上报路径，FilePanel 以 nonce 触发切换
  const [followTarget, setFollowTarget] = useState<{
    path: string
    nonce: number
  } | null>(null)
  const followNonce = useRef(0)
  const showFilesRef = useRef(showFiles)
  useEffect(() => {
    showFilesRef.current = showFiles
  }, [showFiles])
  // 终端侧上报的当前目录（含初值），开面板时用它同步
  const lastCwdRef = useRef<string | null>(null)
  // 终端上报 cd：开关开启且文件面板可见时才跟随
  const handleFollow = (path: string): void => {
    lastCwdRef.current = path
    if (!getSettings().sftpFollowTerminal || !showFilesRef.current) return
    followNonce.current += 1
    setFollowTarget({ path, nonce: followNonce.current })
  }
  const toggleShowFiles = (): void => {
    const next = !showFilesRef.current
    setShowFiles(next)
    if (next && lastCwdRef.current) {
      // 打开面板即同步到终端当前目录
      followNonce.current += 1
      setFollowTarget({ path: lastCwdRef.current, nonce: followNonce.current })
    }
  }
  // 命令片段发送：需确认片段先弹确认；写入当前聚焦会话
  const doSendSnippet = (s: Snippet): void => {
    const sid = focusedSessionKey ? sessionIds[focusedSessionKey] : null
    if (sid) api.ssh.input(sid, s.cmd + '\r')
  }
  const sendSnippet = (s: Snippet): void => {
    setSnippetMenu(null)
    if (s.confirm) setPendingSnippet(s)
    else doSendSnippet(s)
  }
  const [menu, setMenu] = useState<{ key: string; x: number; y: number } | null>(
    null
  )
  // 标签拖拽（v1.3.0）：拖动中的标签 key + 悬停目标
  const [dragTab, setDragTab] = useState<string | null>(null)
  const [dragOverTab, setDragOverTab] = useState<string | null>(null)
  // 命令片段：工具条下拉 / 待确认片段 / 管理弹窗
  const snippets = useSnippets()
  const [snippetMenu, setSnippetMenu] = useState<{ x: number; y: number } | null>(null)
  const [pendingSnippet, setPendingSnippet] = useState<Snippet | null>(null)
  const [showSnippetsModal, setShowSnippetsModal] = useState(false)
  // 片段下拉：点击外部关闭
  useEffect(() => {
    if (!snippetMenu) return
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node | null
      if (target instanceof Element && target.closest('.snippet-menu')) return
      if (target instanceof Element && target.closest('.snippet-entry')) return
      setSnippetMenu(null)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [snippetMenu])
  const [splitLayout, setSplitLayout] = useState<SplitLayout | null>(null)
  // 分屏广播输入：开启后任一窗格的键入同步写到所有窗格会话（批量运维）
  const [broadcast, setBroadcast] = useState(false)
  const splitRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startPos: number; startRatio: number } | null>(null)

  // 焦点窗格的会话 key（宫格含第三/四格）
  const focusedSessionKey = splitLayout
    ? (splitLayout.focusedPane === 'primary'
        ? splitLayout.primaryKey
        : splitLayout.focusedPane === 'secondary'
          ? splitLayout.secondaryKey
          : splitLayout.focusedPane === 'third'
            ? splitLayout.thirdKey
            : splitLayout.fourthKey) ?? props.activeKey
    : props.activeKey

  const activeSshId = focusedSessionKey ? sessionIds[focusedSessionKey] : null

  // 清理已关闭会话残留的 sshId 映射
  useEffect(() => {
    const alive = new Set(props.sessions.map((s) => s.key))
    setSessionIds((prev) => {
      const keys = Object.keys(prev)
      if (keys.every((k) => alive.has(k))) return prev
      const next: Record<string, string> = {}
      for (const k of keys) if (alive.has(k)) next[k] = prev[k]
      return next
    })
  }, [props.sessions])

  // 会话关闭后自动收拢分屏（宫格模式下任一格关闭即整格退出，保留焦点会话）
  useEffect(() => {
    if (!splitLayout) return
    const keys = [
      splitLayout.primaryKey,
      splitLayout.secondaryKey,
      splitLayout.thirdKey,
      splitLayout.fourthKey
    ].filter((k): k is string => !!k)
    const alive = keys.filter((k) => props.sessions.some((s) => s.key === k))
    if (alive.length === keys.length) return
    if (alive.length === 0) {
      setSplitLayout(null)
      return
    }
    // 焦点落在存活的格上；只剩 1 格或宫格缺格都退回单屏
    const focusedKey =
      splitLayout.focusedPane === 'primary'
        ? splitLayout.primaryKey
        : splitLayout.focusedPane === 'secondary'
          ? splitLayout.secondaryKey
          : splitLayout.focusedPane === 'third'
            ? splitLayout.thirdKey
            : splitLayout.fourthKey
    const keepKey = focusedKey && alive.includes(focusedKey) ? focusedKey : alive[0]
    props.onSwitch(keepKey)
    setSplitLayout(null)
    setBroadcast(false)
  }, [props.sessions, splitLayout, props.onSwitch])

  const handleTabSwitch = (key: string): void => {
    props.onSwitch(key)
    setSplitLayout((prev) => {
      if (!prev) return prev
      if (key === prev.primaryKey) {
        return { ...prev, focusedPane: 'primary' }
      }
      if (key === prev.secondaryKey) {
        return { ...prev, focusedPane: 'secondary' }
      }
      if (prev.thirdKey && key === prev.thirdKey) {
        return { ...prev, focusedPane: 'third' }
      }
      if (prev.fourthKey && key === prev.fourthKey) {
        return { ...prev, focusedPane: 'fourth' }
      }
      if (prev.focusedPane === 'primary') {
        return { ...prev, primaryKey: key }
      }
      return { ...prev, secondaryKey: key }
    })
  }

  const startSplit = (
    sourceKey: string,
    direction: SplitDirection
  ): void => {
    const newKey = props.onDuplicateKey?.(sourceKey)
    if (!newKey) return
    setSplitLayout({
      direction,
      ratio: 0.5,
      primaryKey: sourceKey,
      secondaryKey: newKey,
      grid: false,
      focusedPane: 'secondary'
    })
    props.onSwitch(newKey)
  }

  // 进入 4 宫格：无双窗格时当前会话占主格、3 个新会话填满；从双窗格升级只补 2 格
  const startGrid = (sourceKey: string): void => {
    if (splitLayout && !splitLayout.grid) {
      const third = props.onDuplicateKey?.(sourceKey)
      const fourth = props.onDuplicateKey?.(sourceKey)
      if (!third || !fourth) return
      setSplitLayout((prev) =>
        prev
          ? { ...prev, grid: true, thirdKey: third, fourthKey: fourth, focusedPane: 'third' }
          : prev
      )
      props.onSwitch(third)
      return
    }
    const third = props.onDuplicateKey?.(sourceKey)
    const fourth = props.onDuplicateKey?.(sourceKey)
    const fifth = props.onDuplicateKey?.(sourceKey)
    if (!third || !fourth || !fifth) return
    setSplitLayout({
      direction: 'horizontal',
      ratio: 0.5,
      primaryKey: sourceKey,
      secondaryKey: third,
      grid: true,
      thirdKey: fourth,
      fourthKey: fifth,
      focusedPane: 'primary'
    })
    props.onSwitch(fifth)
  }

  const exitSplit = (): void => {
    if (!splitLayout) return
    const keepKey =
      splitLayout.focusedPane === 'primary'
        ? splitLayout.primaryKey
        : splitLayout.secondaryKey
    props.onSwitch(keepKey)
    setSplitLayout(null)
    setBroadcast(false) // 退出分屏后广播无意义，自动关闭避免下次分屏误广播
  }

  const onDividerPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!splitLayout) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      dragRef.current = {
        startPos: splitLayout.direction === 'horizontal' ? e.clientX : e.clientY,
        startRatio: splitLayout.ratio
      }
    },
    [splitLayout]
  )

  const onDividerPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      const container = splitRef.current
      if (!drag || !container || !splitLayout) return

      const rect = container.getBoundingClientRect()
      const size =
        splitLayout.direction === 'horizontal' ? rect.width : rect.height
      if (size <= 0) return

      const delta =
        (splitLayout.direction === 'horizontal' ? e.clientX : e.clientY) -
        drag.startPos
      const next = drag.startRatio + delta / size
      setSplitLayout((prev) =>
        prev ? { ...prev, ratio: Math.min(0.85, Math.max(0.15, next)) } : prev
      )
    },
    [splitLayout]
  )

  const onDividerPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      dragRef.current = null
      e.currentTarget.releasePointerCapture(e.pointerId)
    },
    []
  )

  const getSlotLayout = (
    sessionKey: string
  ): 'hidden' | 'full' | 'primary' | 'secondary' | 'third' | 'fourth' => {
    if (!splitLayout) {
      return sessionKey === props.activeKey ? 'full' : 'hidden'
    }
    if (sessionKey === splitLayout.primaryKey) return 'primary'
    if (sessionKey === splitLayout.secondaryKey) return 'secondary'
    if (splitLayout.thirdKey && sessionKey === splitLayout.thirdKey) return 'third'
    if (splitLayout.fourthKey && sessionKey === splitLayout.fourthKey)
      return 'fourth'
    return 'hidden'
  }

  const focusPane = (pane: FocusedPane, sessionKey: string): void => {
    props.onSwitch(sessionKey)
    setSplitLayout((prev) => (prev ? { ...prev, focusedPane: pane } : prev))
  }

  const bodiesClass = splitLayout
    ? splitLayout.grid
      ? 'term-bodies grid-4'
      : `term-bodies split-${splitLayout.direction}`
    : 'term-bodies'
  const bodiesStyle =
    splitLayout && !splitLayout.grid
      ? ({ '--split-ratio': `${splitLayout.ratio * 100}%` } as React.CSSProperties)
      : undefined

  return (
    <div className="terminal-page">
      <div className="term-tabs">
        <button className="back-btn" onClick={props.onBack}>
          ← 连接列表
        </button>
        {props.sessions.map((s) => (
          <div
            key={s.key}
            className={`term-tab ${props.activeKey === s.key ? 'active' : ''} ${dragTab === s.key ? 'dragging' : ''} ${dragOverTab === s.key && dragTab && dragTab !== s.key ? 'drag-over' : ''}`}
            draggable
            onDragStart={(e) => {
              setDragTab(s.key)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', s.key)
            }}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (dragOverTab !== s.key) setDragOverTab(s.key)
            }}
            onDragLeave={() => setDragOverTab((k) => (k === s.key ? null : k))}
            onDrop={(e) => {
              e.preventDefault()
              if (dragTab && dragTab !== s.key) props.onReorderSessions?.(dragTab, s.key)
              setDragTab(null)
              setDragOverTab(null)
            }}
            onDragEnd={() => {
              setDragTab(null)
              setDragOverTab(null)
            }}
            onClick={() => handleTabSwitch(s.key)}
            onDoubleClick={(e) => {
              e.stopPropagation()
              setRenaming(s.key)
              setRenameValue(s.name)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ key: s.key, x: e.clientX, y: e.clientY })
            }}
          >
            <span
              className={`dot ${s.status === 'connected' ? '' : 'closed'}`}
            />
            {renaming === s.key ? (
              <input
                className="tab-rename"
                autoFocus
                value={renameValue}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={() => {
                  props.onRenameSession?.(s.key, renameValue.trim())
                  setRenaming(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    props.onRenameSession?.(s.key, renameValue.trim())
                    setRenaming(null)
                  } else if (e.key === 'Escape') {
                    setRenaming(null) // 空值还原由 App 层判断
                  }
                }}
              />
            ) : (
              <span className="tab-name">{s.name}</span>
            )}
            <button
              className="close"
              aria-label="关闭标签"
              title="关闭标签"
              onClick={(e) => {
                e.stopPropagation()
                props.onClose(s.key)
              }}
            >
              ×
            </button>
          </div>
        ))}
        <div className="spacer" />
        {props.activeKey && props.onDuplicateKey && (
          <button
            className="back-btn"
            aria-label="复制窗口"
            title="复制窗口"
            onClick={() => {
              if (props.activeKey) props.onDuplicateKey?.(props.activeKey)
            }}
          >
            ⧉
          </button>
        )}
        {props.activeKey && props.onDuplicateKey && (
          <>
            <button
              className="back-btn"
              aria-label="向右分屏"
              title="向右分屏"
              onClick={() => startSplit(props.activeKey!, 'horizontal')}
            >
              ▥
            </button>
            <button
              className="back-btn"
              aria-label="向下分屏"
              title="向下分屏"
              onClick={() => startSplit(props.activeKey!, 'vertical')}
            >
              ▤
            </button>
            <button
              className="back-btn"
              aria-label="四宫格分屏"
              title="四宫格分屏"
              onClick={() => startGrid(props.activeKey!)}
            >
              ⊞
            </button>
          </>
        )}
        {splitLayout && (
          <>
            <button
              className={`back-btn ${broadcast ? 'active' : ''}`}
              aria-label={broadcast ? '广播输入：开' : '广播输入：关'}
              title={broadcast ? '广播输入：开（输入同步到所有窗格）' : '广播输入：关'}
              onClick={() => setBroadcast((v) => !v)}
            >
              ⇉
            </button>
            <button
              className="back-btn"
              aria-label="退出分屏"
              title="退出分屏"
              onClick={exitSplit}
            >
              ⊟
            </button>
          </>
        )}
        {props.activeKey && (
          <button
            className="back-btn snippet-entry"
            aria-label="命令片段"
            title="命令片段"
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
              setSnippetMenu({ x: r.left, y: r.bottom + 4 })
            }}
          >
            ⌘
          </button>
        )}
        {activeSshId && (
          <button
            className={`back-btn ${showFiles ? 'active' : ''}`}
            onClick={() => toggleShowFiles()}
          >
            文件
          </button>
        )}
      </div>
      <div className="term-main">
        <div ref={splitRef} className={bodiesClass} style={bodiesStyle}>
          {props.sessions.map((s) => {
            const slot = getSlotLayout(s.key)
            const focused = splitLayout
              ? props.activeKey === s.key &&
                ((slot === 'primary' &&
                  splitLayout.focusedPane === 'primary') ||
                  (slot === 'secondary' &&
                    splitLayout.focusedPane === 'secondary'))
              : props.activeKey === s.key

            return (
              <div
                key={s.key}
                className={`term-slot slot-${slot} ${focused ? 'focused' : ''}`}
                onPointerDown={() => {
                  if (slot === 'primary') focusPane('primary', s.key)
                  if (slot === 'secondary') focusPane('secondary', s.key)
                }}
              >
                <TermBody
                  session={s}
                  visible={slot !== 'hidden'}
                  focused={focused}
                  onStateChange={props.onStateChange}
                  onSessionId={(key, id) =>
                    setSessionIds((prev) => ({ ...prev, [key]: id }))
                  }
                  onFollow={handleFollow}
                  broadcastPeers={
                    broadcast && splitLayout
                      ? [
                          splitLayout.primaryKey,
                          splitLayout.secondaryKey,
                          splitLayout.thirdKey,
                          splitLayout.fourthKey
                        ]
                          .filter((k): k is string => !!k && k !== s.key)
                          .map((k) => sessionIds[k])
                          .filter((id): id is string => !!id)
                      : []
                  }
                />
                {(s.status === 'closed' || s.status === 'error') && (
                  <div className="term-reconnect">
                    <span>{s.status === 'error' ? '连接失败' : '连接已断开'}</span>
                    <button
                      className="btn primary"
                      onClick={() => props.onReconnect?.(s.key)}
                    >
                      重新连接
                    </button>
                  </div>
                )}
              </div>
            )
          })}
          {splitLayout && !splitLayout.grid && (
            <div
              className="term-split-divider"
              onPointerDown={onDividerPointerDown}
              onPointerMove={onDividerPointerMove}
              onPointerUp={onDividerPointerUp}
              onPointerCancel={onDividerPointerUp}
            />
          )}
        </div>
        {showFiles && activeSshId && (
          <FilePanel
            sessionId={activeSshId}
            onClose={() => setShowFiles(false)}
            followTarget={followTarget}
          />
        )}
      </div>
      {menu && (
        <TabContextMenu
          x={menu.x}
          y={menu.y}
          splitActive={!!splitLayout}
          onDuplicate={() => props.onDuplicateKey?.(menu.key)}
          onSplitHorizontal={() => startSplit(menu.key, 'horizontal')}
          onSplitVertical={() => startSplit(menu.key, 'vertical')}
          onExitSplit={splitLayout ? exitSplit : undefined}
          onClose={() => props.onClose(menu.key)}
          onCloseOthers={() => props.onCloseOthers?.(menu.key)}
          onCloseAll={() => props.onCloseAll?.()}
          onDismiss={() => setMenu(null)}
        />
      )}
      {snippetMenu && (
        <SnippetMenu
          x={snippetMenu.x}
          y={snippetMenu.y}
          snippets={snippets}
          onSend={sendSnippet}
          onManage={() => setShowSnippetsModal(true)}
          onDismiss={() => setSnippetMenu(null)}
        />
      )}
      {pendingSnippet && (
        <ConfirmModal
          title="发送命令片段"
          message={`向当前会话发送以下命令？\n${pendingSnippet.cmd}`}
          onOk={() => {
            doSendSnippet(pendingSnippet)
            setPendingSnippet(null)
          }}
          onCancel={() => setPendingSnippet(null)}
        />
      )}
      {showSnippetsModal && (
        <SnippetsModal onClose={() => setShowSnippetsModal(false)} />
      )}
    </div>
  )
}

function TermBody(props: {
  session: TermSession
  visible: boolean
  focused: boolean
  onStateChange: (key: string, status: TermSession['status']) => void
  onSessionId: (key: string, sessionId: string) => void
  onFollow?: (path: string) => void
  /** 分屏广播输入：另一个窗格的 sessionId（null 表示不广播） */
  broadcastPeers?: string[]
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const searchRef = useRef<SearchAddon | null>(null)
  const sessionIdRef = useRef<string | null>(null)
  const visibleRef = useRef(props.visible)
  const [ctxMenu, setCtxMenu] = useState<{
    x: number
    y: number
    hasSelection: boolean
  } | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [zmUi, setZmUi] = useState<ZmodemUi | null>(null)
  const zmodemRef = useRef<ZmodemHandler | null>(null)
  // TOFU 指纹变更确认：connect 报 HOST_KEY_CHANGED 时弹出（中间人风险提示）
  const [hostKeyChange, setHostKeyChange] = useState<{
    oldFp: string
    newFp: string
  } | null>(null)
  const [keyRetry, setKeyRetry] = useState(0)
  const ackRef = useRef(false)
  // 终端目录跟随：跟踪 shell cwd（realpath('.') 为初值 = 家目录），解析 cd/OSC7 后上报
  const cwdRef = useRef<string | null>(null)
  const homeRef = useRef<string | null>(null)
  const lineBufRef = useRef('')
  // 广播目标走 ref：onData 注册一次，闭包里读 ref 拿到最新目标（宫格模式为其余 3 格）
  const broadcastPeersRef = useRef<string[]>(props.broadcastPeers ?? [])
  useEffect(() => {
    broadcastPeersRef.current = props.broadcastPeers ?? []
  }, [props.broadcastPeers])
  const { session, onStateChange } = props

  // ---- 剪贴板 / 缩放动作（右键菜单与快捷键共用） ----
  const copySelection = (): void => {
    const term = termRef.current
    const sel = term?.getSelection()
    if (sel) api.clipboard.write(sel)
  }
  const pasteClipboard = (): void => {
    const term = termRef.current
    // Electron 45 起 clipboard.readText 为异步
    void api.clipboard.read().then((text) => {
      if (text && sessionIdRef.current) {
        api.ssh.input(sessionIdRef.current, text)
        term?.focus()
      }
    })
  }
  // 字号缩放：step 为 ±1，0 表示复位；实际值由 setSettings clamp
  const zoomFont = (step: number): void => {
    if (step === 0) {
      setSettings({ fontSize: DEFAULT_SETTINGS.fontSize })
      return
    }
    setSettings({ fontSize: getSettings().fontSize + step })
  }

  // ---- 终端内搜索 ----
  const searchNext = (): void => {
    const q = searchQuery.trim()
    if (q) searchRef.current?.findNext(q, { caseSensitive: false })
  }
  const searchPrev = (): void => {
    const q = searchQuery.trim()
    if (q) searchRef.current?.findPrevious(q, { caseSensitive: false })
  }
  const closeSearch = (): void => {
    setSearchOpen(false)
    searchRef.current?.clearDecorations()
    termRef.current?.focus()
  }

  useEffect(() => {
    visibleRef.current = props.visible
  }, [props.visible])

  // 初始化终端 + 建立 SSH 连接（每个会话一次）
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const s = getSettings()
    const term = new Terminal({
      cursorBlink: true,
      fontSize: s.fontSize,
      scrollback: s.scrollback,
      fontFamily: "'SF Mono', Menlo, Monaco, 'Courier New', monospace",
      theme: { ...getCurrentTheme().term }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    // 链接可点击（http/https 经主进程 setWindowOpenHandler 交给系统浏览器）
    // 链接：Cmd/Ctrl+点击在系统浏览器打开（v1.3.0）；普通点击不误触
    term.loadAddon(
      new WebLinksAddon((event: MouseEvent, uri: string) => {
        if (event.metaKey || event.ctrlKey) window.open(uri, '_blank')
      })
    )
    const search = new SearchAddon()
    term.loadAddon(search)
    searchRef.current = search
    term.open(el)
    fit.fit()
    termRef.current = term
    fitRef.current = fit

    term.writeln(`\x1b[32m正在连接 ${session.name} ...\x1b[0m`)

    let offOutput: (() => void) | null = null
    let offClosed: (() => void) | null = null
    let disposed = false

    const { cols, rows } = term
    // 指纹变更确认后的重试连接带 ack（主进程直接更新记录的指纹并放行）
    const ack = ackRef.current
    ackRef.current = false
    api.ssh
      .connect(
        session.connectionId,
        cols,
        rows,
        ack ? { ackHostKeyChange: true } : undefined
      )
      .then(({ sessionId }) => {
        if (disposed) {
          api.ssh.disconnect(sessionId)
          return
        }
        sessionIdRef.current = sessionId
        props.onSessionId(session.key, sessionId)
        onStateChange(session.key, 'connected')
        term.focus()

        // 目录跟随基准：SFTP 子进程起始目录即家目录
        api.sftp
          .realpath(sessionId, '.')
          .then((abs) => {
            cwdRef.current = abs
            homeRef.current = abs
            // 上报初始 cwd：记录基准，开面板时可直接同步到此目录
            props.onFollow?.(abs)
          })
          .catch(() => {})

        // OSC 7（shell 主动上报 cwd，配置了 shell 集成时更准）
        term.parser.registerOscHandler(7, (data: string) => {
          const p = parseOsc7(data)
          if (!p) return false
          cwdRef.current = p
          props.onFollow?.(p)
          return true
        })

        // ZMODEM sentry：下行先过它，非 ZMODEM 数据透传到终端
        const zm = new ZmodemHandler(sessionId, term, setZmUi)
        zmodemRef.current = zm
        offOutput = api.ssh.onOutput(sessionId, (data) => {
          if (data instanceof Uint8Array) zm.consume(data)
          else term.write(data)
        })
        offClosed = api.ssh.onClosed(sessionId, () => {
          term.writeln('\r\n\x1b[31m[连接已断开]\x1b[0m')
          onStateChange(session.key, 'closed')
        })
      })
      .catch((err: Error) => {
        const m = /^HOST_KEY_CHANGED:([0-9a-f]+):([0-9a-f]+)$/.exec(err.message)
        if (m) {
          term.writeln('\r\n\x1b[33m⚠ 主机指纹与首次连接时不一致，连接已被拒绝。\x1b[0m')
          setHostKeyChange({ oldFp: m[1], newFp: m[2] })
        } else {
          term.writeln(`\r\n\x1b[31m连接失败：${err.message}\x1b[0m`)
        }
        onStateChange(session.key, 'error')
      })

    // 选中即复制（设置开关，v1.2.0）：选区变化时非空则写入剪贴板
    const selSub = term.onSelectionChange(() => {
      if (!getSettings().copyOnSelect) return
      const sel = term.getSelection()
      if (sel) api.clipboard.write(sel)
    })
    const sub = term.onData((data) => {
      if (!sessionIdRef.current) return
      // ZMODEM 会话期间键入不进帧流（会破坏二进制帧）
      if (zmodemRef.current?.active) return
      // 键入写入本会话；分屏广播时同步写其余窗格会话
      api.ssh.input(sessionIdRef.current, data)
      for (const peer of broadcastPeersRef.current) api.ssh.input(peer, data)
      trackInputLine(data)
    })

    // 跟踪终端输入行：回车提交时解析 cd，配合设置开关让文件面板跟随
    const trackInputLine = (data: string): void => {
      for (const ch of data) {
        if (ch === '\r' || ch === '\n') {
          const line = lineBufRef.current
          lineBufRef.current = ''
          if (!line) continue
          const cwd = cwdRef.current
          const home = homeRef.current
          if (!cwd || !home) continue
          const target = resolveCd(line, cwd, home)
          if (!target || target === cwd) continue
          // 目录真实存在才跟随并推进跟踪值（不存在时 shell 也会报错留在原地）
          const sid = sessionIdRef.current
          if (!sid) continue
          api.sftp
            .list(sid, target)
            .then(() => {
              cwdRef.current = target
              props.onFollow?.(target)
            })
            .catch(() => {})
        } else if (ch === '\x7f') {
          lineBufRef.current = lineBufRef.current.slice(0, -1)
        } else if (ch === '\x03' || ch === '\x15') {
          // Ctrl+C / Ctrl+U：放弃当前行
          lineBufRef.current = ''
        } else if (ch >= ' ' && ch !== '\x7f') {
          lineBufRef.current += ch
        }
      }
    }

    // 快捷键：选中时 Cmd/Ctrl+C 复制（否则交给 shell）、Cmd/Ctrl+V 粘贴、
    // Cmd/Ctrl + +/= / - 字号缩放、Cmd/Ctrl+0 复位
    term.attachCustomKeyEventHandler((e): boolean => {
      if (e.type !== 'keydown') return true
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return true
      if (e.key === 'c' && term.hasSelection()) {
        copySelection()
        return false
      }
      if (e.key === 'v') {
        pasteClipboard()
        return false
      }
      if (e.key === '=' || e.key === '+') {
        zoomFont(1)
        return false
      }
      if (e.key === '-') {
        zoomFont(-1)
        return false
      }
      if (e.key === '0') {
        zoomFont(0)
        return false
      }
      // Cmd/Ctrl+F 呼出终端内搜索（搜索条内 Enter/Shift+Enter 由输入框处理）
      if (e.key === 'f') {
        setSearchOpen(true)
        return false
      }
      return true
    })

    // 右键呼出终端菜单（拦截原生菜单）
    const onContextMenu = (e: MouseEvent): void => {
      e.preventDefault()
      setCtxMenu({ x: e.clientX, y: e.clientY, hasSelection: term.hasSelection() })
    }
    el.addEventListener('contextmenu', onContextMenu)

    const observer = new ResizeObserver(() => {
      if (!visibleRef.current) return
      try {
        fit.fit()
        if (sessionIdRef.current) {
          api.ssh.resize(sessionIdRef.current, term.cols, term.rows)
        }
      } catch {
        /* ignore */
      }
    })
    observer.observe(el)

    return () => {
      disposed = true
      observer.disconnect()
      sub.dispose()
      selSub.dispose()
      el.removeEventListener('contextmenu', onContextMenu)
      offOutput?.()
      offClosed?.()
      zmodemRef.current?.cancel()
      if (sessionIdRef.current) api.ssh.disconnect(sessionIdRef.current)
      term.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.key, keyRetry])

  // 显示/聚焦变化时重新适配尺寸
  useEffect(() => {
    if (props.visible && fitRef.current && termRef.current) {
      setTimeout(() => {
        try {
          fitRef.current?.fit()
          if (props.focused) termRef.current?.focus()
          if (sessionIdRef.current && termRef.current) {
            api.ssh.resize(
              sessionIdRef.current,
              termRef.current.cols,
              termRef.current.rows
            )
          }
        } catch {
          /* ignore */
        }
      }, 0)
    }
  }, [props.visible, props.focused])

  // 主题切换时实时更新终端配色
  const theme = useTheme()
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = { ...theme.term }
    }
  }, [theme])

  // 显示设置变更时实时应用字号/回滚行数
  useEffect(() => {
    const off = subscribeSettings(() => {
      const term = termRef.current
      const fit = fitRef.current
      if (!term) return
      const s = getSettings()
      term.options.fontSize = s.fontSize
      term.options.scrollback = s.scrollback
      try {
        fit?.fit()
        if (sessionIdRef.current) {
          api.ssh.resize(sessionIdRef.current, term.cols, term.rows)
        }
      } catch {
        /* ignore */
      }
    })
    return off
  }, [])

  return (
    <>
      <div ref={containerRef} className="term-body" />
      {hostKeyChange && (
        <ConfirmModal
          title="主机指纹已变更"
          message="该服务器的主机密钥指纹与首次连接时记录的不一致。如果服务器近期未重装或未更换密钥，可能存在中间人攻击风险。"
          detail={
            <div className="fp-compare">
              <div className="fp-line old">
                <span>旧</span>
                <code>{groupFingerprint(hostKeyChange.oldFp)}</code>
              </div>
              <div className="fp-line new">
                <span>新</span>
                <code>{groupFingerprint(hostKeyChange.newFp)}</code>
              </div>
            </div>
          }
          danger
          okText="仍要连接"
          onOk={() => {
            setHostKeyChange(null)
            ackRef.current = true
            setKeyRetry((n) => n + 1)
          }}
          onCancel={() => setHostKeyChange(null)}
        />
      )}
      {zmUi && (
        <div className={`zm-overlay ${zmUi.phase}`} aria-live="polite">
          <div className="zm-row">
            <span className="zm-ic" aria-hidden="true">
              {zmUi.type === 'send' ? '⇧' : '⇩'}
            </span>
            <span className="zm-file" title={zmUi.file}>
              {zmUi.file || 'ZMODEM'}
            </span>
            {zmUi.batchIndex != null && zmUi.batchIndex > 0 && !zmUi.batchSummary && (
              <span className="zm-batch">
                {zmUi.batchTotal && zmUi.batchTotal > 0
                  ? `${zmUi.batchIndex}/${zmUi.batchTotal}`
                  : `第 ${zmUi.batchIndex} 个`}
              </span>
            )}
            <span className="zm-pct">{zmUi.percent}%</span>
            {zmUi.phase === 'transfer' && (
              <button
                className="zm-cancel"
                onClick={() => zmodemRef.current?.cancel()}
              >
                取消
              </button>
            )}
          </div>
          {zmUi.phase === 'transfer' && (
            <div
              className="zm-bar"
              role="progressbar"
              aria-label="ZMODEM 传输进度"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(zmUi.percent)}
            >
              <div className="zm-bar-fill" style={{ width: `${zmUi.percent}%` }} />
            </div>
          )}
          {zmUi.batchSummary && <div className="zm-msg zm-summary">{zmUi.batchSummary}</div>}
          {zmUi.message && <div className="zm-msg">{zmUi.message}</div>}
        </div>
      )}
      {searchOpen && (
        <div className="term-search">
          <input
            className="term-search-input"
            aria-label="搜索终端"
            autoFocus
            placeholder="搜索终端…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (e.shiftKey) searchPrev()
                else searchNext()
              }
              if (e.key === 'Escape') closeSearch()
            }}
          />
          <button
            className="term-search-btn"
            aria-label="上一个"
            title="上一个 (Shift+Enter)"
            onClick={searchPrev}
          >
            ↑
          </button>
          <button
            className="term-search-btn"
            aria-label="下一个"
            title="下一个 (Enter)"
            onClick={searchNext}
          >
            ↓
          </button>
          <button
            className="term-search-btn"
            aria-label="关闭"
            title="关闭 (Esc)"
            onClick={closeSearch}
          >
            ×
          </button>
        </div>
      )}
      {ctxMenu && (
        <TermContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          hasSelection={ctxMenu.hasSelection}
          onCopy={copySelection}
          onPaste={pasteClipboard}
          onSelectAll={() => {
            termRef.current?.selectAll()
            termRef.current?.focus()
          }}
          onClear={() => {
            termRef.current?.clear()
            termRef.current?.focus()
          }}
          onZmodemUpload={() => {
            setCtxMenu(null)
            zmodemRef.current?.pickAndUpload()
          }}
          onDismiss={() => setCtxMenu(null)}
        />
      )}
    </>
  )
}
