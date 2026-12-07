/**
 * Edit operations. Each one is a pure function (doc, args) -> doc, described by a zod shape.
 * The same registry backs the individual MCP tools and batch_edit, so both behave identically.
 */
import { z } from 'zod'
import { normalizeForRow, setBusRadix } from '../src/core/busvalue'
import { deleteCycle, insertCycle } from '../src/core/cycles'
import { addMarker, deleteMarker, markerLabel, moveMarker } from '../src/core/markers'
import { addDim, deleteDim, updateDim } from '../src/core/annotations'
import { PERIOD_MAX_NS, PERIOD_MIN_NS, periodArg, roundNs } from '../src/core/period'
import { groupRows, moveGroup, renameGroup, setGroupCollapsed, ungroup } from '../src/core/groups'
import { duplicateRows } from '../src/core/rowops'
import { setRowAnalog, setRowColorByValue } from '../src/core/analog'
import { addValueMap, assignValueMap, mapById, parseMapList, removeValueMap, updateValueMap } from '../src/core/valuemap'
import { canMergeSegments, emptyFor, isSegRow, mergeSegments, segmentAt, splitSegment } from '../src/core/segments'
import { addGap, findGap, moveGap, removeGap, validGapBoundary } from '../src/core/gaps'
import { RADIUS_MAX, applyStyleToKind, rowStyleOf, setRowStyle } from '../src/core/rowstyle'
import {
  type ClockSpec,
  type Domain,
  type Value,
  type WaveDoc,
  DOC_VERSION,
  MAX_CLOCK_DIV,
  MAX_CYCLES,
  addMarkup,
  clearMarkup,
  removeMarkup,
  updateMarkup,
  markupDefaults,
  type MarkupItem,
  type MarkupKind,
  setClockRow,
  MIN_CYCLES,
  NAME_WIDTH_MAX,
  NAME_WIDTH_MIN,
  addArrow,
  baseDomain,
  clockRowId,
  deleteArrow,
  deleteDomain,
  deleteRow,
  insertDivider,
  setDivider,
  duration,
  insertRow,
  mapDomain,
  mapRow,
  newId,
  rowValues,
  setDomainClock,
  setNameWidth,
  setRange,
  setRowKind,
  rowShift,
  setRowShift,
  shiftRowsBy,
  slotCount,
  updateArrow,
  updateDomain,
  updateRow,
  valueAt,
  withRowValues,
} from '../src/core/model'
import { ROW_H, layoutDoc } from '../src/core/geometry'
import { markupInfo, markupLine, rowTopOf } from '../src/core/markup'
import { type Clip, clearSelection, copySelection, invertSelection, pasteClip } from '../src/core/selection'
import { type WaveUnit, parseWave } from './dsl'
import { ToolError } from './errors'
import {
  type RowRef,
  cycleToBoundary,
  resolveAnchor,
  resolveArrow,
  resolveDim,
  resolveDomain,
  resolveGroup,
  resolveMarker,
  resolveMarkup,
  resolveRow,
  resolveSignalRow,
  rowLabel,
} from './refs'

export interface OpContext {
  /** in-memory range clipboard shared by copy_range and paste_range */
  clipboard: Clip | null
}

export interface OpResult {
  doc: WaveDoc
  note?: string
}

export interface OpDef {
  name: string
  description: string
  shape: z.ZodRawShape
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply: (doc: WaveDoc, args: any, ctx: OpContext) => OpResult
}

function defineOp<S extends z.ZodRawShape>(
  name: string,
  description: string,
  shape: S,
  apply: (doc: WaveDoc, args: z.infer<z.ZodObject<S>>, ctx: OpContext) => OpResult,
): OpDef {
  return { name, description, shape, apply: apply as OpDef['apply'] }
}

/* ── shared argument shapes ─────────────────────────────────────────── */

const rowArg = z.string().min(1).describe('Row name, e.g. "req". Use "domain/name" if two domains share a name. See describe_diagram.')
const rowsArg = z
  .union([z.string().min(1), z.array(z.string().min(1)).min(1)])
  .describe('One row name or a list of row names, e.g. ["req","ack"].')
const domainArg = z.string().optional().describe('Domain (clock domain) name. Optional when the diagram has a single domain.')
const unitArg = z
  .enum(['cycle', 'half'])
  .optional()
  .describe('What one character of the wave string means: "cycle" (default) or "half" (half a clock cycle).')
const waveArg = z.string().optional().describe('Wave string, one character per unit: 0 1 x z . (hold) = (bus value) p n (clock pulse). Example "0011z.".')
const valuesArg = z.array(z.string()).optional().describe('Bus values consumed in order by each "=" in the wave string, e.g. ["A5","3C"].')
const dividerStyleArg = z.enum(['solid', 'dashed', 'dotted', 'thick', 'double', 'blank', 'title'])
const dividerHeightArg = z.enum(['small', 'normal', 'large'])
const colorArg = z.string().optional().describe('Row color: hex like "#d94f4f" or a CSS color name. Omit for the theme default.')
const cycleNum = (what: string) => z.number().min(0).describe(what)

const COLOR_RE = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]{3,20}|(rgb|hsl)a?\([^)]{3,40}\))$/i

function checkColor(color: string): string {
  const c = color.trim()
  if (!COLOR_RE.test(c)) throw new ToolError(`Invalid color "${color}". Use a hex color like "#d94f4f" or a CSS color name like "teal".`)
  return c
}

function checkName(name: string, what = 'name'): string {
  const n = name.trim()
  if (!n) throw new ToolError(`${what} must not be empty.`)
  if (n.length > 64) throw new ToolError(`${what} is too long (max 64 characters).`)
  if (/[/:]/.test(n)) throw new ToolError(`${what} "${n}" must not contain "/" or ":" (they are used to qualify row references).`)
  return n
}

