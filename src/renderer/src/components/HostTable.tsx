import { useState } from 'react'
import type { ConnectionGroup, SSHConnection } from '../../../shared/types'
import { api } from '../api'

interface Props {
  connections: SSHConnection[]
  onConnect: (c: SSHConnection) => void
  onEdit: (c: SSHConnection) => void
  onRemove: (c: SSHConnection) => void
  onToggleFav: (c: SSHConnection) => void
  onDuplicate?: (c: SSHConnection) => void
  onRefresh?: () => void
  onToast?: (msg: string) => void
  /** v1.5.0 列表排序状态与列头点击回调（名称/延迟列可排序） */
  sort?: { key: 'default' | 'name' | 'latency'; asc: boolean }
  onSortToggle?: (key: 'name' | 'latency') => void
  /** v1.5.0 批量操作：分组列表与批量回调（不传则不显示复选列） */
  groups?: ConnectionGroup[]
  onBatchDelete?: (ids: string[]) => void
  onBatchMove?: (ids: string[], groupId: string | null) => void
}

/** 可排序列头内容：点击切换升降序，箭头指示当前方向（外层 th 由调用处提供） */
function SortTh(p: {
  label: string
  sortKey: 'name' | 'latency'
  sort?: Props['sort']
  onSortToggle?: Props['onSortToggle']
}): JSX.Element {
  const active = p.sort?.key === p.sortKey
  const arrow = active ? (p.sort?.asc ? '↑' : '↓') : ''
  if (!p.onSortToggle) return <>{p.label}</>
  return (
    <button
      type="button"
      className={`th-sort${active ? ' active' : ''}`}
      onClick={() => p.onSortToggle?.(p.sortKey)}
    >
      {p.label}
      {arrow && <span className="th-arrow">{arrow}</span>}
    </button>
  )
}

type LatencyState = Record<string, { ms?: number; fail?: boolean }>

