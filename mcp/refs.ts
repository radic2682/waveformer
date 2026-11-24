/**
 * Looking things up by the names a model would use: rows by name (or "domain/name", or id),
 * domains by name, arrows by id or "#n", markers by letter, id or "#n".
 */
import { type Anchor, type Arrow, type Dimension, type Domain, type MarkupItem, type RowGroup, type Marker, type SignalRow, type WaveDoc, clockRowId, isClockRowId, slotCount } from '../src/core/model'
import { markerLabel } from '../src/core/markers'
import { groupsOf } from '../src/core/groups'
import { ToolError, suggest } from './errors'

export type RowRef =
  | { type: 'row'; domain: Domain; row: SignalRow; index: number; id: string }
  | { type: 'clock'; domain: Domain; id: string }

export function allRowNames(doc: WaveDoc): string[] {
  const out: string[] = []
  for (const d of doc.domains) {
    for (const r of d.rows) out.push(rowLabel(doc, r.id))
    if (d.clock !== false) out.push(`clock:${d.name}`)
  }
  return out
}

/** The shortest unambiguous way to name a row. */
export function rowLabel(doc: WaveDoc, rowId: string): string {
  if (isClockRowId(rowId)) {
    const d = doc.domains.find((x) => clockRowId(x.id) === rowId)
    return d ? `clock:${d.name}` : rowId
  }
  for (const d of doc.domains) {
    const r = d.rows.find((x) => x.id === rowId)
    if (!r) continue
    const dup = doc.domains.some((o) => o.rows.some((x) => x.name === r.name && x.id !== r.id))
    return dup ? `${d.name}/${r.name}` : r.name
  }
  return rowId
}

export function resolveDomain(doc: WaveDoc, ref: string | undefined): Domain {
  if (ref === undefined || ref === '') {
    if (doc.domains.length === 1) return doc.domains[0]!
    if (doc.domains.length === 0) throw new ToolError('The diagram has no domains.')
    throw new ToolError(`The diagram has ${doc.domains.length} domains; pass "domain" to pick one: ${doc.domains.map((d) => `"${d.name}"`).join(', ')}.`)
  }
  const exact = doc.domains.filter((d) => d.name === ref || d.id === ref)
  if (exact.length === 1) return exact[0]!
  if (exact.length > 1) throw new ToolError(`Several domains are named "${ref}". Rename one with rename_domain first.`)
  const ci = doc.domains.filter((d) => d.name.toLowerCase() === ref.toLowerCase())
  if (ci.length === 1) return ci[0]!
  const hint = suggest(ref, doc.domains.map((d) => d.name))
  throw new ToolError(
    `No domain named "${ref}". Domains: ${doc.domains.map((d) => `"${d.name}"`).join(', ')}.${hint.length ? ` Did you mean "${hint[0]}"?` : ''}`,
  )
}

/**
 * A row is named by its signal name ("req"), "domain/name" when the name is not unique,
 * "clock:<domain>" for a domain's clock row, or its raw id.
 */
export function resolveRow(doc: WaveDoc, ref: string, opts: { allowClock?: boolean } = {}): RowRef {
  const clockMatch = /^clock:(.*)$/i.exec(ref)
  if (clockMatch) {
    const d = resolveDomain(doc, clockMatch[1])
    if (d.clock === false) throw new ToolError(`Domain "${d.name}" is async and has no clock row.`)
    if (!opts.allowClock) throw new ToolError(`"${ref}" is a clock row; this tool only works on signal and bus rows.`)
    return { type: 'clock', domain: d, id: clockRowId(d.id) }
  }
  const slash = ref.indexOf('/')
  const candidates: RowRef[] = []
  for (const d of doc.domains) {
    d.rows.forEach((row, index) => {
      const full = `${d.name}/${row.name}`
      if (row.id === ref || row.name === ref || full === ref) candidates.push({ type: 'row', domain: d, row, index, id: row.id })
    })
  }
  if (candidates.length === 1) return candidates[0]!
  if (candidates.length > 1) {
    throw new ToolError(
      `"${ref}" matches ${candidates.length} rows. Qualify it with the domain: ${candidates.map((c) => `"${c.domain.name}/${(c as { row: SignalRow }).row.name}"`).join(', ')}.`,
    )
  }
  if (slash < 0) {
    const ci = doc.domains.flatMap((d) => d.rows.map((row, index) => ({ type: 'row' as const, domain: d, row, index, id: row.id }))).filter((c) => c.row.name.toLowerCase() === ref.toLowerCase())
    if (ci.length === 1) return ci[0]!
  }
  const names = allRowNames(doc)
  const hint = suggest(ref, names)
  throw new ToolError(
    `No row named "${ref}". Rows: ${names.length ? names.map((n) => `"${n}"`).join(', ') : '(none yet; use add_signal, add_bus or add_clock)'}.${hint.length ? ` Did you mean "${hint[0]}"?` : ''}`,
  )
}

