// 快捷命令片段（提案 1.2-7）：localStorage 持久化的常用命令列表，
// 终端工具条下拉一键发送到当前会话；confirm 为 true 的片段发送前需确认（防误发）。
import { useSyncExternalStore } from 'react'

export interface Snippet {
  id: string
  name: string
  cmd: string
  /** 发送前弹确认 */
  confirm: boolean
}

const STORAGE_KEY = 'easy-shell-snippets'

function load(): Snippet[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Partial<Snippet>[]
    return parsed
      .filter((s) => typeof s.cmd === 'string' && s.cmd.trim() !== '')
      .map((s) => ({
        id: s.id || crypto.randomUUID(),
        name: s.name || '',
        cmd: s.cmd!,
        confirm: !!s.confirm
      }))
  } catch {
    return []
  }
}

let current: Snippet[] = load()
const listeners = new Set<() => void>()

export function getSnippets(): Snippet[] {
  return current
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    /* 写入失败不阻塞 */
  }
  listeners.forEach((fn) => fn())
}

export function addSnippet(s: Omit<Snippet, 'id'>): void {
  current = [...current, { ...s, id: crypto.randomUUID() }]
  persist()
}

export function updateSnippet(id: string, patch: Partial<Omit<Snippet, 'id'>>): void {
  current = current.map((s) => (s.id === id ? { ...s, ...patch } : s))
  persist()
}

export function removeSnippet(id: string): void {
  current = current.filter((s) => s.id !== id)
  persist()
}

export function moveSnippet(id: string, dir: -1 | 1): void {
  const idx = current.findIndex((s) => s.id === id)
  const next = idx + dir
  if (idx === -1 || next < 0 || next >= current.length) return
  const copy = [...current]
  ;[copy[idx], copy[next]] = [copy[next], copy[idx]]
  current = copy
  persist()
}

export function subscribeSnippets(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** React hook：返回当前片段列表，变更时触发重渲染 */
export function useSnippets(): Snippet[] {
  useSyncExternalStore(subscribeSnippets, () => current)
  return current
}
