/**
 * Tauri side of the built-in MCP server (commands and events defined in docs/design/mcp-in-app.md).
 * On the desktop these call invoke(); in the browser preview and in tests they do nothing, so the rest of
 * the app never has to ask whether it is running inside Tauri.
 */
import { isDesktop } from './window'

export interface McpStatus {
  enabled: boolean
  running: boolean
  port: number
  token: string
  error?: string | null
  clients: number
  /** Path of the running executable (desktop only). */
  exe?: string
}

export interface McpRequestEvent {
  requestId: string
  kind: 'tool' | 'resource' | 'prompt'
  name: string
  args: Record<string, unknown>
}

export interface McpActivityEvent {
  phase: 'begin' | 'end'
  name: string
  class: string
}

/**
 * In the browser preview (npm run dev) there is no Rust server. A development-only stand-in keeps the
 * settings section usable so it can be looked at; it is removed from production builds.
 */
const preview = import.meta.env.DEV
let fake: McpStatus = { enabled: false, running: false, port: 47831, token: 'a1b2c3d4'.repeat(8), error: null, clients: 0 }

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: call } = await import('@tauri-apps/api/core')
  return call<T>(cmd, args)
}

/** True when the Rust server exists (desktop). The settings section is hidden otherwise. */
export function mcpAvailable(): boolean {
  return isDesktop() || preview
}

export async function mcpRegister(catalogue: unknown): Promise<void> {
  if (!isDesktop()) return
  await invoke('mcp_register', { catalogue })
}

export async function mcpReply(reply: { requestId: string; ok: boolean; result?: unknown; error?: string }): Promise<void> {
  if (!isDesktop()) return
  await invoke('mcp_reply', reply)
}

export async function mcpStatus(): Promise<McpStatus | null> {
  if (!isDesktop()) return preview ? { ...fake } : null
  return invoke<McpStatus>('mcp_status')
}

export async function mcpSetEnabled(enabled: boolean): Promise<McpStatus | null> {
  if (!isDesktop()) {
    if (!preview) return null
    fake = { ...fake, enabled, running: enabled }
    if (enabled) window.dispatchEvent(new Event('wf-mcp-enabled'))
    return { ...fake }
  }
  await invoke('mcp_set_enabled', { enabled })
  // the tool table is loaded on first use (see app/mcp/useMcpBridge.ts)
  if (enabled) window.dispatchEvent(new Event('wf-mcp-enabled'))
  return mcpStatus()
}

export async function mcpSetPort(port: number): Promise<McpStatus | null> {
  if (!isDesktop()) {
    if (!preview) return null
    fake = { ...fake, port }
    return { ...fake }
  }
  await invoke('mcp_set_port', { port })
  return mcpStatus()
}

export async function mcpRegenerateToken(): Promise<McpStatus | null> {
  if (!isDesktop()) {
    if (!preview) return null
    fake = { ...fake, token: 'f0e1d2c3'.repeat(8) }
    return { ...fake }
  }
  await invoke('mcp_regenerate_token')
  return mcpStatus()
}

/** Adds one file to the fs scope so the webview can open or write a path the AI named. */
export async function mcpAllowPath(path: string): Promise<void> {
  if (!isDesktop()) return
  await invoke('mcp_allow_path', { path })
}

async function listenTo<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  if (!isDesktop()) return () => undefined
  const { listen } = await import('@tauri-apps/api/event')
  return listen<T>(event, (e) => handler(e.payload))
}

export function listenMcpRequest(handler: (e: McpRequestEvent) => void): Promise<() => void> {
  return listenTo('mcp-request', handler)
}

export function listenMcpActivity(handler: (e: McpActivityEvent) => void): Promise<() => void> {
  return listenTo('mcp-activity', handler)
}
