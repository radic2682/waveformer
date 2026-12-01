/**
 * RowSeries: the one contract the zoomed-out drawing (lod.ts, density.ts, analog.ts) reads a row through.
 *
 * A row is a value over slots (half cycles for a diagram, ticks of a dump). The drawing code never touches a
 * values array or a track directly. It asks the series for what it needs:
 *  - the value text at a slot,
 *  - the boundaries where the value changes (a sorted list, searched by position),
 *  - how many slots of a range are high, X or Z.
 * A diagram row answers from its values array through cached indexes (`docSeries`). A dump row answers from its
 * change list through binary searches (src/vcd/trackSeries.ts), so a 300 MB dump costs the same as a short one.
 * Slot numbers are plain numbers (never Int32), so a dump can have billions of slots.
 */
import type { Value } from './model'

export interface RowSeries {
  /** slots in the row */
  readonly n: number
  /** bit rows count anything that is not 0, 1, z as X; bus rows only the literal 'x' */
  readonly bit: boolean
  /** value text at slot i (slots past the end repeat the last value) */
  at(i: number): Value
  /** number of change boundaries b (1 <= b < n) */
  readonly tcount: number
  /** j-th change boundary, ascending */
  tat(j: number): number
  /** first j whose boundary is >= x */
  tlower(x: number): number
  /** slots of [s, e) that are high (bit rows), X and Z */
  ones(s: number, e: number): number
  xs(s: number, e: number): number
  zs(s: number, e: number): number
}

/** What the drawing code is handed: a ready series, or a plain values array (tests, simple callers). */
export type RowSource = RowSeries | readonly Value[]

export function valueOrLast(values: readonly Value[], i: number): Value {
  return values[i] ?? values[values.length - 1] ?? '0'
}

/** First index in the ascending array whose value is >= x. */
export function lowerBound(arr: ArrayLike<number>, x: number): number {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid]! < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/* ── diagram indexes (cached per values array) ─────────────────────── */

const transCache = new WeakMap<readonly Value[], { n: number; breaks: readonly number[] | undefined; trans: Int32Array }>()

/**
 * Boundaries b (1 <= b < n) where the value changes, ascending. Slots past the end repeat the last value.
 * A bus or text row can also hold explicit segment starts (breaks): a break counts as a transition even
 * when the value does not change.
 */
export function transitionList(values: readonly Value[], n: number, breaks?: readonly number[]): Int32Array {
  const hit = transCache.get(values)
  if (hit && hit.n === n && hit.breaks === breaks) return hit.trans
  const out: number[] = []
  const m = Math.min(n, values.length)
  const br = breaks && breaks.length ? new Set(breaks) : null
  for (let b = 1; b < m; b += 1) if (values[b] !== values[b - 1] || (br !== null && br.has(b))) out.push(b)
  const trans = Int32Array.from(out)
  transCache.set(values, { n, breaks, trans })
  return trans
}

export interface BitPrefix {
  n: number
  ones: Int32Array
  xs: Int32Array
  zs: Int32Array
}

const prefixCache = new WeakMap<readonly Value[], BitPrefix>()

/** Prefix counts of 1, X (anything that is not 0/1/z) and Z over the slots of a bit row; each has n + 1 entries. */
export function bitPrefix(values: readonly Value[], n: number): BitPrefix {
  const hit = prefixCache.get(values)
  if (hit && hit.n === n) return hit
  const ones = new Int32Array(n + 1)
  const xs = new Int32Array(n + 1)
  const zs = new Int32Array(n + 1)
  for (let i = 0; i < n; i += 1) {
    const v = valueOrLast(values, i)
    ones[i + 1] = ones[i]! + (v === '1' ? 1 : 0)
    zs[i + 1] = zs[i]! + (v === 'z' ? 1 : 0)
    xs[i + 1] = xs[i]! + (v === '0' || v === '1' || v === 'z' ? 0 : 1)
  }
  const p = { n, ones, xs, zs }
  prefixCache.set(values, p)
  return p
}

export interface XzPrefix {
  n: number
  xs: Int32Array
  zs: Int32Array
}

const xzCache = new WeakMap<readonly Value[], XzPrefix & { bit: boolean }>()

/**
 * Prefix counts of X and Z slots. In a bit row anything that is not 0, 1 or z counts as X; in a bus only
 * the literal 'x' does (every other text is data).
 */
export function xzPrefix(values: readonly Value[], n: number, bit: boolean): XzPrefix {
  const hit = xzCache.get(values)
  if (hit && hit.n === n && hit.bit === bit) return hit
  const xs = new Int32Array(n + 1)
  const zs = new Int32Array(n + 1)
  for (let i = 0; i < n; i += 1) {
    const v = valueOrLast(values, i)
    const isZ = v === 'z'
    const isX = bit ? v !== '0' && v !== '1' && !isZ : v === 'x'
    xs[i + 1] = xs[i]! + (isX ? 1 : 0)
    zs[i + 1] = zs[i]! + (isZ ? 1 : 0)
  }
  const p = { n, xs, zs, bit }
  xzCache.set(values, p)
  return p
}

/** The series of a values array. Indexes are built on first use and cached per array. */
export function docSeries(values: readonly Value[], n: number, bit: boolean, breaks?: readonly number[]): RowSeries {
  const trans = transitionList(values, n, breaks)
  const xz = () => xzPrefix(values, n, bit)
  return {
    n,
    bit,
    at: (i) => valueOrLast(values, i),
    tcount: trans.length,
    tat: (j) => trans[j]!,
    tlower: (x) => lowerBound(trans, x),
    ones: (s, e) => bitPrefix(values, n).ones[e]! - bitPrefix(values, n).ones[s]!,
    xs: (s, e) => xz().xs[e]! - xz().xs[s]!,
    zs: (s, e) => xz().zs[e]! - xz().zs[s]!,
  }
}

export function asSeries(src: RowSource, n: number, bit: boolean, breaks?: readonly number[]): RowSeries {
  return Array.isArray(src) ? docSeries(src as readonly Value[], n, bit, breaks) : (src as RowSeries)
}

/* ── questions every drawing function asks ─────────────────────────── */

/** Number of value changes strictly inside (s, e): between slots of one cell. */
export function changesInside(ser: RowSeries, s: number, e: number): number {
  return Math.max(0, ser.tlower(e) - ser.tlower(s + 1))
}

export function hasChangeAt(ser: RowSeries, b: number): boolean {
  const i = ser.tlower(b)
  return i < ser.tcount && ser.tat(i) === b
}
