/**
 * Model-friendly text view of a diagram, and a diff between two versions of it.
 * The wave strings are exactly what set_wave accepts, so a model can read a row and write it back.
 */
import { type AnalogSpec, type ClockSpec, type Domain, type RowKind, type SignalRow, type WaveDoc, baseDomain, breaksWindow, clockOf, duration, hasClock, rowValues, slotCount, transitions } from '../src/core/model'
import { gapsOf } from '../src/core/gaps'
import { defaultStyleFor, rowStyleOf } from '../src/core/rowstyle'
import { markerDelta, markerLabel } from '../src/core/markers'
import { dimText } from '../src/core/annotations'
import { groupChain, groupsOf } from '../src/core/groups'
import { compressRepeats } from '../src/core/repeat'
import { formatWave } from './dsl'
import { type MarkupInfo, markupBounds, markupInfo, markupLine } from '../src/core/markup'
import { formatCycle, rowLabel } from './refs'

export interface RowView {
  name: string
  kind: RowKind
  /** Clock rows only: how the row is derived from the domain clock. */
  clock?: ClockSpec
  width: number
  /** bus/text rows: the segment style, only the parts that differ from the default for the kind. */
  style: Record<string, string | number | boolean> | null
  radix: string | null
  /** bus rows drawn as a chart: mode, scale, height multiple, signed. null for normal cells. */
  chart: AnalogSpec | null
  /** name of the value name map the row uses */
  value_map: string | null
  color_by_value: boolean
  color: string | null
  /** Group path like "Bus/Inner" (outermost first), or null. */
  group: string | null
  /** "cycle": one char per cycle. "half": one char per half cycle (the row has mid-cycle edges). */
  unit: 'cycle' | 'half'
  wave: string
  values: string[]
  /** set when only part of the row is shown (first cycle shown) */
  from_cycle?: number
}

export interface DomainView {
  name: string
  period_ns: number
  clocked: boolean
  cycles: number
  groups: { name: string; collapsed: boolean; parent: string | null; rows: number }[]
  /** Time-break marks. row is null for a whole-domain gap. */
  gaps: { id: string; cycle: number; row: string | null }[]
  rows: RowView[]
}

export interface DocView {
  cycles: number
  duration_ns: number
  domains: DomainView[]
  arrows: { n: number; id: string; from: string; to: string; label: string; style: string }[]
  dimensions: { n: number; id: string; from: string; to: string; text: string; side: string }[]
  markers: { label: string; id: string; time_ns: number }[]
  /** Markup items (shapes, text, pen) drawn over the waveform, anchored to row and cycle. */
  markup: MarkupInfo[]
  /** Value name maps (bus value to name). */
  value_maps: { id: string; name: string; entries: { value: string; name: string }[]; rows: string[] }[]
}

/** Cycles from..to (to exclusive) of the base domain; omitted ends mean the start or the end. */
export interface CycleWindow {
  from?: number
  to?: number
}

/** Longer wave strings are written with *N repeats, and a long values list is cut, so a 100,000-cycle row stays readable. */
export const LONG_WAVE = 96
export const MAX_VALUES = 64