function asList(v: string | string[]): string[] {
  return typeof v === 'string' ? [v] : v
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/* ── wave helpers ───────────────────────────────────────────────────── */

function slotsOf(doc: WaveDoc, domain: Domain): number {
  return slotCount(doc, domain)
}

/** A wave written with repeats may be longer than the diagram: grow the diagram (base domain cycles) to fit it. */
function growFor(doc: WaveDoc, domain: Domain, slots: number): WaveDoc {
  if (slots > MAX_CYCLES * 2) throw new ToolError(`The wave is ${slots / 2} cycles long; the maximum is ${MAX_CYCLES} cycles.`)
  const need = Math.ceil((slots * (domain.period / 2)) / baseDomain(doc).period - 1e-9)
  if (need > MAX_CYCLES) throw new ToolError(`The wave needs ${need} cycles of the base domain; the maximum is ${MAX_CYCLES}.`)
  return need > doc.cycles ? { ...doc, cycles: need } : doc
}

/** Write parsed slots into a row starting at slot `start`. With `extend`, the last value holds to the end. */
function writeWave(doc: WaveDoc, rowId: string, start: number, slots: Value[], extend: boolean, starts: readonly number[] = []): WaveDoc {
  const found = resolveSignalRow(doc, rowId)
  const n = slotsOf(doc, found.domain)
  if (start + slots.length > n) {
    const need = (start + slots.length) / 2
    throw new ToolError(
      `The wave runs to cycle ${need} but "${found.row.name}" has only ${n / 2} cycles (domain "${found.domain.name}"). ` +
        `Shorten the wave, or call set_cycles (or insert_cycles) first.`,
    )
  }
  const row = found.row
  if (row.kind === 'clock') throw new ToolError(`"${row.name}" is a clock row; its values are derived. Change it with set_clock_row, or convert it with set_row_kind to a bit row first.`)
  const radix = row.kind === 'bus' ? row : null
  const clean = slots.map((v) => (radix ? normalizeForRow(v, radix) : v))
  return mapRow(doc, row.id, (r) => {
    const values = rowValues(r, n)
    for (let i = 0; i < clean.length; i += 1) values[start + i] = clean[i]!
    if (extend) for (let i = start + clean.length; i < n; i += 1) values[i] = clean[clean.length - 1]!
    // each "=" of the wave starts its own segment; breaks inside the written range are replaced
    const end = extend ? n : start + clean.length
    const breaks = [...(r.breaks ?? []).filter((b) => b <= start || b >= end), ...starts.filter((k) => k < clean.length).map((k) => start + k)]
    return withRowValues(r, values, breaks)
  })
}

/** Which domain and row (null = whole domain) a gap op addresses. A clock row means the whole domain. */
function gapTarget(doc: WaveDoc, rowRef: string | undefined, domainRef: string | undefined): { domain: Domain; rowId: string | null; label: string } {
  if (rowRef === undefined) {
    const domain = resolveDomain(doc, domainRef)
    return { domain, rowId: null, label: `domain "${domain.name}"` }
  }
  const ref = resolveRow(doc, rowRef, { allowClock: true })
  if (ref.type === 'clock') return { domain: ref.domain, rowId: null, label: `domain "${ref.domain.name}"` }
  return { domain: ref.domain, rowId: ref.id, label: `row "${ref.row.name}"` }
}

/** Cycle range [from, to) in half-cycle slots, checked against the row's domain. */
function slotRange(doc: WaveDoc, domain: Domain, from: number, to: number | undefined): [number, number] {
  const n = slotsOf(doc, domain)
  const s0 = cycleToBoundary(from, 'from_cycle')
  const s1 = to === undefined ? n : cycleToBoundary(to, 'to_cycle')
  if (s1 <= s0) throw new ToolError(`to_cycle (${to ?? n / 2}) must be greater than from_cycle (${from}). The range is [from_cycle, to_cycle).`)
  if (s1 > n) throw new ToolError(`to_cycle ${s1 / 2} is past the end of domain "${domain.name}" (${n / 2} cycles). Use 0..${n / 2}.`)
  return [s0, s1]
}

function checkBitValue(v: string): void {
  if (!['0', '1', 'x', 'z'].includes(v.toLowerCase())) {
    throw new ToolError(`"${v}" is not a bit value. Bit rows take 0, 1, x or z.`)
  }
}

/** Validate div / phase / gates for a clock row of `domain` and return the patch. */
function checkClock(doc: WaveDoc, domain: Domain, a: { div?: number; phase?: number; gates?: [number, number][] }): Partial<ClockSpec> {
  const patch: Partial<ClockSpec> = {}
  if (a.div !== undefined) {
    if (!Number.isInteger(a.div) || a.div < 1 || a.div > MAX_CLOCK_DIV) throw new ToolError(`div must be a whole number from 1 to ${MAX_CLOCK_DIV} (the app offers 1, 2, 4, 8, 16).`)
    patch.div = a.div
  }
  if (a.phase !== undefined) {
    if (!Number.isFinite(a.phase) || a.phase < 0 || (a.phase * 2) % 1 !== 0) throw new ToolError('phase is a delay in cycles in steps of 0.5 (0 or 0.5 in the app).')
    patch.phase = a.phase
  }
  if (a.gates !== undefined) {
    const n = slotsOf(doc, domain) / 2
    for (const g of a.gates) {
      if (!(g[0] >= 0) || !(g[1] > g[0]) || (g[0] * 2) % 1 !== 0 || (g[1] * 2) % 1 !== 0) throw new ToolError(`Gate [${g[0]}, ${g[1]}) is not valid: use cycle numbers in steps of 0.5 with start < end.`)
      if (g[1] > n) throw new ToolError(`Gate [${g[0]}, ${g[1]}) is past the end of domain "${domain.name}" (${n} cycles).`)
    }
    patch.gates = a.gates
  }
  return patch
}

/* ── row creation (shared by add_* ops and create_diagram) ──────────── */

export interface RowSpec {
  name?: string
  kind?: 'bit' | 'bus' | 'text' | 'clock'
  width?: number
  radix?: 'hex' | 'dec' | 'bin'
  color?: string
  /** clock rows: how the row is derived from the domain clock */
  div?: number
  phase?: number
  gates?: [number, number][]
  wave?: string
  values?: string[]
  unit?: WaveUnit
  index?: number
}

export function addRowSpec(doc: WaveDoc, domain: Domain, spec: RowSpec): { doc: WaveDoc; rowId: string } {
  const kind = spec.kind ?? 'bit'
  if (spec.name !== undefined) {
    const name = checkName(spec.name)
    if (domain.rows.some((r) => r.name === name)) {
      throw new ToolError(`Domain "${domain.name}" already has a row named "${name}". Pick another name, or edit the existing row with set_wave.`)
    }
  }
  if (spec.width !== undefined && kind !== 'bus') throw new ToolError('width only applies to buses. Use add_bus.')
  if (spec.values?.length && kind === 'bit') throw new ToolError('values only apply to bus and text rows.')
  if (spec.radix !== undefined && kind !== 'bus') throw new ToolError('radix only applies to buses. Use add_bus.')
  const index = spec.index ?? domain.rows.length
  if (index < 0 || index > domain.rows.length) {
    throw new ToolError(`index ${index} is out of range for domain "${domain.name}" (0..${domain.rows.length}).`)
  }
  const inserted = insertRow(doc, domain.id, index, kind)
  let next = inserted.doc
  const rowId = inserted.rowId
  if (spec.name !== undefined) next = updateRow(next, rowId, { name: spec.name.trim() })
  if (kind === 'bus') {
    const width = spec.width ?? 8
    if (!Number.isInteger(width) || width < 1 || width > 256) throw new ToolError('width must be an integer from 1 to 256.')
    next = updateRow(next, rowId, { width })
    if (spec.radix) next = setBusRadix(next, rowId, spec.radix)
  }
  if (spec.color !== undefined) next = updateRow(next, rowId, { color: checkColor(spec.color) })
  if (kind === 'clock') {
    if (spec.wave !== undefined || spec.values?.length) throw new ToolError('A clock row has no wave string; its values come from div, phase and gates. Use add_signal for a painted row.')
    next = setClockRow(next, rowId, checkClock(next, domain, spec))
    return { doc: next, rowId }
  }
  if (spec.div !== undefined || spec.phase !== undefined || spec.gates !== undefined) throw new ToolError('div, phase and gates only apply to clock rows. Use add_clock_row.')
  if (spec.wave !== undefined) {
    const rowKind = kind === 'bus' ? 'bus' : kind === 'text' ? 'text' : 'bit'
    const parsed = parseWave(spec.wave, { kind: rowKind, values: spec.values, unit: spec.unit })
    if (parsed.repeated) next = growFor(next, domain, parsed.slots.length)
    next = writeWave(next, rowId, 0, parsed.slots, true, parsed.starts)
  } else if (spec.values?.length) {
    throw new ToolError('values was given without a wave string. Pass wave too, e.g. wave "=.=" with values ["A5","3C"].')
  }
  return { doc: next, rowId }
}

const PERIOD_DOC = 'A number in ns, or a string with a unit ("2.5us", "500 ps") or a frequency ("100 MHz").'
/** A period argument: ns as a number, or text with a unit. */
const periodSchema = z.union([z.number().positive(), z.string().min(1)])
function periodNs(v: number | string): number {
  const ns = periodArg(v)
  if (ns === null || ns < PERIOD_MIN_NS || ns > PERIOD_MAX_NS) throw new ToolError('period_ns must be a positive number of nanoseconds, or text like "2.5us" or "100 MHz" (1 ps to 1 s).')
  return roundNs(ns)
}

export const domainsSchema = z
  .array(
    z.object({
      name: z.string().optional().describe('Domain/clock name (default "clk").'),
      period_ns: periodSchema.optional().describe('Clock period: a number in ns, or a string with a unit such as "2.5us" or "100 MHz" (default 10 ns for the first domain, twice the base for others).'),
      async: z.boolean().optional().describe('true: no clock row, only a time grid.'),
      signals: z
        .array(
          z.object({
            name: z.string().describe('Row name, e.g. "req".'),
            kind: z.enum(['bit', 'bus', 'text', 'clock']).optional().describe('Default "bit". "bus" for multi-bit values, "text" for a label lane (free text per span, no bit width); "clock" for a derived clock row (use div, phase, gates instead of wave).'),
            div: z.number().int().min(1).max(MAX_CLOCK_DIV).optional().describe('Clock rows: divide ratio.'),
            phase: z.number().min(0).optional().describe('Clock rows: delay in cycles (steps of 0.5).'),
            gates: z.array(z.tuple([z.number().min(0), z.number().min(0)])).optional().describe('Clock rows: cycle ranges [start, end) held low.'),
            wave: z.string().optional().describe('Wave string, e.g. "0011100" or "x==.x" for a bus.'),
            values: z.array(z.string()).optional().describe('Bus values for each "=" in wave.'),
            unit: z.enum(['cycle', 'half']).optional(),
            width: z.number().int().min(1).max(256).optional().describe('Bus width in bits.'),
            radix: z.enum(['hex', 'dec', 'bin']).optional(),
            color: z.string().optional(),
          }),
        )
        .optional(),
    }),
  )
  .optional()
  .describe('Clock domains. Default: one domain "clk" at 10 ns with no rows.')

/* ── diagram construction ───────────────────────────────────────────── */

export interface DomainSpec {
  name?: string
  period_ns?: number | string
  async?: boolean
  signals?: RowSpec[]
}

export function buildDoc(cycles = 16, domains: DomainSpec[] = [{}]): WaveDoc {
  if (!Number.isInteger(cycles) || cycles < MIN_CYCLES || cycles > MAX_CYCLES) {
    throw new ToolError(`cycles must be an integer from ${MIN_CYCLES} to ${MAX_CYCLES}.`)
  }
  const specs = domains.length ? domains : [{}]
  let doc: WaveDoc = { version: DOC_VERSION, cycles, domains: [], arrows: [], markers: [] }
  const seen = new Set<string>()
  specs.forEach((spec, i) => {
    const name = checkName(spec.name ?? (i === 0 ? 'clk' : `clk_${String.fromCharCode(97 + i)}`), 'domain name')
    if (seen.has(name)) throw new ToolError(`Domain name "${name}" is used twice. Domain names must be unique.`)
    seen.add(name)
    const period = spec.period_ns === undefined ? (i === 0 ? 10 : baseDomain(doc).period * 2) : periodNs(spec.period_ns)
    doc = { ...doc, domains: [...doc.domains, { id: newId('d'), name, period, clock: spec.async !== true, rows: [] }] }
  })
  specs.forEach((spec, i) => {
    for (const sig of spec.signals ?? []) {
      doc = addRowSpec(doc, doc.domains[i]!, sig).doc
      // next iteration needs the refreshed domain object
    }
  })
  return doc
}

/** Drop arrows and markers that no longer fit the diagram (after shortening or retiming). */
function prune(doc: WaveDoc): { doc: WaveDoc; dropped: string[] } {
  const dropped: string[] = []
  const rowDomain = (rowId: string): Domain | undefined => {
    if (rowId.startsWith('clk:')) return doc.domains.find((d) => clockRowId(d.id) === rowId)
    return doc.domains.find((d) => d.rows.some((r) => r.id === rowId))
  }
  const arrows = doc.arrows.filter((a) => {
    const ok = [a.from, a.to].every((e) => {
      const d = rowDomain(e.rowId)
      return d !== undefined && e.b <= slotCount(doc, d)
    })
    if (!ok) dropped.push(`arrow ${rowLabel(doc, a.from.rowId)} -> ${rowLabel(doc, a.to.rowId)}`)
    return ok
  })
  const end = duration(doc)
  const markers = doc.markers.filter((m) => {
    const ok = m.t <= end + 1e-9
    if (!ok) dropped.push(`marker ${markerLabel(doc, m.id)}`)
    return ok
  })
  const dims = (doc.dims ?? []).filter((a) => {
    const ok = [a.from, a.to].every((e) => {
      const d = rowDomain(e.rowId)
      return d !== undefined && e.b <= slotCount(doc, d)
    })
    if (!ok) dropped.push(`dimension ${rowLabel(doc, a.from.rowId)} -> ${rowLabel(doc, a.to.rowId)}`)
    return ok
  })
  if (!dropped.length) return { doc, dropped }
  return { doc: { ...doc, arrows, markers, ...(doc.dims ? { dims } : {}) }, dropped }
}

function withPrune(doc: WaveDoc, note?: string): OpResult {
  const p = prune(doc)
  const extra = p.dropped.length ? `Removed because they no longer fit: ${p.dropped.join(', ')}.` : ''
  return { doc: p.doc, note: [note, extra].filter(Boolean).join(' ') || undefined }
}

/* ── the registry ───────────────────────────────────────────────────── */

const endpoint = z.object({
  row: rowArg.describe('Row name, or "clock:<domain>" to attach to that domain\'s clock edges.'),
  cycle: cycleNum('Cycle number (0-based, multiples of 0.5). The arrow attaches to the edge at the start of this cycle.'),
})

/* ── markup (shapes, text and pen over the waveform) ─────────────────── */

const MK_KIND_NAMES = ['rectangle', 'rounded_rectangle', 'ellipse', 'line', 'arrow', 'text', 'span', 'pen', 'highlighter'] as const
type MkKindName = (typeof MK_KIND_NAMES)[number]
const MK_KIND: Record<MkKindName, MarkupKind> = { rectangle: 'rect', rounded_rectangle: 'round', ellipse: 'ellipse', line: 'line', arrow: 'arrow', text: 'text', span: 'span', pen: 'pen', highlighter: 'highlighter' }

const mkPointArg = z.object({
  cycle: z.number().min(0).describe('Cycle on the ruler of that row\'s domain. Fractions are fine (2.5 = middle of cycle 2).'),
  row: z.string().min(1).describe('Row name, "domain/name", or "clock:<domain>".'),
  at: z
    .union([z.enum(['top', 'middle', 'bottom']), z.number()])
    .optional()
    .describe('Vertical place inside the row: "top", "middle", "bottom", or a number of rows from the row top (0 top, 1 bottom, 1.5 half a row below the row). Default depends on the kind: boxes use top for from and bottom for to, everything else middle.'),
})
type MkPoint = z.infer<typeof mkPointArg>

const mkStyleShape = {
  color: z.string().optional().describe('Line color: red, orange, green, teal, blue, violet, pink, grey, text (the theme text color), a hex like "#d94f4f" or a CSS color name. Palette names follow the theme (lighter in dark themes).'),
  width: z.number().min(0).max(40).optional().describe('Line width in px (default 2; highlighter 16). 0 draws no outline.'),
  dash: z.enum(['solid', 'dashed', 'dotted']).optional().describe('Line style (default solid).'),
  fill: z.enum(['none', 'tint', 'solid']).optional().describe('Fill for rectangle, rounded_rectangle, ellipse and text: none (default), a translucent tint of the color, or solid.'),
  opacity: z.number().min(0.1).max(1).optional().describe('Whole-item opacity 0.1 to 1 (default 1; highlighter 0.32).'),
  font_size: z.number().min(8).max(48).optional().describe('Text size in px for text and span labels (default 13).'),
  head: z.enum(['none', 'end', 'both']).optional().describe('Arrowheads for line and arrow (arrow defaults to "end"), and for the pointer of a text callout.'),
}

const MK_NAMED_COLORS: Record<string, string> = { red: '#cf4a3c', orange: '#e07a24', green: '#1e9e69', teal: '#1293a8', blue: '#2f7be6', violet: '#7a5cd6', purple: '#7a5cd6', pink: '#d6487f', grey: '#757575', gray: '#757575' }

function mkColor(color: string): string {
  const k = color.trim().toLowerCase()
  if (k === 'text') return 'text'
  return MK_NAMED_COLORS[k] ?? checkColor(color)
}

/** Where a point lands: the anchor row, the time in ns and the vertical place in rows from that row's top. */
function mkResolvePoint(doc: WaveDoc, p: MkPoint, dflt: 'top' | 'middle' | 'bottom', what: string): { row: string; t: number; y: number; rowId: string } {
  const ref = resolveRow(doc, p.row, { allowClock: true })
  const cyc = p.cycle
  if (!Number.isFinite(cyc) || cyc < 0) throw new ToolError(`${what}.cycle must be 0 or more.`)
  const slots = slotCount(doc, ref.domain)
  if (cyc * 2 > slots + 1e-9) throw new ToolError(`${what}.cycle ${cyc} is past the end of domain "${ref.domain.name}" (${slots / 2} cycles).`)
  const at = p.at ?? dflt
  const y = at === 'top' ? 0 : at === 'middle' ? 0.5 : at === 'bottom' ? 1 : at
  if (!Number.isFinite(y)) throw new ToolError(`${what}.at must be top, middle, bottom or a number.`)
  return { row: rowLabel(doc, ref.id), t: Math.round(cyc * ref.domain.period * 1000) / 1000, y, rowId: ref.id }
}

interface MkGeomArgs {
  kind: MarkupKind
  from?: MkPoint
  to?: MkPoint
  points?: MkPoint[]
}

/** The stored points and rows for a markup item from the cycle/row arguments. */
function mkGeometry(doc: WaveDoc, a: MkGeomArgs): Pick<MarkupItem, 'points' | 'row' | 'row2'> {
  const { kind } = a
  const box = kind === 'rect' || kind === 'round' || kind === 'ellipse'
  if (kind === 'pen' || kind === 'highlighter') {
    const pts = a.points ?? (a.from && a.to ? [a.from, a.to] : null)
    if (!pts || pts.length < 2) throw new ToolError(`${kind} needs points: a list of at least two {cycle, row, at} points.`)
    if (pts.length > 400) throw new ToolError('A pen stroke can have at most 400 points.')
    const lay = layoutDoc(doc, 48, 'square', ROW_H)
    const rs = pts.map((p, i) => mkResolvePoint(doc, p, 'middle', `points[${i}]`))
    const top0 = rowTopOf(lay, rs[0]!.rowId)
    return {
      row: rs[0]!.rowId,
      points: rs.map((r) => {
        const top = rowTopOf(lay, r.rowId)
        return [r.t, top === null || top0 === null ? r.y : Math.round(((top + r.y * ROW_H - top0) / ROW_H) * 1000) / 1000] as [number, number]
      }),
    }
  }
  if (!a.from) throw new ToolError(`${kind} needs "from" ({cycle, row, at}).`)
  const p0 = mkResolvePoint(doc, a.from, box || kind === 'text' ? 'top' : 'middle', 'from')
  if (kind === 'text') {
    if (!a.to) return { row: p0.rowId, points: [[p0.t, p0.y]] }
    const p1 = mkResolvePoint(doc, a.to, 'middle', 'to')
    return { row: p0.rowId, row2: p1.rowId, points: [[p0.t, p0.y], [p1.t, p1.y]] }
  }
  if (!a.to) throw new ToolError(`${kind} needs "to" ({cycle, row, at}) as well as "from".`)
  const p1 = mkResolvePoint(doc, a.to, box ? 'bottom' : 'middle', 'to')
  if (kind === 'span') {
    if (p1.t === p0.t) throw new ToolError('span needs two different cycles.')
    return { row: p0.rowId, points: [[p0.t, p0.y], [p1.t, p0.y]] }
  }
  return { row: p0.rowId, row2: p1.rowId, points: [[p0.t, p0.y], [p1.t, p1.y]] }
}

function mkStylePatch(a: { color?: string; width?: number; dash?: string; fill?: string; opacity?: number; font_size?: number; head?: string }): Partial<MarkupItem> {
  const p: Partial<MarkupItem> = {}
  if (a.color !== undefined) p.color = mkColor(a.color)
  if (a.width !== undefined) p.width = a.width
  if (a.dash !== undefined) p.dash = a.dash as MarkupItem['dash']
  if (a.fill !== undefined) p.fill = a.fill as MarkupItem['fill']
  if (a.opacity !== undefined) p.opacity = a.opacity
  if (a.font_size !== undefined) p.size = a.font_size
  if (a.head !== undefined) p.head = a.head as MarkupItem['head']
  return p
}

function mkDescribe(doc: WaveDoc, item: MarkupItem): string {
  return markupLine(doc, item, (doc.markup ?? []).findIndex((m) => m.id === item.id) + 1).trim()
}

const arrowOffsetArg = z.object({
  along: z.number().min(-5).max(5).describe('Fraction of the arrow length along it, from the start toward the end. 0 is the middle.'),
  across: z.number().min(-5).max(5).describe('Fraction of the arrow length sideways. Positive is to the right of the direction of travel on screen, negative to the left.'),
})
const arrowShapeArgs = {
  bend: arrowOffsetArg.nullable().optional().describe('Bends the arrow: where its middle passes, as an offset from the middle of the straight line (a fraction of the length, so it holds when the view is zoomed). Setting it makes the arrow curved. null clears it (back to the default curve). A short arrow between neighbouring rows already gets a sideways bow by default, so you rarely need this. Stored in the file next to the arrow; WaveDrom still sees a plain edge.'),
  label_offset: arrowOffsetArg.nullable().optional().describe('Moves the label away from the middle of the arrow, in the same units as bend. null puts it back in the middle.'),
}
const toOffset = (o: { along: number; across: number }) => ({ u: o.along, v: o.across })

export const OPS: OpDef[] = [
  defineOp(
    'add_signal',
    'Add a 1-bit signal row. Optionally give its waveform in the wave DSL; after the wave ends the last value holds to the end.',
    { domain: domainArg, name: z.string().min(1).describe('Signal name, e.g. "req".'), wave: waveArg, values: valuesArg, unit: unitArg, color: colorArg, index: z.number().int().min(0).optional().describe('Position within the domain (0 = top). Default: bottom.') },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const r = addRowSpec(doc, domain, { ...a, kind: 'bit' })
      return { doc: r.doc, note: `Added signal "${a.name}" to domain "${domain.name}".` }
    },
  ),
  defineOp(
    'add_bus',
    'Add a multi-bit bus row. Bus values are text shown inside the bus shape. Use wave "=" with values for data, x for unknown, z for high impedance.',
    { domain: domainArg, name: z.string().min(1).describe('Bus name, e.g. "data".'), width: z.number().int().min(1).max(256).optional().describe('Width in bits (default 8). Shown as [N-1:0].'), radix: z.enum(['hex', 'dec', 'bin']).optional().describe('How numeric values are displayed (values are reformatted to this radix).'), wave: waveArg, values: valuesArg, unit: unitArg, color: colorArg, index: z.number().int().min(0).optional() },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const r = addRowSpec(doc, domain, { ...a, kind: 'bus' })
      return { doc: r.doc, note: `Added bus "${a.name}" to domain "${domain.name}".` }
    },
  ),
  defineOp(
    'add_text',
    'Add a text row (label lane): spans carry free text such as "IDLE" or "ADDR", with no bit width. Wave "=" with values gives text, z or x gives an empty span that draws no box.',
    { domain: domainArg, name: z.string().min(1).describe('Row name, e.g. "phase".'), wave: waveArg, values: valuesArg, unit: unitArg, color: colorArg, index: z.number().int().min(0).optional() },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const r = addRowSpec(doc, domain, { ...a, kind: 'text' })
      return { doc: r.doc, note: `Added text row "${a.name}" to domain "${domain.name}".` }
    },
  ),
  defineOp(
    'add_divider',
    'Add a divider: a full-width separator row between signals (or as the last row of a domain, to separate it from the next). style: solid, dashed, dotted, thick, double, blank (a spacer, no line) or title (a section label with a line to its right). height: small, normal, large. label is the title text. A divider has no cells; it is addressed by its position (index) in the domain, not by name.',
    { domain: domainArg, style: dividerStyleArg.optional(), height: dividerHeightArg.optional(), label: z.string().optional().describe('Title text, shown for style "title".'), color: colorArg, index: z.number().int().min(0).optional().describe('Position within the domain (0 = top). Default: bottom.') },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const at = Math.min(a.index ?? domain.rows.length, domain.rows.length)
      const r = insertDivider(doc, domain.id, at, a.style ?? (a.label ? 'title' : 'solid'))
      const next = setDivider(r.doc, r.rowId, { ...(a.height ? { height: a.height } : {}), ...(a.label !== undefined ? { label: a.label } : {}), ...(a.color ? { color: checkColor(a.color) } : {}) })
      return { doc: next, note: `Added a divider at position ${at} of domain "${domain.name}".` }
    },
  ),
  defineOp(
    'set_divider',
    'Change the divider at a position (index) of a domain: style, height, label and color (null or "default" for the theme line color).',
    { domain: domainArg, index: z.number().int().min(0).describe('Position of the divider in the domain (see describe_diagram).'), style: dividerStyleArg.optional(), height: dividerHeightArg.optional(), label: z.string().optional(), color: z.string().nullable().optional() },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const row = domain.rows[a.index]
      if (!row || row.kind !== 'divider') throw new ToolError(`Row ${a.index} of domain "${domain.name}" is not a divider.`)
      const color = a.color === undefined ? undefined : a.color === null || a.color === 'default' ? null : checkColor(a.color)
      return { doc: setDivider(doc, row.id, { ...(a.style ? { style: a.style } : {}), ...(a.height ? { height: a.height } : {}), ...(a.label !== undefined ? { label: a.label } : {}), ...(color !== undefined ? { color } : {}) }), note: `Changed the divider at position ${a.index}.` }
    },
  ),
  defineOp(
    'remove_divider',
    'Remove the divider at a position (index) of a domain.',
    { domain: domainArg, index: z.number().int().min(0).describe('Position of the divider in the domain.') },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const row = domain.rows[a.index]
      if (!row || row.kind !== 'divider') throw new ToolError(`Row ${a.index} of domain "${domain.name}" is not a divider.`)
      return { doc: deleteRow(doc, row.id), note: `Removed the divider at position ${a.index}.` }
    },
  ),
  defineOp(
    'add_clock',
    'Add an extra clock row derived from the domain clock (same as add_clock_row with div 1). Every clocked domain already has its own automatic clock row; you do not need this for that.',
    { domain: domainArg, name: z.string().min(1).describe('Name, e.g. "gclk".'), color: colorArg, index: z.number().int().min(0).optional() },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const r = addRowSpec(doc, domain, { ...a, kind: 'clock' })
      return { doc: r.doc, note: `Added clock row "${a.name}" to domain "${domain.name}".` }
    },
  ),
  defineOp(
    'add_clock_row',
    'Add a derived clock row: the domain clock divided by div, optionally delayed by half a cycle (phase 0.5) and held low in gate ranges. Its values are computed, not painted, so it follows cycle inserts and period changes. Use this for divided and gated clocks.',
    {
      domain: domainArg,
      name: z.string().min(1).describe('Name, e.g. "clk_div2".'),
      div: z.number().int().min(1).max(MAX_CLOCK_DIV).optional().describe('Divide ratio: 1 = same as the domain clock, 2 = half the rate, 4, 8, 16 ... (default 1).'),
      phase: z.number().min(0).optional().describe('Delay in cycles, steps of 0.5 (default 0; 0.5 = half a cycle late).'),
      gates: z.array(z.tuple([z.number().min(0), z.number().min(0)])).optional().describe('Cycle ranges [start, end) where the clock is held low, e.g. [[4,8]].'),
      color: colorArg,
      index: z.number().int().min(0).optional(),
    },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const r = addRowSpec(doc, domain, { ...a, kind: 'clock' })
      return { doc: r.doc, note: `Added clock row "${a.name}" (div ${a.div ?? 1}) to domain "${domain.name}".` }
    },
  ),
  defineOp(
    'set_clock_row',
    'Change a clock row: divide ratio, phase (half-cycle delay) and/or gate ranges. Only the fields you pass change. Pass gates [] to remove all gates.',
    {
      row: rowArg,
      div: z.number().int().min(1).max(MAX_CLOCK_DIV).optional(),
      phase: z.number().min(0).optional().describe('Delay in cycles, steps of 0.5.'),
      gates: z.array(z.tuple([z.number().min(0), z.number().min(0)])).optional().describe('Cycle ranges [start, end) held low. Replaces the existing gates.'),
    },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      if (ref.row.kind !== 'clock') throw new ToolError(`"${ref.row.name}" is not a clock row. Create one with add_clock_row, or use set_wave for a painted row.`)
      const patch = checkClock(doc, ref.domain, a)
      if (!Object.keys(patch).length) throw new ToolError('Pass at least one of div, phase, gates.')
      return { doc: setClockRow(doc, ref.id, patch) }
    },
  ),
  defineOp(
    'add_markup',
    'Draw a markup item over the waveform (the app\'s Markup tool). Kinds: rectangle, rounded_rectangle, ellipse (from = one corner, to = the opposite corner), line, arrow (from, to), text (from = top-left of the box, optional to = what the callout pointer points at, text required), span (a horizontal bracket with end ticks from one cycle to another, optional text label; the bracket sits at the "at" height of from), pen and highlighter (points: a list of {cycle,row,at}). Each point is a cycle plus a row name, so items stay with the waveform when the person zooms or edits. Style: color, width, dash, fill, opacity, font_size, head. Use it to point at a violation, circle a window, label a delay or leave a note for the reader. Rendered images include markup by default.',
    {
      kind: z.enum(MK_KIND_NAMES),
      from: mkPointArg.optional(),
      to: mkPointArg.optional(),
      points: z.array(mkPointArg).min(2).max(400).optional().describe('pen and highlighter only: the stroke, two or more points.'),
      text: z.string().max(400).optional().describe('text: the box text (required, "\\n" for a new line). span: the label above the bracket.'),
      ...mkStyleShape,
    },
    (doc, a) => {
      const kind = MK_KIND[a.kind]
      const text = a.text?.trim()
      if (kind === 'text' && !text) throw new ToolError('text needs "text".')
      const geom = mkGeometry(doc, { kind, from: a.from, to: a.to, points: a.points })
      const item: MarkupItem = {
        id: newId('k'),
        kind,
        ...markupDefaults(kind),
        ...mkStylePatch(a),
        ...geom,
        ...(kind === 'text' || kind === 'span' ? { text: text ?? '' } : {}),
      }
      if ((doc.markup?.length ?? 0) >= 500) throw new ToolError('The diagram already has 500 markup items.')
      const next = addMarkup(doc, item)
      return { doc: next, note: `Added markup ${mkDescribe(next, item)}.` }
    },
  ),
  defineOp(
    'update_markup',
    'Change a markup item: its position (from, to, points), text or any style field. Give only what changes. Find ids with list_markup ("#n" or the id).',
    {
      id: z.string().min(1).describe('Markup id or "#n" as listed by list_markup / describe_diagram.'),
      from: mkPointArg.optional(),
      to: mkPointArg.optional(),
      points: z.array(mkPointArg).min(2).max(400).optional(),
      text: z.string().max(400).optional(),
      ...mkStyleShape,
    },
    (doc, a) => {
      const cur = resolveMarkup(doc, a.id)
      const patch: Partial<MarkupItem> = mkStylePatch(a)
      if (a.from || a.to || a.points) {
        // Keep the unchanged end where it is: describe it as a point again.
        const info = markupInfo(doc, cur, 1)
        const pt = (e: { cycle: number; row: string | null } | undefined, at: number): MkPoint | undefined => (e && e.row ? { cycle: e.cycle, row: e.row, at } : undefined)
        const old0 = pt(info.from, cur.points[0]![1])
        const old1 = cur.points.length > 1 ? pt(info.to, cur.points[cur.points.length - 1]![1]) : undefined
        const geom = mkGeometry(doc, { kind: cur.kind, from: a.from ?? old0, to: a.to ?? (cur.kind === 'text' && !a.to ? old1 : (old1 ?? undefined)), points: a.points })
        Object.assign(patch, { row: geom.row, points: geom.points, row2: geom.row2 })
      }
      if (a.text !== undefined) {
        if (cur.kind !== 'text' && cur.kind !== 'span') throw new ToolError(`${cur.kind} has no text. Only text and span items do.`)
        if (cur.kind === 'text' && !a.text.trim()) throw new ToolError('A text box needs text. Use remove_markup to delete it.')
        patch.text = a.text.trim()
      }
      if (!Object.keys(patch).length) throw new ToolError('Pass at least one thing to change: from, to, points, text, color, width, dash, fill, opacity, font_size or head.')
      const next = updateMarkup(doc, cur.id, patch)
      const now = next.markup!.find((m) => m.id === cur.id)!
      return { doc: next, note: `Updated markup ${mkDescribe(next, now)}.` }
    },
  ),
  defineOp('remove_markup', 'Delete one or more markup items by id or "#n" (see list_markup).', { id: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).describe('A markup id, "#n", or a list of them.') }, (doc, a) => {
    const refs = Array.isArray(a.id) ? a.id : [a.id]
    const ids = [...new Set(refs.map((r) => resolveMarkup(doc, r).id))]
    return { doc: removeMarkup(doc, ids), note: `Removed ${plural(ids.length, 'markup item')}.` }
  }),
  defineOp('clear_markup', 'Delete all markup (shapes, text, pen) from the diagram. Requires confirm true. Cannot be undone except with the app\'s undo.', { confirm: z.boolean().describe('Must be true.') }, (doc, a) => {
    if (a.confirm !== true) throw new ToolError('clear_markup deletes every markup item. Pass confirm true to go ahead.')
    const n = doc.markup?.length ?? 0
    return { doc: clearMarkup(doc), note: n ? `Removed ${plural(n, 'markup item')}.` : 'There was no markup.' }
  }),
  defineOp('clear_ink', 'Alias of clear_markup (the old name from feedback mode). Requires confirm true.', { confirm: z.boolean().describe('Must be true.') }, (doc, a) => {
    if (a.confirm !== true) throw new ToolError('clear_ink deletes every markup item. Pass confirm true to go ahead.')
    const n = doc.markup?.length ?? 0
    return { doc: clearMarkup(doc), note: n ? `Removed ${plural(n, 'markup item')}.` : 'There was no markup.' }
  }),
  defineOp('remove_row', 'Remove a signal or bus row. Arrows attached to it are removed too.', { row: rowArg }, (doc, a) => {
    const ref = resolveSignalRow(doc, a.row)
    const attached = doc.arrows.filter((x) => x.from.rowId === ref.id || x.to.rowId === ref.id).length
    return { doc: deleteRow(doc, ref.id), note: `Removed row "${ref.row.name}"${attached ? ` and ${plural(attached, 'arrow')}` : ''}.` }
  }),
  defineOp('rename_row', 'Rename a signal or bus row.', { row: rowArg, new_name: z.string().min(1).describe('New name.') }, (doc, a) => {
    const ref = resolveSignalRow(doc, a.row)
    const name = checkName(a.new_name, 'new_name')
    if (ref.domain.rows.some((r) => r.name === name && r.id !== ref.id)) {
      throw new ToolError(`Domain "${ref.domain.name}" already has a row named "${name}".`)
    }
    return { doc: updateRow(doc, ref.id, { name }) }
  }),
  defineOp(
    'move_row',
    'Move a row to a new position within its domain.',
    { row: rowArg, index: z.number().int().min(0).describe('New 0-based position in the domain (0 = top).') },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      const max = ref.domain.rows.length - 1
      if (a.index > max) throw new ToolError(`index ${a.index} is out of range; domain "${ref.domain.name}" has rows 0..${max}.`)
      const next = mapDomain(doc, ref.domain.id, (d) => {
        const rows = d.rows.slice()
        const [r] = rows.splice(ref.index, 1)
        rows.splice(a.index, 0, r!)
        return { ...d, rows }
      })
      return { doc: next }
    },
  ),
  defineOp(
    'set_row_color',
    'Set a row\'s color (hex or CSS name), or pass null / "default" to restore the theme color.',
    { row: rowArg, color: z.string().nullable().describe('"#d94f4f", "teal", or null for default.') },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      const color = a.color === null || a.color === 'default' ? null : checkColor(a.color)
      return { doc: updateRow(doc, ref.id, { color }) }
    },
  ),
  defineOp(
    'set_bus_radix',
    'Set how a bus row displays numeric values: hex, dec, bin, or none (show text as typed). Existing numeric values are reformatted.',
    { row: rowArg, radix: z.enum(['hex', 'dec', 'bin', 'none']) },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      if (ref.row.kind !== 'bus') throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row. set_bus_radix only works on buses; use set_row_kind first.`)
      return { doc: setBusRadix(doc, ref.id, a.radix === 'none' ? null : a.radix) }
    },
  ),
  defineOp(
    'set_row_chart',
    'Draw bus rows as a chart of their numeric value (like GTKWave Analog Step / Interpolate): mode "step" (staircase), "interp" (straight lines between values) or "off" (normal cells). The line is scaled to the min..max of the visible data or of all data (scale), and the row gets taller (height 1..4 times a normal row). Values are read in the row radix; signed reads the top bit as a sign. X and Z show as a red band and an amber line. Only buses can be charts.',
    {
      rows: rowsArg,
      mode: z.enum(['step', 'interp', 'off']),
      scale: z.enum(['visible', 'all']).optional().describe('Vertical range: "visible" (default) fits what is drawn, "all" the whole row.'),
      height: z.number().int().min(1).max(4).optional().describe('Row height as a multiple of a normal row (default 1; 2 to 4 give the chart room).'),
      signed: z.boolean().optional().describe('Read values as two\'s complement signed numbers of the bus width.'),
    },
    (doc, a) => {
      let next = doc
      for (const name of asList(a.rows)) {
        const ref = resolveSignalRow(next, name)
        if (ref.row.kind !== 'bus') throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row. Only buses can be drawn as a chart; use set_row_kind first.`)
        next =
          a.mode === 'off'
            ? setRowAnalog(next, ref.id, null)
            : setRowAnalog(next, ref.id, { mode: a.mode, ...(a.scale ? { scale: a.scale } : {}), ...(a.height ? { height: a.height as 1 | 2 | 3 | 4 } : {}), ...(a.signed !== undefined ? { signed: a.signed } : {}) })
      }
      return { doc: next }
    },
  ),
  defineOp(
    'set_row_color_by_value',
    'Turn "color by value" on or off for bus rows: every distinct value gets a stable color from the lane palette (readable in light and dark themes and in exports).',
    { rows: rowsArg, on: z.boolean() },
    (doc, a) => {
      let next = doc
      for (const name of asList(a.rows)) {
        const ref = resolveSignalRow(next, name)
        if (ref.row.kind !== 'bus') throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row. Color by value only works on buses.`)
        next = setRowColorByValue(next, ref.id, a.on)
      }
      return { doc: next }
    },
  ),
  defineOp(
    'add_value_map',
    'Create a value name map: a table from bus values to names (for example 0=IDLE, 1=ADDR). Give entries as a list of {value, name}, or as "list" text with one "value name" per line. Values compare as numbers, so 1, 0x1 and 0b1 are the same value. Bus cells then show the name, and the hover shows both. Assign it to rows with assign_value_map (or pass rows here).',
    {
      name: z.string().min(1).describe('Name of the map, e.g. "state".'),
      entries: z.array(z.object({ value: z.string().min(1), name: z.string().min(1) })).optional(),
      list: z.string().optional().describe('Entries as text, one "value name" per line, e.g. "0 IDLE\\n1 ADDR".'),
      rows: rowsArg.optional().describe('Bus rows to assign the new map to.'),
    },
    (doc, a) => {
      const entries = [...(a.entries ?? []), ...(a.list ? parseMapList(a.list).entries : [])]
      if (!entries.length) throw new ToolError('Give entries (a list of {value, name}) or list text with one "value name" per line.')
      const made = addValueMap(doc, checkName(a.name, 'name'), entries)
      let next = made.doc
      if (a.rows) {
        const ids = asList(a.rows).map((n) => {
          const ref = resolveSignalRow(next, n)
          if (ref.row.kind !== 'bus') throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row. Only buses take a value name map.`)
          return ref.id
        })
        next = assignValueMap(next, ids, made.id)
      }
      return { doc: next, note: `Map "${mapById(next, made.id)!.name}" has ${mapById(next, made.id)!.entries.length} entries.` }
    },
  ),
  defineOp(
    'set_value_map',
    'Change a value name map: rename it and/or replace its entries (entries list or "list" text, one "value name" per line).',
    {
      map: z.string().min(1).describe('Map name or id (see describe_diagram).'),
      name: z.string().min(1).optional(),
      entries: z.array(z.object({ value: z.string().min(1), name: z.string().min(1) })).optional(),
      list: z.string().optional(),
    },
    (doc, a) => {
      const m = (doc.valueMaps ?? []).find((x) => x.id === a.map || x.name === a.map)
      if (!m) throw new ToolError(`No value map "${a.map}". Maps: ${(doc.valueMaps ?? []).map((x) => x.name).join(', ') || 'none'}.`)
      const entries = a.entries || a.list ? [...(a.entries ?? []), ...(a.list ? parseMapList(a.list).entries : [])] : undefined
      return { doc: updateValueMap(doc, m.id, { ...(a.name ? { name: checkName(a.name, 'name') } : {}), ...(entries ? { entries } : {}) }) }
    },
  ),
  defineOp(
    'remove_value_map',
    'Delete a value name map. Rows that used it show plain values again.',
    { map: z.string().min(1).describe('Map name or id.') },
    (doc, a) => {
      const m = (doc.valueMaps ?? []).find((x) => x.id === a.map || x.name === a.map)
      if (!m) throw new ToolError(`No value map "${a.map}". Maps: ${(doc.valueMaps ?? []).map((x) => x.name).join(', ') || 'none'}.`)
      return { doc: removeValueMap(doc, m.id) }
    },
  ),
  defineOp(
    'assign_value_map',
    'Give bus rows a value name map, or take it away with map "none".',
    { rows: rowsArg, map: z.string().min(1).describe('Map name or id, or "none".') },
    (doc, a) => {
      let id: string | null = null
      if (a.map !== 'none') {
        const m = (doc.valueMaps ?? []).find((x) => x.id === a.map || x.name === a.map)
        if (!m) throw new ToolError(`No value map "${a.map}". Maps: ${(doc.valueMaps ?? []).map((x) => x.name).join(', ') || 'none'}. Create one with add_value_map.`)
        id = m.id
      }
      const ids = asList(a.rows).map((n) => {
        const ref = resolveSignalRow(doc, n)
        if (ref.row.kind !== 'bus') throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row. Only buses take a value name map.`)
        return ref.id
      })
      return { doc: assignValueMap(doc, ids, id) }
    },
  ),
  defineOp(
    'set_bus_width',
    'Set a bus row\'s width in bits (display only: shown as [N-1:0]).',
    { row: rowArg, width: z.number().int().min(1).max(256) },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      if (ref.row.kind !== 'bus') throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row; only buses have a width.`)
      return { doc: updateRow(doc, ref.id, { width: a.width }) }
    },
  ),
  defineOp(
    'set_row_kind',
    'Convert a row between "bit", "bus", "text" and "clock". Bus to bit maps non-zero values to 1; to text, x and z become empty spans. Clock to another kind freezes the values as they are drawn now; to clock replaces the values with a plain clock (use set_clock_row after).',
    { row: rowArg, kind: z.enum(['bit', 'bus', 'text', 'clock']) },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      return { doc: setRowKind(doc, ref.id, a.kind) }
    },
  ),
  defineOp(
    'set_row_style',
    'Style the spans of a bus or text row. shape: "hex" (pointed hexagon, bus default), "rect" (vertical edges) or "round" (rounded box, text default; radius 0..12 px). fill: "none", "tint" (a wash of the row color) or "solid" (stronger, opaque). border on/off. align: "center" or "left". Only the given fields change; apply_to_kind copies the whole resulting style to every row of the same kind.',
    {
      row: rowArg,
      shape: z.enum(['hex', 'rect', 'round']).optional(),
      radius: z.number().min(0).max(RADIUS_MAX).optional().describe('Corner radius in px for shape "round".'),
      fill: z.enum(['none', 'tint', 'solid']).optional(),
      border: z.boolean().optional(),
      align: z.enum(['center', 'left']).optional(),
      apply_to_kind: z.boolean().optional().describe('Also apply the resulting style to all other rows of the same kind.'),
    },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      if (ref.row.kind === 'bit') throw new ToolError(`"${ref.row.name}" is a bit row; styles only apply to bus and text rows. Use set_row_kind first.`)
      const patch: Record<string, unknown> = {}
      for (const k of ['shape', 'radius', 'fill', 'border', 'align'] as const) if (a[k] !== undefined) patch[k] = a[k]
      if (!Object.keys(patch).length) throw new ToolError('Give at least one of shape, radius, fill, border, align.')
      let next = setRowStyle(doc, ref.id, patch)
      if (a.apply_to_kind) next = applyStyleToKind(next, ref.id)
      const s = rowStyleOf(resolveSignalRow(next, ref.id).row)
      return { doc: next, note: `"${ref.row.name}" style: ${s.shape}${s.shape === 'round' ? ` r${s.radius}` : ''}, fill ${s.fill}, ${s.border ? 'border' : 'no border'}, ${s.align}.` }
    },
  ),
  defineOp(
    'set_row_shift',
    'Shift a signal, bus or text row sideways by a number of cycles; decimals such as 0.25 are fine. Positive moves the row right, negative left. Values and cell positions stay the same, only the drawing (and arrows attached to the row) move. WaveJSON export writes it as the row phase. With relative true the number is added to the current shift; shift 0 resets it. Clock rows cannot be shifted.',
    { row: rowArg, shift: z.number().min(-1000).max(1000).describe('Shift in cycles (+ right, - left).'), relative: z.boolean().optional().describe('Add to the current shift instead of replacing it.') },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      if (ref.row.kind === 'clock') throw new ToolError(`"${ref.row.name}" is a clock row and cannot be shifted.`)
      const next = a.relative ? shiftRowsBy(doc, [ref.id], a.shift) : setRowShift(doc, [ref.id], a.shift)
      const now = rowShift(resolveSignalRow(next, ref.id).row)
      return { doc: next, note: `"${ref.row.name}" is shifted by ${now} cycles.` }
    },
  ),
  defineOp(
    'add_gap',
    'Add a time-break mark (the double wavy "~ ~" line datasheets use for skipped time) at a cycle boundary. With "row" it cuts that one row; without it, it cuts the whole domain: clock, ruler and every row. cycle is the boundary (3 = between cycle 2 and 3; half cycles like 3.5 are allowed). WaveJSON export writes "|" where WaveDrom supports it.',
    { cycle: cycleNum('Boundary position in cycles, 1..cycles-0.5; multiples of 0.5.'), row: rowArg.optional().describe('Row to cut. Omit to cut the whole domain.'), domain: domainArg },
    (doc, a) => {
      const { domain, rowId, label } = gapTarget(doc, a.row, a.domain)
      const b = cycleToBoundary(a.cycle, 'cycle')
      if (!validGapBoundary(doc, domain, b)) {
        throw new ToolError(`cycle ${a.cycle} is not a valid gap position in domain "${domain.name}". A gap sits between two cycles: use 0.5 to ${slotsOf(doc, domain) / 2 - 0.5}.`)
      }
      if (findGap(domain, b, rowId)) return { doc, note: `There is already a gap at cycle ${a.cycle} on ${label}.` }
      if (rowId !== null && findGap(domain, b, null)) return { doc, note: `The whole domain "${domain.name}" already has a gap at cycle ${a.cycle}.` }
      return { doc: addGap(doc, domain.id, b, rowId), note: `Added a gap at cycle ${a.cycle} on ${label}.` }
    },
  ),
  defineOp(
    'remove_gap',
    'Remove a time-break mark at a cycle boundary. With "row" it removes that row\'s gap; without it, the whole-domain gap.',
    { cycle: cycleNum('Boundary position in cycles, as given to add_gap.'), row: rowArg.optional().describe('Row whose gap to remove. Omit for the whole-domain gap.'), domain: domainArg },
    (doc, a) => {
      const { domain, rowId, label } = gapTarget(doc, a.row, a.domain)
      const b = cycleToBoundary(a.cycle, 'cycle')
      if (!findGap(domain, b, rowId)) {
        if (rowId !== null && findGap(domain, b, null)) throw new ToolError(`The gap at cycle ${a.cycle} belongs to the whole domain "${domain.name}". Call remove_gap without "row".`)
        throw new ToolError(`No gap at cycle ${a.cycle} on ${label}. See describe_diagram for the gaps.`)
      }
      return { doc: removeGap(doc, domain.id, b, rowId), note: `Removed the gap at cycle ${a.cycle} on ${label}.` }
    },
  ),
  defineOp(
    'move_gap',
    'Move a time-break mark to another cycle boundary. With "row" it moves that row\'s gap; without it, the whole-domain gap. from_cycle is where it is now, to_cycle where it goes.',
    { from_cycle: cycleNum('Boundary position of the gap now, as given to add_gap.'), to_cycle: cycleNum('Boundary position to move it to.'), row: rowArg.optional().describe('Row whose gap to move. Omit for the whole-domain gap.'), domain: domainArg },
    (doc, a) => {
      const { domain, rowId, label } = gapTarget(doc, a.row, a.domain)
      const from = cycleToBoundary(a.from_cycle, 'from_cycle')
      const to = cycleToBoundary(a.to_cycle, 'to_cycle')
      const gap = findGap(domain, from, rowId)
      if (!gap) throw new ToolError(`No gap at cycle ${a.from_cycle} on ${label}. See describe_diagram for the gaps.`)
      if (!validGapBoundary(doc, domain, to)) throw new ToolError(`cycle ${a.to_cycle} is not a valid gap position in domain "${domain.name}".`)
      const next = moveGap(doc, domain.id, gap.id, to)
      if (next === doc && from !== to) throw new ToolError(`There is already a gap at cycle ${a.to_cycle} on ${label}.`)
      return { doc: next, note: `Moved the gap on ${label} from cycle ${a.from_cycle} to cycle ${a.to_cycle}.` }
    },
  ),
  defineOp(
    'set_wave',
    'Write a waveform into a row starting at from_cycle using the wave DSL. Only the cells the string covers change. Example: row "req", from_cycle 2, wave "1100".',
    { row: rowArg, from_cycle: cycleNum('First cycle to write (default 0).').optional(), wave: z.string().min(1).describe('Wave string: 0 1 x z . = p n (see waveformer://guide).'), values: valuesArg, unit: unitArg },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      const start = cycleToBoundary(a.from_cycle ?? 0, 'from_cycle')
      const prev = start > 0 ? valueAt(ref.row, start - 1) : undefined
      const parsed = parseWave(a.wave, { kind: ref.row.kind, values: a.values, unit: a.unit, prev })
      const grown = parsed.repeated ? growFor(doc, ref.domain, start + parsed.slots.length) : doc
      const next = writeWave(grown, ref.id, start, parsed.slots, false, parsed.starts)
      return { doc: next, note: `Wrote ${plural(parsed.units, a.unit === 'half' ? 'half cycle' : 'cycle')} to "${ref.row.name}" from cycle ${start / 2}.` }
    },
  ),
  defineOp(
    'split_segment',
    'Split a bus or text segment in two at a cycle: the cell at "cycle" starts a new segment that keeps the same value, drawn as its own box with a transition before it. Same as writing "=" there with set_wave. Use it to repeat one value in consecutive boxes (a counter that holds, a prescaler).',
    { row: rowArg, cycle: cycleNum('Cycle whose cell becomes the first of the new segment (half cycles like 3.5 are allowed).') },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      if (!isSegRow(ref.row.kind)) throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row; only bus and text rows have segments.`)
      const slot = cycleToBoundary(a.cycle, 'cycle')
      const n = slotsOf(doc, ref.domain)
      if (slot >= n) throw new ToolError(`cycle ${a.cycle} is past the end of domain "${ref.domain.name}" (${n / 2} cycles).`)
      const seg = segmentAt(rowValues(ref.row, n), slot, emptyFor(ref.row.kind), ref.row.breaks)
      if (!seg) throw new ToolError(`"${ref.row.name}" has no segment at cycle ${a.cycle} (the cell is empty).`)
      if (seg.start === slot) return { doc, note: `A segment already starts at cycle ${a.cycle} on "${ref.row.name}".` }
      return { doc: splitSegment(doc, ref.id, slot), note: `Split "${ref.row.name}" at cycle ${a.cycle}.` }
    },
  ),
  defineOp(
    'merge_segments',
    'Merge consecutive bus or text segments that hold the same value into one box. Merges every split between from_cycle and to_cycle (default: to the end of the equal-valued stretch). Segments with different values are never merged.',
    { row: rowArg, from_cycle: cycleNum('First cycle of the range.'), to_cycle: cycleNum('End cycle (exclusive). Omit to merge to the end of the equal-valued stretch.').optional() },
    (doc, a) => {
      const ref = resolveSignalRow(doc, a.row)
      if (!isSegRow(ref.row.kind)) throw new ToolError(`"${ref.row.name}" is a ${ref.row.kind} row; only bus and text rows have segments.`)
      const n = slotsOf(doc, ref.domain)
      const s0 = cycleToBoundary(a.from_cycle, 'from_cycle')
      if (s0 >= n) throw new ToolError(`from_cycle ${a.from_cycle} is past the end of domain "${ref.domain.name}" (${n / 2} cycles).`)
      let s1: number
      if (a.to_cycle === undefined) {
        const v = valueAt(ref.row, s0)
        s1 = s0 + 1
        while (s1 < n && valueAt(ref.row, s1) === v) s1 += 1
      } else {
        s1 = cycleToBoundary(a.to_cycle, 'to_cycle')
        if (s1 <= s0) throw new ToolError(`to_cycle (${a.to_cycle}) must be greater than from_cycle (${a.from_cycle}).`)
      }
      if (!canMergeSegments(ref.row, s0, s1)) return { doc, note: `Nothing to merge on "${ref.row.name}" between cycle ${s0 / 2} and ${s1 / 2}.` }
      return { doc: mergeSegments(doc, ref.id, s0, s1), note: `Merged segments of "${ref.row.name}" between cycle ${s0 / 2} and ${s1 / 2}.` }
    },
  ),
  defineOp(
    'fill_range',
    'Fill cycles [from_cycle, to_cycle) of one or more rows with a single value. Bit rows: 0 1 x z. Bus rows: x, z or any value text such as "A5".',
    { rows: rowsArg, from_cycle: cycleNum('First cycle.'), to_cycle: cycleNum('End cycle (exclusive). Omit for the end of the diagram.').optional(), value: z.string().min(1).describe('Value to fill with.') },
    (doc, a) => {
      let next = doc
      for (const name of asList(a.rows)) {
        const ref = resolveSignalRow(next, name)
        const [s0, s1] = slotRange(next, ref.domain, a.from_cycle, a.to_cycle)
        let v: Value = a.value
        if (ref.row.kind === 'bit') {
          checkBitValue(v)
          v = v.toLowerCase()
        } else if (ref.row.kind === 'text') v = v.toLowerCase() === 'z' ? '' : v
        else if (v.toLowerCase() === 'x' || v.toLowerCase() === 'z') v = v.toLowerCase()
        else v = normalizeForRow(v, ref.row)
        next = setRange(next, ref.id, s0, s1, v)
      }
      return { doc: next }
    },
  ),
  defineOp(
    'invert_range',
    'Invert (swap 0 and 1) cycles [from_cycle, to_cycle) of bit rows. x, z and buses are left alone.',
    { rows: rowsArg, from_cycle: cycleNum('First cycle.'), to_cycle: cycleNum('End cycle (exclusive). Omit for the end.').optional() },
    (doc, a) => {
      let next = doc
      for (const name of asList(a.rows)) {
        const ref = resolveSignalRow(next, name)
        if (ref.row.kind !== 'bit') throw new ToolError(`"${ref.row.name}" is a bus; invert_range only works on bit rows.`)
        const [s0, s1] = slotRange(next, ref.domain, a.from_cycle, a.to_cycle)
        next = invertSelection(next, { domainId: ref.domain.id, r0: ref.index, r1: ref.index, s0, s1 })
      }
      return { doc: next }
    },
  ),
  defineOp(
    'copy_range',
    'Copy cycles [from_cycle, to_cycle) of rows (all in one domain) into the server clipboard for paste_range. Does not change the diagram.',
    { rows: rowsArg, from_cycle: cycleNum('First cycle.'), to_cycle: cycleNum('End cycle (exclusive).') },
    (doc, a, ctx) => {
      const clipRows: Clip['rows'] = []
      let width = 0
      let domainId = ''
      for (const name of asList(a.rows)) {
        const ref = resolveSignalRow(doc, name)
        if (domainId && domainId !== ref.domain.id) throw new ToolError('copy_range rows must all belong to the same domain.')
        domainId = ref.domain.id
        const [s0, s1] = slotRange(doc, ref.domain, a.from_cycle, a.to_cycle)
        const clip = copySelection(doc, { domainId, r0: ref.index, r1: ref.index, s0, s1 })
        if (!clip) throw new ToolError(`Cannot copy from "${name}".`)
        width = clip.width
        clipRows.push(...clip.rows)
      }
      ctx.clipboard = { width, rows: clipRows }
      return { doc, note: `Copied ${plural(clipRows.length, 'row')} x ${width / 2} cycles to the clipboard.` }
    },
  ),
  defineOp(
    'paste_range',
    'Paste the clipboard (from copy_range) with its first row landing on `row` at at_cycle. Extra clipboard rows go to the rows below, in the same domain. Parts past the end are cut off. Signal values paste into bus rows as 0/1 values; bus values cannot go into a signal row (an error). Pasting into another clock domain goes by cycle.',
    {
      row: rowArg,
      at_cycle: cycleNum('Cycle where the pasted range starts.'),
      mode: z.enum(['overwrite', 'insert']).optional().describe('overwrite (default) replaces the cells under the paste. insert puts the cells in and shifts the later cells of those rows to the right; what is pushed past the end is cut off.'),
    },
    (doc, a, ctx) => {
      if (!ctx.clipboard) throw new ToolError('The clipboard is empty. Call copy_range first (in the same session or the same batch_edit).')
      const ref = resolveSignalRow(doc, a.row)
      const slot = cycleToBoundary(a.at_cycle, 'at_cycle')
      const r = pasteClip(doc, ref.domain.id, ref.index, slot, ctx.clipboard, a.mode ?? 'overwrite')
      if (r.refused === 'busToBit') throw new ToolError('Bus values cannot be pasted into a signal row. Paste into a bus row, or copy from a signal row.')
      if (!r.sel) throw new ToolError(`Nothing could be pasted at "${a.row}" cycle ${a.at_cycle}; check it is inside the diagram.`)
      return { doc: r.doc, note: `Pasted ${plural(r.sel.r1 - r.sel.r0 + 1, 'row')} x ${(r.sel.s1 - r.sel.s0) / 2} cycles at cycle ${a.at_cycle}.` }
    },
  ),
  defineOp(
    'insert_cycles',
    'Insert empty cycles before at_cycle in a domain; each new cycle holds the previous value. For the base (first) domain the diagram gets longer and later arrows/markers shift right.',
    { domain: domainArg, at_cycle: z.number().int().min(0).describe('Insert before this cycle (0..cycle count).'), count: z.number().int().min(1).max(64).optional().describe('Number of cycles (default 1).') },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const count = a.count ?? 1
      let next = doc
      for (let i = 0; i < count; i += 1) {
        const before = next
        next = insertCycle(next, domain.id, a.at_cycle)
        if (next === before) throw new ToolError(`Cannot insert more cycles: the diagram is at the maximum of ${MAX_CYCLES} cycles.`)
      }
      return { doc: next, note: `Inserted ${plural(count, 'cycle')} at cycle ${a.at_cycle} in "${domain.name}".` }
    },
  ),
  defineOp(
    'delete_cycles',
    'Delete cycles from a domain starting at at_cycle. Arrows attached inside the deleted cycles are removed; later ones shift left.',
    { domain: domainArg, at_cycle: z.number().int().min(0).describe('First cycle to delete.'), count: z.number().int().min(1).max(512).optional().describe('Number of cycles (default 1).') },
    (doc, a) => {
      const domain = resolveDomain(doc, a.domain)
      const count = a.count ?? 1
      const total = Math.ceil(slotCount(doc, domain) / 2)
      if (a.at_cycle + count > total) throw new ToolError(`Cannot delete cycles ${a.at_cycle}..${a.at_cycle + count - 1}: domain "${domain.name}" has ${total} cycles (0..${total - 1}).`)
      if (count >= total) throw new ToolError('Cannot delete every cycle; at least one must remain.')
      let next = doc
      for (let i = 0; i < count; i += 1) next = deleteCycle(next, domain.id, a.at_cycle)
      return { doc: next, note: `Deleted ${plural(count, 'cycle')} from "${domain.name}".` }
    },
  ),
  defineOp(
    'set_cycles',
    `Set the diagram length in cycles of the base (first) domain (${MIN_CYCLES}..${MAX_CYCLES}). Rows continue their last value when longer; shortening cuts values, and arrows or markers past the end are removed.`,
    { cycles: z.number().int().min(MIN_CYCLES).max(MAX_CYCLES) },
    (doc, a) => withPrune({ ...doc, cycles: a.cycles }, `Diagram is now ${a.cycles} cycles.`),
  ),
  defineOp(
    'add_arrow',
    'Add a causality arrow between two edges, e.g. req rising -> ack rising. Endpoints are {row, cycle}; use row "clock:clk" to attach to a clock edge. The arrow points from `from` to `to`.',
    { from: endpoint, to: endpoint, label: z.string().max(60).optional().describe('Text drawn on the arrow, e.g. "t_setup".'), style: z.enum(['curve', 'straight']).optional().describe('Default "curve".'), ...arrowShapeArgs },
    (doc, a) => {
      const from = resolveAnchor(doc, a.from, 'from')
      const to = resolveAnchor(doc, a.to, 'to')
      if (from.rowId === to.rowId && from.b === to.b) throw new ToolError('The arrow starts and ends at the same edge. Pick two different edges.')
      if (doc.arrows.some((x) => x.from.rowId === from.rowId && x.from.b === from.b && x.to.rowId === to.rowId && x.to.b === to.b)) {
        throw new ToolError('An identical arrow already exists. Use update_arrow to change its label or style.')
      }
      const warns: string[] = []
      for (const [end, what] of [[a.from, 'from'], [a.to, 'to']] as const) {
        const ref: RowRef = resolveRow(doc, end.row, { allowClock: true })
        if (ref.type === 'row') {
          const b = cycleToBoundary(end.cycle)
          const n = slotCount(doc, ref.domain)
          const values = rowValues(ref.row, n)
          if (b > 0 && b < n && values[b] === values[b - 1]) warns.push(`${what}: "${ref.row.name}" has no edge at cycle ${end.cycle}; the arrow still attaches there`)
        }
      }
      const added = addArrow(doc, from, to)
      const patched = updateArrow(added.doc, added.arrowId, {
        label: a.label ?? '',
        shape: a.style ?? 'curve',
        ...(a.bend && a.style !== 'straight' ? { bend: toOffset(a.bend) } : {}),
        ...(a.label_offset ? { labelAt: toOffset(a.label_offset) } : {}),
      })
      return { doc: patched, note: [`Added arrow #${patched.arrows.length}.`, ...warns].join(' ') }
    },
  ),
  defineOp(
    'update_arrow',
    "Change an arrow's label, style, bend (the curve) and/or label position. Identify it by id or '#n' (see describe_diagram). Style \"straight\" also clears the bend.",
    { arrow: z.string().min(1).describe('Arrow id or "#n".'), label: z.string().max(60).optional(), style: z.enum(['curve', 'straight']).optional(), ...arrowShapeArgs },
    (doc, a) => {
      const arrow = resolveArrow(doc, a.arrow)
      return {
        doc: updateArrow(doc, arrow.id, {
          ...(a.label !== undefined ? { label: a.label } : {}),
          ...(a.style ? { shape: a.style } : a.bend ? { shape: 'curve' as const } : {}),
          ...(a.style === 'straight' ? { bend: null } : a.bend !== undefined ? { bend: a.bend ? toOffset(a.bend) : null } : {}),
          ...(a.label_offset !== undefined ? { labelAt: a.label_offset ? toOffset(a.label_offset) : null } : {}),
        }),
      }
    },
  ),
  defineOp('remove_arrow', 'Remove an arrow by id or "#n".', { arrow: z.string().min(1).describe('Arrow id or "#n".') }, (doc, a) => {
    const arrow = resolveArrow(doc, a.arrow)
    return { doc: deleteArrow(doc, arrow.id) }
  }),
  defineOp(
    'add_group',
    'Group consecutive rows of one domain under a collapsible header, e.g. a bus and its handshake. Give the first and last row (inclusive). Groups nest up to 2 levels. A partly covered existing group is included whole.',
    {
      domain: domainArg,
      from_row: rowArg.describe('First row of the group (top).'),
      to_row: rowArg.describe('Last row of the group (bottom). Same as from_row for one row.'),
      name: z.string().min(1).max(64).optional().describe('Group name. Default "그룹1", "그룹2", ...'),
      collapsed: z.boolean().optional().describe('Start collapsed (default false).'),
    },
    (doc, a) => {
      const from = resolveSignalRow(doc, a.from_row)
      const to = resolveSignalRow(doc, a.to_row)
      if (from.domain.id !== to.domain.id) throw new ToolError(`"${a.from_row}" and "${a.to_row}" are in different domains (${from.domain.name}, ${to.domain.name}). A group lives inside one domain.`)
      if (a.domain !== undefined && resolveDomain(doc, a.domain).id !== from.domain.id) throw new ToolError(`The rows are in domain "${from.domain.name}", not "${a.domain}".`)
      const name = a.name === undefined ? undefined : checkName(a.name)
      if (name && doc.domains.some((d) => (d.groups ?? []).some((g) => g.name === name))) throw new ToolError(`A group named "${name}" already exists. Pick another name.`)
      const r = groupRows(doc, from.domain.id, from.index, to.index, name)
      if (!r.groupId) throw new ToolError('Cannot group these rows: groups nest at most 2 levels deep.')
      const out = a.collapsed ? setGroupCollapsed(r.doc, r.groupId, true) : r.doc
      const g = resolveGroup(out, r.groupId)
      return { doc: out, note: `Grouped ${plural(r.r1 - r.r0 + 1, 'row')} as "${g.group.name}".` }
    },
  ),
  defineOp('ungroup', 'Dissolve a group; its rows stay where they are (inner groups move up one level).', { group: z.string().min(1).describe('Group name.'), domain: domainArg }, (doc, a) => {
    const g = resolveGroup(doc, a.group, a.domain === undefined ? undefined : resolveDomain(doc, a.domain))
    return { doc: ungroup(doc, g.group.id), note: `Dissolved group "${g.group.name}".` }
  }),
  defineOp(
    'collapse_group',
    'Collapse a group to its header row, or expand it again (collapsed: false). A collapsed group hides its rows in the picture.',
    { group: z.string().min(1).describe('Group name.'), collapsed: z.boolean().optional().describe('Default true.'), domain: domainArg },
    (doc, a) => {
      const g = resolveGroup(doc, a.group, a.domain === undefined ? undefined : resolveDomain(doc, a.domain))
      const collapsed = a.collapsed ?? true
      return { doc: setGroupCollapsed(doc, g.group.id, collapsed), note: `Group "${g.group.name}" is now ${collapsed ? 'collapsed' : 'expanded'}.` }
    },
  ),
  defineOp(
    'add_dimension',
    'Add a timing dimension: a double-headed arrow between two edges with the elapsed time in ns written on it (e.g. setup time). Endpoints are {row, cycle} like add_arrow; the ns value is computed from the domain periods. Optional name is written before the value.',
    {
      from: endpoint,
      to: endpoint,
      name: z.string().max(40).optional().describe('Label such as "t_su"; the measured time is appended automatically.'),
      text: z.string().max(60).optional().describe('Replace the whole text instead (no automatic ns value).'),
      side: z.enum(['above', 'below']).optional().describe('Default "above".'),
    },
    (doc, a) => {
      const from = resolveAnchor(doc, a.from, 'from')
      const to = resolveAnchor(doc, a.to, 'to')
      if (from.rowId === to.rowId && from.b === to.b) throw new ToolError('The dimension starts and ends at the same edge. Pick two different edges.')
      const added = addDim(doc, from, to, undefined, a.side ?? 'above')
      const patched = updateDim(added.doc, added.dimId, { name: a.name?.trim() ?? '', override: a.text ?? null })
      return { doc: patched, note: `Added dimension #${(patched.dims ?? []).length}.` }
    },
  ),
  defineOp('remove_dimension', 'Remove a timing dimension by id or "#n" (see describe_diagram).', { dimension: z.string().min(1).describe('Dimension id or "#n".') }, (doc, a) => {
    const d = resolveDim(doc, a.dimension)
    return { doc: deleteDim(doc, d.id) }
  }),
  defineOp(
    'add_marker',
    'Add a vertical time marker (A, B, ... up to 8). Two markers show the time between them. Give either time_ns or cycle (base-domain cycles).',
    { time_ns: z.number().min(0).optional().describe('Position in nanoseconds from the start.'), cycle: cycleNum('Position in base-domain cycles (may be fractional).').optional() },
    (doc, a) => {
      if ((a.time_ns === undefined) === (a.cycle === undefined)) throw new ToolError('Pass exactly one of time_ns or cycle.')
      const t = a.time_ns ?? a.cycle! * baseDomain(doc).period
      if (t > duration(doc) + 1e-9) throw new ToolError(`Marker position ${t} ns is past the end of the diagram (${duration(doc)} ns).`)
      const next = addMarker(doc, t)
      if (next === doc) {
        throw new ToolError(doc.markers.length >= 8 ? 'A diagram can have at most 8 markers. Remove one first.' : `There is already a marker at ${t} ns.`)
      }
      const m = next.markers[next.markers.length - 1]!
      return { doc: next, note: `Added marker ${markerLabel(next, m.id)} at ${m.t} ns.` }
    },
  ),
  defineOp('remove_marker', 'Remove a marker by letter ("A"), id or "#n".', { marker: z.string().min(1) }, (doc, a) => {
    const m = resolveMarker(doc, a.marker)
    return { doc: deleteMarker(doc, m.id) }
  }),
  defineOp('clear_markers', 'Remove all markers.', {}, (doc) => ({ doc: { ...doc, markers: [] } })),
  defineOp(
    'clear_range',
    'Clear cycles [from_cycle, to_cycle) of rows back to the row default (bit rows: low, bus rows: x). Same as selecting cells in the app and pressing Delete.',
    { rows: rowsArg, from_cycle: cycleNum('First cycle.'), to_cycle: cycleNum('End cycle (exclusive). Omit for the end.').optional() },
    (doc, a) => {
      let next = doc
      for (const name of asList(a.rows)) {
        const ref = resolveSignalRow(next, name)
        const [s0, s1] = slotRange(next, ref.domain, a.from_cycle, a.to_cycle)
        next = clearSelection(next, { domainId: ref.domain.id, r0: ref.index, r1: ref.index, s0, s1 })
      }
      return { doc: next }
    },
  ),
  defineOp('duplicate_row', 'Duplicate a signal or bus row (values are copied, arrows are not). The copy goes right below the original and is named like "<name>_2".', { row: rowArg }, (doc, a) => {
    const ref = resolveSignalRow(doc, a.row)
    const r = duplicateRows(doc, [ref.id], [newId('r')])
    if (!r.ids.length) throw new ToolError(`Cannot duplicate "${a.row}".`)
    const copy = r.doc.domains.flatMap((d) => d.rows).find((x) => x.id === r.ids[0])
    return { doc: r.doc, note: `Duplicated "${ref.row.name}" as "${copy?.name ?? ''}".` }
  }),
  defineOp(
    'update_dimension',
    'Change a timing dimension: its name, its replacement text, or which side it is drawn on. Identify it by id or "#n".',
    {
      dimension: z.string().min(1).describe('Dimension id or "#n".'),
      name: z.string().max(40).optional().describe('Label such as "t_su" (the measured time is appended).'),
      text: z.string().max(60).nullable().optional().describe('Replace the whole text, or null to go back to the automatic ns value.'),
      side: z.enum(['above', 'below']).optional(),
    },
    (doc, a) => {
      const d = resolveDim(doc, a.dimension)
      const patch: { name?: string; override?: string | null; side?: 'above' | 'below' } = {}
      if (a.name !== undefined) patch.name = a.name.trim()
      if (a.text !== undefined) patch.override = a.text
      if (a.side !== undefined) patch.side = a.side
      return { doc: updateDim(doc, d.id, patch) }
    },
  ),
  defineOp(
    'move_marker',
    'Move a marker to another time. Give either time_ns or cycle (base-domain cycles).',
    { marker: z.string().min(1).describe('Marker letter ("A"), id or "#n".'), time_ns: z.number().min(0).optional(), cycle: cycleNum('Position in base-domain cycles.').optional() },
    (doc, a) => {
      if ((a.time_ns === undefined) === (a.cycle === undefined)) throw new ToolError('Pass exactly one of time_ns or cycle.')
      const m = resolveMarker(doc, a.marker)
      const t = a.time_ns ?? a.cycle! * baseDomain(doc).period
      if (t > duration(doc) + 1e-9) throw new ToolError(`Marker position ${t} ns is past the end of the diagram (${duration(doc)} ns).`)
      const next = moveMarker(doc, m.id, t)
      if (next === doc && Math.abs(m.t - t) > 1e-9) throw new ToolError(`There is already a marker at ${t} ns.`)
      return { doc: next }
    },
  ),
  defineOp('rename_group', 'Rename a group.', { group: z.string().min(1).describe('Group name.'), new_name: z.string().min(1).max(64), domain: domainArg }, (doc, a) => {
    const g = resolveGroup(doc, a.group, a.domain === undefined ? undefined : resolveDomain(doc, a.domain))
    const name = checkName(a.new_name, 'new_name')
    if (doc.domains.some((d) => (d.groups ?? []).some((x) => x.name === name && x.id !== g.group.id))) throw new ToolError(`A group named "${name}" already exists.`)
    return { doc: renameGroup(doc, g.group.id, name) }
  }),
  defineOp(
    'move_group',
    'Move a whole group (with its rows) to a new row position within its domain.',
    { group: z.string().min(1).describe('Group name.'), index: z.number().int().min(0).describe('Row position to move the group before (0 = top).'), domain: domainArg },
    (doc, a) => {
      const g = resolveGroup(doc, a.group, a.domain === undefined ? undefined : resolveDomain(doc, a.domain))
      if (a.index > g.domain.rows.length) throw new ToolError(`index ${a.index} is out of range; domain "${g.domain.name}" has ${g.domain.rows.length} rows.`)
      const next = moveGroup(doc, g.group.id, a.index)
      if (next === doc) throw new ToolError('The group cannot move there (it is already there, or the move would nest groups too deeply).')
      return { doc: next }
    },
  ),
  defineOp(
    'set_name_width',
    `Set the width of the name column in pixels (${NAME_WIDTH_MIN}..${NAME_WIDTH_MAX}). Saved with the diagram.`,
    { width: z.number().int().min(NAME_WIDTH_MIN).max(NAME_WIDTH_MAX) },
    (doc, a) => ({ doc: setNameWidth(doc, a.width) }),
  ),
  defineOp(
    'add_domain',
    'Add a clock domain (a separate clock with its own rows). Defaults to twice the base period. Set async to draw a time grid instead of a clock.',
    { name: z.string().min(1).optional().describe('Domain name, e.g. "clk_b".'), period_ns: periodSchema.optional().describe(PERIOD_DOC), async: z.boolean().optional() },
    (doc, a) => {
      const name = checkName(a.name ?? `clk_${String.fromCharCode(97 + doc.domains.length)}`, 'name')
      if (doc.domains.some((d) => d.name === name)) throw new ToolError(`A domain named "${name}" already exists.`)
      const period = a.period_ns === undefined ? baseDomain(doc).period * 2 : periodNs(a.period_ns)
      const domain: Domain = { id: newId('d'), name, period, clock: a.async !== true, rows: [] }
      return { doc: { ...doc, domains: [...doc.domains, domain] }, note: `Added domain "${name}" (${period} ns${a.async ? ', async' : ''}); it has no rows yet, add some with add_signal.` }
    },
  ),
  defineOp('remove_domain', 'Remove a domain and all its rows (the last domain cannot be removed).', { domain: z.string().min(1) }, (doc, a) => {
    const d = resolveDomain(doc, a.domain)
    if (doc.domains.length <= 1) throw new ToolError('Cannot remove the only domain.')
    return withPrune(deleteDomain(doc, d.id), `Removed domain "${d.name}".`)
  }),
  defineOp('rename_domain', 'Rename a domain.', { domain: z.string().min(1), new_name: z.string().min(1) }, (doc, a) => {
    const d = resolveDomain(doc, a.domain)
    const name = checkName(a.new_name, 'new_name')
    if (doc.domains.some((x) => x.name === name && x.id !== d.id)) throw new ToolError(`A domain named "${name}" already exists.`)
    return { doc: updateDomain(doc, d.id, { name }) }
  }),
  defineOp(
    'set_domain_period',
    "Set a domain's clock period (for an async domain: the time grid spacing). A number is nanoseconds; a string may carry a unit (\"2.5us\", \"500 ps\") or give a frequency (\"100 MHz\"). The period is stored in ns. Changing the base domain changes the total duration.",
    { domain: domainArg, period_ns: periodSchema.describe(PERIOD_DOC) },
    (doc, a) => {
      const d = resolveDomain(doc, a.domain)
      const ns = periodNs(a.period_ns)
      return withPrune(updateDomain(doc, d.id, { period: ns }), `Domain "${d.name}" period is now ${ns} ns.`)
    },
  ),
  defineOp(
    'set_domain_async',
    'Make a domain async (no clock row, only a time grid) or clocked again. Arrows attached to its clock edges are removed when it becomes async.',
    { domain: domainArg, async: z.boolean() },
    (doc, a) => {
      const d = resolveDomain(doc, a.domain)
      return { doc: setDomainClock(doc, d.id, !a.async) }
    },
  ),
]

