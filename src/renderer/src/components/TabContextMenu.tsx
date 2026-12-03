import { useEffect, useRef } from 'react'

interface Props {
  x: number
  y: number
  splitActive?: boolean
  onDuplicate: () => void
  onSplitHorizontal: () => void
  onSplitVertical: () => void
  onExitSplit?: () => void
  onClose: () => void
  onCloseOthers: () => void
  onCloseAll: () => void
  onDismiss: () => void
}

// 需与 styles.css 中 .ctx-menu 的 width/实际渲染高度保持同步
const MENU_W = 168
const MENU_H = 228

// 标签右键菜单：复制窗口 / 分屏 / 关闭系列
// 键盘化：打开即聚焦首个可用项，↑↓ 移动，Enter/空格触发，Esc 关闭
export default function TabContextMenu(props: Props): JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onDismiss()
    }
    // 用捕获阶段监听：终端聚焦时 xterm 会拦截（stopPropagation）keydown，冒泡级监听收不到 Esc
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [props.onDismiss])

  useEffect(() => {
    // 先同步聚焦（挂载即生效），再以 rAF 重试兜底异步抢焦点；
    // 焦点逃出菜单就拉回（上限约 1.5s），用户在菜单内移动焦点则不干预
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

  // 边界收拢：靠右/靠下时往回收，避免超出窗口
  const left = Math.min(props.x, window.innerWidth - MENU_W - 8)
  const top = Math.min(props.y, window.innerHeight - MENU_H - 8)

  const click = (fn: () => void) => (): void => {
    props.onDismiss()
    fn()
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    // Enter/空格显式触发焦点项（不依赖浏览器原生按钮激活行为）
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
    const idx = items.indexOf(
      document.activeElement as HTMLButtonElement
    )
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
        className="ctx-menu"
        role="menu"
        style={{ left, top }}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onDuplicate)}
        >
          <span className="ctx-ic">⧉</span>复制窗口
        </button>
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onSplitHorizontal)}
        >
          <span className="ctx-ic">▥</span>向右分屏
        </button>
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onSplitVertical)}
        >
          <span className="ctx-ic">▤</span>向下分屏
        </button>
        {props.splitActive && props.onExitSplit && (
          <button
            type="button"
            className="ctx-item"
            role="menuitem"
            onClick={click(props.onExitSplit)}
          >
            <span className="ctx-ic">⊟</span>退出分屏
          </button>
        )}
        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onClose)}
        >
          <span className="ctx-ic">×</span>关闭
        </button>
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onCloseOthers)}
        >
          <span className="ctx-ic">⊘</span>关闭其他
        </button>
        <button
          type="button"
          className="ctx-item danger"
          role="menuitem"
          onClick={click(props.onCloseAll)}
        >
          <span className="ctx-ic">⊗</span>关闭全部
        </button>
      </div>
    </>
  )
}