export function rowView(doc: WaveDoc, domain: Domain, row: SignalRow, win?: CycleWindow): RowView {
  let slots = rowValues(row, slotCount(doc, domain))
  let offset = 0
  if (win && (win.from !== undefined || win.to !== undefined)) {
    const perCycle = (2 * baseDomain(doc).period) / domain.period
    offset = Math.max(0, Math.min(slots.length, Math.floor((win.from ?? 0) * perCycle)))
    const end = win.to === undefined ? slots.length : Math.max(offset, Math.min(slots.length, Math.ceil(win.to * perCycle)))
    slots = slots.slice(offset, end)
  }
  const breaks = breaksWindow(row.breaks, offset, offset + slots.length)
  const unit = transitions(slots, breaks).some((b) => b % 2 === 1) ? 'half' : 'cycle'
  const formatted = formatWave(slots, row.kind, unit, breaks)
  const wave = formatted.wave.length > LONG_WAVE ? compressRepeats(formatted.wave) : formatted.wave
  const values = formatted.values
  let style: RowView['style'] = null
  if (row.kind !== 'bit' && row.style) {
    const full = rowStyleOf(row)
    const base = defaultStyleFor(row.kind)
    style = {}
    for (const k of Object.keys(full) as (keyof typeof full)[]) if (full[k] !== base[k]) style[k] = full[k]
    if (!Object.keys(style).length) style = null
  }
  const chain = groupChain(domain, row.group ?? null)
  const names = chain.map((id) => groupsOf(domain).find((g) => g.id === id)?.name ?? id)
  return { name: row.name, kind: row.kind, ...(row.kind === 'clock' ? { clock: clockOf(row) } : {}), width: row.width, style, radix: row.radix ?? null, chart: row.kind === 'bus' && row.analog ? row.analog : null, value_map: row.valueMap ? (doc.valueMaps?.find((m) => m.id === row.valueMap)?.name ?? null) : null, color_by_value: row.colorByValue === true, color: row.color, group: names.length ? names.join('/') : null, unit, wave, values, ...(win && offset > 0 ? { from_cycle: offset / (unit === 'half' ? 1 : 2) } : {}) }
}

export function viewDoc(doc: WaveDoc, win?: CycleWindow): DocView {
  return {
    cycles: doc.cycles,
    duration_ns: duration(doc),
    domains: doc.domains.map((d) => ({
      name: d.name,
      period_ns: d.period,
      clocked: hasClock(d),
      cycles: Math.ceil(slotCount(doc, d) / 2),
      groups: groupsOf(d).map((g) => ({ name: g.name, collapsed: g.collapsed, parent: g.parent ? (groupsOf(d).find((x) => x.id === g.parent)?.name ?? null) : null, rows: d.rows.filter((r) => groupChain(d, r.group ?? null).includes(g.id)).length })),
      gaps: gapsOf(d).map((g) => ({ id: g.id, cycle: g.b / 2, row: g.row === null ? null : (d.rows.find((r) => r.id === g.row)?.name ?? g.row) })),
      rows: d.rows.map((r) => rowView(doc, d, r, win)),
    })),
    arrows: doc.arrows.map((a, i) => ({
      n: i + 1,
      id: a.id,
      from: `${rowLabel(doc, a.from.rowId)}@${formatCycle(a.from.b)}`,
      to: `${rowLabel(doc, a.to.rowId)}@${formatCycle(a.to.b)}`,
      label: a.label,
      style: a.shape,
      ...(a.bend ? { bend: { along: a.bend.u, across: a.bend.v } } : {}),
      ...(a.labelAt ? { label_offset: { along: a.labelAt.u, across: a.labelAt.v } } : {}),
    })),
    dimensions: (doc.dims ?? []).map((a, i) => ({
      n: i + 1,
      id: a.id,
      from: `${rowLabel(doc, a.from.rowId)}@${formatCycle(a.from.b)}`,
      to: `${rowLabel(doc, a.to.rowId)}@${formatCycle(a.to.b)}`,
      text: dimText(doc, a),
      side: a.side,
    })),
    markers: doc.markers.map((m) => ({ label: markerLabel(doc, m.id), id: m.id, time_ns: m.t })),
    markup: (doc.markup ?? []).map((m, i) => markupInfo(doc, m, i + 1)),
    value_maps: (doc.valueMaps ?? []).map((m) => ({ id: m.id, name: m.name, entries: m.entries, rows: doc.domains.flatMap((d) => d.rows.filter((r) => r.valueMap === m.id).map((r) => r.name)) })),
  }
}

