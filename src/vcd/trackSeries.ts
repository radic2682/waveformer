/**
 * A loaded dump track as a RowSeries / NumSeries (src/core/rowseries.ts), the same contract a diagram row answers.
 * Slot i of the row is tick `start + i`; the value of a slot is the last change at or before that tick. Counts over
 * slot ranges come from cumulative time arrays (built on first use and cached per track), so a column of a 300 MB
 * dump costs a few binary searches, never a walk over its changes.
 */
import { type NumSeries, seriesRange } from '../core/analog'
import type { RowFeed } from '../core/feeds'
import type { RowSeries } from '../core/rowseries'
import { formatReal, formatVector, indexAt, lowerBound, type VecRadix } from './query'
import { trackSeries, vecKind } from './series'
import type { TrackData } from './types'

/** 0 = a number or a 0/1 level, 1 = X, 2 = Z for change i. A bit track keeps 0/1 apart (see isHigh). */
function kindOf(t: TrackData, i: number): 0 | 1 | 2 {
  if (t.kind === 'bit') {
    const v = t.vals![i]!
    return v === 2 ? 1 : v === 3 ? 2 : 0
  }
  if (t.kind === 'vec') return vecKind(t, i)
  return 0
}

interface Times {
  /** cumulative ticks high before change i (bit tracks only) */
  high: Float64Array | null
  /** cumulative ticks in X and in Z before change i; null when the track has none */
  x: Float64Array | null
  z: Float64Array | null
  n: number
}

const timesCache = new WeakMap<TrackData, Times>()

function timesOf(t: TrackData): Times {
  const hit = timesCache.get(t)
  if (hit && hit.n === t.n) return hit
  let anyX = false
  let anyZ = false
  for (let i = 0; i < t.n; i += 1) {
    const k = kindOf(t, i)
    if (k === 1) anyX = true
    else if (k === 2) anyZ = true
  }
  const high = t.kind === 'bit' ? new Float64Array(t.n + 1) : null
  const x = anyX ? new Float64Array(t.n + 1) : null
  const z = anyZ ? new Float64Array(t.n + 1) : null
  for (let i = 0; i < t.n; i += 1) {
    const dur = i + 1 < t.n ? t.times[i + 1]! - t.times[i]! : 0
    const k = kindOf(t, i)
    if (high) high[i + 1] = high[i]! + (k === 0 && t.vals![i] === 1 ? dur : 0)
    if (x) x[i + 1] = x[i]! + (k === 1 ? dur : 0)
    if (z) z[i + 1] = z[i]! + (k === 2 ? dur : 0)
  }
  const out = { high, x, z, n: t.n }
  timesCache.set(t, out)
  return out
}

/** Ticks of [a, b) (absolute ticks) in which `pred(change)` holds, from a cumulative array. */
function cumulative(t: TrackData, prefix: Float64Array, pred: (i: number) => boolean, tick: number): number {
  const i = indexAt(t.times, t.n, tick)
  if (i < 0) return 0
  return prefix[i]! + (pred(i) ? tick - t.times[i]! : 0)
}

export interface TrackFeedOptions {
  /** first tick of the row (slot 0) */
  start: number
  /** slots in the row */
  n: number
  radix: VecRadix
  /** vector tracks: read the top bit as a sign (charts) */
  signed?: boolean
  /** also build the chart's numbers */
  chart?: boolean
}

export function trackFeed(track: TrackData, o: TrackFeedOptions): RowFeed {
  const { start, n } = o
  const bit = track.kind === 'bit'
  const times = () => timesOf(track)
  const first = track.n > 0 ? track.times[0]! : Infinity
  // slots before the first change have no value yet: they count as X
  const before = (a: number, b: number) => Math.max(0, Math.min(b, first) - Math.min(a, first))
  const kindTime = (arr: Float64Array | null, k: 1 | 2, a: number, b: number): number => {
    if (!arr) return 0
    const pred = (i: number) => kindOf(track, i) === k
    return cumulative(track, arr, pred, b) - cumulative(track, arr, pred, Math.max(a, first))
  }
  const at = (slot: number): string => {
    const i = indexAt(track.times, track.n, start + slot)
    if (i < 0) return 'x'
    if (bit) return '01xz'[track.vals![i]!] ?? 'x'
    if (track.kind === 'real') return formatReal(track.reals![i]!)
    const k = vecKind(track, i)
    if (k === 1) return 'x'
    if (k === 2) return 'z'
    return formatVector(track, i, o.radix)
  }
  const ser: RowSeries = {
    n,
    bit,
    at,
    tcount: Math.max(0, track.n - 1),
    tat: (j) => track.times[j + 1]! - start,
    tlower: (x) => Math.max(0, lowerBound(track.times, track.n, x + start, 1) - 1),
    ones: (s, e) => {
      const hp = times().high
      if (!hp) return 0
      const a = Math.max(start + s, first)
      const pred = (i: number) => track.vals![i] === 1
      return Math.max(0, cumulative(track, hp, pred, start + e) - cumulative(track, hp, pred, a))
    },
    xs: (s, e) => before(start + s, start + e) + kindTime(times().x, 1, start + s, start + e),
    zs: (s, e) => kindTime(times().z, 2, start + s, start + e),
  }
  if (!o.chart || track.kind === 'bit') return { ser }
  const series = trackSeries(track, o.signed === true)
  const num: NumSeries = {
    n,
    at: (slot) => {
      const i = indexAt(track.times, track.n, start + slot)
      return i < 0 ? NaN : series.v[i]!
    },
    range: (a, b) => {
      const i0 = Math.max(0, indexAt(track.times, track.n, start + a))
      const i1 = lowerBound(track.times, track.n, start + b)
      return seriesRange(series, i0, Math.max(i0 + 1, i1))
    },
    xs: (a, b) => ser.xs(a, b),
    zs: (a, b) => ser.zs(a, b),
  }
  return { ser, num }
}
