/**
 * Regions: named, coloured time ranges (a view action: they never change waveform data). They live in the
 * document (`doc.regions`, ns from the start), so they are saved with it and undone with it.
 */
import { REGION_COLORS, type Region, type RegionColor, type WaveDoc, duration, newId } from './model'

export const MAX_REGIONS = 64
const round3 = (n: number) => Math.round(n * 1000) / 1000

export function regionsOf(doc: Pick<WaveDoc, 'regions'>): Region[] {
  return doc.regions ?? []
}

/** The first colour not used yet, then round again. */
export function nextRegionColor(regions: readonly Region[]): RegionColor {
  const used = new Set(regions.map((r) => r.color))
  return REGION_COLORS.find((c) => !used.has(c)) ?? REGION_COLORS[regions.length % REGION_COLORS.length]!
}

function clampRange(doc: WaveDoc, a: number, b: number): [number, number] {
  const end = duration(doc)
  const lo = Math.max(0, Math.min(end, Math.min(a, b)))
  const hi = Math.max(0, Math.min(end, Math.max(a, b)))
  return [round3(lo), round3(hi)]
}

export function addRegion(doc: WaveDoc, t0: number, t1: number, id = newId('g')): WaveDoc {
  const list = regionsOf(doc)
  if (list.length >= MAX_REGIONS) return doc
  const [lo, hi] = clampRange(doc, t0, t1)
  if (hi <= lo) return doc
  return { ...doc, regions: [...list, { id, t0: lo, t1: hi, color: nextRegionColor(list), label: '' }] }
}

export function updateRegion(doc: WaveDoc, id: string, patch: Partial<Pick<Region, 't0' | 't1' | 'color' | 'label'>>): WaveDoc {
  const list = regionsOf(doc)
  const r = list.find((x) => x.id === id)
  if (!r) return doc
  const next = { ...r, ...patch }
  if (patch.t0 !== undefined || patch.t1 !== undefined) {
    const [lo, hi] = clampRange(doc, next.t0, next.t1)
    next.t0 = lo
    next.t1 = hi
  }
  if (JSON.stringify(next) === JSON.stringify(r)) return doc
  return { ...doc, regions: list.map((x) => (x.id === id ? next : x)) }
}

export function deleteRegion(doc: WaveDoc, id: string): WaveDoc {
  const list = regionsOf(doc)
  const rest = list.filter((r) => r.id !== id)
  if (rest.length === list.length) return doc
  if (rest.length === 0) {
    const { regions: _drop, ...without } = doc
    return without
  }
  return { ...doc, regions: rest }
}