export const OP_BY_NAME = new Map(OPS.map((o) => [o.name, o]))

/** Zod schema of one op as used inside batch_edit: {op: "<name>", ...args}. */
export function batchOpSchema(): z.ZodType {
  const variants = OPS.map((o) => z.object({ op: z.literal(o.name), ...o.shape }))
  return z.discriminatedUnion('op', variants as unknown as [(typeof variants)[number], ...(typeof variants)[number][]])
}

export interface BatchResult {
  doc: WaveDoc
  notes: string[]
}

/** Apply ops in order. The first failure throws and nothing is returned (callers save only on success). */
export function applyOps(doc: WaveDoc, ops: { op: string; [k: string]: unknown }[], ctx: OpContext): BatchResult {
  let current = doc
  const notes: string[] = []
  ops.forEach((raw, i) => {
    const def = OP_BY_NAME.get(raw.op)
    const prefix = ops.length > 1 ? `ops[${i}] (${raw.op}): ` : ''
    if (!def) {
      throw new ToolError(`${prefix}unknown op "${raw.op}". Valid ops: ${OPS.map((o) => o.name).join(', ')}.`)
    }
    const { op: _op, ...args } = raw
    const parsed = z.object(def.shape).safeParse(args)
    if (!parsed.success) {
      const issues = parsed.error.issues.map((x) => `${x.path.join('.') || '(args)'}: ${x.message}`).join('; ')
      throw new ToolError(`${prefix}invalid arguments: ${issues}`)
    }
    try {
      const r = def.apply(current, parsed.data, ctx)
      current = r.doc
      if (r.note) notes.push(ops.length > 1 ? `[${i}] ${r.note}` : r.note)
    } catch (cause) {
      if (cause instanceof ToolError) throw new ToolError(`${prefix}${cause.message}${ops.length > 1 ? ' (no changes were saved)' : ''}`)
      throw cause
    }
  })
  return { doc: current, notes }
}
