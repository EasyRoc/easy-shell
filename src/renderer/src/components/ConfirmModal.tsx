import { useEffect, useRef, type ReactNode } from 'react'
import { useModalFocus } from '../useModalFocus'

interface Props {
  title: string
  message: string
  /** message 下方的附加内容（如指纹对比 mono 块） */
  detail?: ReactNode
  danger?: boolean
  okText?: string
  onOk: () => void
  onCancel: () => void
}

// 应用内确认弹窗（替代 window.confirm，风格与整体一致）
export default function ConfirmModal(props: Props): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useModalFocus(ref)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onCancel()
    }
    // 捕获阶段监听，避免被聚焦组件拦截
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [props.onCancel])

  return (
    <div
      className="modal-mask"
      onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()}
    >
      <div className="confirm-modal" ref={ref}>
        <div className="prompt-title">{props.title}</div>
        <div className="confirm-message">{props.message}</div>
        {props.detail}
        <div className="prompt-actions">
          <button className="btn" onClick={props.onCancel}>
            取消
          </button>
          <button
            className={`btn ${props.danger ? 'danger-solid' : 'primary'}`}
            onClick={props.onOk}
          >
            {props.okText ?? '确定'}
          </button>
        </div>
      </div>
    </div>
  )
}