function clockDetail(c: ClockSpec): string {
  const gates = c.gates.length ? ` held low in cycles ${c.gates.map((g) => `[${g[0]},${g[1]})`).join(' ')}` : ''
  return `clock div ${c.div}${c.phase ? ` phase ${c.phase}` : ''}${gates}`
}

function rowDetail(r: RowView): string {
  const bits: string[] = [r.kind === 'bus' ? `bus[${r.width - 1}:0]${r.radix ? ' ' + r.radix : ''}` : r.kind === 'text' ? 'text' : r.kind === 'clock' && r.clock ? clockDetail(r.clock) : 'bit']
  if (r.style) bits.push(`style ${Object.entries(r.style).map(([k, v]) => `${k}=${v}`).join(',')}`)
  if (r.chart) bits.push(`chart ${r.chart.mode} x${r.chart.height} scale ${r.chart.scale}${r.chart.signed ? ' signed' : ''}`)
  if (r.value_map) bits.push(`names "${r.value_map}"`)
  if (r.color_by_value) bits.push('colored by value')
  if (r.color) bits.push(`color ${r.color}`)
  if (r.group) bits.push(`in group ${r.group}`)
  return bits.join(' ')
}

/** One row's wave and values. `limit` cuts very long text (a row that changes all the time) with a hint. */
function waveText(r: RowView, limit = Infinity): string {
  let wave = r.wave
  if (wave.length > limit) wave = `${wave.slice(0, limit)}... (cut; read a narrower range with from_cycle and to_cycle)`
  let values = ''
  if (r.values.length) {
    const shown = r.values.length > MAX_VALUES ? r.values.slice(0, MAX_VALUES) : r.values
    values = `  values: ${JSON.stringify(shown)}${shown.length < r.values.length ? ` ... (${r.values.length - shown.length} more)` : ''}`
  }
  return `${wave}${r.unit === 'half' ? '  (half-cycle units)' : ''}${values}`
}

const SHOWN_WAVE = 700

function ruler(cycles: number): string[] {
  const ones = Array.from({ length: cycles }, (_, i) => i % 10).join('')
  if (cycles <= 10) return [ones]
  const tens = Array.from({ length: cycles }, (_, i) => (i % 10 === 0 ? String(Math.floor(i / 10) % 10) : ' ')).join('')
  return [tens, ones]
}

