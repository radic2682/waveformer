/**
 * VCD support shared by the Node MCP server and the in-app server. Pure: it reads chunks from any source
 * (a Node stream, or the app's fs plugin), uses the app's parser (src/vcd) and converter.
 */
import { type Radix, type WaveDoc } from '../src/core/model'
import { VcdParser } from '../src/vcd/parser'
import { vcdToDoc } from '../src/vcd/toDoc'
import { varPath } from '../src/vcd/session'
import type { VcdHeader, VcdVar } from '../src/vcd/types'
import { t, type MessageKey } from '../src/i18n'
import { ToolError } from './errors'

/** Where the bytes of a VCD come from: a fresh iterable each call. */
export type ChunkSource = () => AsyncIterable<Uint8Array>

/** Feed the source to the parser chunk by chunk. stopWhen is checked after every chunk. */
export async function stream(src: ChunkSource, parser: VcdParser, stopWhen?: () => boolean): Promise<boolean> {
  for await (const chunk of src()) {
    parser.feed(chunk)
    if (stopWhen?.()) return true
  }
  return false
}

export async function readHeader(src: ChunkSource): Promise<VcdHeader> {
  const parser = new VcdParser({ mode: 'index' })
  await stream(src, parser, () => parser.header !== null)
  if (!parser.header) {
    parser.finish()
    if (!parser.header) throw new ToolError('This does not look like a VCD file: no $enddefinitions section found.')
  }
  return parser.header
}

/** Hierarchical name without the bit range, e.g. "top.cpu.valid". */
export function pathOf(header: VcdHeader, v: VcdVar): string {
  return varPath(header, { ...v, range: '' })
}

export function globToRegExp(filter: string): RegExp {
  const esc = filter.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(filter.includes('*') ? `^${esc}$` : esc, 'i')
}

export interface ListedSignal {
  index: number
  path: string
  type: string
  width: number
  range: string
}

export async function listSignalsFrom(src: ChunkSource, path: string, size: number, filter: string | undefined, limit: number): Promise<{ text: string; signals: ListedSignal[] }> {
  const header = await readHeader(src)
  const re = filter ? globToRegExp(filter) : null
  const all = header.vars.filter((v) => !re || re.test(pathOf(header, v)))
  const shown = all.slice(0, limit)
  const signals = shown.map((v) => ({ index: v.index, path: pathOf(header, v), type: v.type, width: v.width, range: v.range }))
  const lines = [
    `${path}: ${size} bytes, timescale ${header.timescale.magnitude} ${header.timescale.unit}, ${header.vars.length} signal(s)${header.date ? `, date ${header.date}` : ''}`,
    `${re ? `${all.length} match "${filter}"` : `${all.length} total`}${all.length > shown.length ? `; showing the first ${shown.length} (raise limit or narrow filter)` : ''}:`,
    ...signals.map((s) => `  ${s.path}${s.range ? ` ${s.range}` : ''}  ${s.width === 1 ? 'bit' : `${s.width} bits`} ${s.type}`),
  ]
  if (!all.length) lines.push('  (none; filter is a case-insensitive substring, or a glob with *)')
  return { text: lines.join('\n'), signals }
}

/** Pick the variable a user-written name refers to: exact path, then path suffix, then bare name. */
export function resolveVar(header: VcdHeader, ref: string): VcdVar {
  const r = ref.trim()
  const withPath = header.vars.map((v) => ({ v, p: pathOf(header, v) }))
  const tiers: ((x: { v: VcdVar; p: string }) => boolean)[] = [
    (x) => x.p === r,
    (x) => x.p.endsWith(`.${r}`),
    (x) => x.v.name === r,
    (x) => x.p.toLowerCase() === r.toLowerCase() || x.p.toLowerCase().endsWith(`.${r.toLowerCase()}`),
  ]
  for (const t of tiers) {
    const hit = withPath.filter(t)
    if (hit.length === 1) return hit[0]!.v
    if (hit.length > 1) {
      // identical store = aliases of one net; take the first
      if (hit.every((h) => h.v.store === hit[0]!.v.store)) return hit[0]!.v
      throw new ToolError(`"${ref}" matches ${hit.length} signals: ${hit.slice(0, 6).map((h) => `"${h.p}"`).join(', ')}${hit.length > 6 ? ', ...' : ''}. Use the full path.`)
    }
  }
  throw new ToolError(`No signal "${ref}" in this VCD. Use vcd_list_signals with a filter to find the path.`)
}

export interface VcdToDiagramArgs {
  signals: string[]
  from_ns?: number
  to_ns?: number
  clock?: string
  period_ns?: number
  radix?: Radix
  half?: boolean
}

export interface VcdConversion {
  doc: WaveDoc
  notes: string[]
}

export async function diagramFrom(src: ChunkSource, a: VcdToDiagramArgs): Promise<VcdConversion> {
  const header = await readHeader(src)
  const notes: string[] = []
  if (!a.signals.length) throw new ToolError('signals must list at least one signal path.')
  const rows = a.signals.map((s) => resolveVar(header, s))

  let clockVar: VcdVar | null = null
  if (a.clock !== undefined && a.period_ns !== undefined) throw new ToolError('Give either clock or period_ns, not both.')
  if (a.clock !== undefined) clockVar = resolveVar(header, a.clock)
  else if (a.period_ns === undefined) {
    clockVar = header.vars.find((v) => v.width === 1 && /^(clk|clock)(_|$)/i.test(v.name)) ?? null
    if (!clockVar) throw new ToolError('No clock chosen. Pass clock (a signal path, e.g. "top.clk") or period_ns (e.g. 10); vcd_list_signals with filter "clk" helps.')
    notes.push(`Clock not given; using "${pathOf(header, clockVar)}".`)
  } else if (!(a.period_ns > 0)) throw new ToolError('period_ns must be positive.')

  const select = [...new Set([...rows.map((v) => v.index), ...(clockVar ? [clockVar.index] : [])])]
  const parser = new VcdParser({ mode: 'load', select })
  await stream(src, parser)
  parser.finish()
  const tracks = parser.tracks()
  const result = parser.indexResult()

  const tick = header.timescale.seconds
  const toTicks = (ns: number) => (ns * 1e-9) / tick
  const t0 = a.from_ns === undefined ? result.firstTime : toTicks(a.from_ns)
  const t1 = a.to_ns === undefined ? result.endTime : toTicks(a.to_ns)
  if (!(t1 > t0)) {
    const endNs = Math.round(result.endTime * tick * 1e12) / 1e3
    throw new ToolError(`to_ns must be greater than from_ns. This VCD runs from ${Math.round(result.firstTime * tick * 1e12) / 1e3} ns to ${endNs} ns.`)
  }
  const r = vcdToDoc(header, (store) => tracks.get(store), {
    t0,
    t1,
    rows: rows.map((v) => ({ varIndex: v.index })),
    radix: a.radix ?? 'hex',
    clock: clockVar ? { kind: 'signal', varIndex: clockVar.index } : { kind: 'period', ns: a.period_ns! },
    half: a.half ?? false,
  })
  if (!r.doc) throw new ToolError(r.message ?? 'Could not convert this range.')
  if (r.message) notes.push(r.message)
  if (r.truncated) notes.push('The range was cut to the maximum diagram length; narrow from_ns/to_ns.')
  notes.push(...result.warnings.slice(0, 3).map((w) => t(w as MessageKey)))
  return { doc: r.doc, notes }
}
