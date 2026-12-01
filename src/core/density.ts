/**
 * Lossless layers for the zoomed-out summary (lod.ts draws the base lines):
 *  - every X stretch is a red band and every Z stretch an amber band, at any zoom;
 *  - sparse activity (a glitch, a rare pulse) is drawn edge by edge at its exact x, never as a blur, so a pixel
 *    column with a transition always has at least a 1px edge;
 *  - dense 1-bit activity becomes a duty band (the fraction of time high in every cell), and evenly spaced
 *    activity (a clock) becomes a periodic band that the caller labels with its frequency.
 */
import type { Value } from './model'
import { type RowSource, type XzPrefix, asSeries, xzPrefix } from './rowseries'
import { type SummaryArgs, classifySeries, summaryOrigin } from './lod'

export { type XzPrefix, xzPrefix }

const f = (n: number) => Math.round(n * 100) / 100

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
  /** activity band of dense 1-bit runs, full height between the levels, in ACTIVITY_LEVELS strengths (index = strength step) */
  busy: string[]
  /** red band over every stretch that has X */
  xband: string
  /** amber band over every stretch that has Z (and no X) */
  zband: string
  /** periodic stretches, drawn as a thin hatched band with the frequency */
  clocks: ClockBand[]
  /** marks for isolated pulses and glitches narrower than a few pixels: filled bars at their true x */
  ticks: string
}

