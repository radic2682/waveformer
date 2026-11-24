/**
 * Derived per-track data for the zoomed-out drawing of VCD rows, built once per loaded track and cached:
 *  - the numeric series of a vector (for analog charts: min/max pyramid over the changes),
 *  - prefix counts of X and Z changes (so a busy pixel column knows it holds an X without walking its changes),
 *  - the cumulative time a bit signal is high (so a column's duty is two binary searches, not a walk).
 * Pure functions on TrackData, tested without a canvas.
 */
import { type Series, makeSeries } from '../core/analog'
import { indexAt } from './query'
import type { TrackData } from './types'

/** Is change i of a vector a mask (X or Z)? 0 = a number, 1 = has X, 2 = all bits Z. */
export function vecKind(t: Pick<TrackData, 'words' | 'xz' | 'nw' | 'width'>, i: number): 0 | 1 | 2 {
  const { words, xz, nw, width } = t
  if (!xz || !words) return 0
  const base = i * nw
  let any = false
  let allZ = true
  for (let j = 0; j < nw; j += 1) {
    const bits = Math.min(32, width - j * 32)
    const full = bits >= 32 ? 0xffffffff : (1 << bits) - 1
    const m = (xz[base + j]! & full) >>> 0
    if (m !== 0) any = true
    if (m !== full >>> 0 || ((words[base + j]! & full) >>> 0) !== full >>> 0) allZ = false
  }
  return any ? (allZ ? 2 : 1) : 0
}

/** Numeric value of change i of a vector (NaN when it has X or Z). Signed reads the top bit as the sign. */
export function vecNumber(t: Pick<TrackData, 'words' | 'xz' | 'nw' | 'width'>, i: number, signed: boolean): number {
  const { words, nw, width } = t
  if (!words || vecKind(t, i) !== 0) return NaN
  const base = i * nw
  if (width <= 32) {
    const lo = words[base]! >>> 0
    if (signed && width >= 1 && lo >= 2 ** (width - 1)) return lo - 2 ** width
    return lo
  }
  if (width <= 53) {
    const lo = words[base]! >>> 0
    const hiBits = width - 32
    const hi = (words[base + 1]! & (hiBits >= 32 ? 0xffffffff : (1 << hiBits) - 1)) >>> 0
    const v = hi * 4294967296 + lo
    if (signed && v >= 2 ** (width - 1)) return v - 2 ** width
    return v
  }
  let big = 0n
  for (let j = nw - 1; j >= 0; j -= 1) big = (big << 32n) | BigInt(words[base + j]! >>> 0)
  if (signed && big >= 1n << BigInt(width - 1)) big -= 1n << BigInt(width)
  return Number(big)
}

const seriesCache = new WeakMap<TrackData, Map<string, Series>>()

/** The numeric series of a vector or real track (one entry per change). */
export function trackSeries(t: TrackData, signed: boolean): Series {
  let m = seriesCache.get(t)
  if (!m) {
    m = new Map()
    seriesCache.set(t, m)
  }
  const key = `${signed ? 1 : 0}|${t.n}`
  const hit = m.get(key)
  if (hit) return hit
  const v = new Float64Array(t.n)
  const nk = new Uint8Array(t.n)
  if (t.kind === 'real') {
    for (let i = 0; i < t.n; i += 1) {
      const x = t.reals![i]!
      v[i] = x
      if (x !== x) nk[i] = 1
    }
  } else if (t.kind === 'bit') {
    for (let i = 0; i < t.n; i += 1) {
      const c = t.vals![i]!
      v[i] = c <= 1 ? c : NaN
      nk[i] = c === 2 ? 1 : c === 3 ? 2 : 0
    }
  } else {
    for (let i = 0; i < t.n; i += 1) {
      const k = vecKind(t, i)
      v[i] = k === 0 ? vecNumber(t, i, signed) : NaN
      nk[i] = k
    }
  }
  const s = makeSeries(v, nk)
  m.set(key, s)
  return s
}

export interface XzPrefixes {
  /** cx[i] = number of changes before i that are X; cz likewise for Z. Both have n + 1 entries. */
  cx: Int32Array
  cz: Int32Array
}

const xzCache = new WeakMap<TrackData, XzPrefixes>()

export function trackXz(t: TrackData): XzPrefixes {
  const hit = xzCache.get(t)
  if (hit) return hit
  const cx = new Int32Array(t.n + 1)
  const cz = new Int32Array(t.n + 1)
  for (let i = 0; i < t.n; i += 1) {
    let k = 0
    if (t.kind === 'bit') k = t.vals![i] === 2 ? 1 : t.vals![i] === 3 ? 2 : 0
    else if (t.kind === 'vec') k = vecKind(t, i)
    cx[i + 1] = cx[i]! + (k === 1 ? 1 : 0)
    cz[i + 1] = cz[i]! + (k === 2 ? 1 : 0)
  }
  const p = { cx, cz }
  xzCache.set(t, p)
  return p
}

const highCache = new WeakMap<TrackData, Float64Array>()

/** hp[i] = total time (ticks) the signal was high before change i. A bit track only. */
export function highPrefix(t: TrackData): Float64Array {
  const hit = highCache.get(t)
  if (hit) return hit
  const hp = new Float64Array(t.n + 1)
  for (let i = 0; i < t.n; i += 1) {
    const dur = i + 1 < t.n ? t.times[i + 1]! - t.times[i]! : 0
    hp[i + 1] = hp[i]! + (t.vals![i] === 1 ? dur : 0)
  }
  highCache.set(t, hp)
  return hp
}

/** Total time high up to tick `time`. */
export function highTimeAt(t: TrackData, hp: Float64Array, time: number): number {
  const i = indexAt(t.times, t.n, time)
  if (i < 0) return 0
  return hp[i]! + (t.vals![i] === 1 ? time - t.times[i]! : 0)
}

/** Share of [a, b) ticks that a bit signal is high, among the time from its first change on. */
export function dutyBetween(t: TrackData, a: number, b: number): number {
  if (b <= a || t.n === 0) return 0
  const hp = highPrefix(t)
  const from = Math.max(a, t.times[0]!)
  if (b <= from) return 0
  return (highTimeAt(t, hp, b) - highTimeAt(t, hp, from)) / (b - from)
}