/** The full description returned by describe_diagram and open_diagram. */
export function describeDoc(doc: WaveDoc, path?: string, win?: CycleWindow): string {
  const v = viewDoc(doc, win)
  const base = baseDomain(doc)
  const out: string[] = []
  out.push(`${path ? `${path}: ` : ''}${v.cycles} cycles x ${base.period} ns = ${v.duration_ns} ns, ${v.domains.length} domain(s)`)
  for (const d of v.domains) {
    out.push('')
    out.push(`domain "${d.name}": ${d.clocked ? `clock period ${d.period_ns} ns` : `async, time grid ${d.period_ns} ns`}, ${d.cycles} cycles`)
    const nameW = Math.max(5, ...d.rows.map((r) => r.name.length), d.clocked ? `clock:${d.name}`.length : 0)
    const kindW = Math.max(3, ...d.rows.map((r) => rowDetail(r).length), d.clocked ? 5 : 0)
    const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - s.length))
    const lead = `  ${pad('', nameW)}  ${pad('', kindW)}  `
    const longDoc = d.cycles > 200
    if (win && (win.from !== undefined || win.to !== undefined)) out.push(`  showing cycles ${win.from ?? 0}..${win.to ?? d.cycles} (of ${d.cycles}); a row's wave starts at that cycle`)
    else if (longDoc) out.push(`  long diagram: waves use repeats, "p*4156" is 4156 times "p" and "(01)*8" is "01" eight times. Pass from_cycle and to_cycle to read a part.`)
    if (!longDoc) for (const line of ruler(d.cycles)) out.push(`${lead}${line}`.trimEnd())
    if (d.clocked) out.push(`  ${pad(`clock:${d.name}`, nameW)}  ${pad('clock', kindW)}  ${longDoc ? `p*${d.cycles}` : 'p'.repeat(d.cycles)}`)
    for (const r of d.rows) out.push(`  ${pad(r.name, nameW)}  ${pad(rowDetail(r), kindW)}  ${waveText(r, SHOWN_WAVE)}`)
    if (d.rows.length === 0) out.push('  (no rows yet)')
    if (d.gaps.length) out.push(`  gaps (time breaks, cycle): ${d.gaps.map((g) => `${g.cycle}${g.row ? ` on ${g.row}` : ' (whole domain)'}`).join(', ')}`)
    if (d.groups.length) out.push(`  groups: ${d.groups.map((g) => `"${g.name}" (${g.rows} row${g.rows === 1 ? '' : 's'}${g.collapsed ? ', collapsed' : ''}${g.parent ? `, inside "${g.parent}"` : ''})`).join(', ')}`)
  }
  out.push('')
  if (v.arrows.length) {
    out.push('arrows (row@cycle):')
    for (const a of v.arrows) out.push(`  #${a.n} ${a.from} -> ${a.to}${a.label ? ` "${a.label}"` : ''} ${a.style} [id ${a.id}]`)
  } else out.push('arrows: none')
  if (v.dimensions.length) {
    out.push('dimensions (time between edges, row@cycle):')
    for (const a of v.dimensions) out.push(`  #${a.n} ${a.from} <-> ${a.to} "${a.text}" ${a.side} [id ${a.id}]`)
  } else out.push('dimensions: none')
  if (v.markers.length) {
    out.push('markers:')
    for (const m of doc.markers) {
      const label = markerLabel(doc, m.id)
      out.push(`  ${label} at ${m.t} ns (cycle ${Math.round((m.t / base.period) * 100) / 100}) [id ${m.id}]`)
    }
    if (doc.markers.length >= 2) {
      const a = doc.markers[doc.markers.length - 2]!
      const b = doc.markers[doc.markers.length - 1]!
      const d = markerDelta(doc, a, b)
      out.push(`  ${markerLabel(doc, a.id)} to ${markerLabel(doc, b.id)}: ${d.ns} ns = ${Math.round(d.cycles * 100) / 100} cycles`)
    }
  } else out.push('markers: none')
  const mk = doc.markup ?? []
  if (mk.length) {
    const bd = markupBounds(doc)
    out.push(`markup (shapes over the waveform, row@cycle; see list_markup)${bd ? `, ${bd.t0} to ${bd.t1} ns` : ''}:`)
    mk.slice(0, 40).forEach((m, i) => out.push(markupLine(doc, m, i + 1)))
    if (mk.length > 40) out.push(`  ... and ${mk.length - 40} more`)
  } else out.push('markup: none')
  if (v.value_maps.length) {
    out.push('value maps (bus value to name):')
    for (const m of v.value_maps) out.push(`  "${m.name}" [id ${m.id}]: ${m.entries.map((e) => `${e.value}=${e.name}`).join(', ')}${m.rows.length ? `; rows: ${m.rows.join(', ')}` : ''}`)
  }
  return out.join('\n')
}

/* ── diff ───────────────────────────────────────────────────────────── */

interface Keyed {
  header: Map<string, string>
  rows: Map<string, string>
  arrows: Map<string, string>
  markers: Map<string, string>
  dims: Map<string, string>
  markup: Map<string, string>
}

