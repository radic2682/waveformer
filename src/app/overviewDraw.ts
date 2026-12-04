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
      // roomy lanes get a 3 px gap, tight ones less, with a faint hairline in it
      const gap = full >= 12 ? 3 : full >= 8 ? 2 : full >= 5 ? 1 : 0
      const h = Math.max(1, full - gap)
      if (!row) {
        ctx.fillStyle = m.color
        ctx.globalAlpha = 0.4
        ctx.fillRect(0, y + h - 1, W, 1)
        ctx.globalAlpha = 1
        return
      }
      if (m.kind === 'bus' || m.kind === 'text') drawBusLane(ctx, row, m, y, h, sx)
      else if (m.kind === 'clock') drawClockLane(ctx, row, m, y, h, sx)
      else drawBitLane(ctx, row, m, y, h, sx, W)
      if (m.kind !== 'clock') drawXz(ctx, row, y, h, sx, W, colors)
      if (gap >= 2 && i < s.rows.length - 1) {
        ctx.fillStyle = colors.divider
        ctx.globalAlpha = 0.35
        ctx.fillRect(0, y + full - 1, W, 1)
        ctx.globalAlpha = 1
      }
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

/** Light diagonal hatch inside a rectangle (X). */
function hatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let k = -h; k < w; k += 4) {
    ctx.moveTo(x + k, y + h)
    ctx.lineTo(x + k + h, y)
  }
  ctx.stroke()
  ctx.restore()
}

/** Runs of bins that satisfy `at`, as [from, to) pairs. */
function runs(bins: number, at: (i: number) => boolean): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < bins; i += 1) {
    if (!at(i)) continue
    let e = i + 1
    while (e < bins && at(e)) e += 1
    out.push([i, e])
    i = e
  }
  return out
}

/**
 * 1-bit lane, a miniature of the main view: a step line in the row colour with the area under a high filled
 * lightly and the vertical edges kept. A pulse is at least EVENT_MIN_W wide. A stretch with more changes than
 * pixels is one solid band.
 */
function drawBitLane(ctx: CanvasRenderingContext2D, row: RowBins, m: OvRowMeta, y: number, h: number, sx: number, W: number): void {
  const bins = row.bins
  const top = y + 1
  const bot = y + h - 1.5
  ctx.fillStyle = m.color
  ctx.strokeStyle = m.color
  ctx.lineWidth = 1.5
  ctx.lineJoin = 'miter'
  // dense stretches first: solid band, top to bottom
  ctx.globalAlpha = 0.6
  const dense = runs(bins, (i) => row.level[i]! === 2)
  for (const [a, b] of dense) ctx.fillRect(a * sx, y, (b - a) * sx, h)
  // pieces of the step line: each piece is [x0, x1, level] with level 0 low, 1 high
  const isDense = (i: number) => row.level[i]! === 2
  type Piece = { x0: number; x1: number; hi: boolean }
  const pieces: Piece[] = []
  let i = 0
  while (i < bins) {
    if (isDense(i)) {
      i += 1
      continue
    }
    const c = row.hi[i]!
    let e = i + 1
    if (c === 1) {
      // both levels inside this part: a pulse (or a notch when it sits in a high stretch), widened
      while (e < bins && row.hi[e] === 1 && !isDense(e)) e += 1
      const w = Math.max(EVENT_MIN_W, (e - i) * sx)
      const x0 = Math.max(0, Math.min(W - w, ((i + e) / 2) * sx - w / 2))
      const inHigh = i > 0 && row.hi[i - 1] === 2 && e < bins && row.hi[e] === 2
      pieces.push({ x0, x1: x0 + w, hi: !inHigh })
    } else {
      while (e < bins && row.hi[e] === c && !isDense(e)) e += 1
      pieces.push({ x0: i * sx, x1: e * sx, hi: c === 2 })
    }
    i = e
  }
  // fill under the highs, then the line
  ctx.globalAlpha = 0.35
  for (const p of pieces) if (p.hi) ctx.fillRect(p.x0, top, Math.max(1, p.x1 - p.x0), bot - top)
  ctx.globalAlpha = 1
  ctx.beginPath()
  let px = -1
  let py = 0
  for (const p of pieces) {
    const yy = p.hi ? top : bot
    if (px < 0) ctx.moveTo(Math.max(0, p.x0), yy)
    else if (p.x0 > px + 0.5) {
      // a gap (dense band between): lift the pen
      ctx.moveTo(p.x0, yy)
    } else {
      ctx.lineTo(p.x0, py)
      ctx.lineTo(p.x0, yy)
    }
    ctx.lineTo(p.x1, yy)
    px = p.x1
    py = yy
  }
  ctx.stroke()
}

