/**
 * Runs one mcp-request: a tool call, a resource read or a prompt get. Results are MCP objects:
 *   tool     -> { content: [...], isError? }  (a failing tool is a result with isError, not a protocol error)
 *   resource -> { contents: [{ uri, mimeType, text }] }
 *   prompt   -> { description?, messages: [{ role, content }] }
 */
import { ToolError } from '../../../mcp/errors'
import { describeDoc } from '../../../mcp/describe'
import { stringifyWaveJson, toWaveJson } from '../../core/wavedrom'
import { trimDoc } from '../../core/model'
import { GUIDE_PAGES, drawProtocolPrompt, explainDiagramPrompt, vcdToDiagramPrompt } from './guide'
import { allTools, asResult, resolveDoc } from './tools'
import type { McpHost, ToolCtx, ToolResult, ToolSpec } from './types'

export interface McpRequest {
  requestId: string
  kind: 'tool' | 'resource' | 'prompt'
  name: string
  args?: Record<string, unknown>
}

export type McpReply = { requestId: string; ok: true; result: unknown } | { requestId: string; ok: false; error: string }

/** Responses above this many characters of text are cut with a hint (Rust caps the whole response at 200 KB). */
export const TEXT_LIMIT = 150_000

function failure(cause: unknown): ToolResult {
  if (cause instanceof ToolError) return { content: [{ type: 'text', text: `Error: ${cause.message}` }], isError: true }
  const msg = cause instanceof Error ? cause.message : String(cause)
  return { content: [{ type: 'text', text: `Unexpected error: ${msg}. The app may be busy or the document may have changed; call get_state and try again.` }], isError: true }
}

function limitText(r: ToolResult): ToolResult {
  let total = 0
  const content = r.content.map((c) => {
    if (c.type !== 'text') return c
    const room = Math.max(0, TEXT_LIMIT - total)
    total += c.text.length
    return c.text.length > room
      ? { type: 'text' as const, text: `${c.text.slice(0, room)}\n... (cut: ${c.text.length - room} more characters. Narrow the request, e.g. a smaller range or a filter.)` }
      : c
  })
  return { ...r, content }
}

export function checkArgs(spec: ToolSpec, args: Record<string, unknown>): { ok: true; data: Record<string, unknown> } | { ok: false; message: string } {
  const known = Object.keys(spec.schema.shape)
  const unknown = Object.keys(args).filter((k) => !known.includes(k))
  if (unknown.length) {
    return { ok: false, message: `${spec.name} does not take ${unknown.map((k) => `"${k}"`).join(', ')}. Arguments: ${known.join(', ') || '(none)'}.` }
  }
  const parsed = spec.schema.safeParse(args)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(args)'}: ${i.message}`).join('; ')
    return { ok: false, message: `Invalid arguments for ${spec.name}: ${issues}. Arguments: ${known.join(', ') || '(none)'}.` }
  }
  return { ok: true, data: parsed.data as Record<string, unknown> }
}

export function createMcp(host: McpHost, tools: ToolSpec[] = allTools()) {
  const byName = new Map(tools.map((t) => [t.name, t]))
  const opCtx: ToolCtx['ops'] = { clipboard: null }

  async function callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const spec = byName.get(name)
    if (!spec) throw new ToolError(`unknown tool "${name}". Tools: ${[...byName.keys()].join(', ')}.`)
    const checked = checkArgs(spec, args)
    if (!checked.ok) return failure(new ToolError(checked.message))
    try {
      // an edit made while the person holds an undo group open would fold into their step
      if ((spec.cls === 'W' || spec.cls === 'D') && !(await host.settle())) {
        throw new ToolError('The person is in the middle of an edit (dragging or typing). Nothing was changed. Call again in a moment.')
      }
      return limitText(asResult(await spec.run(checked.data, { host, tool: name, ops: opCtx })))
    } catch (cause) {
      return failure(cause)
    }
  }

  function readResource(uri: string): unknown {
    if (uri === 'waveformer://state') {
      const docs = host.docs()
      const state = {
        screen: host.screen(),
        active_doc_id: host.activeId(),
        documents: docs.map((d) => ({ doc_id: d.id, name: d.name, path: d.path, dirty: d.dirty, active: d.active, cycles: d.doc.cycles })),
        settings: host.settings(),
        vcd: host.vcd()?.state() ?? null,
      }
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(state, null, 2) }] }
    }
    const doc = /^waveformer:\/\/doc\/(.+)$/.exec(uri)
    if (doc) {
      const d = resolveDoc(host, decodeURIComponent(doc[1]!))
      const json = toWaveJson(trimDoc(d.doc))
      return {
        contents: [
          { uri, mimeType: 'application/json', text: stringifyWaveJson(json) },
          { uri: `${uri}#description`, mimeType: 'text/plain', text: describeDoc(trimDoc(d.doc), d.name) },
        ],
      }
    }
    const page = /^waveformer:\/\/guide\/(.+)$/.exec(uri)
    if (page) {
      const p = GUIDE_PAGES[page[1]!]
      if (!p) throw new ToolError(`No guide page "${page[1]}". Pages: ${Object.keys(GUIDE_PAGES).join(', ')}.`)
      return { contents: [{ uri, mimeType: 'text/markdown', text: p.text }] }
    }
    throw new ToolError(`unknown resource "${uri}". Resources: waveformer://state, waveformer://doc/{doc_id}, waveformer://guide/{${Object.keys(GUIDE_PAGES).join('|')}}.`)
  }

  function getPrompt(name: string, args: Record<string, unknown>): unknown {
    const user = (t: string, description: string) => ({ description, messages: [{ role: 'user', content: { type: 'text', text: t } }] })
    if (name === 'draw_protocol') {
      if (typeof args.description !== 'string' || !args.description.trim()) throw new ToolError('draw_protocol needs the argument "description".')
      const n = Number(args.cycles)
      return user(drawProtocolPrompt(args.description, Number.isFinite(n) && n > 0 ? n : undefined), 'Draw a protocol')
    }
    if (name === 'explain_diagram') return user(explainDiagramPrompt(typeof args.doc_id === 'string' ? args.doc_id : undefined), 'Explain a diagram')
    if (name === 'vcd_to_diagram') {
      if (typeof args.path !== 'string' || !args.path.trim()) throw new ToolError('vcd_to_diagram needs the argument "path".')
      return user(vcdToDiagramPrompt(args.path, typeof args.goal === 'string' ? args.goal : undefined), 'VCD to diagram')
    }
    throw new ToolError(`unknown prompt "${name}". Prompts: draw_protocol, explain_diagram, vcd_to_diagram.`)
  }

  /** Answer one request. Never throws: protocol problems become ok:false with a message that says what to do. */
  async function handle(req: McpRequest): Promise<McpReply> {
    try {
      const args = req.args ?? {}
      if (req.kind === 'tool') return { requestId: req.requestId, ok: true, result: await callTool(req.name, args) }
      if (req.kind === 'resource') return { requestId: req.requestId, ok: true, result: readResource(req.name) }
      if (req.kind === 'prompt') return { requestId: req.requestId, ok: true, result: getPrompt(req.name, args) }
      return { requestId: req.requestId, ok: false, error: `unknown request kind "${String(req.kind)}"` }
    } catch (cause) {
      return { requestId: req.requestId, ok: false, error: cause instanceof Error ? cause.message : String(cause) }
    }
  }

  return { handle, callTool, tools }
}
