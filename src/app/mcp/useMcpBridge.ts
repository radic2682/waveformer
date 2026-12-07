/**
 * The small part of the MCP bridge that lives in the main bundle. The tool table, the zod schemas and the
 * operations behind them (bridgeImpl.ts and what it imports) are loaded after the first paint, and only when
 * the outside-AI server is switched on (or in the browser preview, which has no Rust server to ask).
 */
import { useEffect, useState } from 'react'
import { mcpStatus } from '../../bridge/mcp'
import { isDesktop } from '../../bridge/window'
import type { AppApi } from './bridgeImpl'
import type { McpHost } from './types'

export type { AppApi }

/** Sent by bridge/mcp.ts when the server is switched on in the settings. */
export const MCP_ENABLED_EVENT = 'wf-mcp-enabled'

/** The host once the bridge has loaded, else null. */
export function useMcpBridge(getApi: () => AppApi): McpHost | null {
  const [host, setHost] = useState<McpHost | null>(null)
  useEffect(() => {
    let alive = true
    let stop: (() => void) | null = null
    let started = false
    const start = () => {
      if (started) return
      started = true
      void import('./bridgeImpl').then((m) => {
        if (!alive) return
        const h = m.createAppHost(getApi)
        stop = m.startMcpBridge(h)
        setHost(h)
      })
    }
    window.addEventListener(MCP_ENABLED_EVENT, start)
    // after the first paint, so the editor never waits for the tool table
    const frame = requestAnimationFrame(() => {
      window.setTimeout(() => {
        if (!alive) return
        if (!isDesktop()) {
          if (import.meta.env.DEV) start()
          return
        }
        void mcpStatus().then((s) => {
          if (alive && s?.enabled) start()
        }, () => undefined)
      }, 0)
    })
    return () => {
      alive = false
      cancelAnimationFrame(frame)
      window.removeEventListener(MCP_ENABLED_EVENT, start)
      stop?.()
    }
  }, [getApi])
  return host
}
