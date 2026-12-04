import { useEffect, useRef } from 'react'
import { Snippet } from '../snippets'

interface Props {
  x: number
  y: number
  snippets: Snippet[]
  onSend: (s: Snippet) => void
  onManage: () => void
  onDismiss: () => void
}

// 需与 styles.css 中 .snippet-menu 的 width 保持同步
const MENU_W = 240

// 命令片段下拉：发送片段 / 管理入口
// 键盘化（v1.9.0）：对齐 v0.8.0 菜单规范——打开即聚焦首项，↑↓ 移动，Enter/空格触发，Esc 关闭
export default function SnippetMenu(props: Props): JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onDismiss()
    }
    // 捕获阶段监听：终端聚焦时 xterm 会拦截（stopPropagation）keydown，冒泡级收不到 Esc
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [props.onDismiss])

  useEffect(() => {
    // 同步聚焦 + rAF 兜底重试（对齐 TabContextMenu；空态无可聚焦项时静默跳过）
    const focusFirst = (): void => {
      const menu = menuRef.current
      if (!menu) return
      const el = menu.querySelector<HTMLButtonElement>('button.ctx-item')
      if (!el) return
      if (!menu.contains(document.activeElement)) el.focus()
    }
    focusFirst()
    let raf = 0
    let n = 0
    const retry = (): void => {
      const menu = menuRef.current
      if (!menu) return
      focusFirst()
      if (!menu.contains(document.activeElement) && n < 90) {
        n++
        raf = requestAnimationFrame(retry)
      }
    }
    raf = requestAnimationFrame(retry)
    return () => cancelAnimationFrame(raf)
  }, [])

  // 下拉锚定在 ⌘ 按钮下沿，纵向不收拢（高度随片段数可变）；仅横向收拢避免超出右缘
  const left = Math.min(props.x, window.innerWidth - MENU_W - 8)

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (
      (e.key === 'Enter' || e.key === ' ') &&
      e.target instanceof HTMLElement &&
      e.target.classList.contains('ctx-item')
    ) {
      e.preventDefault()
      ;(e.target as HTMLButtonElement).click()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button.ctx-item'
      ) ?? [])
    ]
    if (items.length === 0) return
    const idx = items.indexOf(document.activeElement as HTMLButtonElement)
    const dir = e.key === 'ArrowDown' ? 1 : -1
    items[(idx + dir + items.length) % items.length]?.focus()
  }

  return (
    <>
      <div
        className="ctx-overlay"
        onClick={props.onDismiss}
        onContextMenu={(e) => {
          e.preventDefault()
          props.onDismiss()
        }}
      />
      <div
        ref={menuRef}
        className="ctx-menu snippet-menu"
        role="menu"
        style={{ left, top: props.y }}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {props.snippets.length === 0 && (
          <div className="snippet-menu-empty">暂无片段</div>
        )}
        {props.snippets.map((s) => (
          <button
            key={s.id}
            type="button"
            className="ctx-item snippet-send-item"
            role="menuitem"
            title={s.confirm ? '发送前将请求确认' : s.cmd}
            onClick={() => {
              props.onDismiss()
              props.onSend(s)
            }}
          >
            <span className="ctx-ic">▶</span>
            {s.name || s.cmd}
            {s.confirm && <em className="snippet-confirm-tag">需确认</em>}
          </button>
        ))}
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={() => {
            props.onDismiss()
            props.onManage()
          }}
        >
          <span className="ctx-ic">+</span>管理片段…
        </button>
      </div>
    </>
  )
}
