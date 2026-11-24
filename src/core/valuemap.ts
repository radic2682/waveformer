/**
 * Value name maps: a doc-level table from bus values to names (0 = IDLE, 1 = ADDR). A map can be assigned to
 * any number of bus rows. Values compare as numbers when they read as numbers (so 1, 0x1 and 0b1 are one
 * value), otherwise as the exact text.
 */
import { parseBusValue } from './busvalue'
import { type Radix, type SignalRow, type Value, type ValueMap, type WaveDoc, mapRow, newId } from './model'

/** Canonical key of a value text: the decimal number when it reads as one, else the text itself. */
export function valueKey(text: string, radix?: Radix): string {
  const t = text.trim()
  if (t === 'x' || t === 'z') return t
  const n = parseBusValue(t, radix)
  return n === null ? t : n.toString(10)
}

export type NameTable = Map<string, string>

const tableCache = new WeakMap<ValueMap, NameTable>()

export function tableOf(map: ValueMap): NameTable {
  const hit = tableCache.get(map)
  if (hit) return hit
  const t: NameTable = new Map()
  for (const e of map.entries) t.set(valueKey(e.value), e.name)
  tableCache.set(map, t)
  return t
}

export function mapById(doc: Pick<WaveDoc, 'valueMaps'>, id: string | undefined | null): ValueMap | undefined {
  return id ? doc.valueMaps?.find((m) => m.id === id) : undefined
}

/** The name for a value, or undefined when the map has none for it. */
export function nameFor(map: ValueMap | undefined, value: Value, radix?: Radix): string | undefined {
  if (!map || value === 'x' || value === 'z') return undefined
  return tableOf(map).get(valueKey(value, radix))
}

/** Parse a pasted list: one `value name` per line (separator: space, tab, `=`, `:` or `,`). Bad lines are counted. */
export function parseMapList(text: string): { entries: { value: string; name: string }[]; bad: number } {
  const entries: { value: string; name: string }[] = []
  const seen = new Set<string>()
  let bad = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith('//')) continue
    const m = /^(\S+?)\s*(?:[=:,]|\s)\s*(.+)$/.exec(line)
    if (!m) {
      bad += 1
      continue
    }
    const value = m[1]!.replace(/^['"]|['"]$/g, '')
    const name = m[2]!.trim()
    const key = valueKey(value)
    if (!value || !name || seen.has(key)) {
      bad += 1
      continue
    }
    seen.add(key)
    entries.push({ value, name })
  }
  return { entries, bad }
}

export function formatMapList(map: Pick<ValueMap, 'entries'>): string {
  return map.entries.map((e) => `${e.value} ${e.name}`).join('\n')
}

/* ── document edits ────────────────────────────────────────────────── */

function uniqueName(doc: WaveDoc, base: string): string {
  const have = new Set((doc.valueMaps ?? []).map((m) => m.name))
  if (!have.has(base)) return base
  for (let i = 2; ; i += 1) if (!have.has(`${base} ${i}`)) return `${base} ${i}`
}

function cleanEntries(entries: { value: string; name: string }[]): { value: string; name: string }[] {
  const seen = new Set<string>()
  const out: { value: string; name: string }[] = []
  for (const e of entries) {
    const value = e.value.trim()
    const name = e.name.trim()
    if (!value || !name) continue
    const k = valueKey(value)
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ value, name })
  }
  return out
}

/** Add a map. Returns the new document and the map's id. */
export function addValueMap(doc: WaveDoc, name: string, entries: { value: string; name: string }[], id?: string): { doc: WaveDoc; id: string } {
  const mid = id ?? newId('vm')
  const map: ValueMap = { id: mid, name: uniqueName(doc, name.trim() || 'map'), entries: cleanEntries(entries) }
  return { doc: { ...doc, valueMaps: [...(doc.valueMaps ?? []), map] }, id: mid }
}

export function updateValueMap(doc: WaveDoc, id: string, patch: { name?: string; entries?: { value: string; name: string }[] }): WaveDoc {
  if (!doc.valueMaps?.some((m) => m.id === id)) return doc
  return {
    ...doc,
    valueMaps: doc.valueMaps.map((m) => (m.id === id ? { ...m, ...(patch.name !== undefined ? { name: patch.name.trim() || m.name } : {}), ...(patch.entries ? { entries: cleanEntries(patch.entries) } : {}) } : m)),
  }
}

function stripMap(r: SignalRow): SignalRow {
  const { valueMap: _drop, ...rest } = r
  return rest
}

/** Delete a map. Rows that used it go back to plain values. */
export function removeValueMap(doc: WaveDoc, id: string): WaveDoc {
  if (!doc.valueMaps?.some((m) => m.id === id)) return doc
  const rest = doc.valueMaps.filter((m) => m.id !== id)
  const domains = doc.domains.map((d) => (d.rows.some((r) => r.valueMap === id) ? { ...d, rows: d.rows.map((r) => (r.valueMap === id ? stripMap(r) : r)) } : d))
  const { valueMaps: _drop, ...base } = doc
  return { ...base, domains, ...(rest.length ? { valueMaps: rest } : {}) }
}

/** Give bus rows a map (null takes it away). Non-bus rows and unknown maps are ignored. */
export function assignValueMap(doc: WaveDoc, rowIds: readonly string[], mapId: string | null): WaveDoc {
  if (mapId !== null && !doc.valueMaps?.some((m) => m.id === mapId)) return doc
  let next = doc
  for (const id of rowIds) {
    next = mapRow(next, id, (row) => {
      if (row.kind !== 'bus') return row
      if (mapId === null) return row.valueMap ? stripMap(row) : row
      return row.valueMap === mapId ? row : { ...row, valueMap: mapId }
    })
  }
  return next
}

/**
 * Replace every map and every bus row's map at once (the value name dialog's Apply). `assign` maps a row id to
 * a map id or null; rows it does not mention keep their map when that map still exists.
 */
export function setValueMapsAndAssign(doc: WaveDoc, maps: readonly ValueMap[], assign: Record<string, string | null>): WaveDoc {
  const ids = new Set(maps.map((m) => m.id))
  const clean = maps.map((m) => ({ id: m.id, name: m.name, entries: cleanEntries(m.entries) }))
  const domains = doc.domains.map((d) => ({
    ...d,
    rows: d.rows.map((r) => {
      if (r.kind !== 'bus') return r
      const want = r.id in assign ? assign[r.id]! : (r.valueMap ?? null)
      const next = want && ids.has(want) ? want : null
      if ((r.valueMap ?? null) === next) return r
      return next ? { ...r, valueMap: next } : stripMap(r)
    }),
  }))
  const { valueMaps: _drop, ...base } = doc
  return { ...base, domains, ...(clean.length ? { valueMaps: clean } : {}) }
}

/** Rows (id, name) that use a map. */
export function rowsUsing(doc: WaveDoc, mapId: string): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = []
  for (const d of doc.domains) for (const r of d.rows) if (r.valueMap === mapId) out.push({ id: r.id, name: r.name })
  return out
}
