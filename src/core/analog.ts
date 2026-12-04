/**
 * Analog view of a bus: the numeric value of every cell drawn as a line chart scaled to its min..max.
 * Pure math and path building, shared by the editor, the image export and the MCP render.
 *
 * Modes (after GTKWave "Analog Step" / "Analog Interpolate"):
 *  - step: the value holds until the next change (a staircase)
 *  - interp: a straight line from the value at one change to the value at the next
 * Scale: `visible` uses the min and max of what is drawn in the window, `all` those of the whole row.
 * X and Z cells have no number: the line breaks there and a red (X) or amber (Z) band marks the stretch.
 */
import { parseBusValue } from './busvalue'
import type { AnalogMode, AnalogScale, AnalogSpec, Radix, SignalRow, Value, WaveDoc } from './model'
import { mapRow } from './model'
import { slotWindow } from './viewport'

export const ANALOG_HEIGHTS = [1, 2, 3, 4] as const
export const DEFAULT_ANALOG: AnalogSpec = { mode: 'step', scale: 'visible', height: 1 }

/** Padding above and below the chart inside the (taller) row, px. */
export const ANALOG_PAD = 6

export function analogOf(row: Pick<SignalRow, 'kind' | 'analog'>): AnalogSpec | null {
  return row.kind === 'bus' && row.analog ? row.analog : null
}

/** How many times taller than a normal row this row is. */
export function rowHeightMult(row: Pick<SignalRow, 'kind' | 'analog'> & { divider?: { height: string } }): number {
  if (row.kind === 'divider') // 40px 행에서 작게 8px, 보통 14px, 크게 24px
    return row.divider?.height === 'small' ? 0.2 : row.divider?.height === 'large' ? 0.6 : 0.35
  return analogOf(row)?.height ?? 1
}

/** y range of the chart for a row that starts at y with height h. */
export function analogBox(y: number, h: number): { top: number; bottom: number } {
  return { top: y + ANALOG_PAD, bottom: y + h - ANALOG_PAD }
}

/** Numeric value of a bus value text, or null for X, Z and text that is not a number. */
export function numericOf(text: Value, radix: Radix | undefined, width: number, signed: boolean): number | null {
  if (text === 'x' || text === 'z') return null
  const n = parseBusValue(text, radix)
  if (n === null) return null
  const w = Math.max(1, Math.round(width))
  if (signed && w >= 1 && n >= 1n << BigInt(w - 1)) return Number(n - (1n << BigInt(w)))
  return Number(n)
}

/* ── cached numeric series + min/max pyramid ───────────────────────── */

const BLOCK = 64

export interface Series {
  v: Float64Array
  /** 0 = number, 1 = X (or text that is not a number), 2 = Z */
  nk: Uint8Array
  /** min and max of every BLOCK slots (NaN cells ignored); Infinity/-Infinity for an empty block */
  bmin: Float64Array
  bmax: Float64Array
}

/**
 * The numbers of a row as the chart drawing reads them (the analog counterpart of RowSeries): the value at a slot
 * (NaN where there is none), min and max over a slot range, and how many slots of a range are X or Z.
 * A diagram row answers from a per-slot array (docNumeric), a dump track from its changes (src/vcd/trackSeries.ts).
 */
export interface NumSeries {
  readonly n: number
  at(i: number): number
  range(a: number, b: number): { min: number; max: number } | null
  xs(a: number, b: number): number
  zs(a: number, b: number): number
}

const cache = new WeakMap<readonly Value[], { key: string; s: Series }>()

/** Numeric series of a row's values (NaN where there is no number). Cached per values array and settings. */
export function seriesOf(values: readonly Value[], radix: Radix | undefined, width: number, signed: boolean, n: number): Series {
  const key = `${radix ?? ''}|${width}|${signed ? 1 : 0}|${n}`
  const hit = cache.get(values)
  if (hit && hit.key === key) return hit.s
  const v = new Float64Array(n)
  const nk = new Uint8Array(n)
  const memo = new Map<string, number>()
  const last = values[values.length - 1] ?? '0'
  for (let i = 0; i < n; i += 1) {
    const t = values[i] ?? last
    let x = memo.get(t)
    if (x === undefined) {
      const r = numericOf(t, radix, width, signed)
      x = r === null ? NaN : r
      if (memo.size < 4096) memo.set(t, x)
    }
    v[i] = x
    if (x !== x) nk[i] = t === 'z' ? 2 : 1
  }
  const s = makeSeries(v, nk)
  cache.set(values, { key, s })
  return s
}

