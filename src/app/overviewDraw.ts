/**
 * Drawing of the overview strip, on a canvas in CSS pixels (the caller scales for the screen). Two looks:
 *  - lanes: one thin lane per row, when every lane can be at least LANE_MIN px tall (a few rows);
 *  - aggregate: a log-scaled activity band of all rows together, a strip of isolated short events, a strip of X/Z.
 * Time markers and regions go on top of either; the viewport rectangle is DOM, not canvas.
 */
import type { AggBins, RowBins } from '../core/overviewBins'

/** A lane is drawn only when it can be at least this tall (CSS px). */
export const LANE_MIN = 3
const LANE_MAX = 18
/** Gap between two lanes. */
const LANE_GAP = 1
/** A divider row takes this share of a normal lane's height. */
export const DIVIDER_WEIGHT = 0.4
const PAD = 3
const EVENT_H = 4
const XZ_H = 3
/** The mark of an isolated short event (and of X/Z) is at least this wide (CSS px). */
export const EVENT_MIN_W = 3

export type OvMode = 'lanes' | 'aggregate'

export interface OvLayout {
  mode: OvMode
  /** lanes: top of the first lane and the pitch of a normal lane */
  y0: number
  rowPx: number
  /** lanes: top and height (including the gap) of every row */
  ys: readonly number[]
  hs: readonly number[]
  /** aggregate: the heat band's top and bottom, the event strip's top, the X/Z strip's top (-1 when not drawn) */
  heatTop: number
  heatBottom: number
  eventTop: number
  xzTop: number
}

/** `weights`: the share of each row (1 for a signal, DIVIDER_WEIGHT for a divider); default all 1. */
export function overviewLayout(H: number, rowCount: number, hasEvents: boolean, hasXz: boolean, weights?: readonly number[]): OvLayout {
  const usable = Math.max(1, H - 2 * PAD)
  const w = weights && weights.length === rowCount ? weights : Array.from({ length: rowCount }, () => 1)
  const sum = w.reduce((a, b) => a + b, 0)
  const rowPx = usable / Math.max(1, sum)
  if (rowCount > 0 && rowPx >= LANE_MIN) {
    const px = Math.min(rowPx, LANE_MAX)
    const y0 = PAD + (usable - px * sum) / 2
    const ys: number[] = []
    const hs: number[] = []
    let y = y0
    for (const k of w) {
      ys.push(y)
      hs.push(px * k)
      y += px * k
    }
    return { mode: 'lanes', y0, rowPx: px, ys, hs, heatTop: 0, heatBottom: 0, eventTop: -1, xzTop: -1 }
  }
  const gap = 1
  let bottom = PAD + usable
  let xzTop = -1
  let eventTop = -1
  if (hasXz) {
    xzTop = bottom - XZ_H
    bottom = xzTop - gap
  }
  if (hasEvents) {
    eventTop = bottom - EVENT_H
    bottom = eventTop - gap
  }
  return { mode: 'aggregate', y0: 0, rowPx: 0, ys: [], hs: [], heatTop: PAD, heatBottom: Math.max(PAD + 6, bottom), eventTop, xzTop }
}

export interface OvColors {
  ink: string
  marker: string
  x: string
  z: string
  gap: string
  divider: string
}

/** What a lane is drawn as: its row kind, its colour and (dividers) its line style. */
export interface OvRowMeta {
  kind: 'bit' | 'bus' | 'text' | 'clock' | 'divider'
  color: string
  style?: string
}

export interface OvScene {
  W: number
  H: number
  rows: readonly (RowBins | null)[]
  meta?: readonly OvRowMeta[]
  agg: AggBins
  colors: OvColors
  /** regions as fractions of the whole time, with their colour */
  regions: readonly { a: number; b: number; color: string }[]
  /** markers as fractions */
  markers: readonly number[]
  /** gap marks: fraction, and the row index (null: the whole domain) */
  gaps: readonly { f: number; row: number | null }[]
}

export function hasAny(a: Uint16Array): boolean {
  for (let i = 0; i < a.length; i += 1) if (a[i]! > 0) return true
  return false
}

