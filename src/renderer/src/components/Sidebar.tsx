import { useState } from 'react'
import type { SSHConnection, ConnectionGroup } from '../../../shared/types'
import type { GroupFilter } from '../App'

interface Props {
  groups: ConnectionGroup[]
  connections: SSHConnection[]
  filter: GroupFilter
  activeConnectionIds: Set<string>
  onSelect: (f: GroupFilter) => void
  onConnect: (c: SSHConnection) => void
  onCreateGroup: () => void
  onRemoveGroup: (id: string) => void
  onNewConnection: () => void
  onImportConfig: () => void
  /** v1.4.0 拖拽连接进分组：连接行拖到分组落组，拖到「全部」移出分组（groupId=null） */
  onDropConnection?: (connId: string, groupId: string | null) => void
}

// 侧栏落点统一读取的拖拽数据类型（与 HostTable 行 dragstart 对应）
const CONN_MIME = 'application/x-easy-shell-conn'

export default function Sidebar(props: Props): JSX.Element {
  const { groups, connections, filter, activeConnectionIds, onSelect } = props
  const [dragOver, setDragOver] = useState<string | null>(null)
  const favCount = connections.filter((c) => c.favorite).length
  const recentCount = connections.filter((c) => c.lastConnectedAt).length
  const countOf = (gid: string): number =>
    connections.filter((c) => c.groupId === gid).length

  // 分组卡片作为拖放落点的公共事件组
  const dropHandlers = (groupId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!props.onDropConnection || !e.dataTransfer.types.includes(CONN_MIME)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDragOver(groupId ?? '__all__')
    },
    onDragLeave: () => setDragOver((d) => (d === (groupId ?? '__all__') ? null : d)),
    onDrop: (e: React.DragEvent) => {
      setDragOver(null)
      if (!props.onDropConnection) return
      const connId = e.dataTransfer.getData(CONN_MIME)
      if (connId) {
        e.preventDefault()
        props.onDropConnection(connId, groupId)
      }
    }
  })

  return (
    <div className="sidebar">
      <div className="sidebar-actions">
        <button
          className="btn"
          title="从 ~/.ssh/config 导入连接"
          onClick={props.onImportConfig}
        >
          ⤓ config
        </button>
        <button className="btn" onClick={props.onCreateGroup}>
          + 分组
        </button>
        <button className="btn primary" onClick={props.onNewConnection}>
          + SSH
        </button>
      </div>
      <div className="group-tree">
        <button
          type="button"
          className={`group-item ${filter === 'all' ? 'active' : ''} ${dragOver === '__all__' ? 'drop-hint' : ''}`}
          onClick={() => onSelect('all')}
          {...(props.onDropConnection ? dropHandlers(null) : {})}
        >
          <span className="name">全部</span>
          <span className="count">{connections.length}</span>
        </button>
        <button
          type="button"
          className={`group-item ${filter === 'favorite' ? 'active' : ''}`}
          onClick={() => onSelect('favorite')}
        >
          <span className="name">收藏</span>
          <span className="count">{favCount}</span>
        </button>
        <button
          type="button"
          className={`group-item ${filter === 'recent' ? 'active' : ''}`}
          onClick={() => onSelect('recent')}
        >
          <span className="name">最近</span>
          <span className="count">{recentCount}</span>
        </button>

        {groups.map((g) => (
          <div key={g.id}>
            <button
              type="button"
              className={`group-item ${filter === g.id ? 'active' : ''} ${dragOver === g.id ? 'drop-hint' : ''}`}
              onClick={() => onSelect(g.id)}
              {...(props.onDropConnection ? dropHandlers(g.id) : {})}
            >
              <span className="name" title={g.name}>
                📁 {g.name}
              </span>
              <span className="count">{countOf(g.id)}</span>
              {/* button 内不能再嵌 button，删除钮用可聚焦 span 代替 */}
              <span
                className="del"
                role="button"
                tabIndex={0}
                aria-label="删除分组"
                title="删除分组"
                onClick={(e) => {
                  e.stopPropagation()
                  props.onRemoveGroup(g.id)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    e.stopPropagation()
                    props.onRemoveGroup(g.id)
                  }
                }}
              >
                ×
              </span>
            </button>
            {filter === g.id && (
              <div className="group-children">
                {connections
                  .filter((c) => c.groupId === g.id)
                  .map((c) => {
                    const online = activeConnectionIds.has(c.id)
                    return (
                      <div
                        key={c.id}
                        className="host-leaf"
                        title={`连接 ${c.host}:${c.port}`}
                        onClick={() => props.onConnect(c)}
                      >
                        <span className={`dot ${online ? '' : 'closed'}`} />
                        <span className="leaf-name">{c.name || c.host}</span>
                      </div>
                    )
                  })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
