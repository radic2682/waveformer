/**
 * The document of a dump tab. It is an ordinary WaveDoc whose rows point at signals of the file (`row.src`) instead
 * of holding values, with `doc.dump` naming the file and the time range. One slot of the document is one tick of the
 * dump (a cycle is two ticks), so the shared view, markers, regions, markup and the name column work unchanged.
 * Pure functions, tested without a file.
 */
import { type DumpInfo, type Domain, type Radix, type SignalRow, type WaveDoc, DOC_VERSION, newId, pruneMarkup } from '../core/model'
import { repairGroups } from '../core/groups'
import type { VcdHeader, VcdVar } from './types'
import { varPath } from './session'

/** Length of one tick in ns. */
export const tickNs = (d: Pick<DumpInfo, 'tick'>): number => d.tick * 1e9

export function dumpOf(doc: Pick<WaveDoc, 'dump'>): DumpInfo | null {
  return doc.dump ?? null
}

/** Cycles that cover ticks start..end (a cycle is two ticks). */
export function cyclesFor(start: number, end: number): number {
  return Math.max(1, Math.ceil((Math.max(end, start) - start + 1) / 2))
}

/** Document time (ns from the start) of a tick, and back. */
export function tickToNs(info: DumpInfo, tick: number): number {
  return (tick - info.start) * tickNs(info)
}
export function nsToTick(info: DumpInfo, ns: number): number {
  return info.start + ns / tickNs(info)
}

/** An empty dump document (no rows yet). */
export function createDumpDoc(info: DumpInfo): WaveDoc {
  const domain: Domain = { id: newId('d'), name: info.name.replace(/\.vcd$/i, ''), period: 2 * tickNs(info), clock: false, rows: [] }
  return { version: DOC_VERSION, cycles: cyclesFor(info.start, info.end), domains: [domain], arrows: [], markers: [], dump: info }
}

/**
 * The same document over a new time range and tick length (the header or the index arrived, or the file changed).
 * The same object when nothing changes.
 */
export function setDumpRange(doc: WaveDoc, start: number, end: number, tick?: number): WaveDoc {
  const info = doc.dump
  if (!info) return doc
  const nextTick = tick ?? info.tick
  if (info.start === start && info.end === end && info.tick === nextTick && doc.cycles === cyclesFor(start, end)) return doc
  const next: DumpInfo = { ...info, start, end, tick: nextTick }
  const period = 2 * tickNs(next)
  const d0 = doc.domains[0]
  const domains = d0 && d0.period !== period ? [{ ...d0, period }, ...doc.domains.slice(1)] : doc.domains
  return { ...doc, cycles: cyclesFor(start, end), dump: next, domains }
}

/** A row for a signal of the file: 1-bit signals are bit rows, vectors and reals are bus rows. */
export function dumpRowFor(header: VcdHeader, v: VcdVar, radix: Radix = 'hex'): SignalRow {
  const bit = v.kind === 'bit'
  return {
    id: newId('r'),
    name: v.name,
    kind: bit ? 'bit' : 'bus',
    width: bit ? 1 : v.kind === 'real' ? 64 : v.width,
    color: null,
    values: [],
    ...(v.kind === 'vec' ? { radix } : {}),
    src: { path: varPath(header, v) },
  }
}

/** Rows appended to the first domain. Signals that are shown already are skipped. */
export function addDumpRows(doc: WaveDoc, rows: SignalRow[]): WaveDoc {
  const d = doc.domains[0]
  if (!d || rows.length === 0) return doc
  const have = new Set(d.rows.map((r) => r.src?.path))
  const fresh = rows.filter((r) => r.src && !have.has(r.src.path))
  if (fresh.length === 0) return doc
  return { ...doc, domains: [{ ...d, rows: [...d.rows, ...fresh] }, ...doc.domains.slice(1)] }
}

/** Rows of the signals with these paths leave the view (the file is untouched); arrows and groups follow. */
export function removeDumpRows(doc: WaveDoc, paths: Iterable<string>): WaveDoc {
  const gone = new Set(paths)
  const hit = (r: SignalRow) => r.src !== undefined && gone.has(r.src.path)
  if (!doc.domains.some((d) => d.rows.some(hit))) return doc
  // groups that became empty are repaired; arrows are left alone (a dump has none), so this stays a view-only change
  return pruneMarkup(doc, { ...doc, domains: doc.domains.map((d) => (d.rows.some(hit) ? repairGroups({ ...d, rows: d.rows.filter((r) => !hit(r)) }) : d)) })
}

export function dumpPaths(doc: Pick<WaveDoc, 'domains'>): string[] {
  const out: string[] = []
  for (const d of doc.domains) for (const r of d.rows) if (r.src) out.push(r.src.path)
  return out
}