/** A series from its numbers (NaN where none) and kinds (see Series.nk): adds the min/max pyramid. */
export function makeSeries(v: Float64Array, nk: Uint8Array): Series {
  const n = v.length
  const nb = Math.ceil(n / BLOCK)
  const bmin = new Float64Array(nb).fill(Infinity)
  const bmax = new Float64Array(nb).fill(-Infinity)
  for (let i = 0; i < n; i += 1) {
    const x = v[i]!
    if (x !== x) continue
    const b = (i / BLOCK) | 0
    if (x < bmin[b]!) bmin[b] = x
    if (x > bmax[b]!) bmax[b] = x
  }
  return { v, nk, bmin, bmax }
}

/** Min and max over slots [a, b) of a series; null when no slot has a number. */
export function seriesRange(s: Series, a: number, b: number): { min: number; max: number } | null {
  let lo = Infinity
  let hi = -Infinity
  const n = s.v.length
  a = Math.max(0, a)
  b = Math.min(n, b)
  let i = a
  while (i < b) {
    if (i % BLOCK === 0 && i + BLOCK <= b) {
      const k = i / BLOCK
      if (s.bmin[k]! < lo) lo = s.bmin[k]!
      if (s.bmax[k]! > hi) hi = s.bmax[k]!
      i += BLOCK
    } else {
      const x = s.v[i]!
      if (x === x) {
        if (x < lo) lo = x
        if (x > hi) hi = x
      }
      i += 1
    }
  }
  return lo <= hi ? { min: lo, max: hi } : null
}

/** The scale (min, max) a chart uses. A flat series gets a symmetric span so the line sits in the middle. */
export function chartRange(series: Series | NumSeries, scale: AnalogScale, a: number, b: number): { min: number; max: number; flat?: boolean } | null {
  const s = asNum(series)
  const r = scale === 'all' ? s.range(0, s.n) : (s.range(a, b) ?? s.range(0, s.n))
  if (!r) return null
  return r.min === r.max ? { min: r.min - 1, max: r.max + 1, flat: true } : r
}

export function asNum(s: Series | NumSeries): NumSeries {
  return 'range' in s ? s : docNumeric(s)
}

const numCache = new WeakMap<Series, { xs: Int32Array; zs: Int32Array }>()

/** A diagram row's numbers as a NumSeries. */
export function docNumeric(s: Series): NumSeries {
  const n = s.v.length
  const counts = () => {
    let c = numCache.get(s)
    if (!c) {
      const xs = new Int32Array(n + 1)
      const zs = new Int32Array(n + 1)
      for (let i = 0; i < n; i += 1) {
        xs[i + 1] = xs[i]! + (s.nk[i] === 1 ? 1 : 0)
        zs[i + 1] = zs[i]! + (s.nk[i] === 2 ? 1 : 0)
      }
      c = { xs, zs }
      numCache.set(s, c)
    }
    return c
  }
  return {
    n,
    at: (i) => s.v[i]!,
    range: (a, b) => seriesRange(s, a, b),
    xs: (a, b) => counts().xs[b]! - counts().xs[a]!,
    zs: (a, b) => counts().zs[b]! - counts().zs[a]!,
  }
}

/**
 * The chart of a bus row for a render window [x0, x1] (content px): its series and scale. The editor, its axis
 * labels and the export all ask this, so they agree. `visible` means the render window (screen plus a margin).
 */
export function rowChart(row: SignalRow, slots: number, slotW: number, x0: number, x1: number, numeric?: NumSeries): { spec: AnalogSpec; s: NumSeries; range: { min: number; max: number; flat?: boolean } | null; a: number; b: number } | null {
  const spec = analogOf(row)
  if (!spec) return null
  const s = numeric ?? docNumeric(seriesOf(row.values, row.radix, row.width, spec.signed === true, slots))
  const [a, b] = slotWindow(x0, x1, slotW, slots, 1)
  return { spec, s, range: chartRange(s, spec.scale, a, b), a, b }
}

