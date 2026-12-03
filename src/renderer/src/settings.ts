import { useSyncExternalStore } from 'react'
import { api } from './api'

// 终端显示设置：localStorage 持久化，变更实时通知订阅者（已打开的终端也会应用）
export interface AppSettings {
  fontSize: number
  scrollback: number
  /** SFTP 文件面板跟随终端 cd 切换目录 */
  sftpFollowTerminal: boolean
  /** 会话日志落盘：终端输出按连接+日期写入本地文件（主进程同步开关） */
  sessionLog: boolean
  /** SFTP 传输限速 KB/s（0 = 不限速） */
  transferSpeedKB: number
  /** 选中即复制：终端选中文本自动写入剪贴板 */
  copyOnSelect: boolean
}

export const FONT_SIZE_MIN = 10
export const FONT_SIZE_MAX = 24
export const SCROLLBACK_OPTIONS = [1000, 5000, 10000, 50000]
/** 限速选项（KB/s） */
export const SPEED_LIMIT_OPTIONS = [0, 512, 2048, 8192]

const STORAGE_KEY = 'easy-shell-settings'
export const DEFAULT_SETTINGS: AppSettings = {
  fontSize: 13,
  scrollback: 1000,
  sftpFollowTerminal: false,
  sessionLog: false,
  transferSpeedKB: 0,
  copyOnSelect: false
}

function load(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>
      return {
        fontSize: clampFontSize(parsed.fontSize ?? DEFAULT_SETTINGS.fontSize),
        scrollback: clampScrollback(parsed.scrollback ?? DEFAULT_SETTINGS.scrollback),
        sftpFollowTerminal: parsed.sftpFollowTerminal ?? DEFAULT_SETTINGS.sftpFollowTerminal,
        sessionLog: parsed.sessionLog ?? DEFAULT_SETTINGS.sessionLog,
        transferSpeedKB: parsed.transferSpeedKB ?? DEFAULT_SETTINGS.transferSpeedKB,
        copyOnSelect: parsed.copyOnSelect ?? DEFAULT_SETTINGS.copyOnSelect
      }
    }
    return { ...DEFAULT_SETTINGS }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function clampFontSize(n: number): number {
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n) || DEFAULT_SETTINGS.fontSize))
}

function clampScrollback(n: number): number {
  return SCROLLBACK_OPTIONS.includes(n) ? n : DEFAULT_SETTINGS.scrollback
}

let current: AppSettings = load()
const listeners = new Set<() => void>()

export function getSettings(): AppSettings {
  return current
}

export function setSettings(patch: Partial<AppSettings>): void {
  const next: AppSettings = {
    fontSize: patch.fontSize !== undefined ? clampFontSize(patch.fontSize) : current.fontSize,
    scrollback: patch.scrollback !== undefined ? clampScrollback(patch.scrollback) : current.scrollback,
    sftpFollowTerminal:
      patch.sftpFollowTerminal !== undefined
        ? patch.sftpFollowTerminal
        : current.sftpFollowTerminal,
    sessionLog: patch.sessionLog !== undefined ? patch.sessionLog : current.sessionLog,
    transferSpeedKB:
      patch.transferSpeedKB !== undefined ? patch.transferSpeedKB : current.transferSpeedKB,
    copyOnSelect: patch.copyOnSelect !== undefined ? patch.copyOnSelect : current.copyOnSelect
  }
  if (
    next.fontSize === current.fontSize &&
    next.scrollback === current.scrollback &&
    next.sftpFollowTerminal === current.sftpFollowTerminal &&
    next.sessionLog === current.sessionLog &&
    next.transferSpeedKB === current.transferSpeedKB &&
    next.copyOnSelect === current.copyOnSelect
  )
    return
  current = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    /* 写入失败不阻塞 */
  }
  // 会话日志开关同步主进程（对已开会话即时生效）
  void api.sessionLog.setEnabled(current.sessionLog)
  // 传输限速同步主进程（对队列中后续任务即时生效）
  void api.sftp.setSpeedLimit(current.transferSpeedKB)
  listeners.forEach((fn) => fn())
}

export function subscribeSettings(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** React hook：返回当前设置，变更时触发重渲染 */
export function useSettings(): AppSettings {
  useSyncExternalStore(subscribeSettings, () => current)
  return current
}
