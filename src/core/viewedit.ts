/**
 * View actions and value edits. A view action never changes waveform data: name width, row order, row colour and
 * height, radix, chart view, value names, colour by value, collapse, markers, regions, markup. A value edit does:
 * cells and segments, rows added or removed, cycles, arrows, dimensions, domains, clocks, gaps, names.
 * View mode blocks only value edits. Instead of trusting every call site to pick the right entry point, the guard
 * asks this module whether the document that an action produced differs from the old one only in view state.
 * A dump document has no values at all, so on a dump the rows themselves are view state (they pick the signals shown).
 */
import { parseBusValue } from './busvalue'
import type { Domain, SignalRow, WaveDoc } from './model'

/** Same cell values? A radix change rewrites the text of a bus row but not the numbers. */
function sameValues(a: SignalRow, b: SignalRow): boolean {
  if (a.values === b.values) return true
  if (a.values.length !== b.values.length) return false
  const radixChanged = a.radix !== b.radix && a.kind === 'bus' && b.kind === 'bus'
  for (let i = 0; i < a.values.length; i += 1) {
    const x = a.values[i]!
    const y = b.values[i]!
    if (x === y) continue
    if (!radixChanged) return false
    const nx = parseBusValue(x, a.radix)
    const ny = parseBusValue(y, b.radix)
    if (nx === null || ny === null || nx !== ny) return false
  }
  return true
}

/** The parts of a row a view action may not touch. */
function sameRowData(a: SignalRow, b: SignalRow): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.kind === b.kind &&
    a.width === b.width &&
    a.breaks === b.breaks &&
    a.clock === b.clock &&
    a.group === b.group &&
    a.style === b.style &&
    JSON.stringify(a.src) === JSON.stringify(b.src) &&
    sameValues(a, b)
  )
}

function sameDomain(a: Domain, b: Domain, dump: boolean): boolean {
  if (a === b) return true
  if (a.id !== b.id || a.name !== b.name || a.period !== b.period || a.clock !== b.clock || a.gaps !== b.gaps || a.groups !== b.groups) return false
  // a dump lists the signals it shows: adding, removing and reordering them is a view action
  if (dump) return b.rows.every((r) => r.src)
  if (a.rows.length !== b.rows.length) return false
  const byId = new Map(a.rows.map((r) => [r.id, r]))
  // rows may be reordered (a view action), but each row keeps its data
  return b.rows.every((r) => {
    const old = byId.get(r.id)
    return old !== undefined && sameRowData(old, r)
  })
}

/** True when `next` differs from `prev` only in view state. */
export function isViewOnlyChange(prev: WaveDoc, next: WaveDoc): boolean {
  if (prev === next) return true
  if (prev.cycles !== next.cycles && !(prev.dump && next.dump)) return false
  if (prev.arrows !== next.arrows || prev.dims !== next.dims) return false
  if (prev.domains.length !== next.domains.length) return false
  const dump = prev.dump !== undefined && next.dump !== undefined
  if ((prev.dump === undefined) !== (next.dump === undefined)) return false
  return prev.domains.every((d, i) => sameDomain(d, next.domains[i]!, dump))
}
