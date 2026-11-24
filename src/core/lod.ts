/**
 * Level of detail for long diagrams. When one half-cycle is only a pixel or two wide, drawing every edge is
 * both slow and unreadable, so a row is summarized instead: the slots are grouped into small cells on a fixed
 * grid (see cellSlots in viewport.ts) and each cell is drawn as high, low, X, Z, or "busy" (the value changes
 * inside it, a dense band). Buses show only where the value changes, their text is left out.
 *
 * Indexes (transition lists and prefix counts) are built once per value array and cached, so a summary costs
 * about one binary search per cell instead of a scan over every slot. Edits make a new values array, which
 * simply gets a new index.
 */
import type { Value } from './model'

const f = (n: number) => Math.round(n * 100) / 100

function valueOrLast(values: readonly Value[], i: number): Value {
  return values[i] ?? values[values.length - 1] ?? '0'
}

/* ── indexes ───────────────────────────────────────────────────────── */

const transCache = new WeakMap<readonly Value[], { n: number; breaks: readonly number[] | undefined; trans: Int32Array }>()

/**
 * Boundaries b (1 ≤ b < n) where the value changes, ascending. Slots past the end repeat the last value.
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

/** First index in the ascending array whose value is ≥ x. */
export function lowerBound(arr: Int32Array, x: number): number {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid]! < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Number of value changes at boundaries strictly inside (s, e): between slots of one cell. */
export function transitionsInside(trans: Int32Array, s: number, e: number): number {
  return Math.max(0, lowerBound(trans, e) - lowerBound(trans, s + 1))
}

export function hasTransitionAt(trans: Int32Array, b: number): boolean {
  const i = lowerBound(trans, b)
  return i < trans.length && trans[i] === b
}

/* ── bit rows ──────────────────────────────────────────────────────── */

export type BitCell = 'H' | 'L' | 'X' | 'Z' | 'M'

/** What a bit row looks like over slots [s, e): one level, or mixed (a dense band). */
export function classifyBit(p: BitPrefix, s: number, e: number): BitCell {
  const len = e - s
  const ones = p.ones[e]! - p.ones[s]!
  const xs = p.xs[e]! - p.xs[s]!
  const zs = p.zs[e]! - p.zs[s]!
  if (ones === len) return 'H'
  if (xs === len) return 'X'
  if (zs === len) return 'Z'
  if (ones + xs + zs === 0) return 'L'
  return 'M'
}

export interface Summary {
  /** stroked lines (high, low, bus bars, transition ticks) */
  d: string
  /** filled area (busy bands) */
  fill: string
  /** filled with the hatch pattern (X) */
  hatch: string
  /** dashed middle line (Z) */
  zd: string
  /** number of runs drawn, for tests */
  runs: number
}

export interface SummaryArgs {
  /** slots [slotA, slotB) to summarize, rounded out to whole cells */
  slotA: number
  slotB: number
  /** total slots in the row */
  n: number
  slotW: number
  /** slots per cell, from cellSlots() */
  cell: number
  top: number
  bottom: number
  /** bit rows: leave busy cells to densityLayers() */
  density?: boolean
}

/** x of cell k, relative to the first cell of the window. */
const cellX = (k: number, k0: number, cell: number, slotW: number) => (k - k0) * cell * slotW

/** Local origin of a summary: the content x of its x = 0 is firstCell * cell * slotW. */
export function summaryOrigin(a: SummaryArgs): { k0: number; k1: number; originX: number } {
  const k0 = Math.floor(a.slotA / a.cell)
  const k1 = Math.ceil(a.slotB / a.cell)
  return { k0, k1, originX: k0 * a.cell * a.slotW }
}