/** y for a value: max at `top`, min at `bottom`. */
export function yOfValue(v: number, r: { min: number; max: number }, top: number, bottom: number): number {
  return bottom - ((v - r.min) / (r.max - r.min)) * (bottom - top)
}

export function formatAxis(v: number, radix: Radix | undefined, width: number, signed: boolean): string {
  if (signed || radix === 'dec' || radix === undefined) return String(v)
  const n = BigInt(Math.max(0, Math.round(v)))
  const w = Math.max(1, Math.round(width))
  if (radix === 'hex') return `0x${n.toString(16).toUpperCase().padStart(Math.ceil(w / 4), '0')}`
  return `0b${n.toString(2).padStart(w, '0')}`
}

/* ── shapes ────────────────────────────────────────────────────────── */

const f = (n: number) => Math.round(n * 100) / 100

export interface AnalogShape {
  /** the chart line */
  d: string
  /** X stretches as boxes (filled red band) */
  xBand: string
  /** Z stretches as a middle line (amber) */
  zLine: string
  range: { min: number; max: number } | null
}

export interface AnalogArgs {
  mode: AnalogMode
  range: { min: number; max: number } | null
  top: number
  bottom: number
}

/**
 * Detail mode: the chart for the slots of one row slice. `values` are the slice's values (slot 0 at x = 0),
 * `s` its numeric series (same length), `breaks` explicit segment starts. Every segment is one cell of
 * `slotW * length` pixels.
 */
export function analogDetail(values: readonly Value[], s: { v: ArrayLike<number> }, slotW: number, a: AnalogArgs, breaks?: readonly number[]): AnalogShape {
  const { range, top, bottom } = a
  if (!range) return { d: '', xBand: '', zLine: '', range }
  const mid = (top + bottom) / 2
  const parts: string[] = []
  const xs: string[] = []
  const zs: string[] = []
  const br = breaks && breaks.length ? new Set(breaks) : null
  const n = values.length
  // segments
  const seg: { s: number; e: number; v: number; text: Value }[] = []
  for (let i = 0; i < n; i += 1) {
    const last = seg[seg.length - 1]
    if (last && values[last.s] === values[i] && !(br && br.has(i))) last.e = i + 1
    else seg.push({ s: i, e: i + 1, v: s.v[i]!, text: values[i]! })
  }
  let pen: { x: number; y: number } | null = null
  const y = (v: number) => yOfValue(v, range, top, bottom)
  seg.forEach((g, k) => {
    const x0 = g.s * slotW
    const x1 = g.e * slotW
    if (g.v !== g.v) {
      pen = null
      if (g.text === 'z') zs.push(`M${f(x0)} ${f(mid)}H${f(x1)}`)
      else xs.push(`M${f(x0)} ${f(top)}H${f(x1)}V${f(bottom)}H${f(x0)}Z`)
      return
    }
    const yy = y(g.v)
    if (a.mode === 'step') {
      if (pen && pen.x === x0) parts.push(`L${f(x0)} ${f(yy)}`)
      else parts.push(`M${f(x0)} ${f(yy)}`)
      parts.push(`H${f(x1)}`)
      pen = { x: x1, y: yy }
    } else {
      // interpolated: a point at the start of every segment, joined by straight lines; the last segment is flat
      const next = seg[k + 1]
      if (pen && pen.x === x0) parts.push(`L${f(x0)} ${f(yy)}`)
      else parts.push(`M${f(x0)} ${f(yy)}`)
      if (next && next.v === next.v) pen = { x: x1, y: yy }
      else {
        parts.push(`H${f(x1)}`)
        pen = null
      }
      if (!next) pen = null
    }
  })
  return { d: parts.join(''), xBand: xs.join(''), zLine: zs.join(''), range }
}

