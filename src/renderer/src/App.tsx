import { useCallback, useEffect, useRef, useState } from 'react'
import type { SSHConnection, ConnectionGroup } from '../../shared/types'
import { api } from './api'
import Sidebar from './components/Sidebar'
import HostTable from './components/HostTable'
import HostEditModal from './components/HostEditModal'
import ImportConfigModal from './components/ImportConfigModal'
import CommandPalette from './components/CommandPalette'
import PromptModal from './components/PromptModal'
import ConfirmModal from './components/ConfirmModal'
import TerminalView, { TermSession } from './components/TerminalView'
import SettingsPanel from './components/SettingsPanel'
import EmptyState from './components/EmptyState'
import { getSettings } from './settings'
import { getCurrentTheme, setTheme } from './theme'
import { THEMES } from './themes'

export type GroupFilter = 'all' | 'favorite' | 'recent' | string

export default function App(): JSX.Element {
  const [connections, setConnections] = useState<SSHConnection[]>([])
  const [groups, setGroups] = useState<ConnectionGroup[]>([])
  const [filter, setFilter] = useState<GroupFilter>('all')
  // v1.5.0 连接列表排序偏好（localStorage 持久化；default = 保持存储顺序）
  const [listSort, setListSort] = useState<{ key: 'default' | 'name' | 'latency'; asc: boolean }>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('easy-shell-list-sort') || '')
      if (raw && ['default', 'name', 'latency'].includes(raw.key)) return raw
    } catch {
      /* 无记录用默认 */
    }
    return { key: 'default', asc: true }
  })
  const [editing, setEditing] = useState<SSHConnection | 'new' | null>(null)
  // v1.5.0 批量删除确认（待删连接 id 列表）
  const [pendingBatchDelete, setPendingBatchDelete] = useState<string[] | null>(null)
  const [sessions, setSessions] = useState<TermSession[]>([])
  const [activeSession, setActiveSession] = useState<string | null>(null)
  const [view, setView] = useState<'list' | 'terminal'>('list')
  const [showGroupPrompt, setShowGroupPrompt] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [showPalette, setShowPalette] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [pendingRemoveConn, setPendingRemoveConn] = useState<SSHConnection | null>(null)
  const [pendingRemoveGroup, setPendingRemoveGroup] = useState<ConnectionGroup | null>(null)
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  // 记录每个连接上次触发「连接」的时间，用于双击防抖
  const lastConnectAt = useRef<Record<string, number>>({})

  const reload = useCallback(async () => {
    const [conns, grps] = await Promise.all([
      api.connections.list(),
      api.groups.list()
    ])
    setConnections(conns)
    setGroups(grps)
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  useEffect(() => {
    const off = api.ssh.onConnectionsChanged(() => {
      reload()
    })
    return off
  }, [reload])

  useEffect(() => {
    document.documentElement.dataset.platform = api.platform
  }, [])

  // 启动时把已保存的会话日志/限速开关同步给主进程（主进程重启后默认关/不限）
  useEffect(() => {
    void api.sessionLog.setEnabled(getSettings().sessionLog)
    void api.sftp.setSpeedLimit(getSettings().transferSpeedKB)
  }, [])

  // 全局快捷键（捕获阶段，终端聚焦时也生效）：
  // Cmd/Ctrl+T 复制会话、Cmd/Ctrl+W 关闭当前标签、Cmd/Ctrl+1..9 切换标签、Cmd/Ctrl+, 设置
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const meta = e.metaKey || e.ctrlKey
      if (!meta || e.altKey || e.shiftKey) return

      if (e.key === 't') {
        e.preventDefault()
        e.stopPropagation()
        if (activeSession) handleDuplicateSession(activeSession)
        return
      }
      if (e.key === 'w') {
        e.preventDefault()
        e.stopPropagation()
        if (activeSession) handleCloseSession(activeSession)
        return
      }
      if (e.key === ',') {
        e.preventDefault()
        e.stopPropagation()
        setShowSettings((v) => !v)
        return
      }
      if (e.key === 'k') {
        e.preventDefault()
        e.stopPropagation()
        setShowPalette(true)
        return
      }
      if (/^[1-9]$/.test(e.key)) {
        const idx = parseInt(e.key, 10) - 1
        if (sessions[idx]) {
          e.preventDefault()
          e.stopPropagation()
          gotoSession(sessions[idx].key)
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  const showToast = useCallback((msg: string): void => {
    setToast(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 1800)
  }, [])

  // ---------- 连接管理 ----------
  const handleSave = async (
    data: Omit<SSHConnection, 'id' | 'createdAt'>,
    id?: string
  ): Promise<void> => {
    if (id) {
      await api.connections.update(id, data)
    } else {
      await api.connections.create(data)
    }
    setEditing(null)
    reload()
  }

  const handleRemove = async (conn: SSHConnection): Promise<void> => {
    setPendingRemoveConn(conn)
  }

  const handleToggleFav = async (conn: SSHConnection): Promise<void> => {
    await api.connections.update(conn.id, { favorite: !conn.favorite })
    reload()
  }

  // v1.4.0 拖拽连接进分组：拖到分组卡片落组，拖到「全部」移出分组
  const handleMoveToGroup = async (connId: string, groupId: string | null): Promise<void> => {
    await api.connections.update(connId, { groupId })
    const g = groups.find((x) => x.id === groupId)
    showToast(groupId ? `已移动到分组「${g?.name ?? ''}」` : '已移出分组')
    reload()
  }

  // v1.5.0 批量移动到分组（含移出：groupId=null）
  const handleBatchMove = async (ids: string[], groupId: string | null): Promise<void> => {
    for (const id of ids) await api.connections.update(id, { groupId })
    const g = groups.find((x) => x.id === groupId)
    showToast(
      ids.length > 1
        ? `已移动 ${ids.length} 个连接${groupId ? `到「${g?.name ?? ''}」` : '出分组'}`
        : groupId
          ? `已移动到分组「${g?.name ?? ''}」`
          : '已移出分组'
    )
    reload()
  }

  // v1.5.0 批量删除：进确认弹窗（pendingBatchDelete）
  const handleBatchDelete = (ids: string[]): void => {
    setPendingBatchDelete(ids)
  }

  // 批量删除确认执行：联动关闭所选连接的全部会话，循环删除后刷新
  const confirmBatchDelete = async (ids: string[]): Promise<void> => {
    const idSet = new Set(ids)
    const affected = sessions.filter((s) => idSet.has(s.connectionId))
    if (affected.length > 0) {
      const remaining = sessions.filter((s) => !idSet.has(s.connectionId))
      setSessions(remaining)
      if (!remaining.some((s) => s.key === activeSession)) {
        const fallback = remaining.length > 0 ? remaining[remaining.length - 1].key : null
        setActiveSession(fallback)
        if (fallback === null) setView('list')
      }
    }
    for (const id of ids) await api.connections.remove(id)
    setPendingBatchDelete(null)
    showToast(
      affected.length > 0
        ? `已删除 ${ids.length} 个连接，并断开其 ${affected.length} 个会话`
        : `已删除 ${ids.length} 个连接`
    )
    reload()
  }

  // 连接复制：除 id/创建时间外整份照搬，名称加「副本」
  const handleDuplicate = async (conn: SSHConnection): Promise<void> => {
    const { id: _id, createdAt: _createdAt, ...rest } = conn
    await api.connections.create({
      ...rest,
      name: `${conn.name || conn.host} 副本`
    })
    reload()
  }

  // ---------- 分组 ----------
  const handleCreateGroup = async (name: string): Promise<void> => {
    setShowGroupPrompt(false)
    // 重名拦截，避免侧栏出现多个同名分组
    if (groups.some((g) => g.name === name)) {
      showToast('分组名已存在')
      return
    }
    await api.groups.create(name)
    reload()
  }

  const handleRemoveGroup = async (id: string): Promise<void> => {
    const g = groups.find((x) => x.id === id)
    if (!g) return
    setPendingRemoveGroup(g)
  }

  // ---------- 打开终端 ----------
  const handleConnect = (conn: SSHConnection): void => {
    // 600ms 内对同一连接的重复点击去重，避免双击建出多个会话（「复制窗口」仍可显式多开）
    const now = Date.now()
    if (now - (lastConnectAt.current[conn.id] ?? 0) < 600) return
    lastConnectAt.current[conn.id] = now
    const key = `${conn.id}-${Date.now()}`
    const session: TermSession = {
      key,
      connectionId: conn.id,
      name: conn.name || conn.host,
      status: 'connecting'
    }
    setSessions((prev) => [...prev, session])
    setActiveSession(key)
    setView('terminal')
    reload() // 刷新最近连接时间
  }

  const handleSessionState = (key: string, status: TermSession['status']): void => {
    setSessions((prev) =>
      prev.map((s) => (s.key === key ? { ...s, status } : s))
    )
  }

  // 原位重连：用新 key 替换旧会话条目，标签位置保持不变
  const handleReconnect = (key: string): void => {
    const src = sessions.find((s) => s.key === key)
    if (!src) return
    const newKey = `${src.connectionId}-${Date.now()}`
    const session: TermSession = { ...src, key: newKey, status: 'connecting' }
    setSessions((prev) => prev.map((s) => (s.key === key ? session : s)))
    setActiveSession(newKey)
    void reload()
  }

  const handleCloseSession = (key: string): void => {
    const next = sessions.filter((s) => s.key !== key)
    setSessions(next)
    if (activeSession === key) {
      const fallback = next.length > 0 ? next[next.length - 1].key : null
      setActiveSession(fallback)
      if (fallback === null) setView('list')
    }
  }

  // v1.6.0 会话标签重命名：空值还原为连接名
  const handleRenameSession = (key: string, name: string): void => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.key !== key) return s
        const conn = connections.find((c) => c.id === s.connectionId)
        return { ...s, name: name || conn?.name || s.name }
      })
    )
  }

  // v1.5.0 命令面板「断开全部会话」：逐个断开 SSH 并清空标签，回连接列表
  const handleDisconnectAll = (): void => {
    if (sessions.length === 0) return
    for (const s of sessions) void api.ssh.disconnect(s.key)
    setSessions([])
    setActiveSession(null)
    setView('list')
    showToast(`已断开 ${sessions.length} 个会话`)
  }

  // v1.5.0 命令面板「切换主题」：按 THEMES 顺序循环到下一套
  const handleCycleTheme = (): void => {
    const ids = THEMES.map((t) => t.id)
    const idx = ids.indexOf(getCurrentTheme().id)
    setTheme(ids[(idx + 1) % ids.length])
  }

  const handleDuplicateSession = (key: string): string | null => {
    const src = sessions.find((s) => s.key === key)
    if (!src) return null
    // 随机后缀防撞：宫格分屏同毫秒内连开多个会话，Date.now() 会重复
    const newKey = `${src.connectionId}-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 7)}`
    const session: TermSession = {
      key: newKey,
      connectionId: src.connectionId,
      name: src.name,
      status: 'connecting'
    }
    setSessions((prev) => [...prev, session])
    setActiveSession(newKey)
    setView('terminal')
    void reload()
    return newKey
  }

  // 标签拖拽重排（v1.3.0）：把 draggedKey 移到 targetKey 当前位置
  const handleReorderSessions = (draggedKey: string, targetKey: string): void => {
    if (draggedKey === targetKey) return
    setSessions((prev) => {
      const from = prev.findIndex((s) => s.key === draggedKey)
      const to = prev.findIndex((s) => s.key === targetKey)
      if (from === -1 || to === -1) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  const handleCloseOthers = (key: string): void => {
    const kept = sessions.filter((s) => s.key === key)
    setSessions(kept)
    if (kept.length > 0) {
      setActiveSession(key)
    } else {
      setActiveSession(null)
      setView('list')
    }
  }

  const handleCloseAll = (): void => {
    setSessions([])
    setActiveSession(null)
    setView('list')
  }

  const gotoSession = (key: string): void => {
    setActiveSession(key)
    setView('terminal')
  }

  // ---------- 过滤 ----------
  const q = query.trim().toLowerCase()
  const filtered = connections.filter((c) => {
    const inFilter =
      filter === 'all'
        ? true
        : filter === 'favorite'
          ? c.favorite
          : filter === 'recent'
            ? !!c.lastConnectedAt
            : c.groupId === filter
    if (!inFilter) return false
    // 搜索词在当前筛选范围内再过滤（名称/主机/备注）
    if (!q) return true
    return `${c.name} ${c.host} ${c.remark ?? ''}`.toLowerCase().includes(q)
  })
  const sorted =
    filter === 'recent'
      ? [...filtered].sort(
          (a, b) => (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0)
        )
      : listSort.key === 'name'
        ? [...filtered].sort((a, b) => {
            const an = (a.name || a.host).toLowerCase()
            const bn = (b.name || b.host).toLowerCase()
            return listSort.asc ? an.localeCompare(bn) : bn.localeCompare(an)
          })
        : listSort.key === 'latency'
          ? [...filtered].sort((a, b) => {
              // 未测过排最后；延迟值升/降序
              const av = a.lastLatency ?? Number.POSITIVE_INFINITY
              const bv = b.lastLatency ?? Number.POSITIVE_INFINITY
              return listSort.asc ? av - bv : bv - av
            })
          : filtered

  // v1.5.0 列头点击切换排序：同键翻转方向，异键默认升序
  const toggleListSort = (key: 'name' | 'latency'): void => {
    const next =
      listSort.key === key
        ? { key, asc: !listSort.asc }
        : { key, asc: true }
    setListSort(next)
    try {
      localStorage.setItem('easy-shell-list-sort', JSON.stringify(next))
    } catch {
      /* 写入失败不阻塞 */
    }
  }

  const activeConnectionIds = new Set(
    sessions
      .filter((s) => s.status === 'connected' || s.status === 'connecting')
      .map((s) => s.connectionId)
  )

  // 列表为空时的提示文案：区分「收藏为空」「最近为空」「分组为空」「搜索无匹配」
  // （连接数为 0 时走 first-run 引导卡，不走这里）
  const emptyText =
    q && sorted.length === 0
      ? {
          title: '没有匹配的连接',
          desc: '换个关键词试试，或清空搜索条件'
        }
      : filter === 'favorite'
        ? {
            title: '还没有收藏的连接',
            desc: '点击列表中的 ☆ 收藏常用服务器'
          }
        : filter === 'recent'
          ? {
              title: '最近没有连接记录',
              desc: '连接过的服务器会出现在这里'
            }
          : {
              title: '当前分组没有连接',
              desc: '试试切换到「全部」，或者把连接移到这个分组'
            }

  return (
    <div className="app">
      <div
        className="topbar"
        style={{ display: view === 'list' ? 'flex' : 'none' }}
      >
        <span className="tab">SSH</span>
        {sessions.map((s) => (
          <span
            key={s.key}
            className="tab session-tab"
            onClick={() => gotoSession(s.key)}
          >
            <span
              className={`dot ${s.status === 'connected' ? '' : 'closed'}`}
            />
            {s.name}
            <button
              className="close"
              aria-label={`关闭会话 ${s.name}`}
              title="关闭标签"
              onClick={(e) => {
                e.stopPropagation()
                handleCloseSession(s.key)
              }}
            >
              ×
            </button>
          </span>
        ))}
        <div className="spacer" />
        <div className="theme-entry">
          <button
            className="icon-btn"
            title="设置"
            onClick={() => setShowSettings((v) => !v)}
          >
            🎨
          </button>
          {showSettings && (
            <SettingsPanel onClose={() => setShowSettings(false)} />
          )}
        </div>
      </div>
      <div
        className="main"
        style={{ display: view === 'list' ? 'flex' : 'none' }}
      >
        <Sidebar
          groups={groups}
          connections={connections}
          filter={filter}
          activeConnectionIds={activeConnectionIds}
          onSelect={setFilter}
          onConnect={handleConnect}
          onCreateGroup={() => setShowGroupPrompt(true)}
          onRemoveGroup={handleRemoveGroup}
          onNewConnection={() => setEditing('new')}
          onImportConfig={() => setShowImport(true)}
          onDropConnection={(connId, groupId) => void handleMoveToGroup(connId, groupId)}
        />
        <div className="content">
          <div className="content-header">
            <span className="title">
              {filter === 'all'
                ? '全部'
                : filter === 'favorite'
                  ? '收藏'
                  : filter === 'recent'
                    ? '最近'
                    : groups.find((g) => g.id === filter)?.name || '未分组'}
            </span>
            <span style={{ color: 'var(--text-dim)' }}>
              共 {sorted.length} 个连接
            </span>
            <input
              className="search-input"
              placeholder="搜索名称 / 主机 / 备注"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {connections.length === 0 ? (
            <div className="first-run">
              <div className="first-run-icon">🖥️</div>
              <div className="first-run-title">欢迎使用 Easy Shell</div>
              <div className="first-run-desc">
                新建一个 SSH 连接开始使用，或直接导入本机 ~/.ssh/config 里已有的服务器
              </div>
              <div className="first-run-actions">
                <button className="btn primary" onClick={() => setEditing('new')}>
                  + 新建连接
                </button>
                <button className="btn" onClick={() => setShowImport(true)}>
                  ⤓ 导入 ssh config
                </button>
              </div>
            </div>
          ) : sorted.length === 0 ? (
            <EmptyState icon="🔍" title={emptyText.title} desc={emptyText.desc} />
          ) : (
            <HostTable
              connections={sorted}
              sort={listSort}
              onSortToggle={toggleListSort}
              groups={groups}
              onBatchDelete={handleBatchDelete}
              onBatchMove={(ids, groupId) => void handleBatchMove(ids, groupId)}
              onConnect={handleConnect}
              onEdit={(c) => setEditing(c)}
              onRemove={handleRemove}
              onToggleFav={handleToggleFav}
              onDuplicate={(c) => void handleDuplicate(c)}
              onRefresh={reload}
              onToast={showToast}
            />
          )}
        </div>
      </div>
      {sessions.length > 0 && (
        <div
          className="terminal-wrapper"
          style={{ display: view === 'terminal' ? 'flex' : 'none' }}
        >
          <TerminalView
            sessions={sessions}
            activeKey={activeSession}
            onSwitch={setActiveSession}
            onReorderSessions={handleReorderSessions}
            onClose={handleCloseSession}
            onBack={() => setView('list')}
            onStateChange={handleSessionState}
            onReconnect={handleReconnect}
            onDuplicateKey={handleDuplicateSession}
            onCloseOthers={handleCloseOthers}
            onCloseAll={handleCloseAll}
            onRenameSession={handleRenameSession}
          />
        </div>
      )}
      {editing !== null && (
        <HostEditModal
          connection={editing === 'new' ? null : editing}
          groups={groups}
          connections={connections}
          onClose={() => setEditing(null)}
          onSave={handleSave}
        />
      )}
      {showGroupPrompt && (
        <PromptModal
          title="新建分组"
          placeholder="分组名称"
          onOk={handleCreateGroup}
          onCancel={() => setShowGroupPrompt(false)}
        />
      )}
      {showImport && (
        <ImportConfigModal
          onClose={() => setShowImport(false)}
          onImported={reload}
        />
      )}
      {showPalette && (
        <CommandPalette
          connections={connections}
          onClose={() => setShowPalette(false)}
          onConnect={handleConnect}
          onNewConnection={() => setEditing('new')}
          onImportConfig={() => setShowImport(true)}
          onCreateGroup={() => setShowGroupPrompt(true)}
          onOpenSettings={() => setShowSettings(true)}
          onEdit={(c) => setEditing(c)}
          onDisconnectAll={handleDisconnectAll}
          onCycleTheme={handleCycleTheme}
          sessionCount={sessions.length}
        />
      )}
      {pendingRemoveConn && (
        <ConfirmModal
          title="删除连接"
          message={`确定删除连接「${pendingRemoveConn.name || pendingRemoveConn.host}」吗？`}
          danger
          okText="删除"
          onOk={() => {
            const conn = pendingRemoveConn
            setPendingRemoveConn(null)
            // 联动关闭该连接的全部会话，避免残留空白标签（卸载时自动断开 SSH）
            const affected = sessions.filter((s) => s.connectionId === conn.id)
            if (affected.length > 0) {
              const remaining = sessions.filter(
                (s) => s.connectionId !== conn.id
              )
              setSessions(remaining)
              if (!remaining.some((s) => s.key === activeSession)) {
                const fallback =
                  remaining.length > 0 ? remaining[remaining.length - 1].key : null
                setActiveSession(fallback)
                if (fallback === null) setView('list')
              }
              showToast(
                `已删除「${conn.name || conn.host}」，并断开其 ${affected.length} 个会话`
              )
            }
            void api.connections.remove(conn.id).then(reload)
          }}
          onCancel={() => setPendingRemoveConn(null)}
        />
      )}
      {pendingBatchDelete && (
        <ConfirmModal
          title="批量删除连接"
          message={`确定删除选中的 ${pendingBatchDelete.length} 个连接吗？已连接的会话会一并断开。`}
          danger
          okText="删除"
          onOk={() => void confirmBatchDelete(pendingBatchDelete)}
          onCancel={() => setPendingBatchDelete(null)}
        />
      )}
      {pendingRemoveGroup && (
        <ConfirmModal
          title="删除分组"
          message={`确定删除分组「${pendingRemoveGroup.name}」吗？组内连接会移到未分组。`}
          danger
          okText="删除"
          onOk={() => {
            void api.groups.remove(pendingRemoveGroup.id).then(() => {
              if (filter === pendingRemoveGroup.id) setFilter('all')
              reload()
            })
            setPendingRemoveGroup(null)
          }}
          onCancel={() => setPendingRemoveGroup(null)}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