function keyed(doc: WaveDoc): Keyed {
  const v = viewDoc(doc)
  const header = new Map<string, string>()
  const rows = new Map<string, string>()
  header.set('cycles', `${v.cycles} cycles, ${v.duration_ns} ns`)
  if (typeof doc.nameWidth === 'number') header.set('nameWidth', `name column ${doc.nameWidth} px`)
  doc.domains.forEach((d, di) => {
    const dv = v.domains[di]!
    header.set(`domain:${d.id}`, `domain "${d.name}" ${dv.clocked ? `${dv.period_ns} ns clock` : `async ${dv.period_ns} ns grid`}, ${dv.cycles} cycles`)
    if (d.rows.length > 1) header.set(`order:${d.id}`, `row order in "${d.name}": ${dv.rows.map((x) => x.name).join(', ')}`)
    d.rows.forEach((r, ri) => {
      const rv = dv.rows[ri]!
      rows.set(`${d.id}/${r.id}`, `${d.name === doc.domains[0]!.name && doc.domains.length === 1 ? '' : `${d.name}/`}${rv.name} [${rowDetail(rv)}]: ${waveText(rv)}`)
    })
  })
  const arrows = new Map<string, string>()
  doc.arrows.forEach((a, i) => {
    const av = v.arrows[i]!
    arrows.set(a.id, `${av.from} -> ${av.to}${av.label ? ` "${av.label}"` : ''} ${av.style} [id ${av.id}]`)
  })
  const markers = new Map<string, string>()
  doc.markers.forEach((m) => markers.set(m.id, `marker ${markerLabel(doc, m.id)} at ${m.t} ns`))
  const dims = new Map<string, string>()
  doc.dims?.forEach((a, i) => {
    const dv = v.dimensions[i]!
    dims.set(a.id, `${dv.from} <-> ${dv.to} "${dv.text}" ${dv.side} [id ${dv.id}]`)
  })
  for (const m of v.value_maps) header.set(`valuemap:${m.id}`, `value map "${m.name}": ${m.entries.map((e) => `${e.value}=${e.name}`).join(', ') || 'empty'}${m.rows.length ? ` (used by ${m.rows.join(', ')})` : ''}`)
  doc.domains.forEach((d, di) => {
    for (const g of v.domains[di]!.groups) header.set(`group:${d.id}:${g.name}`, `group "${g.name}" in ${d.name}: ${g.rows} row(s)${g.collapsed ? ', collapsed' : ''}`)
    for (const g of v.domains[di]!.gaps) header.set(`gap:${g.id}`, `gap at cycle ${g.cycle} in ${d.name}${g.row ? ` on ${g.row}` : ' (whole domain)'}`)
  })
  const markup = new Map<string, string>()
  ;(doc.markup ?? []).forEach((m, i) => markup.set(m.id, markupLine(doc, m, i + 1).trim()))
  return { header, rows, arrows, markers, dims, markup }
}

const cut = (t: string) => (t.length > 900 ? `${t.slice(0, 900)}... (cut)` : t)

function diffMap(label: string, a: Map<string, string>, b: Map<string, string>, out: string[]): void {
  for (const [k, v] of b) {
    const old = a.get(k)
    if (old === undefined) out.push(`+ ${label}${cut(v)}`)
    else if (old !== v) out.push(`~ ${label}${cut(v)}${old.length < 160 ? `\n    was: ${old}` : ''}`)
  }
  for (const [k, v] of a) if (!b.has(k)) out.push(`- ${label}${cut(v)}`)
}

/** Lines describing what changed; empty when nothing did. */
export function diffDocs(before: WaveDoc, after: WaveDoc): string[] {
  const a = keyed(before)
  const b = keyed(after)
  const out: string[] = []
  diffMap('', a.header, b.header, out)
  diffMap('row ', a.rows, b.rows, out)
  diffMap('arrow ', a.arrows, b.arrows, out)
  diffMap('dimension ', a.dims, b.dims, out)
  diffMap('', a.markers, b.markers, out)
  diffMap('markup ', a.markup, b.markup, out)
  // adding or removing a row shifts the order; the + / - line already says so
  return out.some((l) => /^[+-] row /.test(l)) ? out.filter((l) => !l.startsWith('~ row order')) : out
}