/**
 * Summary mode: one min..max bar per cell on the fixed grid, joined by a line through the cell centres, so a
 * counter that sweeps shows as a saw and a spike never disappears. Cells are [k*cell, (k+1)*cell) slots; the x of
 * cell k is relative to k0.
 */
export function analogSummary(series: Series | NumSeries, a: AnalogArgs, k0: number, k1: number, cell: number, slotW: number, n: number): AnalogShape {
  const s = asNum(series)
  const { range, top, bottom } = a
  if (!range) return { d: '', xBand: '', zLine: '', range }
  const mid = (top + bottom) / 2
  const parts: string[] = []
  const xs: string[] = []
  const zs: string[] = []
  const cw = cell * slotW
  const y = (v: number) => yOfValue(v, range, top, bottom)
  let lastY: number | null = null
  let lastX = 0
  let xRun = -1
  let zRun = -1
  const flushX = (k: number) => {
    if (xRun >= 0) xs.push(`M${f((xRun - k0) * cw)} ${f(top)}H${f((k - k0) * cw)}V${f(bottom)}H${f((xRun - k0) * cw)}Z`)
    xRun = -1
  }
  const flushZ = (k: number) => {
    if (zRun >= 0) zs.push(`M${f((zRun - k0) * cw)} ${f(mid)}H${f((k - k0) * cw)}`)
    zRun = -1
  }
  const end = Math.min(k1, Math.ceil(n / cell))
  for (let k = k0; k < end; k += 1) {
    const sa = k * cell
    const sb = Math.min(n, sa + cell)
    if (sb <= sa) break
    const r = s.range(sa, sb)
    const xc = s.xs(sa, sb)
    const zc = s.zs(sa, sb)
    // any X in the cell shows the red band; a cell that is only Z shows the amber line
    if (xc > 0) {
      if (xRun < 0) xRun = k
    } else flushX(k)
    if (xc === 0 && zc > 0) {
      if (zRun < 0) zRun = k
    } else flushZ(k)
    if (r) {
      const x = f((k - k0) * cw + cw / 2)
      const yl = y(r.min)
      const yh = y(r.max)
      if (yh !== yl) parts.push(`M${x} ${f(yh)}V${f(yl)}`)
      const lastV = s.at(sb - 1)
      const ym = y(lastV === lastV ? lastV : r.max)
      if (lastY !== null) parts.push(`M${lastX} ${f(lastY)}L${x} ${f(ym)}`)
      else parts.push(`M${f((k - k0) * cw)} ${f(ym)}H${x}`)
      lastY = ym
      lastX = x
    } else lastY = null
  }
  flushX(end)
  flushZ(end)
  return { d: parts.join(''), xBand: xs.join(''), zLine: zs.join(''), range }
}

/* ── document edits ────────────────────────────────────────────────── */

export function normalizeAnalog(a: Partial<AnalogSpec> | null | undefined): AnalogSpec | null {
  if (!a) return null
  const h = Math.round(Number(a.height ?? 1))
  return {
    mode: a.mode === 'interp' ? 'interp' : 'step',
    scale: a.scale === 'all' ? 'all' : 'visible',
    height: h === 2 || h === 3 || h === 4 ? h : 1,
    ...(a.signed ? { signed: true } : {}),
  }
}

/** Turn the analog view on (with the given changes), change it, or off (`null`). Only bus rows can have it. */
export function setRowAnalog(doc: WaveDoc, rowId: string, patch: Partial<AnalogSpec> | null): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (row.kind !== 'bus') return row
    if (patch === null) {
      if (!row.analog) return row
      const { analog: _drop, ...rest } = row
      return rest
    }
    const next = normalizeAnalog({ ...(row.analog ?? DEFAULT_ANALOG), ...patch })!
    return JSON.stringify(next) === JSON.stringify(row.analog) ? row : { ...row, analog: next }
  })
}

/** Row color for "colour by value" and the value readout live elsewhere; this only toggles the flag. */
export function setRowColorByValue(doc: WaveDoc, rowId: string, on: boolean): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (row.kind !== 'bus' || (row.colorByValue === true) === on) return row
    if (on) return { ...row, colorByValue: true }
    const { colorByValue: _drop, ...rest } = row
    return rest
  })
}
