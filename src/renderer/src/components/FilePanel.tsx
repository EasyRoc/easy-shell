import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import ConfirmModal from './ConfirmModal'
import EmptyState from './EmptyState'
import type {
  SftpFileEntry,
  SftpProgress,
  SftpTask
} from '../../../shared/types'

interface Props {
  sessionId: string
  onClose: () => void
  /** 终端目录跟随：nonce 变化时尝试切到 path（目录不存在则静默忽略） */
  followTarget?: { path: string; nonce: number } | null
}

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} K`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} M`
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} G`
}

function formatTime(sec: number): string {
  const d = new Date(sec * 1000)
  const pad = (x: number): string => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function joinPath(dir: string, name: string): string {
  if (dir === '.') return `./${name}`
  return dir.endsWith('/') ? dir + name : `${dir}/${name}`
}

function fileIcon(entry: SftpFileEntry): string {
  if (entry.isDir) return '📁'
  const name = entry.name.toLowerCase()
  if (/\.(tar|gz|tgz|zip|bz2|xz|7z|rar)$/.test(name)) return '🗜'
  if (/\.(sh|bash|py|js|ts|pl|rb)$/.test(name)) return '📜'
  if (/\.(png|jpe?g|gif|svg|ico|webp)$/.test(name)) return '🖼'
  if (/\.(conf|cnf|ini|yaml|yml|toml|json|env|cfg)$/.test(name)) return '⚙️'
  if (/\.(deb|rpm|dmg|exe|pkg|apk)$/.test(name)) return '📦'
  if (/\.(sql|db|sqlite)$/.test(name)) return '🗄'
  return '📄'
}

const QUICK_DIRS = [
  { label: '家目录', path: '.' },
  { label: '根目录', path: '/' },
  { label: '/etc', path: '/etc' },
  { label: '/opt', path: '/opt' },
  { label: '/tmp', path: '/tmp' },
  { label: '/var/log', path: '/var/log' },
  { label: '/usr/local', path: '/usr/local' }
]

type SortKey = 'name' | 'size' | 'mtime'
const HIDDEN_KEY = 'easy-shell-sftp-hidden'
// 面板宽度持久化（提案 1.3-7），范围钳制
const WIDTH_KEY = 'easy-shell-file-panel-width'
const WIDTH_MIN = 260
const WIDTH_MAX = 600
const WIDTH_DEFAULT = 340

const SORT_CMP: Record<SortKey, (a: SftpFileEntry, b: SftpFileEntry) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  size: (a, b) => a.size - b.size,
  mtime: (a, b) => a.mtime - b.mtime
}

export default function FilePanel({
  sessionId,
  onClose,
  followTarget
}: Props): JSX.Element {
  const [path, setPath] = useState('.')
  const [entries, setEntries] = useState<SftpFileEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<SftpProgress | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [creating, setCreating] = useState(false)
  const [createValue, setCreateValue] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [pathInput, setPathInput] = useState('.')
  const [pendingRemove, setPendingRemove] = useState<SftpFileEntry | null>(null)
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [sortAsc, setSortAsc] = useState(true)
  const [filter, setFilter] = useState('')
  const [showHidden, setShowHidden] = useState(
    () => localStorage.getItem(HIDDEN_KEY) === '1'
  )
  const [width, setWidth] = useState(() => {
    const v = parseInt(localStorage.getItem(WIDTH_KEY) || '', 10)
    return Number.isFinite(v) ? Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, v)) : WIDTH_DEFAULT
  })
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const uploadDirInputRef = useRef<HTMLInputElement | null>(null)
  const [tasks, setTasks] = useState<SftpTask[]>([])
  // v1.6.0 批量选择（文件/目录名集合）
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pendingBatchRemove, setPendingBatchRemove] = useState<SftpFileEntry[] | null>(null)
  const toggleSelect = (name: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }
  // 批量下载：选一次目标目录，逐个入队（保留相对文件名）
  const handleBatchDownload = async (): Promise<void> => {
    const items = visibleEntries.filter((e) => selected.has(e.name))
    if (items.length === 0) return
    setError(null)
    try {
      const dir = await api.sftp.pickDirectory()
      if (!dir) return
      for (const e of items) {
        void api.sftp
          .enqueueDownload(sessionId, joinPath(path, e.name), joinPath(dir, e.name))
          .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  // 批量删除确认执行（isDir 取各自行，互不影响）
  const confirmBatchRemove = async (): Promise<void> => {
    const items = pendingBatchRemove
    setPendingBatchRemove(null)
    if (!items || items.length === 0) return
    setError(null)
    try {
      for (const e of items) {
        await api.sftp.remove(sessionId, joinPath(path, e.name), e.isDir)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSelected(new Set())
      refresh(path)
    }
  }

  // 传输队列统一展示：订阅推送 + 初始拉取（跨 session 全量任务）
  useEffect(() => {
    let mounted = true
    const off = api.sftp.onTasks((t) => {
      if (mounted) setTasks(t)
    })
    void api.sftp
      .listTasks()
      .then((t) => {
        if (mounted) setTasks(t)
      })
      .catch(() => {})
    return () => {
      mounted = false
      off()
    }
  }, [])

  // 左缘拖拽调宽：mousemove 实时更新，mouseup 落盘
  const onResizeStart = (e: React.MouseEvent): void => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = width
    let current = startWidth
    const onMove = (ev: MouseEvent): void => {
      current = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, startWidth + (startX - ev.clientX)))
      setWidth(current)
    }
    const onUp = (): void => {
      localStorage.setItem(WIDTH_KEY, String(current))
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  const refresh = useCallback(
    async (dir: string) => {
      setLoading(true)
      setError(null)
      try {
        const list = await api.sftp.list(sessionId, dir)
        setEntries(list)
        setPath(dir)
        setPathInput(dir === '.' ? '.' : dir)
        setSelected(new Set()) // 换目录后批量选择失效
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        // 目录类失败统一成可操作的文案（含路径），其余保持底层错误原样
        setError(/no such file|目录不存在/i.test(msg) ? `路径不存在：${dir}` : msg)
      } finally {
        setLoading(false)
      }
    },
    [sessionId]
  )

  // 展示列表：隐藏文件开关 + 过滤 + 排序（目录始终优先），纯渲染期计算
  const visibleEntries = useMemo(() => {
    const kw = filter.trim().toLowerCase()
    const list = entries.filter(
      (e) =>
        (showHidden || !e.name.startsWith('.')) &&
        (!kw || e.name.toLowerCase().includes(kw))
    )
    const sign = sortAsc ? 1 : -1
    return [...list].sort(
      (a, b) =>
        (a.isDir === b.isDir ? 0 : a.isDir ? -1 : 1) ||
        sign * SORT_CMP[sortKey](a, b)
    )
  }, [entries, filter, showHidden, sortKey, sortAsc])

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setSortAsc((v) => !v)
    else {
      setSortKey(key)
      setSortAsc(true)
    }
  }

  const toggleHidden = (): void => {
    setShowHidden((v) => {
      localStorage.setItem(HIDDEN_KEY, v ? '0' : '1')
      return !v
    })
  }

  // 最新 followTarget 的 ref：open 完成后的首刷要用它，避免覆盖先到的跟随
  const followRef = useRef(followTarget)
  followRef.current = followTarget

  useEffect(() => {
    api.sftp
      .open(sessionId)
      .then(() => refresh(followRef.current?.path ?? '.'))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
    const off = api.sftp.onProgress(sessionId, (p) => setProgress(p))
    return () => {
      off()
      api.sftp.close(sessionId)
    }
  }, [sessionId, refresh])

  useEffect(() => {
    if (progress?.done && !progress.error) refresh(path)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress?.done])

  // 终端目录跟随：cd 已在 TerminalView 侧验证目录存在，直接切换
  useEffect(() => {
    if (!followTarget) return
    void refresh(followTarget.path)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followTarget?.nonce])

  // 上传全部走传输队列（排队后台跑，统一展示进度）
  const handleUpload = (localPaths: string[]): void => {
    if (localPaths.length === 0) return
    setError(null)
    void api.sftp
      .enqueueUpload(sessionId, localPaths, path)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }

  // 文件夹上传：Electron 由首文件绝对路径 + 相对路径推出所选文件夹根，交给主进程递归；
  // mock 无真实路径，直接传相对路径由 mock 层按段建目录
  const handleDirUpload = (files: File[]): void => {
    if (files.length === 0) return
    const abs = api.filePathForFile(files[0])
    const rel = files[0].webkitRelativePath
    if (abs && rel && rel.includes('/')) {
      const root = abs.slice(0, abs.length - rel.length).replace(/\/+$/, '')
      handleUpload([root])
    } else {
      handleUpload(files.map((f) => f.webkitRelativePath || f.name))
    }
  }

  // 下载走传输队列：先选保存路径（不启动传输），再入队
  const handleDownload = async (entry: SftpFileEntry): Promise<void> => {
    setError(null)
    try {
      const dest = await api.sftp.pickSavePath(entry.name)
      if (!dest) return
      void api.sftp
        .enqueueDownload(sessionId, joinPath(path, entry.name), dest)
        .catch((e) => setError(e instanceof Error ? e.message : String(e)))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const handleRemove = (entry: SftpFileEntry): void => {
    setPendingRemove(entry)
  }

  const submitRename = async (oldName: string): Promise<void> => {
    const newName = renameValue.trim()
    setRenaming(null)
    if (!newName || newName === oldName) return
    setError(null)
    try {
      await api.sftp.rename(
        sessionId,
        joinPath(path, oldName),
        joinPath(path, newName)
      )
      refresh(path)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const submitCreate = async (): Promise<void> => {
    const name = createValue.trim()
    setCreating(false)
    setCreateValue('')
    if (!name) return
    setError(null)
    try {
      await api.sftp.mkdir(sessionId, joinPath(path, name))
      refresh(path)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const crumbs = path.split('/').filter((p) => p !== '')

  return (
    <div
      className={`file-panel ${dragOver ? 'drag-over' : ''}`}
      style={{ width }}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const paths = Array.from(e.dataTransfer.files)
          .map((f) => api.filePathForFile(f) || f.name)
          .filter(Boolean)
        handleUpload(paths)
      }}
    >
      <div className="fp-resizer" onMouseDown={onResizeStart} />
      <div className="fp-nav">
        <select
          className="fp-quick-dir"
          value=""
          onChange={(e) => {
            // 失败时保持 pathInput 与当前列表一致（成功时 refresh 内部会同步 pathInput）
            if (e.target.value) void refresh(e.target.value)
          }}
        >
          <option value="" disabled>
            快捷目录 ▾
          </option>
          {QUICK_DIRS.map((d) => (
            <option key={d.path} value={d.path}>
              {d.label}
            </option>
          ))}
        </select>
        <form
          className="fp-path-form"
          onSubmit={(e) => {
            e.preventDefault()
            refresh(pathInput.trim() || '.')
          }}
        >
          <input
            className="fp-path-input"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="输入路径，回车跳转"
          />
        </form>
        <div className="fp-crumbs">
          <span className="crumb" onClick={() => { refresh('.'); setPathInput('.') }}>
            家目录
          </span>
          {crumbs.map((c, i) =>
            c === '.' ? null : (
              <span key={i}>
                <span className="sep">/</span>
                <span
                  className="crumb"
                  onClick={() => {
                    const p = crumbs.slice(0, i + 1).join('/')
                    refresh(p)
                    setPathInput(p)
                  }}
                >
                  {c}
                </span>
              </span>
            )
          )}
        </div>
        <input
          className="fp-filter"
          aria-label="过滤当前目录"
          placeholder="过滤当前目录…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button
          className="fp-btn"
          aria-label="刷新"
          title="刷新"
          onClick={() => refresh(path)}
        >
          ⟳
        </button>
        <button
          className={`fp-btn ${showHidden ? 'active' : ''}`}
          aria-label={showHidden ? '隐藏以 . 开头的文件' : '显示以 . 开头的隐藏文件'}
          title={showHidden ? '隐藏以 . 开头的文件' : '显示以 . 开头的隐藏文件'}
          onClick={toggleHidden}
        >
          👁
        </button>
        <button
          className="fp-btn"
          aria-label="新建文件夹"
          title="新建文件夹"
          onClick={() => setCreating(true)}
        >
          +
        </button>
        <button
          className="fp-btn"
          aria-label="上传"
          title="上传"
          onClick={() => uploadInputRef.current?.click()}
        >
          ↑
        </button>
        <button
          className="fp-btn"
          aria-label="上传文件夹"
          title="上传文件夹"
          onClick={() => uploadDirInputRef.current?.click()}
        >
          ⇧
        </button>
        <button
          className="fp-btn"
          aria-label="关闭面板"
          title="关闭面板"
          onClick={onClose}
        >
          ×
        </button>
        <input
          ref={uploadInputRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const paths = Array.from(e.target.files ?? [])
              .map((f) => api.filePathForFile(f) || f.name)
              .filter(Boolean)
            handleUpload(paths)
            e.target.value = ''
          }}
        />
        <input
          ref={(el) => {
            uploadDirInputRef.current = el
            if (el) el.setAttribute('webkitdirectory', '')
          }}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            handleDirUpload(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </div>

      {error && <div className="fp-error">{error}</div>}

      <div className="fp-list">
        <div className="fp-row fp-head">
          <span className="fp-icon" />
          <span className="fp-name fp-sort" onClick={() => toggleSort('name')}>
            名称{sortKey === 'name' ? (sortAsc ? ' ↑' : ' ↓') : ''}
          </span>
          <span className="fp-size fp-sort" onClick={() => toggleSort('size')}>
            大小{sortKey === 'size' ? (sortAsc ? ' ↑' : ' ↓') : ''}
          </span>
          <span className="fp-time fp-sort" onClick={() => toggleSort('mtime')}>
            修改时间{sortKey === 'mtime' ? (sortAsc ? ' ↑' : ' ↓') : ''}
          </span>
          <span className="fp-actions" />
        </div>
        {creating && (
          <div className="fp-row">
            <span className="fp-icon">📁</span>
            <input
              className="fp-rename-input"
              autoFocus
              placeholder="文件夹名称"
              value={createValue}
              onChange={(e) => setCreateValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitCreate()
                if (e.key === 'Escape') setCreating(false)
              }}
              onBlur={submitCreate}
            />
          </div>
        )}
        {selected.size > 0 && (
          <div className="fp-batch">
            <span className="fp-batch-count">已选 {selected.size} 项</span>
            <button
              className="fp-op"
              title="下载所选到目录"
              onClick={() => void handleBatchDownload()}
            >
              ↓ 下载
            </button>
            <button
              className="fp-op danger"
              title="删除所选"
              onClick={() => {
                const items = visibleEntries.filter((e) => selected.has(e.name))
                setPendingBatchRemove(items)
              }}
            >
              🗑 删除
            </button>
            <button className="fp-op" onClick={() => setSelected(new Set())}>
              取消
            </button>
          </div>
        )}
        {visibleEntries.map((entry) => (
          <div
            key={entry.name}
            className={`fp-row${selected.has(entry.name) ? ' row-selected' : ''}`}
            onDoubleClick={() => {
              if (entry.isDir) refresh(joinPath(path, entry.name))
              else handleDownload(entry)
            }}
          >
            <input
              type="checkbox"
              className="fp-check"
              aria-label={`选择 ${entry.name}`}
              checked={selected.has(entry.name)}
              onClick={(e) => e.stopPropagation()}
              onChange={() => toggleSelect(entry.name)}
            />
            <span className="fp-icon">{fileIcon(entry)}</span>
            {renaming === entry.name ? (
              <input
                className="fp-rename-input"
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitRename(entry.name)
                  if (e.key === 'Escape') setRenaming(null)
                }}
                onBlur={() => submitRename(entry.name)}
              />
            ) : (
              <span className="fp-name" title={entry.name}>
                {entry.name}
              </span>
            )}
            <span className="fp-size">
              {entry.isDir ? '' : formatSize(entry.size)}
            </span>
            <span className="fp-time">{formatTime(entry.mtime)}</span>
            <span className="fp-actions">
              <button
                className="fp-op"
                title="下载"
                onClick={() => handleDownload(entry)}
              >
                ↓
              </button>
              <button
                className="fp-op"
                title="重命名"
                onClick={() => {
                  setRenaming(entry.name)
                  setRenameValue(entry.name)
                }}
              >
                ✎
              </button>
              <button
                className="fp-op danger"
                title="删除"
                onClick={() => handleRemove(entry)}
              >
                🗑
              </button>
            </span>
          </div>
        ))}
        {!loading && visibleEntries.length === 0 && !creating &&
          (entries.length === 0 ? (
            <EmptyState
              icon="📂"
              title="空目录"
              desc="把文件拖进来即可上传，也可以点右侧按钮选择文件"
              actionLabel="上传文件"
              onAction={() => uploadInputRef.current?.click()}
            />
          ) : (
            <EmptyState
              icon="🔍"
              title="没有匹配的文件"
              desc={
                showHidden
                  ? '换个过滤关键词试试'
                  : '部分隐藏文件未显示，可点右上角 👁 开启'
              }
            />
          ))}
        {loading && <div className="fp-empty">加载中...</div>}
      </div>

      {progress?.done && progress.error && (
        <div className="fp-error">传输失败：{progress.error}</div>
      )}

      {tasks.length > 0 && (
        <div className="fp-queue">
          <div className="fp-queue-head">
            <span>
              传输队列 ·{' '}
              {tasks.filter((t) => t.status === 'running' || t.status === 'queued').length} 进行中
            </span>
            <button
              className="fp-queue-clear"
              onClick={() => void api.sftp.clearFinishedTasks()}
            >
              清空已完成
            </button>
          </div>
          {tasks.map((t) => {
            const active = t.status === 'queued' || t.status === 'running' || t.status === 'paused'
            const statusText =
              t.status === 'queued'
                ? '排队中'
                : t.status === 'running'
                  ? `${t.file || t.label} ${t.percent}%`
                  : t.status === 'paused'
                    ? '已暂停'
                    : t.status === 'done'
                      ? '完成'
                      : t.status === 'cancelled'
                        ? '已取消'
                        : '失败'
            return (
              <div key={t.id} className={`fp-queue-row st-${t.status}`}>
                <span className="fp-queue-dir">{t.kind === 'upload' ? '⇧' : '⇩'}</span>
                <span className="fp-queue-label" title={t.error || t.label}>
                  {t.label}
                </span>
                <div
                  className="fp-queue-bar"
                  role="progressbar"
                  aria-label={`${t.kind === 'upload' ? '上传' : '下载'} ${t.label}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(t.percent)}
                >
                  <div
                    className="fp-queue-inner"
                    style={{ width: `${t.percent}%` }}
                  />
                </div>
                <span className="fp-queue-status" title={t.error}>
                  {statusText}
                </span>
                {active && (
                  <button
                    className="fp-op"
                    aria-label={t.status === 'paused' ? '继续' : '暂停'}
                    title={t.status === 'paused' ? '继续' : '暂停'}
                    onClick={() =>
                      void (t.status === 'paused'
                        ? api.sftp.resumeTask(t.id)
                        : api.sftp.pauseTask(t.id))
                    }
                  >
                    {t.status === 'paused' ? '▶' : '⏸'}
                  </button>
                )}
                {active && (
                  <button
                    className="fp-op danger"
                    aria-label="取消任务"
                    title="取消任务"
                    onClick={() => void api.sftp.cancelTask(t.id)}
                  >
                    ×
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {pendingBatchRemove && (
        <ConfirmModal
          title="批量删除"
          message={`确定删除选中的 ${pendingBatchRemove.length} 项吗？\n文件夹内的全部内容会被一并删除。`}
          danger
          okText="删除"
          onOk={() => void confirmBatchRemove()}
          onCancel={() => setPendingBatchRemove(null)}
        />
      )}
      {pendingRemove && (
        <ConfirmModal
          title={pendingRemove.isDir ? '删除文件夹' : '删除文件'}
          message={
            pendingRemove.isDir
              ? `确定删除文件夹「${pendingRemove.name}」吗？\n文件夹内的全部内容会被一并删除。`
              : `确定删除文件「${pendingRemove.name}」吗？`
          }
          danger
          okText="删除"
          onOk={() => {
            const entry = pendingRemove
            setPendingRemove(null)
            setError(null)
            api.sftp
              .remove(sessionId, joinPath(path, entry.name), entry.isDir)
              .then(() => refresh(path))
              .catch((e) =>
                setError(e instanceof Error ? e.message : String(e))
              )
          }}
          onCancel={() => setPendingRemove(null)}
        />
      )}
    </div>
  )
}