export function drawOverview(ctx: CanvasRenderingContext2D, s: OvScene): OvLayout {
  const { W, H, agg, colors } = s
  ctx.clearRect(0, 0, W, H)
  const hasEvents = hasAny(agg.events)
  const hasXz = hasAny(agg.xRows) || hasAny(agg.zRows)
  const weights = s.meta ? s.meta.map((m) => (m.kind === 'divider' ? DIVIDER_WEIGHT : 1)) : undefined
  const lay = overviewLayout(H, s.rows.length, hasEvents, hasXz, weights)
  const bins = agg.bins
  const sx = W / bins

  // regions behind everything
  for (const r of s.regions) {
    const x0 = Math.max(0, r.a * W)
    const w = Math.max(1, Math.min(W, r.b * W) - x0)
    ctx.globalAlpha = 0.26
    ctx.fillStyle = r.color
    ctx.fillRect(x0, 0, w, H)
    ctx.globalAlpha = 0.75
    ctx.fillRect(x0, 0, w, 3)
  }
  ctx.globalAlpha = 1

  if (lay.mode === 'lanes') {
    s.rows.forEach((row, i) => {
      const m = s.meta?.[i] ?? { kind: 'bit' as const, color: colors.ink }
      const y = Math.round(lay.ys[i]!)
      const full = Math.max(1, Math.round(lay.ys[i]! + lay.hs[i]!) - y)
      if (m.kind === 'divider') {
        drawDivider(ctx, W, y, full, m.style, colors.divider)
        return
      }
      const h = Math.max(1, full - (full > LANE_MIN ? LANE_GAP : 0))
      if (!row) {
        ctx.fillStyle = m.color
        ctx.globalAlpha = 0.4
        ctx.fillRect(0, y + h - 1, W, 1)
        ctx.globalAlpha = 1
        return
      }
      if (m.kind === 'bus' || m.kind === 'text') drawBusLane(ctx, row, m, y, h, sx, W)
      else drawBitLane(ctx, row, m, y, h, sx, W)
      drawXz(ctx, row, y, h, sx, W, colors)
    })
  } else {
    const heatH = lay.heatBottom - lay.heatTop
    ctx.fillStyle = colors.ink
    for (let i = 0; i < bins; i += 1) {
      const v = agg.heat[i]!
      if (v <= 0) continue
      const h = Math.max(1.5, v * heatH)
      ctx.globalAlpha = 0.4 + 0.5 * v
      ctx.fillRect(i * sx, lay.heatBottom - h, Math.max(1, sx), h)
    }
    ctx.globalAlpha = 1
    if (lay.eventTop >= 0) {
      ctx.fillStyle = colors.ink
      for (let i = 0; i < bins; i += 1) {
        const w = agg.eventW[i]!
        if (agg.events[i]! === 0) continue
        const ww = Math.max(EVENT_MIN_W, w * sx)
        ctx.fillRect(Math.max(0, Math.min(W - ww, (i + w / 2) * sx - ww / 2)), lay.eventTop, ww, EVENT_H)
      }
    }
    if (lay.xzTop >= 0) {
      for (let i = 0; i < bins; i += 1) {
        const isX = agg.xRows[i]! > 0
        if (!isX && agg.zRows[i]! === 0) continue
        let e = i + 1
        while (e < bins && (agg.xRows[e]! > 0) === isX && (isX || agg.zRows[e]! > 0)) e += 1
        ctx.fillStyle = isX ? colors.x : colors.z
        ctx.fillRect(i * sx, lay.xzTop, Math.max(2, (e - i) * sx), XZ_H)
        i = e - 1
      }
    }
  }

  // gap marks: a short tick at the top and bottom for a whole-domain gap, a tick across the lane for a row gap
  ctx.fillStyle = colors.gap
  const seen = new Set<number>()
  for (const g of s.gaps) {
    const x = Math.min(W - 1, Math.round(g.f * W))
    if (g.row === null) {
      if (seen.has(x)) continue
      seen.add(x)
      ctx.fillRect(x, 0, 1, 3)
      ctx.fillRect(x, H - 3, 1, 3)
    } else if (lay.mode === 'lanes') {
      ctx.fillRect(x, Math.round(lay.ys[g.row]!), 1, Math.max(1, Math.round(lay.hs[g.row]!)))
    }
  }
  // time markers
  ctx.fillStyle = colors.marker
  for (const m of s.markers) {
    const x = Math.min(W - 2, Math.round(m * W))
    ctx.fillRect(x, 0, 2, H)
    ctx.fillRect(x - 2, 0, 6, 3)
  }
  ctx.globalAlpha = 1
  return lay
}

/** A mark at bin range [a, b) that is at least EVENT_MIN_W wide, kept inside the strip. */
function markRect(ctx: CanvasRenderingContext2D, a: number, b: number, sx: number, W: number, y: number, h: number): void {
  const w = Math.max(EVENT_MIN_W, (b - a) * sx)
  const x = Math.max(0, Math.min(W - w, ((a + b) / 2) * sx - w / 2))
  ctx.fillRect(x, y, w, h)
}

function drawDivider(ctx: CanvasRenderingContext2D, W: number, y: number, h: number, style: string | undefined, color: string): void {
  if (style === 'blank') return
  const thick = style === 'thick' ? 2 : 1
  const ly = y + Math.floor((h - thick) / 2)
  ctx.fillStyle = color
  ctx.globalAlpha = 0.9
  if (style === 'dashed' || style === 'dotted') {
    const dash = style === 'dashed' ? 6 : 1.5
    const step = style === 'dashed' ? 9 : 3.5
    for (let x = 0; x < W; x += step) ctx.fillRect(x, ly, Math.min(dash, W - x), 1)
  } else {
    ctx.fillRect(0, ly, W, thick)
    if (style === 'double' && h >= 4) ctx.fillRect(0, ly + 2, W, 1)
  }
  ctx.globalAlpha = 1
}