/** Half period (slots) when the transitions trans[from..to) are evenly spaced (about 50% duty), else 0. */
export function periodicHalf(transOrGet: ArrayLike<number> | ((j: number) => number), from: number, to: number): number {
  const trans = typeof transOrGet === 'function' ? { get: transOrGet } : { get: (j: number) => transOrGet[j]! }
  const count = to - from
  if (count < 8) return 0
  const limit = Math.min(count - 1, 4096)
  const freq = new Map<number, number>()
  let best = 0
  let bestN = 0
  for (let i = 0; i < limit; i += 1) {
    const d = trans.get(from + i + 1) - trans.get(from + i)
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
export function dutyOf(src: RowSource, n: number, s: number, e: number): number {
  const ser = asSeries(src, n, true)
  const len = e - s
  const known = len - ser.xs(s, e) - ser.zs(s, e)
  return known > 0 ? ser.ones(s, e) / known : 0.5
}

/** Opacity of the activity band per strength step; a column with 2 or more changes is never weaker than step 0. */
export const ACTIVITY_LEVELS = [0.2, 0.32, 0.46, 0.62] as const
/** Changes per cell that read as fully busy. */
const BUSY_FULL = 16

/** Strength step of a dense cell: from max(duty, normalized change density), at least step 0 for 2+ changes. -1 when quiet. */
export function activityStep(duty: number, changes: number): number {
  if (changes < 2 && duty <= 0) return -1
  const density = Math.min(1, changes / BUSY_FULL)
  const s = changes >= 2 ? Math.max(duty, density) : duty
  return Math.max(0, Math.min(ACTIVITY_LEVELS.length - 1, Math.ceil(s * ACTIVITY_LEVELS.length) - 1))
}

/** A pulse or glitch narrower than this many pixels would be a hairline, so it gets a mark of this width. */
export const TICK_MIN_PX = 3
/** More changes than this in the window means dense activity: no isolated events to point at. */
const TICK_SCAN_CAP = 8000

export interface EventMark {
  /** center and width in pixels; the center is slot * slotW from the start of the row */
  cx: number
  w: number
  /** changes inside the mark (2 for a plain pulse) */
  count: number
}

/**
 * Isolated short events of a row: changes closer together than `minPx` pixels form one cluster. A cluster of two or
 * more changes that fits inside `minPx` is a pulse or glitch (a value that came and went, or a short value of a bus)
 * and gets a mark at least `minPx` wide, but only if it is isolated: no other change within `isoPx` pixels on either
 * side. Inside a burst the activity band says "busy here" and marks would only clutter it. A lone change is a level
 * step and needs none; a wider cluster is visible as it is. Reads only the change list, so it works for a
 * diagram row and a dump track alike.
 */
export function shortEvents(src: RowSource, n: number, slotA: number, slotB: number, slotW: number, bit: boolean, breaks?: readonly number[], minPx = TICK_MIN_PX, isoPx = TICK_ISOLATION_PX): EventMark[] {
  const ser = asSeries(src, n, bit, breaks)
  const i0 = Math.max(0, ser.tlower(slotA) - 2)
  const i1 = Math.min(ser.tcount, ser.tlower(slotB) + 2)
  if (i1 - i0 < 2 || i1 - i0 > TICK_SCAN_CAP) return []
  const out: EventMark[] = []
  const gap = minPx / slotW
  const iso = Math.max(gap, isoPx / slotW)
  let first = ser.tat(i0)
  let last = first
  let count = 1
  let before = Infinity // distance from the previous cluster's last change to this cluster's first
  const flush = (after: number) => {
    const mid = (first + last) / 2
    if (count >= 2 && (last - first) * slotW < minPx && before >= iso && after >= iso && mid >= slotA - gap && mid <= slotB + gap) out.push({ cx: mid * slotW, w: Math.max(minPx, (last - first) * slotW), count })
  }
  for (let j = i0 + 1; j < i1; j += 1) {
    const b = ser.tat(j)
    if (b - last < gap) {
      last = b
      count += 1
    } else {
      flush(b - last)
      before = b - last
      first = b
      last = b
      count = 1
    }
  }
  flush(Infinity)
  return out
}

/** A mark is only drawn when no other change lies within this many pixels on either side of it. */
export const TICK_ISOLATION_PX = 12

export function densityLayers(src: RowSource, a: SummaryArgs, bit: boolean, breaks?: readonly number[]): DensityLayers {
  const ser = asSeries(src, a.n, bit, breaks)
  const { k0, k1 } = summaryOrigin(a)
  const end = Math.min(k1, Math.ceil(a.n / a.cell))
  const mid = (a.top + a.bottom) / 2
  const swing = a.bottom - a.top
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
  for (let k = k0; k < end; k += 1) {
    const s = k * a.cell
    const e = Math.min(a.n, s + a.cell)
    if (e <= s) break
    const xc = ser.xs(s, e)
    const zc = ser.zs(s, e)
    if (xc > 0) {
      if (xr < 0) xr = k
    } else flushX(k)
    if (xc === 0 && zc > 0) {
      if (zr < 0) zr = k
    } else flushZ(k)
    mixed.push(bit ? classifySeries(ser, s, e) === 'M' : false)
  }
  flushX(end)
  flushZ(end)
  const lines: string[] = []
  const duty: string[] = []
  const busy: string[][] = ACTIVITY_LEVELS.map(() => [])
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
      const t0 = ser.tlower(sa)
      const t1 = ser.tlower(sb + 1)
      if (t1 - t0 < 3) {
        // sparse: exact levels and edges at the true x of each change
        let prevX = rel(sa)
        let prevV = ser.at(Math.max(0, sa - 1))
        for (let t = t0; t < t1; t += 1) {
          const b = ser.tat(t)
          const bx = rel(b)
          const v = ser.at(b)
          if (prevV === '1' || prevV === '0') lines.push(`M${f(prevX)} ${f(level(prevV))}H${f(bx)}`)
          const y0 = prevV === '1' || prevV === '0' || prevV === 'z' ? level(prevV) : a.top
          const y1 = v === '1' || v === '0' || v === 'z' ? level(v) : a.bottom
          lines.push(`M${f(bx)} ${f(y0)}V${f(y1)}`)
          prevX = bx
          prevV = v
        }
        if (prevV === '1' || prevV === '0') lines.push(`M${f(prevX)} ${f(level(prevV))}H${f(rel(sb))}`)
      } else {
        const half = periodicHalf(ser.tat, t0, t1)
        const xa = (ka - k0) * a.cell * a.slotW
        const xb = (kb - k0) * a.cell * a.slotW
        if (half > 0) clocks.push({ x0: f(xa), x1: f(xb), half })
        else {
          let runStep = -1
          let runK = ka
          const flushBusy = (k: number) => {
            if (runStep >= 0) busy[runStep]!.push(`M${x(runK)} ${f(a.top)}H${x(k)}V${f(a.bottom)}H${x(runK)}Z`)
          }
          for (let k = ka; k < kb; k += 1) {
            const s = k * a.cell
            const e = Math.min(a.n, s + a.cell)
            const dty = dutyOf(ser, a.n, s, e)
            const h = Math.min(swing - 1.2, Math.max(1.2, dty * swing))
            duty.push(`M${x(k)} ${f(a.bottom)}V${f(a.bottom - h)}H${x(k + 1)}V${f(a.bottom)}Z`)
            const step = activityStep(dty, ser.tlower(e) - ser.tlower(s))
            if (step !== runStep) {
              flushBusy(k)
              runStep = step
              runK = k
            }
          }
          flushBusy(kb)
          lines.push(`M${f(xa)} ${f(a.top)}H${f(xb)}M${f(xa)} ${f(a.bottom)}H${f(xb)}`)
        }
      }
      i = j
    }
  }
  const ticks: string[] = []
  for (const m of shortEvents(ser, a.n, a.slotA, a.slotB, a.slotW, bit, breaks)) {
    const x0 = f(m.cx - k0 * a.cell * a.slotW - m.w / 2)
    ticks.push(`M${x0} ${f(a.top - 2)}h${f(m.w)}V${f(a.bottom + 2)}h${f(-m.w)}Z`)
  }
  return { d: lines.join(''), duty: duty.join(''), busy: busy.map((p) => p.join('')), xband: xband.join(''), zband: zband.join(''), clocks, ticks: ticks.join('') }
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
export function segmentsIn(src: RowSource, n: number, breaks: readonly number[] | undefined, sa: number, sb: number, cap = 20000): WinSeg[] | null {
  const ser = asSeries(src, n, false, breaks)
  const i0 = ser.tlower(sa + 1)
  const i1 = ser.tlower(sb)
  if (i1 - i0 > cap) return null
  const out: WinSeg[] = []
  let start = i0 > 0 ? ser.tat(i0 - 1) : 0
  for (let i = i0; i <= i1; i += 1) {
    const end = i < ser.tcount ? Math.min(ser.tat(i), n) : n
    if (end > start) out.push({ start, end, value: ser.at(start) })
    start = end
    if (end >= sb || end >= n) break
  }
  return out
}
