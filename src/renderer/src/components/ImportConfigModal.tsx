import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useModalFocus } from '../useModalFocus'
import type { SshConfigHost } from '../../../shared/types'

interface Props {
  onClose: () => void
  onImported: () => void
}

// v1.0.0 ssh config 导入弹窗：预览 ~/.ssh/config 的 Host 条目，勾选导入为连接
export default function ImportConfigModal(props: Props): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useModalFocus(ref)
  const [hosts, setHosts] = useState<SshConfigHost[]>([])
  const [cfgPath, setCfgPath] = useState('')
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    api.sshConfig
      .preview()
      .then(({ hosts, path }) => {
        if (!mounted) return
        setHosts(hosts)
        setCfgPath(path)
        // 默认勾选所有非重复条目
        setSelected(new Set(hosts.filter((h) => !h.duplicate).map((h) => h.name)))
      })
      .catch((e) => mounted && setError(e.message || String(e)))
      .finally(() => mounted && setLoading(false))
    return () => {
      mounted = false
    }
  }, [])

  // Esc 关闭弹窗（捕获阶段监听，与 HostEditModal 一致）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [props.onClose])

  const toggle = (name: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const doImport = async (): Promise<void> => {
    setError(null)
    const picked = hosts.filter((h) => selected.has(h.name))
    if (picked.length === 0) return
    try {
      const { imported } = await api.sshConfig.import(picked)
      setResult(`已导入 ${imported} 条连接`)
      props.onImported()
      setTimeout(() => props.onClose(), 900)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div
      className="modal-mask"
      onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}
    >
      <div className="modal import-modal" ref={ref}>
        <div className="modal-header">
          导入 ssh config
          <button className="modal-close" aria-label="关闭" onClick={props.onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          {loading && <div className="import-empty">读取中…</div>}
          {!loading && hosts.length === 0 && (
            <div className="import-empty">
              {error
                ? `读取失败：${error}`
                : `未在 ${cfgPath} 中找到可导入的 Host 条目`}
            </div>
          )}
          {!loading && hosts.length > 0 && (
            <>
              <div className="import-path">来源：{cfgPath}</div>
              <div className="import-list">
                {hosts.map((h) => (
                  <label
                    key={h.name}
                    className={`import-row ${h.duplicate ? 'dup' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(h.name)}
                      disabled={h.duplicate}
                      onChange={() => toggle(h.name)}
                    />
                    <span className="import-name" title={h.name}>
                      {h.name}
                    </span>
                    <span className="import-addr">
                      {h.user ? `${h.user}@` : ''}
                      {h.host}:{h.port}
                    </span>
                    <span className="import-tags">
                      {h.identityFile && <em>密钥</em>}
                      {h.proxyJump && <em title={`ProxyJump ${h.proxyJump}`}>跳板</em>}
                      {h.duplicate && <em className="dup-tag">已存在</em>}
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="modal-footer">
          {result && <span className="test-result ok">{result}</span>}
          {error && <span className="test-result fail">{error}</span>}
          <div className="spacer" />
          <button className="btn" onClick={props.onClose}>
            取消
          </button>
          <button
            className="btn primary"
            onClick={() => void doImport()}
            disabled={loading || selected.size === 0 || result !== null}
          >
            导入{selected.size > 0 ? `（${selected.size} 条）` : ''}
          </button>
        </div>
      </div>
    </div>
  )
}