/**
 * 1-bit and clock lanes. High is a filled block, low a thin baseline. A part with a pulse is drawn as high at least
 * EVENT_MIN_W wide. Busy parts (and clock rows) are one flat band instead of every edge.
 */
function drawBitLane(ctx: CanvasRenderingContext2D, row: RowBins, m: OvRowMeta, y: number, h: number, sx: number, W: number): void {
  const bins = row.bins
  const bt = h >= 8 ? 2 : 1
  const blockH = Math.max(1, h - bt)
  ctx.fillStyle = m.color
  // the baseline
  ctx.globalAlpha = 0.55
  ctx.fillRect(0, y + h - bt, W, bt)
  if (m.kind === 'clock' || row.dense) {
    // a flat band over the stretches where it toggles
    const bandH = Math.max(2, Math.round(blockH * (m.kind === 'clock' ? 0.45 : 0.8)))
    const by = y + Math.round((blockH - bandH) / 2)
    ctx.globalAlpha = m.kind === 'clock' ? 0.6 : 0.7
    for (let i = 0; i < bins; i += 1) {
      if (row.counts[i]! === 0) continue
      let e = i + 1
      while (e < bins && row.counts[e]! > 0) e += 1
      ctx.fillRect(i * sx, by, (e - i) * sx, bandH)
      i = e
    }
    ctx.globalAlpha = 1
    return
  }
  // busy parts of a row that is otherwise calm: a solid band
  ctx.globalAlpha = 0.6
  for (let i = 0; i < bins; i += 1) {
    if (row.level[i]! < 2) continue
    let e = i + 1
    while (e < bins && row.level[e]! === 2) e += 1
    ctx.fillRect(i * sx, y, (e - i) * sx, blockH)
    i = e
  }
  // high, and parts with both levels (a pulse)
  ctx.globalAlpha = 0.95
  for (let i = 0; i < bins; i += 1) {
    if (row.hi[i]! === 0 || row.level[i]! === 2) continue
    let e = i + 1
    while (e < bins && row.hi[e]! > 0 && row.level[e]! < 2) e += 1
    markRect(ctx, i, e, sx, W, y, blockH)
    i = e
  }
  ctx.globalAlpha = 1
}

/** Bus and text lanes: a tick at every value change, the segments between them filled in two alternating strengths. */
function drawBusLane(ctx: CanvasRenderingContext2D, row: RowBins, m: OvRowMeta, y: number, h: number, sx: number, W: number): void {
  const bins = row.bins
  const text = m.kind === 'text'
  const alphas = text ? [0.2, 0.38] : [0.32, 0.6]
  const fillY = h >= 6 ? y + 1 : y
  const fillH = h >= 6 ? h - 2 : h
  ctx.fillStyle = m.color
  const fill = (a: number, b: number, k: number) => {
    if (b <= a) return
    ctx.globalAlpha = alphas[k % 2]!
    ctx.fillRect(a * sx, fillY, (b - a) * sx, fillH)
  }
  let segStart = 0
  let k = 0
  for (let i = 0; i < bins; i += 1) {
    if (row.counts[i]! === 0) continue
    if (row.level[i]! === 2) {
      // many changes in a part: one solid band, no ticks
      let e = i + 1
      while (e < bins && row.level[e]! === 2) e += 1
      fill(segStart, i, k)
      ctx.globalAlpha = 0.85
      ctx.fillRect(i * sx, fillY, (e - i) * sx, fillH)
      segStart = e
      k += 1
      i = e - 1
      continue
    }
    fill(segStart, i, k)
    ctx.globalAlpha = 1
    ctx.fillRect(Math.min(W - 1.5, i * sx), y, 1.5, h)
    segStart = i
    k += 1
  }
  fill(segStart, bins, k)
  ctx.globalAlpha = 1
}

/** X in red and Z in orange, drawn over the lane and widened to at least EVENT_MIN_W. */
function drawXz(ctx: CanvasRenderingContext2D, row: RowBins, y: number, h: number, sx: number, W: number, colors: OvColors): void {
  const bins = row.bins
  for (const [bit, color] of [[1, colors.x], [2, colors.z]] as const) {
    ctx.fillStyle = color
    ctx.globalAlpha = 1
    for (let k = 0; k < bins; k += 1) {
      if (!(row.xz[k]! & bit)) continue
      let e = k + 1
      while (e < bins && row.xz[e]! & bit) e += 1
      markRect(ctx, k, e, sx, W, y, h)
      k = e
    }
  }
  ctx.globalAlpha = 1
}
