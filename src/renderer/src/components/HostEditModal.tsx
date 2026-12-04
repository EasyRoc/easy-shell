import { useEffect, useRef, useState } from 'react'
import type {
  SSHConnection,
  ConnectionGroup,
  AuthType
} from '../../../shared/types'
import { api } from '../api'
import { useModalFocus } from '../useModalFocus'

interface Props {
  connection: SSHConnection | null // null 表示新建
  groups: ConnectionGroup[]
  /** 已保存连接列表（跳板机下拉用，排除当前连接） */
  connections: SSHConnection[]
  onClose: () => void
  onSave: (data: Omit<SSHConnection, 'id' | 'createdAt'>, id?: string) => void
}

type TabKey = 'basic' | 'advanced' | 'jump' | 'proxy' | 'init'

export default function HostEditModal(props: Props): JSX.Element {
  const c = props.connection
  const ref = useRef<HTMLDivElement>(null)
  useModalFocus(ref)
  const [tab, setTab] = useState<TabKey>('basic')
  const [name, setName] = useState(c?.name ?? '')
  const [groupId, setGroupId] = useState(c?.groupId ?? '')
  const [host, setHost] = useState(c?.host ?? '')
  const [port, setPort] = useState(String(c?.port ?? 22))
  const [authType, setAuthType] = useState<AuthType>(c?.authType ?? 'password')
  const [username, setUsername] = useState(c?.username ?? 'root')
  const [password, setPassword] = useState(c?.password ?? '')
  const [privateKeyPath, setPrivateKeyPath] = useState(c?.privateKeyPath ?? '')
  const [passphrase, setPassphrase] = useState(c?.passphrase ?? '')
  const [showPassphrase, setShowPassphrase] = useState(false)
  const [remark, setRemark] = useState(c?.remark ?? '')
  const [timeout, setTimeout_] = useState(String(c?.timeout ?? 10000))
  const [heartbeat, setHeartbeat] = useState(String(c?.heartbeat ?? 5000))
  // 跳板机 / 代理（互斥，二选一）
  const [jumpHostId, setJumpHostId] = useState<string | null>(
    c?.jumpHostId ?? null
  )
  const [proxy, setProxy] = useState(c?.proxy ?? null)
  // 初始化脚本（spec 2026-07-18）：连接成功后逐行自动执行
  const [initEnabled, setInitEnabled] = useState(c?.initScript?.enabled ?? false)
  const [initContent, setInitContent] = useState(c?.initScript?.content ?? '')
  const [testing, setTesting] = useState(false)
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  )

  // Esc 关闭弹窗（捕获阶段监听，避免被聚焦组件拦截）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [props.onClose])

  const buildData = (): Omit<SSHConnection, 'id' | 'createdAt'> => ({
    name: name.trim(),
    groupId: groupId || null,
    host: host.trim(),
    port: parseInt(port, 10) || 22,
    authType,
    username: username.trim(),
    password: authType === 'password' ? password : undefined,
    privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : undefined,
    passphrase: authType === 'privateKey' && passphrase ? passphrase : undefined,
    remark: remark.trim() || undefined,
    timeout: parseInt(timeout, 10) || 10000,
    heartbeat: parseInt(heartbeat, 10) || 5000,
    favorite: c?.favorite ?? false,
    lastConnectedAt: c?.lastConnectedAt,
    // 跳板/代理互斥，二选一写入
    jumpHostId: proxy ? null : jumpHostId,
    proxy: jumpHostId ? null : proxy,
    // 初始化脚本：内容为空视为未配置
    initScript:
      initEnabled && initContent.trim()
        ? { enabled: true, content: initContent }
        : null
  })

  // 跳板下拉候选：除当前连接外全部已保存连接（避免自跳）
  const jumpCandidates = props.connections.filter((x) => x.id !== c?.id)

  // v0.7.0 数值输入校验：端口 1-65535；超时/心跳留空用默认值，填写时必须是非负整数
  const NUM_RE = /^\d+$/
  const portNum = parseInt(port.trim(), 10)
  const portError = !NUM_RE.test(port.trim())
    ? '端口必须是数字'
    : portNum < 1 || portNum > 65535
      ? '端口范围 1-65535'
      : ''
  const timeoutError =
    timeout.trim() !== '' && !NUM_RE.test(timeout.trim())
      ? '需为 ≥0 的整数'
      : ''
  const heartbeatError =
    heartbeat.trim() !== '' && !NUM_RE.test(heartbeat.trim())
      ? '需为 ≥0 的整数'
      : ''

  const valid =
    host.trim().length > 0 &&
    username.trim().length > 0 &&
    !portError &&
    !timeoutError &&
    !heartbeatError

  const handleTest = async (): Promise<void> => {
    setTesting(true)
    setTestMsg(null)
    const r = await api.ssh.test(buildData())
    setTesting(false)
    setTestMsg(
      r.ok
        ? { ok: true, text: `连接成功，延迟 ${r.latency} ms` }
        : { ok: false, text: `连接失败：${(r.error || '').slice(0, 120)}` }
    )
  }

  const handleSubmit = (): void => {
    if (!valid) return
    props.onSave(buildData(), c?.id)
  }

  const tabs: { key: TabKey; label: string; disabled?: boolean }[] = [
    { key: 'basic', label: '基本信息' },
    { key: 'advanced', label: '连接设置' },
    { key: 'jump', label: '跳板机' },
    { key: 'proxy', label: '代理设置' },
    { key: 'init', label: '初始化' }
  ]

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" ref={ref}>
        <div className="modal-header">
          {c ? '编辑 SSH 连接' : '新建 SSH 连接'}
          <button className="modal-close" aria-label="关闭" onClick={props.onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="modal-tabs">
            {tabs.map((t) => (
              <button
                key={t.key}
                className={`modal-tab ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="modal-form">
            {tab === 'basic' && (
              <div className="form-stack">
                <section className="form-section">
                  <h3 className="form-section-title">连接</h3>
                  <div className="form-grid">
                    <label className="form-field">
                      <span className="form-field-label">名称</span>
                      <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="我的服务器"
                      />
                    </label>
                    <label className="form-field">
                      <span className="form-field-label">分组</span>
                      <select
                        value={groupId}
                        onChange={(e) => setGroupId(e.target.value)}
                      >
                        <option value="">未分组</option>
                        {props.groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="form-field form-field-wide">
                      <span className="form-field-label">地址</span>
                      <div className="input-group">
                        <input
                          value={host}
                          onChange={(e) => setHost(e.target.value)}
                          placeholder="192.168.1.1 或 example.com"
                        />
                        <input
                          className="input-port"
                          value={port}
                          onChange={(e) => setPort(e.target.value)}
                          placeholder="22"
                          inputMode="numeric"
                        />
                      </div>
                      <span
                        className={`form-field-hint ${portError ? 'field-error' : ''}`}
                      >
                        {portError || '目标 SSH 主机地址与端口'}
                      </span>
                    </label>
                  </div>
                </section>

                <section className="form-section">
                  <h3 className="form-section-title">认证</h3>
                  <div className="form-grid">
                    <label className="form-field">
                      <span className="form-field-label">验证方式</span>
                      <select
                        value={authType}
                        onChange={(e) => setAuthType(e.target.value as AuthType)}
                      >
                        <option value="password">密码</option>
                        <option value="privateKey">私钥</option>
                      </select>
                    </label>
                    <label className="form-field">
                      <span className="form-field-label">登录用户</span>
                      <input
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="root"
                      />
                    </label>
                    {authType === 'password' ? (
                      <label className="form-field form-field-wide">
                        <span className="form-field-label">登录密码</span>
                        <input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="登录密码"
                        />
                        <span className="form-field-hint">
                          使用用户名和密码完成 SSH 认证
                        </span>
                      </label>
                    ) : (
                      <>
                        <label className="form-field form-field-wide">
                          <span className="form-field-label">私钥</span>
                          <textarea
                            className="private-key-input"
                            value={privateKeyPath}
                            onChange={(e) => setPrivateKeyPath(e.target.value)}
                            placeholder="~/.ssh/id_rsa 或粘贴私钥内容"
                            rows={privateKeyPath.includes('\n') ? 6 : 3}
                          />
                          <span className="form-field-hint">
                            支持文件路径，或直接粘贴 PEM 私钥内容
                          </span>
                        </label>
                        <label className="form-field form-field-wide">
                          <span className="form-field-label">私钥口令</span>
                          <div className="input-password-wrap">
                            <input
                              type={showPassphrase ? 'text' : 'password'}
                              value={passphrase}
                              onChange={(e) => setPassphrase(e.target.value)}
                              placeholder="私钥有密码时填写，可留空"
                            />
                            <button
                              type="button"
                              className="input-visibility-btn"
                              title={showPassphrase ? '隐藏口令' : '显示口令'}
                              aria-label={showPassphrase ? '隐藏口令' : '显示口令'}
                              onClick={() => setShowPassphrase((v) => !v)}
                            >
                              {showPassphrase ? '隐藏' : '显示'}
                            </button>
                          </div>
                        </label>
                      </>
                    )}
                  </div>
                </section>

                <section className="form-section">
                  <h3 className="form-section-title">备注</h3>
                  <label className="form-field form-field-wide">
                    <span className="form-field-label">主机备注</span>
                    <textarea
                      className="remark-input"
                      value={remark}
                      onChange={(e) => setRemark(e.target.value)}
                      placeholder="可选，记录用途、环境等信息"
                      rows={3}
                    />
                  </label>
                </section>
              </div>
            )}

            {tab === 'advanced' && (
              <div className="form-stack">
                <section className="form-section">
                  <h3 className="form-section-title">连接参数</h3>
                  <div className="form-grid">
                    <label className="form-field">
                      <span className="form-field-label">超时时间</span>
                      <div className="input-with-unit">
                        <input
                          value={timeout}
                          onChange={(e) => setTimeout_(e.target.value)}
                          inputMode="numeric"
                        />
                        <span className="input-unit">毫秒</span>
                      </div>
                      <span
                        className={`form-field-hint ${timeoutError ? 'field-error' : ''}`}
                      >
                        {timeoutError || '留空使用默认 10000 ms'}
                      </span>
                    </label>
                    <label className="form-field">
                      <span className="form-field-label">心跳间隔</span>
                      <div className="input-with-unit">
                        <input
                          value={heartbeat}
                          onChange={(e) => setHeartbeat(e.target.value)}
                          inputMode="numeric"
                        />
                        <span className="input-unit">毫秒</span>
                      </div>
                      <span
                        className={`form-field-hint ${heartbeatError ? 'field-error' : ''}`}
                      >
                        {heartbeatError || '留空使用默认 5000 ms'}
                      </span>
                    </label>
                  </div>
                </section>
              </div>
            )}
            {tab === 'jump' && (
              <div className="form-stack">
                <section className="form-section">
                  <h3 className="form-section-title">跳板机</h3>
                  <label className="form-field">
                    <span className="form-field-label">经跳板机连接</span>
                    <select
                      value={jumpHostId ?? ''}
                      onChange={(e) => {
                        setJumpHostId(e.target.value || null)
                        // 与代理互斥：启用跳板时关闭代理
                        if (e.target.value && proxy) setProxy(null)
                      }}
                    >
                      <option value="">不使用跳板机（直连）</option>
                      {jumpCandidates.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}（{x.host}:{x.port}）
                        </option>
                      ))}
                    </select>
                    <span className="form-field-hint">
                      先连上跳板机，再经它中转连接本机；只支持一级跳板，与代理设置互斥
                    </span>
                  </label>
                  {jumpHostId && proxy && (
                    <span className="form-field-hint field-error">
                      已同时启用代理，保存时将以跳板机为准
                    </span>
                  )}
                </section>
              </div>
            )}
            {tab === 'proxy' && (
              <div className="form-stack">
                <section className="form-section">
                  <h3 className="form-section-title">代理设置</h3>
                  <div className="form-grid">
                    <label className="form-field">
                      <span className="form-field-label">类型</span>
                      <select
                        value={proxy?.type ?? ''}
                        onChange={(e) => {
                          const v = e.target.value
                          if (!v) {
                            setProxy(null)
                            return
                          }
                          setProxy((p) => ({
                            type: v as 'socks5' | 'http',
                            host: p?.host ?? '',
                            port: p?.port ?? 1080,
                            username: p?.username,
                            password: p?.password
                          }))
                          // 与跳板互斥：启用代理时清掉跳板
                          if (jumpHostId) setJumpHostId(null)
                        }}
                      >
                        <option value="">不使用代理（直连）</option>
                        <option value="socks5">SOCKS5</option>
                        <option value="http">HTTP (CONNECT)</option>
                      </select>
                    </label>
                    <label className="form-field">
                      <span className="form-field-label">地址</span>
                      <input
                        value={proxy?.host ?? ''}
                        disabled={!proxy}
                        onChange={(e) =>
                          setProxy((p) => (p ? { ...p, host: e.target.value } : p))
                        }
                        placeholder="127.0.0.1"
                      />
                    </label>
                    <label className="form-field">
                      <span className="form-field-label">端口</span>
                      <input
                        value={proxy?.port ?? ''}
                        disabled={!proxy}
                        inputMode="numeric"
                        onChange={(e) =>
                          setProxy((p) =>
                            p ? { ...p, port: parseInt(e.target.value, 10) || 0 } : p
                          )
                        }
                        placeholder="1080"
                      />
                    </label>
                    <label className="form-field">
                      <span className="form-field-label">用户名（可选）</span>
                      <input
                        value={proxy?.username ?? ''}
                        disabled={!proxy}
                        onChange={(e) =>
                          setProxy((p) =>
                            p ? { ...p, username: e.target.value || undefined } : p
                          )
                        }
                      />
                    </label>
                    <label className="form-field">
                      <span className="form-field-label">密码（可选）</span>
                      <input
                        type="password"
                        value={proxy?.password ?? ''}
                        disabled={!proxy}
                        onChange={(e) =>
                          setProxy((p) =>
                            p ? { ...p, password: e.target.value || undefined } : p
                          )
                        }
                      />
                    </label>
                  </div>
                  <span className="form-field-hint">
                    连接将经代理隧道建立；与跳板机互斥
                  </span>
                  {proxy && jumpHostId && (
                    <span className="form-field-hint field-error">
                      已同时启用跳板机，保存时将以代理为准
                    </span>
                  )}
                </section>
              </div>
            )}
            {tab === 'init' && (
              <div className="form-stack">
                <section className="form-section">
                  <h3 className="form-section-title">初始化脚本</h3>
                  <label className="form-field form-field-inline">
                    <input
                      type="checkbox"
                      checked={initEnabled}
                      onChange={(e) => setInitEnabled(e.target.checked)}
                    />
                    <span className="form-field-label">连接成功后自动执行</span>
                  </label>
                  <label className="form-field">
                    <span className="form-field-label">命令（每行一条）</span>
                    <textarea
                      className="init-script-input mono"
                      rows={8}
                      placeholder={'每行一条命令，例如：\ncd /opt/app\nsource venv/bin/activate'}
                      value={initContent}
                      disabled={!initEnabled}
                      onChange={(e) => setInitContent(e.target.value)}
                    />
                  </label>
                  <span className="form-field-hint">
                    连接成功后自动逐行输入执行；仅模拟输入，不校验执行结果
                  </span>
                </section>
              </div>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={handleTest} disabled={!valid || testing}>
            {testing ? '测试中…' : '测试连接'}
          </button>
          {testMsg && (
            <span className={`test-result ${testMsg.ok ? 'ok' : 'fail'}`}>
              {testMsg.text}
            </span>
          )}
          <div className="spacer" />
          <button className="btn" onClick={props.onClose}>
            取消
          </button>
          <button
            className="btn primary"
            onClick={handleSubmit}
            disabled={!valid}
            title={!valid ? '请先修正红色错误项' : undefined}
          >
            {c ? '保存' : '创建'}
          </button>
        </div>
      </div>
    </div>
  )
}
