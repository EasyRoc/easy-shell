import type { JSX } from 'react'

interface Props {
  icon?: string
  title: string
  desc?: string
  actionLabel?: string
  onAction?: () => void
}

// 空状态规范：标题 + 说明 + 主行动按钮（参考 Atlassian empty state 模式）
export default function EmptyState(props: Props): JSX.Element {
  return (
    <div className="empty-state">
      {props.icon && <div className="empty-icon">{props.icon}</div>}
      <div className="empty-title">{props.title}</div>
      {props.desc && <div className="empty-desc">{props.desc}</div>}
      {props.actionLabel && props.onAction && (
        <button className="btn primary empty-action" onClick={props.onAction}>
          {props.actionLabel}
        </button>
      )}
    </div>
  )
}
