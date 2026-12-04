/**
 * Bins of the overview strip. Every row is cut into `bins` equal parts of its slots (one part per pixel column of
 * the strip) and summarized once: how many changes fall into each part, how busy that is, where X and Z are, and
 * where an isolated short event sits. The per-row result is cached on the row's data (a values array or a dump
 * series), so a redraw after a resize or after one more dump row loaded only computes what is new. The strip's
 * aggregate (all rows added up) is a sum of those arrays.
 *
 * Reads rows only through RowSeries (src/core/rowseries.ts), so a diagram row and a dump track are the same here.
 */
import { type RowSeries, type RowSource, asSeries } from './rowseries'

export interface RowBins {
  bins: number
  slots: number
  /** value changes in each part */
  counts: Uint32Array
  /** 0 nothing, 1 a few changes, 2 many */
  level: Uint8Array
  /** bit 1: X in this part, bit 2: Z */
  xz: Uint8Array
  /** bit rows: 0 low all through the part, 1 both levels, 2 high all through (bus rows: 0) */
  hi: Uint8Array
  /** at the first part of an isolated short event: how many parts it covers (1 or 2), else 0 */
  ev: Uint8Array
  /** busy in most of the parts (a clock, a counter): it would drown everything else in the aggregate heat */
  dense: boolean
}

/** A part with this many changes of one row is busy; a row that is busy in at least DENSE_SHARE of its parts is dense. */
const DENSE_COUNT = 8
const DENSE_SHARE = 0.75

/** A short event is a run of at most this many busy parts with this many changes, between quiet parts. */
const EVENT_MAX_RUN = 2
const EVENT_MAX_CHANGES = 6

/** Slot where part i of `bins` starts. */
const edge = (i: number, per: number, slots: number, bins: number) => (i >= bins ? slots : Math.floor(i * per))

export function computeRowBins(ser: RowSeries, slots: number, bins: number): RowBins {
  const counts = new Uint32Array(bins)
  const level = new Uint8Array(bins)
  const xz = new Uint8Array(bins)
  const ev = new Uint8Array(bins)
  const hi = new Uint8Array(bins)
  const out: RowBins = { bins, slots, counts, level, xz, hi, ev, dense: false }
  if (slots <= 0 || bins <= 0) return out
  const per = slots / bins
  const hasXz = ser.xs(0, slots) + ser.zs(0, slots) > 0
  let lastE = -1
  let lastT = 0
  for (let i = 0; i < bins; i += 1) {
    const s = edge(i, per, slots, bins)
    const e = Math.max(s + 1, edge(i + 1, per, slots, bins))
    const ts = s === lastE ? lastT : ser.tlower(s)
    const te = ser.tlower(e)
    lastE = e
    lastT = te
    const c = te - ts
    counts[i] = c
    level[i] = c === 0 ? 0 : c <= Math.max(2, per / 8) ? 1 : 2
    if (ser.bit) {
      const o = ser.ones(s, Math.min(e, slots))
      const len = Math.min(e, slots) - s
      hi[i] = o <= 0 ? 0 : o >= len ? 2 : 1
    }
    if (hasXz) {
      const sl = Math.min(s, slots - 1)
      const el = Math.min(e, slots)
      xz[i] = (ser.xs(sl, el) > 0 ? 1 : 0) | (ser.zs(sl, el) > 0 ? 2 : 0)
    }
  }
  // isolated short events: a quiet part, one or two busy parts with only a few changes, a quiet part
  let many = 0
  for (let k = 0; k < bins; k += 1) if (counts[k]! >= DENSE_COUNT) many += 1
  out.dense = many >= bins * DENSE_SHARE
  let i = 0
  while (i < bins) {
    if (counts[i] === 0) {
      i += 1
      continue
    }
    let j = i
    let sum = 0
    while (j < bins && counts[j]! > 0) {
      sum += counts[j]!
      j += 1
    }
    if (j - i <= EVENT_MAX_RUN && sum >= 2 && sum <= EVENT_MAX_CHANGES) ev[i] = j - i
    i = j
  }
  return out
}

const cache = new WeakMap<object, RowBins & { breaks: readonly number[] | undefined; bit: boolean }>()

/**
 * The bins of one row, from the cache when its data, size and bin count are the same. `key` is the object the data
 * lives in (a values array, a series): the cache entry goes away with it.
 */
export function rowBinsFor(key: object, src: RowSource, slots: number, bins: number, bit: boolean, breaks?: readonly number[]): RowBins {
  const hit = cache.get(key)
  if (hit && hit.bins === bins && hit.slots === slots && hit.breaks === breaks && hit.bit === bit) return hit
  const next = { ...computeRowBins(asSeries(src, slots, bit, breaks), slots, bins), breaks, bit }
  cache.set(key, next)
  return next
}

export interface AggBins {
  bins: number
  /** changes of all rows in each part */
  total: Uint32Array
  /** 0..1, log scale of the total against the busiest part: sparse activity still shows */
  heat: Float32Array
  /** rows with X / with Z in each part */
  xRows: Uint16Array
  zRows: Uint16Array
  /** isolated short events starting in each part (rows), and the widest of them in parts */
  events: Uint16Array
  eventW: Uint8Array
  /** the busiest part's total */
  max: number
}

export function aggregateBins(rows: readonly (RowBins | null)[], bins: number): AggBins {
  const total = new Uint32Array(bins)
  const sparse = new Uint32Array(bins)
  const xRows = new Uint16Array(bins)
  const zRows = new Uint16Array(bins)
  const events = new Uint16Array(bins)
  const eventW = new Uint8Array(bins)
  for (const r of rows) {
    if (!r || r.bins !== bins) continue
    for (let i = 0; i < bins; i += 1) {
      total[i]! += r.counts[i]!
      if (!r.dense) sparse[i]! += r.counts[i]!
      const z = r.xz[i]!
      if (z !== 0) {
        if (z & 1) xRows[i]! += 1
        if (z & 2) zRows[i]! += 1
      }
      const e = r.ev[i]!
      if (e > 0) {
        events[i]! += 1
        if (e > eventW[i]!) eventW[i] = e
      }
    }
  }
  let max = 0
  for (let i = 0; i < bins; i += 1) if (total[i]! > max) max = total[i]!
  // the heat leaves out dense rows (a clock would turn every part to full); with only dense rows it falls back to all
  let sMax = 0
  for (let i = 0; i < bins; i += 1) if (sparse[i]! > sMax) sMax = sparse[i]!
  const src = sMax > 0 ? sparse : total
  const hMax = sMax > 0 ? sMax : max
  const heat = new Float32Array(bins)
  if (hMax > 0) {
    const d = Math.log1p(hMax)
    for (let i = 0; i < bins; i += 1) heat[i] = src[i]! > 0 ? Math.log1p(src[i]!) / d : 0
  }
  return { bins, total, heat, xRows, zRows, events, eventW, max }
}
