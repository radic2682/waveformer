import { useCallback, useEffect, useState } from 'react'
import { ArrowClockwise, Copy, ShieldCheck } from '@phosphor-icons/react'
import { type McpStatus, mcpRegenerateToken, mcpSetEnabled, mcpSetPort, mcpStatus } from '../../bridge/mcp'
import { useT } from '../../i18n/react'

export const MCP_HOST = '127.0.0.1'

export const mcpUrl = (port: number) => `http://${MCP_HOST}:${port}/mcp`

/** What to run once in Claude Code. */
export function claudeCodeCommand(port: number, token: string): string {
  return `claude mcp add --transport http waveformer ${mcpUrl(port)} --header "Authorization: Bearer ${token}"`
}

export type JsonClient = 'cursor' | 'desktop'

/** Settings text for clients configured by a file: Cursor takes url and headers, Claude Desktop goes through mcp-remote. */
export function clientJson(client: JsonClient, port: number, token: string): string {
  const entry =
    client === 'cursor'
      ? { url: mcpUrl(port), headers: { Authorization: `Bearer ${token}` } }
      : { command: 'npx', args: ['-y', 'mcp-remote', mcpUrl(port), '--header', `Authorization: Bearer ${token}`] }
  return JSON.stringify({ mcpServers: { waveformer: entry } }, null, 2)
}

export const STDIO_COMMAND = 'waveformer.exe --mcp'

/** The stdio relay line, with the real executable path when the app knows it. */
export function stdioCommand(exe?: string): string {
  return exe ? `"${exe}" --mcp` : STDIO_COMMAND
}

export const portIsValid = (n: number) => Number.isInteger(n) && n >= 1024 && n <= 65535

function CodeBlock({ label, text, onCopy }: { label: string; text: string; onCopy: () => void }) {
  const t = useT()
  return (
    <>
      <pre className="ai-set-code" tabIndex={0} aria-label={label}>
        {text}
      </pre>
      <div className="ai-set-actions">
        <button type="button" className="btn sm" onClick={onCopy}>
          <Copy size={13} /> {t('ai.set.copy')}
        </button>
      </div>
    </>
  )
}

/** Settings section "외부 AI 연결": the built-in MCP server switch, port, connect commands and token. */
export function AiSettings({ onNotify }: { onNotify: (msg: string) => void }) {
  const t = useT()
  const [status, setStatus] = useState<McpStatus | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [portText, setPortText] = useState('')
  const [client, setClient] = useState<JsonClient>('cursor')

  const refresh = useCallback(() => {
    void mcpStatus().then(
      (s) => {
        setStatus(s)
        if (s) setPortText((cur) => (cur === '' ? String(s.port) : cur))
      },
      () => setStatus(null),
    )
  }, [])
  useEffect(() => {
    refresh()
    // the port can be taken by another program while the window is open; look again now and then
    const timer = window.setInterval(refresh, 4000)
    return () => window.clearInterval(timer)
  }, [refresh])

  if (status === undefined) {
    return (
      <section className="set-section">
        <h3>{t('ai.set.title')}</h3>
        <div className="set-desc">{t('ai.set.loading')}</div>
      </section>
    )
  }
  if (status === null) return null

  const run = async (job: () => Promise<McpStatus | null>) => {
    setBusy(true)
    setFailure(null)
    try {
      const next = await job()
      if (next) {
        setStatus(next)
        setPortText(String(next.port))
      }
    } catch (cause) {
      setFailure(t('ai.set.failed', { detail: cause instanceof Error ? cause.message : String(cause) }))
    } finally {
      setBusy(false)
    }
  }
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => onNotify(t('ai.set.copied')), () => undefined)

  const port = Number(portText)
  const portOk = portText.trim() !== '' && portIsValid(port)
  const commitPort = () => {
    if (!portOk) {
      setPortText(String(status.port))
      setFailure(t('ai.set.portInvalid'))
      return
    }
    if (port !== status.port) void run(() => mcpSetPort(port))
  }
  const statusText = busy && status.enabled !== status.running ? t('ai.set.starting') : status.running ? t('ai.set.running', { port: status.port }) : t('ai.set.off', { port: status.port })
  const problem = status.error ?? failure

  return (
    <section className="set-section">
      <h3>{t('ai.set.title')}</h3>
      <div className="set-row">
        <div className="set-text">
          <div className="set-title">{t('ai.set.toggle')}</div>
          <div className={`set-desc ai-set-status${status.running ? ' on' : ''}`} role="status">
            {statusText}
          </div>
        </div>
        <div className="set-ctl">
          <div className="seg" role="group" aria-label={t('ai.set.toggle')}>
            <button type="button" className={status.enabled ? 'on' : ''} aria-pressed={status.enabled} disabled={busy} onClick={() => void run(() => mcpSetEnabled(true))}>
              {t('common.on')}
            </button>
            <button type="button" className={!status.enabled ? 'on' : ''} aria-pressed={!status.enabled} disabled={busy} onClick={() => void run(() => mcpSetEnabled(false))}>
              {t('common.off')}
            </button>
          </div>
        </div>
      </div>
      <div className="set-row">
        <div className="set-text">
          <div className="set-title">{t('ai.set.port')}</div>
          <div className="set-desc">{t('ai.set.portDesc')}</div>
        </div>
        <div className="set-ctl">
          <label className="set-num">
            <input
              value={portText}
              aria-label={t('ai.set.portLabel')}
              inputMode="numeric"
              disabled={busy}
              onChange={(e) => setPortText(e.target.value)}
              onBlur={commitPort}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              }}
            />
          </label>
        </div>
      </div>
      {problem && (
        <p className="ai-set-err" role="alert">
          {problem}
        </p>
      )}

      <div className="ai-set-block">
        <div className="set-title">{t('ai.set.claudeCode')}</div>
        <CodeBlock label={t('ai.set.claudeCodeLabel')} text={claudeCodeCommand(status.port, status.token)} onCopy={() => copy(claudeCodeCommand(status.port, status.token))} />
      </div>

      <div className="ai-set-block">
        <div className="ai-set-block-head">
          <div className="set-text">
            <div className="set-title">{t('ai.set.json')}</div>
            <div className="set-desc">{t('ai.set.jsonDesc')}</div>
          </div>
          <div className="seg" role="group" aria-label={t('ai.set.json')}>
            <button type="button" className={client === 'cursor' ? 'on' : ''} aria-pressed={client === 'cursor'} onClick={() => setClient('cursor')}>
              Cursor
            </button>
            <button type="button" className={client === 'desktop' ? 'on' : ''} aria-pressed={client === 'desktop'} onClick={() => setClient('desktop')}>
              Claude Desktop
            </button>
          </div>
        </div>
        <CodeBlock label={t('ai.set.jsonLabel')} text={clientJson(client, status.port, status.token)} onCopy={() => copy(clientJson(client, status.port, status.token))} />
      </div>

      <div className="ai-set-block">
        <div className="set-title">{t('ai.set.stdio')}</div>
        <div className="set-desc">{t('ai.set.stdioDesc')}</div>
        <CodeBlock label={t('ai.set.stdioLabel')} text={stdioCommand(status.exe)} onCopy={() => copy(stdioCommand(status.exe))} />
      </div>

      <div className="ai-set-actions">
        <button type="button" className="btn sm" title={t('ai.set.newTokenTip')} disabled={busy} onClick={() => void run(mcpRegenerateToken)}>
          <ArrowClockwise size={13} /> {t('ai.set.newToken')}
        </button>
      </div>
      <p className="ai-set-note">
        <ShieldCheck size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
        {t('ai.set.note')}
      </p>
    </section>
  )
}
