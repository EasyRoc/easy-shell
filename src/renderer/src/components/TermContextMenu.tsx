import { useEffect, useRef } from 'react'

interface Props {
  x: number
  y: number
  hasSelection: boolean
  onCopy: () => void
  onPaste: () => void
  onSelectAll: () => void
  onClear: () => void
  onZmodemUpload: () => void
  onDismiss: () => void
}

// 需与 styles.css 中 .ctx-menu 的 width/实际渲染高度保持同步
const MENU_W = 168
const MENU_H = 192

// 终端区域右键菜单：复制 / 粘贴 / 全选 / 清屏
// 键盘化：打开即聚焦首个可用项，↑↓ 移动，Enter/空格触发，Esc 关闭
export default function TermContextMenu(props: Props): JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onDismiss()
    }
    // 捕获阶段监听：终端聚焦时 xterm 会拦截 keydown，冒泡级监听收不到 Esc
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [props.onDismiss])

  useEffect(() => {
    // 先同步聚焦（挂载即生效），再以 rAF 重试兜底异步抢焦点；
    // 只要焦点逃出菜单就拉回（上限约 1.5s），用户在菜单内移动焦点则不干预
    const focusFirst = (): void => {
      const menu = menuRef.current
      if (!menu) return
      const el = menu.querySelector<HTMLButtonElement>(
        'button.ctx-item:not(:disabled)'
      )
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
      e.target.classList.contains('ctx-item') &&
      !(e.target as HTMLButtonElement).disabled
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
          className={`ctx-item ${props.hasSelection ? '' : 'disabled'}`}
          role="menuitem"
          disabled={!props.hasSelection}
          onClick={click(props.onCopy)}
        >
          <span className="ctx-ic">⧉</span>复制
        </button>
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onPaste)}
        >
          <span className="ctx-ic">📋</span>粘贴
        </button>
        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onSelectAll)}
        >
          <span className="ctx-ic">▣</span>全选
        </button>
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onClear)}
        >
          <span className="ctx-ic">🧹</span>清屏
        </button>
        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item"
          role="menuitem"
          onClick={click(props.onZmodemUpload)}
        >
          <span className="ctx-ic">📡</span>ZMODEM 上传
        </button>
      </div>
    </>
  )
}
