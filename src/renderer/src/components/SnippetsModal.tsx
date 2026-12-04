import { useEffect, useRef, useState } from 'react'
import { useModalFocus } from '../useModalFocus'
import {
  Snippet,
  addSnippet,
  moveSnippet,
  removeSnippet,
  updateSnippet,
  useSnippets
} from '../snippets'

interface Props {
  onClose: () => void
}

// 命令片段管理弹窗：增删改、排序、发送前确认勾选
export default function SnippetsModal({ onClose }: Props): JSX.Element {
  const snippets = useSnippets()
  const ref = useRef<HTMLDivElement>(null)
  // v2.0.0 焦点入弹窗 + Tab 循环 + Esc 关闭（对齐 modal 家族规范）
  useModalFocus(ref)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const [name, setName] = useState('')
  const [cmd, setCmd] = useState('')
  const [confirmSend, setConfirmSend] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)

  const resetForm = (): void => {
    setName('')
    setCmd('')
    setConfirmSend(false)
    setEditId(null)
  }

  const submit = (): void => {
    const c = cmd.trim()
    if (!c) return
    if (editId) {
      updateSnippet(editId, { name: name.trim(), cmd: c, confirm: confirmSend })
    } else {
      addSnippet({ name: name.trim(), cmd: c, confirm: confirmSend })
    }
    resetForm()
  }

  const startEdit = (s: Snippet): void => {
    setEditId(s.id)
    setName(s.name)
    setCmd(s.cmd)
    setConfirmSend(s.confirm)
  }

  return (
    <div
      className="modal-mask"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal snippets-modal" ref={ref}>
        <div className="modal-header">
          命令片段
          <button className="modal-close" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          {snippets.length === 0 && (
            <div className="snippets-empty">还没有片段，添加常用命令后可一键发送到当前会话</div>
          )}
          {snippets.map((s, i) => (
            <div className="snippet-row" key={s.id}>
              <span className="snippet-idx">{i + 1}</span>
              <div className="snippet-main">
                <div className="snippet-name">
                  {s.name || s.cmd}
                  {s.confirm && <em className="snippet-confirm-tag">需确认</em>}
                </div>
                <code className="snippet-cmd">{s.cmd}</code>
              </div>
              <div className="snippet-actions">
                <button
                  className="link-btn"
                  title="上移"
                  disabled={i === 0}
                  onClick={() => moveSnippet(s.id, -1)}
                >
                  ↑
                </button>
                <button
                  className="link-btn"
                  title="下移"
                  disabled={i === snippets.length - 1}
                  onClick={() => moveSnippet(s.id, 1)}
                >
                  ↓
                </button>
                <button className="link-btn" onClick={() => startEdit(s)}>
                  编辑
                </button>
                <button className="link-btn danger" onClick={() => removeSnippet(s.id)}>
                  删除
                </button>
              </div>
            </div>
          ))}

          <div className="snippet-form">
            <div className="snippet-form-title">{editId ? '编辑片段' : '添加片段'}</div>
            <input
              className="snippet-input"
              placeholder="名称（可选，如：清理日志）"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              className="snippet-input mono"
              placeholder="命令，如：tail -f /var/log/syslog"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
            />
            <label className="snippet-confirm-check">
              <input
                type="checkbox"
                checked={confirmSend}
                onChange={(e) => setConfirmSend(e.target.checked)}
              />
              发送前需要确认
            </label>
            <div className="prompt-actions">
              {editId && (
                <button className="btn" onClick={resetForm}>
                  取消编辑
                </button>
              )}
              <button className="btn primary" disabled={!cmd.trim()} onClick={submit}>
                {editId ? '保存' : '添加'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
