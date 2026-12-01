/**
 * Moving, resizing and hit-testing regions and markers (view actions), and the zoom-box range. Pure maths: the editor
 * passes pixels and times, the document changes go through `regions.ts` and `markers.ts`.
 */
import type { Marker, Region, WaveDoc } from './model'
import { duration } from './model'
import { moveMarker } from './markers'
import { updateRegion } from './regions'

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Grid lines closer than this many pixels are not snapped to (they would only make the drag jump). */
export const MIN_SNAP_PX = 3
/** A marker or region edge within this many pixels pulls a drag to it. */
export const MAGNET_PX = 5

export interface SnapOpts {
  /** time of one grid step (half a cycle), ns */
  step: number
  pxPerNs: number
  /** extra times a drag is pulled to (other markers and region edges) */
  targets?: readonly number[]
  /** Alt held: no snapping at all */
  off?: boolean
}

/** A time snapped to a nearby marker or edge, else to the grid when its lines are far enough apart. */
export function snapTimeTo(t: number, o: SnapOpts): number {
  if (o.off) return round3(t)
  let best: number | null = null
  let bestD = MAGNET_PX / o.pxPerNs
  for (const g of o.targets ?? []) {
    const d = Math.abs(g - t)
    if (d <= bestD) {
      best = g
      bestD = d
    }
  }
  if (best !== null) return round3(best)
  if (o.step * o.pxPerNs >= MIN_SNAP_PX) return round3(Math.round(t / o.step) * o.step)
  return round3(t)
}

/** Times other things sit at: markers and the edges of regions (not `skipRegion`, not `skipMarker`). */
export function snapTargetsOf(doc: Pick<WaveDoc, 'markers' | 'regions'>, skip?: { region?: string; marker?: string; markers?: boolean }): number[] {
  const out: number[] = []
  if (skip?.markers !== false) for (const m of doc.markers) if (m.id !== skip?.marker) out.push(m.t)
  for (const r of doc.regions ?? []) if (r.id !== skip?.region) out.push(r.t0, r.t1)
  return out
}

export type RegionDragMode = 'move' | 't0' | 't1'

/**
 * The region as it is while dragged. `start` is the region when the drag began, `grabT` the time under the pointer
 * then and `t` the time under it now. A move keeps the width and stops at the ends; a resize keeps one grid step.
 */
export function dragRegion(doc: WaveDoc, id: string, start: Pick<Region, 't0' | 't1'>, mode: RegionDragMode, grabT: number, t: number, snap: SnapOpts): WaveDoc {
  const end = duration(doc)
  const minW = Math.max(snap.step, 0.001)
  if (mode === 'move') {
    const w = start.t1 - start.t0
    let t0 = snapTimeTo(start.t0 + (t - grabT), snap)
    // snapping the far edge too lets a region land with either edge on a marker
    const t1s = snapTimeTo(start.t0 + (t - grabT) + w, snap)
    if (Math.abs(t1s - w - (start.t0 + (t - grabT))) < Math.abs(t0 - (start.t0 + (t - grabT))) && snap.off !== true) t0 = round3(t1s - w)
    t0 = Math.max(0, Math.min(end - w, t0))
    return updateRegion(doc, id, { t0, t1: round3(t0 + w) })
  }
  const at = snapTimeTo(t, snap)
  if (mode === 't0') return updateRegion(doc, id, { t0: Math.max(0, Math.min(start.t1 - minW, at)), t1: start.t1 })
  return updateRegion(doc, id, { t0: start.t0, t1: Math.min(end, Math.max(start.t0 + minW, at)) })
}

/** A marker dragged to time `t`. */
export function dragMarker(doc: WaveDoc, id: string, t: number, snap: SnapOpts): WaveDoc {
  return moveMarker(doc, id, snapTimeTo(t, snap))
}

export interface RangeHit {
  kind: 'marker' | 'region'
  id: string
  zone: 'move' | 't0' | 't1'
}

export interface HitOpts {
  markers: readonly Marker[]
  regions: readonly Region[]
  pxPerNs: number
  /** pointer x in the same pixels as `pxPerNs * t` */
  x: number
  /** on the ruler band: the whole band is grabbable and regions move by their body */
  header: boolean
  selectedRegion?: string | null
}

/**
 * What a pointer is on. On the ruler: markers (6 px), then region edges (5 px), then region bodies. In the wave area
 * only marker lines and the edges of the selected region answer, so painting cells next to a region stays as it is.
 */
export function hitRange(o: HitOpts): RangeHit | null {
  const markTol = o.header ? 6 : 3.5
  let m: Marker | undefined
  let md = markTol
  for (const k of o.markers) {
    const d = Math.abs(k.t * o.pxPerNs - o.x)
    if (d <= md) {
      m = k
      md = d
    }
  }
  if (m) return { kind: 'marker', id: m.id, zone: 'move' }
  let edge: RangeHit | null = null
  let ed = Infinity
  let body: RangeHit | null = null
  for (const r of o.regions) {
    if (!o.header && r.id !== o.selectedRegion) continue
    const a = r.t0 * o.pxPerNs
    const b = r.t1 * o.pxPerNs
    const tol = Math.min(o.header ? 5 : 4, Math.max(1.5, (b - a) / 3))
    const da = Math.abs(o.x - a)
    const db = Math.abs(o.x - b)
    if (da <= tol && da < ed) {
      edge = { kind: 'region', id: r.id, zone: 't0' }
      ed = da
    }
    if (db <= tol && db < ed) {
      edge = { kind: 'region', id: r.id, zone: 't1' }
      ed = db
    }
    if (o.header && o.x > a && o.x < b) body = { kind: 'region', id: r.id, zone: 'move' }
  }
  return edge ?? body
}

/** The cycles a zoom box covers, or null for a box too narrow to mean it. Pixels in content coordinates. */
export function zoomBoxRange(x0: number, x1: number, zoom: number, minPx = 8): [number, number] | null {
  const lo = Math.min(x0, x1)
  const hi = Math.max(x0, x1)
  if (hi - lo < minPx || !(zoom > 0)) return null
  return [lo / zoom, hi / zoom]
}