export function bitSummary(values: readonly Value[], a: SummaryArgs): Summary {
  const p = bitPrefix(values, a.n)
  const { k0, k1 } = summaryOrigin(a)
  const mid = (a.top + a.bottom) / 2
  const lines: string[] = []
  const fills: string[] = []
  const hatches: string[] = []
  const mids: string[] = []
  let runs = 0
  let runStart = k0
  let runClass: BitCell | null = null
  const x = (k: number) => f(cellX(k, k0, a.cell, a.slotW))
  const flush = (end: number) => {
    if (runClass === null) return
    runs += 1
    const x0 = x(runStart)
    const x1 = x(end)
    if (runClass === 'H') lines.push(`M${x0} ${f(a.top)}H${x1}`)
    else if (runClass === 'L') lines.push(`M${x0} ${f(a.bottom)}H${x1}`)
    else if (runClass === 'Z') mids.push(`M${x0} ${f(mid)}H${x1}`)
    else if (runClass === 'X') {
      hatches.push(`M${x0} ${f(a.top)}H${x1}V${f(a.bottom)}H${x0}Z`)
      lines.push(`M${x0} ${f(a.top)}H${x1}M${x0} ${f(a.bottom)}H${x1}`)
    } else if (!a.density) {
      // busy cells; with `density` the caller draws them (duty band, exact edges, clock band, see density.ts)
      fills.push(`M${x0} ${f(a.top)}H${x1}V${f(a.bottom)}H${x0}Z`)
      lines.push(`M${x0} ${f(a.top)}H${x1}M${x0} ${f(a.bottom)}H${x1}`)
    }
  }
  for (let k = k0; k < k1; k += 1) {
    const s = k * a.cell
    const e = Math.min(a.n, s + a.cell)
    if (e <= s) break
    const c = classifyBit(p, s, e)
    if (c !== runClass) {
      if (runClass !== null) {
        flush(k)
        // a step between two single levels is a vertical edge
        if (runClass !== 'M' && c !== 'M') lines.push(`M${x(k)} ${f(a.top)}V${f(a.bottom)}`)
      }
      runClass = c
      runStart = k
    }
  }
  flush(Math.min(k1, Math.ceil(a.n / a.cell)))
  return { d: lines.join(''), fill: fills.join(''), hatch: hatches.join(''), zd: mids.join(''), runs }
}

/* ── bus rows ──────────────────────────────────────────────────────── */

/**
 * Bus summary: a bar (top and bottom line) over every stretch of time, vertical ticks where the value changes,
 * a filled band where it changes more than once inside one cell, hatch for X, a middle line for Z.
 */
export function busSummary(values: readonly Value[], a: SummaryArgs, breaks?: readonly number[]): Summary {
  const trans = transitionList(values, a.n, breaks)
  const { k0, k1 } = summaryOrigin(a)
  const mid = (a.top + a.bottom) / 2
  const lines: string[] = []
  const ticks: string[] = []
  const fills: string[] = []
  const hatches: string[] = []
  const mids: string[] = []
  const x = (k: number) => f(cellX(k, k0, a.cell, a.slotW))
  type Kind = 'D' | 'X' | 'Z' | 'M'
  let runKind: Kind | null = null
  let runStart = k0
  let runs = 0
  let barStart: number | null = null
  const endCell = Math.min(k1, Math.ceil(a.n / a.cell))
  const flushBar = (end: number) => {
    if (barStart === null) return
    lines.push(`M${x(barStart)} ${f(a.top)}H${x(end)}M${x(barStart)} ${f(a.bottom)}H${x(end)}`)
    barStart = null
  }
  const flushRun = (end: number) => {
    if (runKind === null) return
    runs += 1
    const x0 = x(runStart)
    const x1 = x(end)
    if (runKind === 'X') hatches.push(`M${x0} ${f(a.top)}H${x1}V${f(a.bottom)}H${x0}Z`)
    else if (runKind === 'M') fills.push(`M${x0} ${f(a.top)}H${x1}V${f(a.bottom)}H${x0}Z`)
    else if (runKind === 'Z') mids.push(`M${x0} ${f(mid)}H${x1}`)
  }
  for (let k = k0; k < k1; k += 1) {
    const s = k * a.cell
    const e = Math.min(a.n, s + a.cell)
    if (e <= s) break
    const inside = transitionsInside(trans, s, e)
    const v = valueOrLast(values, s)
    const kind: Kind = inside >= 2 ? 'M' : v === 'z' ? 'Z' : v === 'x' ? 'X' : 'D'
    // a bar runs through data, X and busy cells; Z has only a middle line
    const bar = kind !== 'Z'
    if (bar && barStart === null) barStart = k
    if (!bar) flushBar(k)
    const sameRun = runKind === kind && (kind !== 'D' || !hasTransitionAt(trans, s))
    if (!sameRun) {
      flushRun(k)
      runKind = kind
      runStart = k
    }
    if (hasTransitionAt(trans, s) && k > k0) ticks.push(`M${x(k)} ${f(a.top)}V${f(a.bottom)}`)
    if (inside === 1) {
      const cx = f(cellX(k, k0, a.cell, a.slotW) + (a.cell * a.slotW) / 2)
      ticks.push(`M${cx} ${f(a.top)}V${f(a.bottom)}`)
    }
  }
  flushRun(endCell)
  flushBar(endCell)
  return { d: lines.join('') + ticks.join(''), fill: fills.join(''), hatch: hatches.join(''), zd: mids.join(''), runs }
}

