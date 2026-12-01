/**
 * Drawing of the overview strip, on a canvas in CSS pixels (the caller scales for the screen). Two looks:
 *  - lanes: one thin lane per row, when every lane can be at least LANE_MIN px tall (a few rows);
 *  - aggregate: a log-scaled activity band of all rows together, a strip of isolated short events, a strip of X/Z.
 * Time markers and regions go on top of either; the viewport rectangle is DOM, not canvas.
 */
import type { AggBins, RowBins } from '../core/overviewBins'

/** A lane is drawn only when it can be at least this tall (CSS px). */
export const LANE_MIN = 3
const LANE_MAX = 6
const PAD = 3
const EVENT_H = 4
const XZ_H = 3
/** The mark of an isolated short event is at least this wide (CSS px). */
export const EVENT_MIN_W = 3

export type OvMode = 'lanes' | 'aggregate'

export interface OvLayout {
  mode: OvMode
  /** lanes: top of the first lane and the pitch */
  y0: number
  rowPx: number
  /** aggregate: the heat band's top and bottom, the event strip's top, the X/Z strip's top (-1 when not drawn) */
  heatTop: number
  heatBottom: number
  eventTop: number
  xzTop: number
}

export function overviewLayout(H: number, rowCount: number, hasEvents: boolean, hasXz: boolean): OvLayout {
  const usable = Math.max(1, H - 2 * PAD)
  const rowPx = usable / Math.max(1, rowCount)
  if (rowCount > 0 && rowPx >= LANE_MIN) {
    const px = Math.min(rowPx, LANE_MAX)
    return { mode: 'lanes', y0: PAD + (usable - px * rowCount) / 2, rowPx: px, heatTop: 0, heatBottom: 0, eventTop: -1, xzTop: -1 }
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
  return { mode: 'aggregate', y0: 0, rowPx: 0, heatTop: PAD, heatBottom: Math.max(PAD + 6, bottom), eventTop, xzTop }
}

export interface OvColors {
  ink: string
  marker: string
  x: string
  z: string
  gap: string
}

export interface OvScene {
  W: number
  H: number
  rows: readonly (RowBins | null)[]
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
  const lay = overviewLayout(H, s.rows.length, hasEvents, hasXz)
  const bins = agg.bins
  const sx = W / bins

  // regions behind everything
  for (const r of s.regions) {
    const x0 = Math.max(0, r.a * W)
    const w = Math.max(1, Math.min(W, r.b * W) - x0)
    ctx.globalAlpha = 0.2
    ctx.fillStyle = r.color
    ctx.fillRect(x0, 0, w, H)
    ctx.globalAlpha = 0.75
    ctx.fillRect(x0, 0, w, 2)
  }
  ctx.globalAlpha = 1

  if (lay.mode === 'lanes') {
    const laneH = Math.max(1, Math.round(lay.rowPx - (lay.rowPx > LANE_MIN ? 1 : 0)))
    s.rows.forEach((row, i) => {
      if (!row) return
      const y = Math.round(lay.y0 + i * lay.rowPx)
      ctx.fillStyle = colors.ink
      let x = 0
      while (x < bins) {
        const lv = row.level[x]!
        let e = x + 1
        while (e < bins && row.level[e] === lv) e += 1
        if (lv > 0) {
          ctx.globalAlpha = lv === 1 ? 0.5 : 0.95
          ctx.fillRect(x * sx, y, (e - x) * sx, laneH)
        }
        x = e
      }
      // X and Z over the lane, then the short events as bars that stand out from the lane
      for (const [bit, color] of [[1, colors.x], [2, colors.z]] as const) {
        ctx.fillStyle = color
        ctx.globalAlpha = 0.9
        for (let k = 0; k < bins; k += 1) {
          if (!(row.xz[k]! & bit)) continue
          let e = k + 1
          while (e < bins && row.xz[e]! & bit) e += 1
          ctx.fillRect(k * sx, y, Math.max(1, (e - k) * sx), laneH)
          k = e
        }
      }
      ctx.fillStyle = colors.ink
      ctx.globalAlpha = 1
      for (let k = 0; k < bins; k += 1) {
        const w = row.ev[k]!
        if (w > 0) {
          const ww = Math.max(EVENT_MIN_W, w * sx)
          ctx.fillRect(Math.max(0, Math.min(W - ww, (k + w / 2) * sx - ww / 2)), y, ww, laneH)
        }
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
      ctx.fillRect(x, Math.round(lay.y0 + g.row * lay.rowPx), 1, Math.max(1, Math.round(lay.rowPx)))
    }
  }
  // time markers
  ctx.fillStyle = colors.marker
  for (const m of s.markers) ctx.fillRect(Math.min(W - 1, Math.round(m * W)), 0, 1, H)
  ctx.globalAlpha = 1
  return lay
}
