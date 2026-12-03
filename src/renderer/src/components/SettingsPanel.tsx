import { useEffect, useMemo, useRef, useState } from 'react'
import { THEMES } from '../themes'
import { setTheme, useTheme } from '../theme'
import {
  DEFAULT_SETTINGS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  SCROLLBACK_OPTIONS,
  SPEED_LIMIT_OPTIONS,
  getSettings,
  setSettings,
  subscribeSettings
} from '../settings'
import type { AppSettings } from '../settings'
import { api } from '../api'

interface Props {
  onClose: () => void
}

// 设置面板：主题 + 终端 + 文件面板 + 快捷键（搜索过滤 / 已修改标识 / 一键恢复默认）
export default function SettingsPanel({ onClose }: Props): JSX.Element {
  const theme = useTheme()
  const [settings, applySettings] = useState<AppSettings>(getSettings())
  const [query, setQuery] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(
    () => subscribeSettings(() => applySettings(getSettings())),
    []
  )

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node | null
      if (!ref.current || !target) return
      if (ref.current.contains(target)) return
      // 点在开关按钮上时交给按钮自己的 toggle，避免“外部关闭后又被点开”
      if (target instanceof Element && target.closest('.theme-entry')) return
      onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])

  // 与默认值不同的项标「已修改」
  const modifiedKeys = useMemo(() => {
    const keys: (keyof AppSettings)[] = [
      'fontSize',
      'scrollback',
      'sftpFollowTerminal',
      'sessionLog',
      'transferSpeedKB',
      'copyOnSelect'
    ]
    return new Set(keys.filter((k) => settings[k] !== DEFAULT_SETTINGS[k]))
  }, [settings])

  const q = query.trim().toLowerCase()
  // 各段是否命中搜索（快捷键段是纯提示，按标题匹配）
  const hit = (...texts: string[]): boolean =>
    !q || texts.some((t) => t.toLowerCase().includes(q))

  const modifiedBadge = (key: keyof AppSettings): JSX.Element | null =>
    modifiedKeys.has(key) ? <em className="settings-modified">已修改</em> : null

  const showThemes = hit('主题', '外观', '配色')
  const showTerminal = hit('终端', '字号', '回滚行数', '日志')
  const showFiles = hit('文件面板', '跟随', 'cd')
  const showShortcuts = hit('快捷键', '复制会话', '关闭标签', '切换标签')
  const hasModified = modifiedKeys.size > 0

  return (
    <div className="theme-panel settings-panel" ref={ref}>
      <div className="settings-search-row">
        <input
          className="settings-search"
          placeholder="搜索设置…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          className="btn settings-reset"
          disabled={!hasModified}
          title={hasModified ? '把所有设置恢复为默认值' : '没有修改过的设置'}
          onClick={() => setSettings({ ...DEFAULT_SETTINGS })}
        >
          恢复默认
        </button>
      </div>
      {hasModified && (
        <div className="settings-modified-summary">
          {modifiedKeys.size} 项与默认不同
        </div>
      )}

      {showThemes && (
        <>
          <div className="theme-panel-title">外观</div>
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={`theme-card ${t.id === theme.id ? 'active' : ''}`}
              onClick={() => setTheme(t.id)}
            >
              <span className="swatches">
                <i style={{ background: t.vars['--bg'] }} />
                <i style={{ background: t.vars['--bg-panel'] }} />
                <i style={{ background: t.vars['--green'] }} />
              </span>
              {t.name}
            </button>
          ))}
        </>
      )}

      {showTerminal && (
        <>
          <div className="theme-panel-title">终端</div>
          <div className="settings-row">
            <span>
              字号{modifiedBadge('fontSize')}
            </span>
            <div className="settings-stepper">
              <button
                type="button"
                aria-label="减小字号"
                disabled={settings.fontSize <= FONT_SIZE_MIN}
                onClick={() => setSettings({ fontSize: settings.fontSize - 1 })}
              >
                −
              </button>
              <span>{settings.fontSize}</span>
              <button
                type="button"
                aria-label="增大字号"
                disabled={settings.fontSize >= FONT_SIZE_MAX}
                onClick={() => setSettings({ fontSize: settings.fontSize + 1 })}
              >
                +
              </button>
            </div>
          </div>
          <div className="settings-row">
            <span>
              回滚行数{modifiedBadge('scrollback')}
            </span>
            <select
              value={settings.scrollback}
              onChange={(e) => setSettings({ scrollback: Number(e.target.value) })}
            >
              {SCROLLBACK_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n >= 10000 ? `${n / 10000} 万行` : `${n} 行`}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <span>
              会话日志落盘{modifiedBadge('sessionLog')}
            </span>
            <div className="settings-row-controls">
              <button
                type="button"
                className="btn settings-open-dir"
                title="打开日志目录"
                onClick={() => void api.sessionLog.openDir()}
              >
                打开目录
              </button>
              <button
                type="button"
                className={`settings-toggle ${settings.sessionLog ? 'on' : ''}`}
                aria-pressed={settings.sessionLog}
                onClick={() => setSettings({ sessionLog: !settings.sessionLog })}
              >
                <i />
              </button>
            </div>
          </div>
          <div className="settings-hint">开启后终端输出按「连接名-日期」写入本地日志目录</div>
          <div className="settings-row">
            <span>
              选中即复制{modifiedBadge('copyOnSelect')}
            </span>
            <button
              type="button"
              className={`settings-toggle ${settings.copyOnSelect ? 'on' : ''}`}
              aria-pressed={settings.copyOnSelect}
              onClick={() => setSettings({ copyOnSelect: !settings.copyOnSelect })}
            >
              <i />
            </button>
          </div>
          <div className="settings-hint">开启后终端选中文本自动复制到剪贴板</div>
        </>
      )}

      {showFiles && (
        <>
          <div className="theme-panel-title">文件面板</div>
          <div className="settings-row">
            <span>
              跟随终端 cd{modifiedBadge('sftpFollowTerminal')}
            </span>
            <button
              type="button"
              className={`settings-toggle ${settings.sftpFollowTerminal ? 'on' : ''}`}
              aria-pressed={settings.sftpFollowTerminal}
              onClick={() =>
                setSettings({ sftpFollowTerminal: !settings.sftpFollowTerminal })
              }
            >
              <i />
            </button>
          </div>
          <div className="settings-hint">开启后终端里 cd 时文件面板同步切换目录</div>
          <div className="settings-row">
            <span>
              传输限速{modifiedBadge('transferSpeedKB')}
            </span>
            <select
              value={settings.transferSpeedKB}
              onChange={(e) => setSettings({ transferSpeedKB: Number(e.target.value) })}
            >
              {SPEED_LIMIT_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? '不限速' : `${n} KB/s`}
                </option>
              ))}
            </select>
          </div>
        </>
      )}

      {showTerminal && !q && (
        <div className="settings-hint">设置实时生效，新建终端也会使用当前设置</div>
      )}

      {showShortcuts && (
        <>
          <div className="theme-panel-title">快捷键</div>
          <div className="settings-hint">⌘/Ctrl+K 命令面板 · T 复制会话 · W 关闭标签</div>
          <div className="settings-hint">⌘/Ctrl+1~9 切换标签 · , 打开设置</div>
          <div className="settings-hint">终端内：C/V 复制粘贴 · F 搜索</div>
          <div className="settings-hint">终端内：+/− 字号缩放 · 0 复位</div>
        </>
      )}
    </div>
  )
}
