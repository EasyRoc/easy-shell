import { useEffect, useMemo, useRef, useState } from 'react'
import type { SSHConnection } from '../../../shared/types'
import { useModalFocus } from '../useModalFocus'

interface Props {
  connections: SSHConnection[]
  onClose: () => void
  onConnect: (c: SSHConnection) => void
  onNewConnection: () => void
  onImportConfig: () => void
  onCreateGroup: () => void
  onOpenSettings: () => void
  onEdit: (c: SSHConnection) => void
  /** v1.5.0 补充动作 */
  onDisconnectAll?: () => void
  onCycleTheme?: () => void
  sessionCount?: number
}

interface Item {
  key: string
  icon: string
  title: string
  subtitle?: string
  run: () => void
}

// v1.1.0 命令面板：Cmd/Ctrl+K 唤起，搜连接、执行常用动作（VS Code 风格键盘导航）
export default function CommandPalette(props: Props): JSX.Element {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  // v2.1.0 Tab 困在面板内 + 关闭后焦点还原（input 的 autoFocus 优先，hook 不抢已有焦点）
  useModalFocus(ref)

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase()
    const match = (...fields: (string | undefined)[]): boolean =>
      !q || fields.some((f) => f?.toLowerCase().includes(q))
    const connItems: Item[] = props.connections
      .filter((c) => match(c.name, c.host, c.remark, c.username))
      .map((c) => ({
        key: 'conn-' + c.id,
        icon: '🔗',
        title: c.name || c.host,
        subtitle: `${c.username}@${c.host}:${c.port}`,
        run: () => props.onConnect(c)
      }))
    const editItems: Item[] = props.connections
      .filter((c) => match(c.name, c.host, '编辑'))
      .map((c) => ({
        key: 'edit-' + c.id,
        icon: '✏️',
        title: `编辑 ${c.name || c.host}`,
        subtitle: `${c.username}@${c.host}:${c.port}`,
        run: () => props.onEdit(c)
      }))
    const actions: Item[] = [
      {
        key: 'act-new',
        icon: '+',
        title: '新建 SSH 连接',
        run: props.onNewConnection
      },
      {
        key: 'act-import',
        icon: '⤓',
        title: '导入 ssh config',
        subtitle: '从 ~/.ssh/config 批量导入连接',
        run: props.onImportConfig
      },
      {
        key: 'act-group',
        icon: '📁',
        title: '新建分组',
        run: props.onCreateGroup
      },
      {
        key: 'act-settings',
        icon: '⚙️',
        title: '打开设置',
        subtitle: '主题、终端字号、跟随终端 cd',
        run: props.onOpenSettings
      },
      ...(props.onCycleTheme
        ? [
            {
              key: 'act-theme',
              icon: '🎨',
              title: '切换主题',
              subtitle: '循环切换下一套配色',
              run: props.onCycleTheme
            } as Item
          ]
        : []),
      ...(props.onDisconnectAll && (props.sessionCount ?? 0) > 0
        ? [
            {
              key: 'act-disconnect-all',
              icon: '⏏',
              title: `断开全部会话（${props.sessionCount}）`,
              subtitle: '关闭当前所有终端连接',
              run: props.onDisconnectAll
            } as Item
          ]
        : [])
    ].filter((a) => match(a.title, a.subtitle))
    return [...connItems, ...editItems, ...actions]
  }, [query, props])

  useEffect(() => {
    setActive(0)
  }, [query])

  // 键盘导航：↑↓ 移动、Enter 执行、Esc 关闭（捕获阶段，终端聚焦时也生效）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        props.onClose()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActive((a) => Math.min(a + 1, items.length - 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((a) => Math.max(a - 1, 0))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const item = items[active]
        if (item) {
          props.onClose()
          item.run()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [items, active, props])

  // 选中项滚入可视区
  useEffect(() => {
    const el = listRef.current?.children[active] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <div
      className="modal-mask palette-mask"
      onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}
    >
      <div className="palette" ref={ref} role="dialog" aria-label="命令面板">
        <input
          className="palette-input"
          aria-label="搜索连接或执行动作"
          autoFocus
          placeholder="搜索连接或执行动作…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="palette-list" ref={listRef} role="listbox" aria-label="匹配结果">
          {items.length === 0 && (
            <div className="palette-empty">无匹配结果</div>
          )}
          {items.map((item, i) => (
            <button
              key={item.key}
              className={`palette-item ${i === active ? 'active' : ''}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => {
                props.onClose()
                item.run()
              }}
            >
              <span className="palette-icon" aria-hidden="true">{item.icon}</span>
              <span className="palette-title">{item.title}</span>
              {item.subtitle && (
                <span className="palette-sub">{item.subtitle}</span>
              )}
            </button>
          ))}
        </div>
        <div className="palette-hint">↑↓ 选择 · Enter 执行 · Esc 关闭</div>
      </div>
    </div>
  )
}
