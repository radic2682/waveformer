/**
 * Which controls the format bar shows. Pure: the SelectionInfo contract plus the document decide the mode,
 * and a selection that points at something no longer in the document falls back to "nothing".
 */
import { addGap } from '../../core/gaps'
import { type Arrow, type Dimension, type Domain, type SignalRow, type WaveDoc, findRow } from '../../core/model'
import type { SelectionInfo } from './selectionInfo'

export type FormatMode = 'none' | 'cells' | 'bus' | 'text' | 'rows' | 'arrow' | 'dimension' | 'clock'

export type FormatTarget =
  | { mode: 'none'; domain: Domain | null }
  | { mode: 'cells'; domain: Domain; rows: SignalRow[]; s0: number; s1: number }
  | { mode: 'bus' | 'text'; domain: Domain; rows: SignalRow[]; items: { rowId: string; start: number; end: number }[] }
  | { mode: 'rows'; domain: Domain; rows: SignalRow[] }
  | { mode: 'arrow'; arrow: Arrow }
  | { mode: 'dimension'; dim: Dimension }
  | { mode: 'clock'; domain: Domain; row: SignalRow }

export function formatMode(info: SelectionInfo): FormatMode {
  switch (info.kind) {
    case 'cells':
      return 'cells'
    case 'segments':
      return info.rowKind
    case 'rows':
      return 'rows'
    case 'arrow':
      return 'arrow'
    case 'dimension':
      return 'dimension'
    case 'clockRow':
      return 'clock'
    default:
      return 'none'
  }
}

export function resolveFormat(doc: WaveDoc, info: SelectionInfo): FormatTarget {
  const fallback = (id: string | null = null): FormatTarget => ({ mode: 'none', domain: doc.domains.find((d) => d.id === id) ?? doc.domains[0] ?? null })
  switch (info.kind) {
    case 'none':
      return fallback(info.domainId)
    case 'cells': {
      const domain = doc.domains.find((d) => d.id === info.domainId)
      const rows = domain ? info.rowIds.map((id) => domain.rows.find((r) => r.id === id)).filter((r): r is SignalRow => !!r) : []
      return domain && rows.length ? { mode: 'cells', domain, rows, s0: info.s0, s1: info.s1 } : fallback(info.domainId)
    }
    case 'segments': {
      const domain = doc.domains.find((d) => d.id === info.domainId)
      const items = domain ? info.items.filter((it) => domain.rows.some((r) => r.id === it.rowId)) : []
      if (!domain || !items.length) return fallback(info.domainId)
      const ids = [...new Set(items.map((it) => it.rowId))]
      const rows = ids.map((id) => domain.rows.find((r) => r.id === id)!)
      return { mode: info.rowKind, domain, rows, items }
    }
    case 'rows': {
      const found = info.rowIds.map((id) => findRow(doc, id)).filter((f): f is NonNullable<typeof f> => !!f)
      const domain = found[0]?.domain
      if (!domain) return fallback()
      return { mode: 'rows', domain, rows: found.filter((f) => f.domain.id === domain.id).map((f) => f.row) }
    }
    case 'arrow': {
      const arrow = doc.arrows.find((a) => a.id === info.id)
      return arrow ? { mode: 'arrow', arrow } : fallback()
    }
    case 'dimension': {
      const dim = (doc.dims ?? []).find((d) => d.id === info.id)
      return dim ? { mode: 'dimension', dim } : fallback()
    }
    case 'clockRow': {
      const f = findRow(doc, info.rowId)
      return f ? { mode: 'clock', domain: f.domain, row: f.row } : fallback()
    }
  }
}

/**
 * Wavy-mark fallback when the editor offers no command: a break at the start edge of the selected cells,
 * on the picked rows (or the whole domain when every row is picked).
 */
export function gapAtCells(doc: WaveDoc, domain: Domain, rows: readonly SignalRow[], s0: number, s1: number): WaveDoc {
  const b = s0 >= 1 ? s0 : s1
  if (rows.length >= domain.rows.length) return addGap(doc, domain.id, b, null)
  let next = doc
  for (const r of rows) next = addGap(next, domain.id, b, r.id)
  return next
}

/** "2-4, 8-10" (cycles, end excluded) to [[2,4],[8,10]]. Returns null when the text can't be read. */
export function parseGates(text: string): [number, number][] | null {
  const out: [number, number][] = []
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)\s*[-~]\s*(\d+)$/.exec(part)
    if (!m) return null
    const a = Number(m[1])
    const b = Number(m[2])
    if (b <= a) return null
    out.push([a, b])
  }
  return out.sort((x, y) => x[0] - y[0])
}

export function formatGates(gates: readonly (readonly [number, number])[]): string {
  return gates.map(([a, b]) => `${a}-${b}`).join(', ')
}

/** Clock-row fields (`kind: 'clock'` lands with the clock-row work). Reads them leniently. */
export interface ClockFields {
  div: number
  phase: 0 | 0.5
  gates: [number, number][]
}

export function clockOf(row: SignalRow): ClockFields {
  const r = row as unknown as Partial<ClockFields>
  return { div: r.div ?? 1, phase: r.phase === 0.5 ? 0.5 : 0, gates: r.gates ?? [] }
}