export function resolveSignalRow(doc: WaveDoc, ref: string): Extract<RowRef, { type: 'row' }> {
  return resolveRow(doc, ref) as Extract<RowRef, { type: 'row' }>
}

/** cycle (may end in .5) to a half-cycle boundary index */
export function cycleToBoundary(cycle: number, what = 'cycle'): number {
  const b = cycle * 2
  if (!Number.isFinite(cycle) || Math.abs(b - Math.round(b)) > 1e-9 || cycle < 0) {
    throw new ToolError(`${what} must be a non-negative multiple of 0.5 (got ${cycle}).`)
  }
  return Math.round(b)
}

export interface EndpointInput {
  row: string
  cycle: number
}

export function resolveAnchor(doc: WaveDoc, end: EndpointInput, what: string): Anchor {
  const ref = resolveRow(doc, end.row, { allowClock: true })
  const b = cycleToBoundary(end.cycle, `${what}.cycle`)
  const domain = ref.domain
  const slots = slotCount(doc, domain)
  if (b > slots) throw new ToolError(`${what}.cycle ${end.cycle} is past the end of domain "${domain.name}" (${slots / 2} cycles, valid 0..${slots / 2}).`)
  return { rowId: ref.id, b }
}

export function formatCycle(b: number): string {
  return String(b / 2)
}

export function resolveArrow(doc: WaveDoc, ref: string): Arrow {
  const hash = /^#(\d+)$/.exec(ref)
  if (hash) {
    const a = doc.arrows[Number(hash[1]) - 1]
    if (a) return a
    throw new ToolError(`There is no arrow ${ref}; the diagram has ${doc.arrows.length} arrow(s).`)
  }
  const a = doc.arrows.find((x) => x.id === ref)
  if (a) return a
  throw new ToolError(
    `No arrow "${ref}". ${doc.arrows.length ? `Use an id or "#n" from describe_diagram (1..${doc.arrows.length}).` : 'The diagram has no arrows; create one with add_arrow.'}`,
  )
}

export function resolveMarker(doc: WaveDoc, ref: string): Marker {
  const hash = /^#(\d+)$/.exec(ref)
  const m = hash
    ? doc.markers[Number(hash[1]) - 1]
    : (doc.markers.find((x) => x.id === ref) ?? doc.markers.find((x) => markerLabel(doc, x.id) === ref.toUpperCase()))
  if (m) return m
  throw new ToolError(
    `No marker "${ref}". ${doc.markers.length ? `Markers: ${doc.markers.map((x) => markerLabel(doc, x.id)).join(', ')}.` : 'The diagram has no markers; create one with add_marker.'}`,
  )
}

/** Dimension by id or "#n" (1-based, in the order describe_diagram lists them). */
export function resolveDim(doc: WaveDoc, ref: string): Dimension {
  const dims = doc.dims ?? []
  const hash = /^#(\d+)$/.exec(ref)
  const d = hash ? dims[Number(hash[1]) - 1] : dims.find((x) => x.id === ref)
  if (d) return d
  throw new ToolError(
    `No dimension "${ref}". ${dims.length ? `Use an id or "#n" from describe_diagram (1..${dims.length}).` : 'The diagram has no dimensions; create one with add_dimension.'}`,
  )
}

/** Group by name or id, searching every domain. Pass domain to disambiguate. */
export function resolveGroup(doc: WaveDoc, ref: string, domain?: Domain): { domain: Domain; group: RowGroup } {
  const found: { domain: Domain; group: RowGroup }[] = []
  for (const d of domain ? [domain] : doc.domains) for (const g of groupsOf(d)) if (g.id === ref || g.name === ref) found.push({ domain: d, group: g })
  if (found.length === 1) return found[0]!
  if (found.length > 1) throw new ToolError(`Several groups are named "${ref}". Pass "domain" to pick one.`)
  const all = doc.domains.flatMap((d) => groupsOf(d).map((g) => g.name))
  const hint = suggest(ref, all)
  throw new ToolError(
    `No group named "${ref}". ${all.length ? `Groups: ${all.map((n) => `"${n}"`).join(', ')}.${hint.length ? ` Did you mean "${hint[0]}"?` : ''}` : 'The diagram has no groups; create one with add_group.'}`,
  )
}

/** Markup item by id or "#n" (1-based, in the order list_markup and describe_diagram show them). */
export function resolveMarkup(doc: WaveDoc, ref: string): MarkupItem {
  const items = doc.markup ?? []
  const hash = /^#(\d+)$/.exec(ref)
  const m = hash ? items[Number(hash[1]) - 1] : items.find((x) => x.id === ref)
  if (m) return m
  throw new ToolError(
    `No markup item "${ref}". ${items.length ? `Use an id or "#n" from list_markup (1..${items.length}).` : 'The diagram has no markup; create some with add_markup.'}`,
  )
}
