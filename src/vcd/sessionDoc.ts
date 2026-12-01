/**
 * Old view sessions (.wfview.json, and the session a restored VCD tab used to keep) become the view state of a
 * dump document, and a dump document can be written back as a session file. The session format is unchanged:
 * times are ticks, the radix is one global value plus an optional one per row. In the document every row has its own
 * radix, so the global value is copied into the rows that had none. Pure functions, tested without a file.
 */
import { type DumpInfo, type Marker, type Radix, type Region, type RegionColor, type SignalRow, type WaveDoc, newId } from '../core/model'
import { dumpRowFor, tickNs } from './dumpDoc'
import { type HighlightKey, type ViewerSession, varPath, SESSION_VERSION } from './session'
import type { VcdHeader } from './types'

/** Highlight key of a session row or region → the lane colour of a document row. */
const KEY_HEX: Record<HighlightKey, string> = { yellow: '#e07a24', green: '#1e9e69', blue: '#2f7be6', pink: '#d6487f', orange: '#e07a24', violet: '#7a5cd6' }
const HEX_KEY: Record<string, HighlightKey> = { '#e07a24': 'orange', '#1e9e69': 'green', '#2f7be6': 'blue', '#d6487f': 'pink', '#7a5cd6': 'violet' }

const toNs = (info: DumpInfo, tick: number) => Math.round((tick - info.start) * tickNs(info) * 1000) / 1000
const toTick = (info: DumpInfo, ns: number) => info.start + ns / tickNs(info)

/**
 * The document with the rows, regions, markers and value names of a session. Rows whose signal the file does not
 * have are counted in `missing`. The global radix goes into every vector row that had no radix of its own.
 */
export function docFromSession(doc: WaveDoc, header: VcdHeader, s: ViewerSession): { doc: WaveDoc; missing: number } {
  const info = doc.dump
  const d0 = doc.domains[0]
  if (!info || !d0) return { doc, missing: 0 }
  const byPath = new Map<string, number>()
  for (const v of header.vars) {
    const p = varPath(header, v)
    if (!byPath.has(p)) byPath.set(p, v.index)
  }
  const rows: SignalRow[] = []
  let missing = 0
  for (const r of s.rows) {
    const idx = byPath.get(r.path)
    const v = idx === undefined ? undefined : header.vars[idx]
    if (!v) {
      missing += 1
      continue
    }
    const row = dumpRowFor(header, v, (r.radix ?? s.radix) as Radix)
    if (r.color) row.color = KEY_HEX[r.color]
    if (v.kind === 'vec' && r.analog) row.analog = r.analog
    if (v.kind === 'vec' && r.colorByValue) row.colorByValue = true
    if (v.kind === 'vec' && r.map) row.valueMap = r.map
    rows.push(row)
  }
  const valueMaps = s.valueMaps ?? []
  const known = new Set(valueMaps.map((m) => m.id))
  for (const row of rows) if (row.valueMap && !known.has(row.valueMap)) delete row.valueMap
  const regions: Region[] = s.regions.map((r) => ({ id: newId('g'), t0: Math.max(0, toNs(info, r.t0)), t1: Math.max(0, toNs(info, r.t1)), color: r.color as RegionColor, label: r.label }))
  const markers: Marker[] = s.markers.map((t) => ({ id: newId('m'), t: Math.max(0, toNs(info, t)) }))
  const next: WaveDoc = { ...doc, domains: [{ ...d0, rows }, ...doc.domains.slice(1)], markers }
  if (valueMaps.length) next.valueMaps = valueMaps
  else delete next.valueMaps
  if (regions.length) next.regions = regions
  else delete next.regions
  return { doc: next, missing }
}

/** The session file content for a dump document (the visible range is the view's, ticks). */
export function sessionFromDoc(doc: WaveDoc, file: { name: string; size: number; path: string | null }, view: { t0: number; t1: number } | null): ViewerSession | null {
  const info = doc.dump
  if (!info) return null
  const rows: ViewerSession['rows'] = []
  for (const d of doc.domains)
    for (const r of d.rows) {
      if (!r.src) continue
      const key = r.color ? HEX_KEY[r.color.toLowerCase()] : undefined
      rows.push({
        path: r.src.path,
        color: key ?? null,
        radix: r.radix ?? null,
        ...(r.analog ? { analog: r.analog } : {}),
        ...(r.colorByValue ? { colorByValue: true } : {}),
        ...(r.valueMap ? { map: r.valueMap } : {}),
      })
    }
  return {
    version: SESSION_VERSION,
    file,
    radix: 'hex',
    rows,
    ...(doc.valueMaps?.length ? { valueMaps: doc.valueMaps } : {}),
    regions: (doc.regions ?? []).map((r) => ({ t0: toTick(info, r.t0), t1: toTick(info, r.t1), color: r.color as HighlightKey, label: r.label })),
    markers: doc.markers.map((m) => toTick(info, m.t)),
    view,
  }
}
