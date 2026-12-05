import { useEffect, type RefObject } from 'react'

// × 关闭钮不进 Tab 序（Esc 等价可达），否则它霸占首位导致 Shift+Tab 边界判断失配
const FOCUSABLE =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not(.modal-close), [tabindex]:not([tabindex="-1"]):not(.modal-close)'

// 表单弹窗优先聚焦输入类控件（× 关闭钮通常在 DOM 最前，不适合做落点），
// 纯确认弹窗（ConfirmModal）无输入控件时自然落到「取消」按钮
const INITIAL_FOCUS =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])'

const focusInto = (root: HTMLElement): void => {
  const first =
    root.querySelector<HTMLElement>(INITIAL_FOCUS) ||
    root.querySelector<HTMLElement>(FOCUSABLE)
  if (first) {
    first.focus()
  } else {
    root.tabIndex = -1
    root.focus()
  }
}

// 弹窗焦点管理（v2.0.0）：打开时焦点入弹窗（优先首个可交互元素，否则容器本身），
// Tab / Shift+Tab 循环困在弹窗内，不逃逸到遮罩后面的界面。Esc 行为由各弹窗自行保留。
export function useModalFocus(ref: RefObject<HTMLElement>): void {
  useEffect(() => {
    const root = ref.current
    if (!root) return
    // v2.1.0 焦点还原：记录打开时的焦点元素，卸载时还原（键盘操作链不中断）
    const prev = document.activeElement as HTMLElement | null
    const restore = (): void => {
      if (prev && prev.isConnected && prev.offsetParent !== null) prev.focus()
    }
    // 组件已有自己的初始聚焦（如 PromptModal 的输入框）时不抢焦点
    if (!root.contains(document.activeElement)) {
      focusInto(root)
    }

    // xterm 等组件会在挂载后异步抢焦点（终端页里开弹窗时），
    // 对齐菜单组件的模式：rAF 重试拉回，用户已主动聚焦弹窗内其他元素则不干预
    let raf = 0
    let n = 0
    const ensure = (): void => {
      const cur = ref.current
      if (!cur) return
      const ae = document.activeElement
      const stolen =
        !ae ||
        ae === document.body ||
        (ae instanceof HTMLElement && ae.classList.contains('xterm-helper-textarea'))
      if (stolen && !cur.contains(ae)) focusInto(cur)
      if (n < 90) {
        n++
        raf = requestAnimationFrame(ensure)
      }
    }
    raf = requestAnimationFrame(ensure)

    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab' || !ref.current) return
      const items = [
        ...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)
      ].filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (items.length === 0) return
      const active = document.activeElement as HTMLElement | null
      const inside = active && ref.current!.contains(active)
      const firstEl = items[0]
      const lastEl = items[items.length - 1]
      if (e.shiftKey) {
        if (!inside || active === firstEl) {
          e.preventDefault()
          lastEl.focus()
        }
      } else {
        if (!inside || active === lastEl) {
          e.preventDefault()
          firstEl.focus()
        }
      }
    }
    // 捕获阶段：统一拦 Tab，避免焦点先落到背景元素
    document.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true)
      restore()
    }
    // 仅在挂载时执行一次：弹窗打开即固定焦点环境
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
