import { useCallback, useEffect, useState } from 'react'
import { ArrowClockwise, Copy, ShieldCheck } from '@phosphor-icons/react'
import { type McpStatus, mcpRegenerateToken, mcpSetEnabled, mcpSetPort, mcpStatus } from '../../bridge/mcp'
import { useT } from '../../i18n/react'
import { Button, Group, NumberField, Row, Toggle } from '../settings/controls'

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

function CodeBlock({ label, text }: { label: string; text: string }) {
  return (
    <pre className="st-code" tabIndex={0} aria-label={label}>
      {text}
    </pre>
  )
}

/** Settings section "외부 AI 연결": the built-in MCP server switch, port, connect commands and token. */
export function AiSettings({ onNotify }: { onNotify: (msg: string) => void }) {
  const t = useT()
  const [status, setStatus] = useState<McpStatus | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [client, setClient] = useState<JsonClient>('cursor')

  const refresh = useCallback(() => {
    void mcpStatus().then(
      (s) => setStatus(s),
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
      <Group>
        <Row title={t('ai.set.loading')} />
      </Group>
    )
  }
  if (status === null) return null

  const run = async (job: () => Promise<McpStatus | null>) => {
    setBusy(true)
    setFailure(null)
    try {
      const next = await job()
      if (next) setStatus(next)
    } catch (cause) {
      setFailure(t('ai.set.failed', { detail: cause instanceof Error ? cause.message : String(cause) }))
    } finally {
      setBusy(false)
    }
  }
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => onNotify(t('ai.set.copied')), () => undefined)

  const statusText = busy && status.enabled !== status.running ? t('ai.set.starting') : status.running ? t('ai.set.running', { port: status.port }) : t('ai.set.off', { port: status.port })
  const problem = status.error ?? failure
  const copyBtn = (text: string) => (
    <Button icon={<Copy size={13} />} onClick={() => copy(text)}>
      {t('ai.set.copy')}
    </Button>
  )

  return (
    <>
      <Group>
        <Row title={t('ai.set.toggle')} desc={<span className={'ai-state' + (status.running ? ' on' : '')}>{statusText}</span>} status>
          <Toggle on={status.enabled} label={t('ai.set.toggle')} disabled={busy} onChange={(on) => void run(() => mcpSetEnabled(on))} />
        </Row>
        <Row title={t('ai.set.port')} desc={t('ai.set.portDesc')}>
          <NumberField
            value={status.port}
            min={1024}
            max={65535}
            parse={Math.round}
            label={t('ai.set.portLabel')}
            width={88}
            onCommit={(p) => {
              if (portIsValid(p) && p !== status.port) void run(() => mcpSetPort(p))
            }}
          />
        </Row>
        {problem && (
          <Row title={<span className="st-err">{problem}</span>} />
        )}
      </Group>

      <Group title={t('st.ai.connect')}>
        <Row title={t('ai.set.claudeCode')} stack={<CodeBlock label={t('ai.set.claudeCodeLabel')} text={claudeCodeCommand(status.port, status.token)} />}>
          {copyBtn(claudeCodeCommand(status.port, status.token))}
        </Row>
        <Row
          title={t('ai.set.json')}
          desc={t('ai.set.jsonDesc')}
          stack={<CodeBlock label={t('ai.set.jsonLabel')} text={clientJson(client, status.port, status.token)} />}
        >
          <div className="st-ctl-group">
            <div className="seg" role="group" aria-label={t('ai.set.json')}>
              <button type="button" className={client === 'cursor' ? 'on' : ''} aria-pressed={client === 'cursor'} onClick={() => setClient('cursor')}>
                Cursor
              </button>
              <button type="button" className={client === 'desktop' ? 'on' : ''} aria-pressed={client === 'desktop'} onClick={() => setClient('desktop')}>
                Claude Desktop
              </button>
            </div>
            {copyBtn(clientJson(client, status.port, status.token))}
          </div>
        </Row>
        <Row title={t('ai.set.stdio')} desc={t('ai.set.stdioDesc')} stack={<CodeBlock label={t('ai.set.stdioLabel')} text={stdioCommand(status.exe)} />}>
          {copyBtn(stdioCommand(status.exe))}
        </Row>
      </Group>

      <Group title={t('st.ai.token')}>
        <Row title={t('ai.set.newToken')} desc={t('ai.set.newTokenTip')}>
          <Button icon={<ArrowClockwise size={13} />} disabled={busy} onClick={() => void run(mcpRegenerateToken)}>
            {t('ai.set.newToken')}
          </Button>
        </Row>
        <Row
          title={
            <span className="st-note">
              <ShieldCheck size={14} aria-hidden="true" /> {t('ai.set.note')}
            </span>
          }
        />
      </Group>
    </>
  )
}