// 采集时间人性化（'刚刚' / '5 分钟前' / '2 小时前'）
function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return '刚刚'
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`
  return `${Math.floor(s / 86400)} 天前`
}

// 迷你使用率条（pct 为 null 显示灰条，≥80% 变警示色）
function UsageBar(p: { pct: number | null }): JSX.Element {
  const pct = p.pct == null ? 0 : Math.min(100, Math.max(0, p.pct))
  return (
    <span className={`usage-bar${p.pct != null && p.pct >= 80 ? ' high' : ''}`}>
      <span className="usage-bar-fill" style={{ width: `${pct}%` }} />
    </span>
  )
}

export default function HostTable(props: Props): JSX.Element {
  const [latency, setLatency] = useState<LatencyState>({})
  const [testing, setTesting] = useState<Record<string, boolean>>({})
  const [collecting, setCollecting] = useState<Record<string, boolean>>({})
  const [collectError, setCollectError] = useState<Record<string, string>>({})
  // 系统信息详情卡悬停态（连接 id）
  const [infoHover, setInfoHover] = useState<string | null>(null)
  // v1.5.0 批量选择（连接 id 集合）
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const hasBatch = !!(props.groups && (props.onBatchDelete || props.onBatchMove))
  const toggleSelect = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const toggleSelectAll = (): void => {
    setSelected((prev) =>
      prev.size === props.connections.length
        ? new Set()
        : new Set(props.connections.map((c) => c.id))
    )
  }
  const batchMove = (groupId: string | null): void => {
    if (selected.size === 0) return
    props.onBatchMove?.([...selected], groupId)
    setSelected(new Set())
  }

  const testOne = async (c: SSHConnection): Promise<void> => {
    setTesting((p) => ({ ...p, [c.id]: true }))
    const r = await api.ssh.test(c)
    setLatency((p) => ({
      ...p,
      [c.id]: r.ok ? { ms: r.latency } : { fail: true }
    }))
    setTesting((p) => ({ ...p, [c.id]: false }))
    // 持久化延迟结果，切页/重启后仍可见
    await api.connections.update(c.id, {
      lastLatency: r.ok ? (r.latency ?? null) : null
    })
    props.onRefresh?.()
  }

  const testAll = async (): Promise<void> => {
    for (const c of props.connections) {
      if (testing[c.id]) continue
      await testOne(c)
    }
  }

  const refreshInfo = async (c: SSHConnection): Promise<void> => {
    if (collecting[c.id]) return
    setCollecting((p) => ({ ...p, [c.id]: true }))
    setCollectError((p) => ({ ...p, [c.id]: '' }))
    const r = await api.ssh.collectInfo(c.id)
    if (!r.ok) {
      setCollectError((p) => ({
        ...p,
        [c.id]: r.error || '采集失败'
      }))
    }
    setCollecting((p) => ({ ...p, [c.id]: false }))
    props.onRefresh?.()
  }

  const copyAddr = (c: SSHConnection): void => {
    const addr = `${c.username}@${c.host}:${c.port}`
    void navigator.clipboard.writeText(addr)
    props.onToast?.(`已复制 ${addr}`)
  }

  const anyTesting = props.connections.some((c) => testing[c.id])

  if (props.connections.length === 0) {
    return <div className="empty">暂无连接，点击左上角「+ SSH」新建一个吧</div>
  }

  return (
    <div className="host-table">
      {hasBatch && selected.size > 0 && (
        <div className="batch-bar">
          <span className="batch-count">已选 {selected.size} 个</span>
          <select
            className="batch-move"
            value=""
            onChange={(e) => {
              if (e.target.value === '__ungrouped__') batchMove(null)
              else if (e.target.value) batchMove(e.target.value)
            }}
          >
            <option value="" disabled>
              移动到分组…
            </option>
            <option value="__ungrouped__">未分组</option>
            {props.groups!.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <button
            className="btn danger batch-del"
            onClick={() => {
              props.onBatchDelete?.([...selected])
              setSelected(new Set())
            }}
          >
            删除
          </button>
          <button className="btn" onClick={() => setSelected(new Set())}>
            取消
          </button>
        </div>
      )}
      <table>
        <thead>
          <tr>
            {hasBatch && (
              <th style={{ width: 36 }}>
                <input
                  type="checkbox"
                  aria-label="全选"
                  checked={
                    props.connections.length > 0 &&
                    selected.size === props.connections.length
                  }
                  onChange={toggleSelectAll}
                />
              </th>
            )}
            <th style={{ width: 40 }}></th>
            <th style={{ width: 130 }}>
              <SortTh
                label="延迟"
                sortKey="latency"
                sort={props.sort}
                onSortToggle={props.onSortToggle}
              />
              <button
                className="link test-all-btn"
                onClick={() => void testAll()}
                disabled={anyTesting}
              >
                {anyTesting ? '测试中…' : '全部测试'}
              </button>
            </th>
            <th style={{ width: 220 }}>信息</th>
            <SortTh label="名称" sortKey="name" sort={props.sort} onSortToggle={props.onSortToggle} />
            <th>地址</th>
            <th style={{ width: 200 }}>操作</th>
          </tr>
        </thead>
        <tbody>
          {props.connections.map((c) => {
            const l = latency[c.id]
            const saved = l?.ms === undefined ? c.lastLatency : undefined
            return (
              <tr
                key={c.id}
                tabIndex={0}
                draggable
                className={selected.has(c.id) ? 'row-selected' : ''}
                onDragStart={(e) => {
                  // 拖拽归组：行作为拖源，侧栏分组/「全部」为落点
                  e.dataTransfer.setData('application/x-easy-shell-conn', c.id)
                  e.dataTransfer.effectAllowed = 'move'
                  e.currentTarget.classList.add('dragging')
                }}
                onDragEnd={(e) => {
                  e.currentTarget.classList.remove('dragging')
                }}
                onDoubleClick={() => props.onConnect(c)}
                onKeyDown={(e) => {
                  // 行键盘导航：Enter 连接，↑↓ 在行间移动焦点
                  if (e.key === 'Enter') {
                    props.onConnect(c)
                    return
                  }
                  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault()
                    const trs = [
                      ...document.querySelectorAll<HTMLTableRowElement>(
                        'tbody tr'
                      )
                    ]
                    const idx = trs.indexOf(e.currentTarget)
                    const next = trs[idx + (e.key === 'ArrowDown' ? 1 : -1)]
                    next?.focus()
                  }
                }}
              >
                {hasBatch && (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`选择 ${c.name || c.host}`}
                      checked={selected.has(c.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelect(c.id)}
                    />
                  </td>
                )}
                <td>
                  <button
                    className={`star ${c.favorite ? 'on' : ''}`}
                    title={c.favorite ? '取消收藏' : '收藏'}
                    onClick={() => props.onToggleFav(c)}
                  >
                    {c.favorite ? '★' : '☆'}
                  </button>
                </td>
                <td>
                  {testing[c.id] ? (
                    <span className="latency testing">测试中…</span>
                  ) : l?.fail ? (
                    <span className="latency fail">失败</span>
                  ) : l?.ms !== undefined ? (
                    <span className="latency">● {l.ms} ms</span>
                  ) : saved != null ? (
                    <span className="latency saved" title="上次测试结果">
                      ● {saved} ms
                    </span>
                  ) : (
                    <button className="link" onClick={() => void testOne(c)}>
                      测延迟
                    </button>
                  )}
                </td>
                <td>
                  <div className="sys-info-cell">
                    {collecting[c.id] ? (
                      <span className="sys-info loading">采集ing…</span>
                    ) : c.sysInfo ? (
                      <span
                        className="sys-info"
                        tabIndex={0}
                        onMouseEnter={() => setInfoHover(c.id)}
                        onMouseLeave={() => setInfoHover((h) => (h === c.id ? null : h))}
                        onFocus={() => setInfoHover(c.id)}
                        onBlur={() => setInfoHover((h) => (h === c.id ? null : h))}
                      >
                        {c.sysInfo.os} · {c.sysInfo.cpuCores}核 ·{' '}
                        {c.sysInfo.memTotal} · {c.sysInfo.diskTotal}
                        {infoHover === c.id && (
                          <span className="sys-info-card" onClick={(e) => e.stopPropagation()}>
                            <div className="sic-row sic-title">
                              {c.sysInfo.os}
                              <span className="sic-time">{timeAgo(c.sysInfo.collectedAt)}采集</span>
                            </div>
                            <div className="sic-row">
                              <span className="sic-label">CPU</span>
                              <UsageBar pct={c.sysInfo.cpuUsage ?? null} />
                              <span className="sic-val">
                                {c.sysInfo.cpuUsage != null ? `${c.sysInfo.cpuUsage}%` : '无数据'}
                                {c.sysInfo.cpuCores ? ` · ${c.sysInfo.cpuCores}核` : ''}
                              </span>
                            </div>
                            <div className="sic-row">
                              <span className="sic-label">内存</span>
                              <UsageBar pct={c.sysInfo.memUsage ?? null} />
                              <span className="sic-val">
                                {c.sysInfo.memUsed
                                  ? `${c.sysInfo.memUsed}/${c.sysInfo.memTotal}${
                                      c.sysInfo.memUsage != null ? ` · ${c.sysInfo.memUsage}%` : ''
                                    }`
                                  : c.sysInfo.memTotal}
                              </span>
                            </div>
                            {c.sysInfo.uptime && c.sysInfo.uptime !== '-' && (
                              <div className="sic-row">
                                <span className="sic-label">运行</span>
                                <span className="sic-val">{c.sysInfo.uptime}</span>
                              </div>
                            )}
                            {c.sysInfo.partitions && c.sysInfo.partitions.length > 0 && (
                              <>
                                <div className="sic-sep" />
                                {c.sysInfo.partitions.map((p) => (
                                  <div className="sic-row" key={`${p.fs}${p.mount}`}>
                                    <span className="sic-label" title={p.fs}>
                                      {p.mount}
                                    </span>
                                    <UsageBar pct={p.usePct} />
                                    <span className="sic-val">
                                      {p.used}/{p.size} · {p.usePct}%
                                    </span>
                                  </div>
                                ))}
                              </>
                            )}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span
                        className="sys-info sys-info-empty"
                        title={
                          collectError[c.id]
                            ? `采集失败：${collectError[c.id]}`
                            : '未采集'
                        }
                      >
                        -
                      </span>
                    )}
                    <button
                      className={`sys-info-refresh ${collecting[c.id] ? 'spinning' : ''}`}
                      title="刷新系统信息"
                      disabled={collecting[c.id]}
                      onClick={() => void refreshInfo(c)}
                    >
                      ⟳
                    </button>
                  </div>
                </td>
                <td>
                  <div className="host-name" title={c.name || c.host}>
                    {c.name || c.host}
                  </div>
                  {c.remark && (
                    <div style={{ fontSize: 12, color: '#636366' }}>
                      {c.remark}
                    </div>
                  )}
                </td>
                <td>
                  <button
                    className="host-addr"
                    title="点击复制"
                    onClick={() => copyAddr(c)}
                  >
                    {c.host}:{c.port}
                  </button>
                </td>
                <td>
                  <div className="row-actions">
                    <button
                      className="btn primary"
                      onClick={() => props.onConnect(c)}
                    >
                      连接
                    </button>
                    {props.onDuplicate && (
                      <button
                        className="link"
                        title="以此连接的配置新建一个副本"
                        onClick={() => props.onDuplicate?.(c)}
                      >
                        复制
                      </button>
                    )}
                    <button className="link" onClick={() => props.onEdit(c)}>
                      编辑
                    </button>
                    <button className="link" onClick={() => props.onRemove(c)}>
                      删除
                    </button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
