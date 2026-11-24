/**
 * Lossless layers for the zoomed-out summary (lod.ts draws the base lines):
 *  - every X stretch is a red band and every Z stretch an amber band, at any zoom;
 *  - sparse activity (a glitch, a rare pulse) is drawn edge by edge at its exact x, never as a blur, so a pixel
 *    column with a transition always has at least a 1px edge;
 *  - dense 1-bit activity becomes a duty band (the fraction of time high in every cell), and evenly spaced
 *    activity (a clock) becomes a periodic band that the caller labels with its frequency.
 */
import type { Value } from './model'
import { type SummaryArgs, bitPrefix, classifyBit, lowerBound, summaryOrigin, transitionList } from './lod'

const f = (n: number) => Math.round(n * 100) / 100

function valueOrLast(values: readonly Value[], i: number): Value {
  return values[i] ?? values[values.length - 1] ?? '0'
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

export interface ClockBand {
  /** x range of the periodic stretch, relative to the first cell of the window */
  x0: number
  x1: number
  /** half period in slots */
  half: number
}

export interface DensityLayers {
  /** stroked lines: exact edges of sparse activity, borders of dense runs */
  d: string
  /** duty fill of dense 1-bit runs: the fraction of time high per cell */
  duty: string
  /** red band over every stretch that has X */
  xband: string
  /** amber band over every stretch that has Z (and no X) */
  zband: string
  /** periodic stretches, drawn as a thin hatched band with the frequency */
  clocks: ClockBand[]
}

/** Half period (slots) when the transitions trans[from..to) are evenly spaced (about 50% duty), else 0. */
export function periodicHalf(trans: ArrayLike<number>, from: number, to: number): number {
  const count = to - from
  if (count < 8) return 0
  const limit = Math.min(count - 1, 4096)
  const freq = new Map<number, number>()
  let best = 0
  let bestN = 0
  for (let i = 0; i < limit; i += 1) {
    const d = trans[from + i + 1]! - trans[from + i]!
    const c = (freq.get(d) ?? 0) + 1
    freq.set(d, c)
    if (c > bestN) {
      bestN = c
      best = d
    }
  }
  return best > 0 && bestN >= limit * 0.9 ? best : 0
}

/** Duty of slots [s, e) of a bit row: the share of the known (not X, not Z) slots that are high. */
export function dutyOf(values: readonly Value[], n: number, s: number, e: number): number {
  const p = bitPrefix(values, n)
  const len = e - s
  const known = len - (p.xs[e]! - p.xs[s]!) - (p.zs[e]! - p.zs[s]!)
  return known > 0 ? (p.ones[e]! - p.ones[s]!) / known : 0.5
}

export function densityLayers(values: readonly Value[], a: SummaryArgs, bit: boolean, breaks?: readonly number[]): DensityLayers {
  const { k0, k1 } = summaryOrigin(a)
  const end = Math.min(k1, Math.ceil(a.n / a.cell))
  const mid = (a.top + a.bottom) / 2
  const swing = a.bottom - a.top
  const xz = xzPrefix(values, a.n, bit)
  const x = (k: number) => f((k - k0) * a.cell * a.slotW)
  const xband: string[] = []
  const zband: string[] = []
  let xr = -1
  let zr = -1
  const flushX = (k: number) => {
    if (xr >= 0) xband.push(`M${x(xr)} ${f(a.top)}H${x(k)}V${f(a.bottom)}H${x(xr)}Z`)
    xr = -1
  }
  const flushZ = (k: number) => {
    if (zr >= 0) zband.push(`M${x(zr)} ${f(a.top)}H${x(k)}V${f(a.bottom)}H${x(zr)}Z`)
    zr = -1
  }
  const mixed: boolean[] = []
  const p = bit ? bitPrefix(values, a.n) : null
  const trans = transitionList(values, a.n, breaks)
  for (let k = k0; k < end; k += 1) {
    const s = k * a.cell
    const e = Math.min(a.n, s + a.cell)
    if (e <= s) break
    const xc = xz.xs[e]! - xz.xs[s]!
    const zc = xz.zs[e]! - xz.zs[s]!
    if (xc > 0) {
      if (xr < 0) xr = k
    } else flushX(k)
    if (xc === 0 && zc > 0) {
      if (zr < 0) zr = k
    } else flushZ(k)
    mixed.push(bit ? classifyBit(p!, s, e) === 'M' : false)
  }
  flushX(end)
  flushZ(end)
  const lines: string[] = []
  const duty: string[] = []
  const clocks: ClockBand[] = []
  if (bit) {
    const level = (v: Value) => (v === '1' ? a.top : v === '0' ? a.bottom : mid)
    const rel = (slot: number) => (slot - k0 * a.cell) * a.slotW
    let i = 0
    while (i < mixed.length) {
      if (!mixed[i]) {
        i += 1
        continue
      }
      let j = i
      while (j < mixed.length && mixed[j]) j += 1
      const ka = k0 + i
      const kb = k0 + j
      const sa = ka * a.cell
      const sb = Math.min(a.n, kb * a.cell)
      const t0 = lowerBound(trans, sa)
      const t1 = lowerBound(trans, sb + 1)
      if (t1 - t0 < 3) {
        // sparse: exact levels and edges at the true x of each change
        let prevX = rel(sa)
        let prevV = valueOrLast(values, Math.max(0, sa - 1))
        for (let t = t0; t < t1; t += 1) {
          const b = trans[t]!
          const bx = rel(b)
          const v = valueOrLast(values, b)
          if (prevV === '1' || prevV === '0') lines.push(`M${f(prevX)} ${f(level(prevV))}H${f(bx)}`)
          const y0 = prevV === '1' || prevV === '0' || prevV === 'z' ? level(prevV) : a.top
          const y1 = v === '1' || v === '0' || v === 'z' ? level(v) : a.bottom
          lines.push(`M${f(bx)} ${f(y0)}V${f(y1)}`)
          prevX = bx
          prevV = v
        }
        if (prevV === '1' || prevV === '0') lines.push(`M${f(prevX)} ${f(level(prevV))}H${f(rel(sb))}`)
      } else {
        const half = periodicHalf(trans, t0, t1)
        const xa = (ka - k0) * a.cell * a.slotW
        const xb = (kb - k0) * a.cell * a.slotW
        if (half > 0) clocks.push({ x0: f(xa), x1: f(xb), half })
        else {
          for (let k = ka; k < kb; k += 1) {
            const s = k * a.cell
            const e = Math.min(a.n, s + a.cell)
            const h = Math.min(swing - 1.2, Math.max(1.2, dutyOf(values, a.n, s, e) * swing))
            duty.push(`M${x(k)} ${f(a.bottom)}V${f(a.bottom - h)}H${x(k + 1)}V${f(a.bottom)}Z`)
          }
          lines.push(`M${f(xa)} ${f(a.top)}H${f(xb)}M${f(xa)} ${f(a.bottom)}H${f(xb)}`)
        }
      }
      i = j
    }
  }
  return { d: lines.join(''), duty: duty.join(''), xband: xband.join(''), zband: zband.join(''), clocks }
}

/** "100 MHz", "2.5 kHz": the frequency for a period in seconds. */
export function formatFrequency(periodSeconds: number): string {
  if (!(periodSeconds > 0) || !Number.isFinite(periodSeconds)) return ''
  const hz = 1 / periodSeconds
  const units: [number, string][] = [
    [1e9, 'GHz'],
    [1e6, 'MHz'],
    [1e3, 'kHz'],
    [1, 'Hz'],
  ]
  for (const [m, u] of units) {
    if (hz >= m * 0.9999 || u === 'Hz') {
      const v = hz / m
      const s = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)
      return `${s.replace(/\.0+$|(\.\d*?)0+$/, '$1')} ${u}`
    }
  }
  return ''
}

export interface WinSeg {
  start: number
  end: number
  value: Value
}

/**
 * The segments (runs of one value, or explicit segment starts) that overlap slots [sa, sb), found through the
 * transition list so the cost follows the number of changes in the window. Null when there are more than `cap`
 * (too dense to label anyway).
 */
export function segmentsIn(values: readonly Value[], n: number, breaks: readonly number[] | undefined, sa: number, sb: number, cap = 20000): WinSeg[] | null {
  const trans = transitionList(values, n, breaks)
  const i0 = lowerBound(trans, sa + 1)
  const i1 = lowerBound(trans, sb)
  if (i1 - i0 > cap) return null
  const out: WinSeg[] = []
  let start = i0 > 0 ? trans[i0 - 1]! : 0
  for (let i = i0; i <= i1; i += 1) {
    const end = i < trans.length ? Math.min(trans[i]!, n) : n
    if (end > start) out.push({ start, end, value: valueOrLast(values, start) })
    start = end
    if (end >= sb || end >= n) break
  }
  return out
}