/* ── clock ─────────────────────────────────────────────────────────── */

/** Clock in summary mode is just a solid band; its rhythm cannot be seen at this zoom anyway. */
export function clockBand(a: SummaryArgs): string {
  const { k0, k1 } = summaryOrigin(a)
  const end = Math.min(k1, Math.ceil(a.n / a.cell))
  return `M0 ${f(a.top)}H${f(cellX(end, k0, a.cell, a.slotW))}V${f(a.bottom)}H0Z`
}

/** Detail-mode clock over slots [a, b): the line, relative to slot a (x = 0), with a vertical edge between slots. */
export function clockPathRange(slotA: number, slotB: number, slotW: number, top: number, bottom: number): string {
  const level = (i: number) => (i % 2 === 0 ? top : bottom)
  if (slotB <= slotA) return ''
  const parts: string[] = []
  parts.push(slotA === 0 ? `M0 ${f(bottom)}V${f(top)}` : `M0 ${f(level(slotA))}`)
  for (let i = slotA; i < slotB; i += 1) {
    parts.push(`H${f((i - slotA + 1) * slotW)}`)
    if (i < slotB - 1) parts.push(`V${f(level(i + 1))}`)
  }
  return parts.join('')
}

/** Rising-edge fill: the high half of each cycle in [slotA, slotB), relative to slot a. */
export function clockHighsRange(slotA: number, slotB: number, slotW: number, top: number, bottom: number): string {
  const parts: string[] = []
  for (let i = slotA + (slotA % 2); i < slotB; i += 2) parts.push(`M${f((i - slotA) * slotW)} ${f(top)}h${f(slotW)}V${f(bottom)}h${f(-slotW)}Z`)
  return parts.join('')
}

/* ── overview density ──────────────────────────────────────────────── */

/**
 * How busy a row is over each of `bins` equal parts of its slots: the number of value changes in each part,
 * as 0 (none), 1 (a few) or 2 (many). Used by the overview strip.
 */
export function activityBins(values: readonly Value[], n: number, bins: number, breaks?: readonly number[]): Uint8Array {
  const trans = transitionList(values, n, breaks)
  const out = new Uint8Array(bins)
  if (n <= 0 || bins <= 0) return out
  const per = n / bins
  for (let i = 0; i < bins; i += 1) {
    const s = Math.floor(i * per)
    const e = Math.max(s + 1, Math.floor((i + 1) * per))
    const count = lowerBound(trans, e) - lowerBound(trans, s)
    out[i] = count === 0 ? 0 : count <= Math.max(2, per / 8) ? 1 : 2
  }
  return out
}