/** Clock lane: a thin flat band in the clock colour, no edges. */
function drawClockLane(ctx: CanvasRenderingContext2D, row: RowBins, m: OvRowMeta, y: number, h: number, sx: number): void {
  const bandH = Math.max(3, Math.round(h * 0.4))
  ctx.fillStyle = m.color
  ctx.globalAlpha = 0.3
  const by = y + Math.round((h - bandH) / 2)
  for (const [a, b] of runs(row.bins, (i) => row.counts[i]! > 0)) ctx.fillRect(a * sx, by, (b - a) * sx, bandH)
  ctx.globalAlpha = 1
}

/**
 * Bus and text lane: one outline per segment (hexagon for a bus, box for text) with a light fill, so the changes
 * read as crossings. Segments narrower than BUS_MIN_W merge into a solid band.
 */
const BUS_MIN_W = 4
function drawBusLane(ctx: CanvasRenderingContext2D, row: RowBins, m: OvRowMeta, y: number, h: number, sx: number): void {
  const bins = row.bins
  const text = m.kind === 'text'
  const top = y + 1
  const bot = y + h - 1
  const mid = (top + bot) / 2
  // segment starts: a part with a change starts a new one
  const starts: number[] = [0]
  for (let i = 1; i < bins; i += 1) if (row.counts[i]! > 0) starts.push(i)
  const bounds = starts.map((s, k) => [s, k + 1 < starts.length ? starts[k + 1]! : bins] as const)
  ctx.fillStyle = m.color
  ctx.strokeStyle = m.color
  ctx.lineWidth = 1.25
  ctx.lineJoin = 'round'
  let k = 0
  while (k < bounds.length) {
    const [a, b] = bounds[k]!
    const w = (b - a) * sx
    if (w < BUS_MIN_W || row.level[a]! === 2) {
      // a run of narrow or busy segments: one solid band
      let e = k + 1
      while (e < bounds.length && ((bounds[e]![1] - bounds[e]![0]) * sx < BUS_MIN_W || row.level[bounds[e]![0]]! === 2)) e += 1
      ctx.globalAlpha = 0.6
      ctx.fillRect(a * sx, top, (bounds[e - 1]![1] - a) * sx, bot - top)
      ctx.globalAlpha = 1
      k = e
      continue
    }
    const x0 = a * sx + 0.5
    const x1 = b * sx - 0.5
    const s = text ? 0 : Math.min(3, (x1 - x0) / 3)
    ctx.beginPath()
    ctx.moveTo(x0, mid)
    ctx.lineTo(x0 + s, top)
    ctx.lineTo(x1 - s, top)
    ctx.lineTo(x1, mid)
    ctx.lineTo(x1 - s, bot)
    ctx.lineTo(x0 + s, bot)
    ctx.closePath()
    if (text) {
      ctx.beginPath()
      ctx.rect(x0, top, x1 - x0, bot - top)
    }
    ctx.globalAlpha = 0.16
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.stroke()
    k += 1
  }
}

/** X in red (hatched fill) and Z as an orange mid-line, over the lane and widened to at least EVENT_MIN_W. */
function drawXz(ctx: CanvasRenderingContext2D, row: RowBins, y: number, h: number, sx: number, W: number, colors: OvColors): void {
  const bins = row.bins
  for (const [a, b] of runs(bins, (i) => (row.xz[i]! & 1) !== 0)) {
    const w = Math.max(EVENT_MIN_W, (b - a) * sx)
    const x = Math.max(0, Math.min(W - w, ((a + b) / 2) * sx - w / 2))
    ctx.fillStyle = colors.x
    ctx.globalAlpha = 0.5
    ctx.fillRect(x, y, w, h)
    ctx.globalAlpha = 1
    hatch(ctx, x, y, w, h, colors.x)
    ctx.strokeStyle = colors.x
    ctx.lineWidth = 1.25
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  }
  for (const [a, b] of runs(bins, (i) => (row.xz[i]! & 2) !== 0)) {
    const w = Math.max(EVENT_MIN_W, (b - a) * sx)
    const x = Math.max(0, Math.min(W - w, ((a + b) / 2) * sx - w / 2))
    ctx.fillStyle = colors.z
    ctx.fillRect(x, Math.round(y + h / 2 - 1), w, 2.5)
    ctx.fillRect(x, y + 1, 1.5, h - 2)
    ctx.fillRect(x + w - 1.5, y + 1, 1.5, h - 2)
  }
  ctx.globalAlpha = 1
}
