/**
 * 파형을 <canvas> 에 그린다. 변화마다 객체를 만들지 않고, 보이는 시간 창 안의 변화만
 * 이진 탐색으로 골라 열(픽셀 한 칸) 단위로 묶어 그린다(query.ts 의 lodGroups).
 * 좌표는 CSS 픽셀이고 devicePixelRatio 는 setTransform 으로 맞춘다.
 *
 * 편집 화면과 같은 그림으로 보이게, 행 높이·파형 높이(swing)·글자 크기·선 굵기·버스 육각형은
 * 편집 화면(core/geometry, core/typography, WaveWindow)의 값을 그대로 쓴다.
 */
import type { TrackData } from './types'
import { type Groups, type VecRadix, formatReal, formatVector, indexAt, lodGroups, makeGroups, upperBound } from './query'
import { dutyBetween, trackSeries, trackXz, vecKind } from './series'
import { visibleRows } from './rowlayout'
import { analogBox, chartRange, formatAxis, seriesRange, yOfValue } from '../core/analog'
import { periodicHalf, formatFrequency } from '../core/density'
import { type AnalogSpec, type ValueMap } from '../core/model'
import { nameFor } from '../core/valuemap'
import { VALUE_LANES, valueLaneIndex } from '../core/valuecolor'
import { type View, tickStep, ticksIn, xAtTime } from './view'
import type { HighlightKey, VcdMarker, VcdRegion } from './session'
import { HIGHLIGHT_KEYS } from './session'
import { type UnitChoice, formatTime, unitFor } from './query'
import { HEADER_H, waveBox } from '../core/geometry'
import { FS, FW } from '../core/typography'

/** 눈금(머리줄)은 편집 화면의 도메인 머리줄과 같은 높이다 */
export const RULER_H = HEADER_H
/** 버스 값 글자 폭 추정(편집 화면의 fitText 와 같은 7px) */
const CHAR_W = 7

export interface Palette {
  paper: string
  wave: string
  grid: string
  gridMajor: string
  hairline: string
  text: string
  textDim: string
  accent: string
  x: string
  z: string
  chrome: string
  band: string
  hatch: string
  marker: string
  /** lane colors for color by value, in VALUE_LANES order */
  lanes: string[]
  fontUi: string
  highlight: Record<HighlightKey, string>
}

/** 현재 테마의 색을 CSS 변수에서 읽는다. 테마가 바뀔 때만 다시 부른다. */
export function readPalette(el: Element): Palette {
  const cs = getComputedStyle(el)
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback
  const highlight = {} as Record<HighlightKey, string>
  for (const k of HIGHLIGHT_KEYS) highlight[k] = v(`--vcd-hl-${k}`, '#9a6700')
  return {
    paper: v('--paper', '#fff'),
    wave: v('--wave', '#1f1f1f'),
    grid: v('--grid-line', '#e8e8e8'),
    gridMajor: v('--divider', '#d4d4d4'),
    hairline: v('--hairline', '#e1e1e1'),
    text: v('--text-strong', '#111111'),
    textDim: v('--text-dim', '#3f3f3f'),
    accent: v('--accent', '#1f7ae0'),
    x: v('--vcd-x', '#cf4a3c'),
    z: v('--vcd-z', '#b25400'),
    chrome: v('--chrome', '#f6f6f6'),
    band: v('--band', '#f6f6f6'),
    hatch: v('--hatch', '#a8a8a8'),
    marker: v('--marker', '#7a5cd6'),
    lanes: VALUE_LANES.map((name) => v(`--lane-${name}`, '#2f7be6')),
    fontUi: v('--font-ui', "'Segoe UI', system-ui, sans-serif"),
    highlight,
  }
}

export interface DrawRow {
  track: TrackData | null
  /** 불러오는 중이면 true */
  pending: boolean
  radix: VecRadix
  color: HighlightKey | null
  /** vectors only: draw as a chart */
  analog: AnalogSpec | null
  colorByValue: boolean
  map: ValueMap | undefined
}

export interface Scene {
  width: number
  height: number
  dpr: number
  view: View
  scrollTop: number
  /** 행 높이(설정의 좁게/보통/넓게) */
  rowH: number
  /** 행 윗변 y(내용 좌표). tops[n] 은 전체 높이. 그래프 행은 더 높다. */
  tops: number[]
  rows: DrawRow[]
  regions: VcdRegion[]
  markers: VcdMarker[]
  palette: Palette
  secondsPerTick: number
  selectedRegion: string | null
}

let groups: Groups = makeGroups(4096)
function groupsFor(width: number): Groups {
  const need = Math.ceil(width) + 8
  if (groups.start.length < need) groups = makeGroups(need * 2)
  return groups
}

function setup(ctx: CanvasRenderingContext2D, scene: Scene, w: number, h: number): void {
  const c = ctx.canvas
  const pw = Math.round(w * scene.dpr)
  const ph = Math.round(h * scene.dpr)
  if (c.width !== pw || c.height !== ph) {
    c.width = pw
    c.height = ph
  }
  ctx.setTransform(scene.dpr, 0, 0, scene.dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
}

const labelFont = (P: Palette) => `${FW.strong} ${FS.md}px ${P.fontUi}`
const smallFont = (P: Palette) => `${FW.normal} ${FS.sm}px ${P.fontUi}`

/** X 값에 칠하는 빗금(편집 화면의 hatch 와 같은 모양) */
const hatchCache = new Map<string, CanvasPattern | null>()
function hatchFill(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  let pat = hatchCache.get(color)
  if (pat === undefined) {
    const tile = document.createElement('canvas')
    tile.width = 8
    tile.height = 8
    const t = tile.getContext('2d')
    if (t) {
      t.strokeStyle = color
      t.lineWidth = 1
      t.beginPath()
      t.moveTo(-1, 9)
      t.lineTo(9, -1)
      t.moveTo(-1, 1)
      t.lineTo(1, -1)
      t.moveTo(7, 9)
      t.lineTo(9, 7)
      t.stroke()
    }
    pat = t ? ctx.createPattern(tile, 'repeat') : null
    hatchCache.set(color, pat)
  }
  return pat ?? color
}

/** 눈금 글자에 쓸 단위와 간격 */
export function rulerTicks(scene: Pick<Scene, 'view' | 'width' | 'secondsPerTick'>): { step: number; ticks: number[]; unit: UnitChoice } {
  const step = tickStep(scene.view.scale, 96)
  const t1 = scene.view.t0 + scene.width / scene.view.scale
  const ticks = ticksIn(scene.view.t0, t1, step)
  return { step, ticks, unit: unitFor(step * scene.secondsPerTick) }
}

/* ── 파형 층 ───────────────────────────────────────────────────────── */

export function drawWave(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { width, height, palette: P, view } = scene
  setup(ctx, scene, width, height)
  ctx.font = labelFont(P)
  ctx.textBaseline = 'alphabetic'
  const { ticks } = rulerTicks(scene)
  const t1 = view.t0 + width / view.scale

  // 행 배경 강조
  const [first, last] = visibleRows(scene.tops, scene.scrollTop, scene.scrollTop + height)
  for (let i = first; i <= last; i += 1) {
    const color = scene.rows[i]!.color
    if (!color) continue
    ctx.globalAlpha = 0.3
    ctx.fillStyle = P.highlight[color]
    ctx.fillRect(0, scene.tops[i]! - scene.scrollTop, width, scene.tops[i + 1]! - scene.tops[i]!)
  }
  ctx.globalAlpha = 1

  // 구간 띠
  for (const r of scene.regions) {
    if (r.t1 < view.t0 || r.t0 > t1) continue
    const x0 = Math.max(0, xAtTime(view, r.t0))
    const x1 = Math.min(width, xAtTime(view, r.t1))
    ctx.globalAlpha = scene.selectedRegion === r.id ? 0.32 : 0.22
    ctx.fillStyle = P.highlight[r.color]
    ctx.fillRect(x0, 0, Math.max(1, x1 - x0), height)
  }
  ctx.globalAlpha = 1

  // 세로 격자
  ctx.beginPath()
  ctx.strokeStyle = P.grid
  ctx.lineWidth = 1
  for (const t of ticks) {
    const x = Math.round(xAtTime(view, t)) + 0.5
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
  }
  ctx.stroke()

  for (let i = first; i <= last; i += 1) {
    const row = scene.rows[i]!
    const y0 = scene.tops[i]! - scene.scrollTop
    const h = scene.tops[i + 1]! - scene.tops[i]!
    if (!row.track) {
      if (row.pending) drawPending(ctx, scene, y0, h)
      continue
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, y0, width, h)
    ctx.clip()
    if (row.track.kind === 'bit') drawBitRow(ctx, scene, row.track, y0, h)
    else if (row.track.kind === 'vec') {
      if (row.analog) drawVecAnalog(ctx, scene, row, row.track, y0, h)
      else drawVecRow(ctx, scene, row, row.track, y0, h)
    } else drawRealRow(ctx, scene, row.track, y0, h)
    ctx.restore()
  }

  // 구간 이름: 구간 윗자리에 작은 딱지로
  ctx.font = smallFont(P)
  for (const r of scene.regions) {
    if (!r.label || r.t1 < view.t0 || r.t0 > t1) continue
    const x0 = Math.max(0, xAtTime(view, r.t0))
    const x1 = Math.min(width, xAtTime(view, r.t1))
    if (x1 - x0 < 34) continue
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0, 0, x1 - x0, 16)
    ctx.clip()
    const w = Math.min(x1 - x0 - 4, ctx.measureText(r.label).width + 10)
    ctx.fillStyle = P.paper
    ctx.globalAlpha = 0.85
    ctx.fillRect(x0 + 2, 2, w, 14)
    ctx.globalAlpha = 1
    ctx.fillStyle = P.text
    ctx.fillText(r.label, x0 + 7, 12.5)
    ctx.restore()
  }
}

function drawPending(ctx: CanvasRenderingContext2D, scene: Scene, y0: number, h: number): void {
  ctx.strokeStyle = scene.palette.textDim
  ctx.globalAlpha = 0.5
  ctx.setLineDash([2, 4])
  ctx.beginPath()
  ctx.moveTo(0, y0 + h / 2)
  ctx.lineTo(scene.width, y0 + h / 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.globalAlpha = 1
}

/** Is column group k dense: several changes in it, or neighbours closer than 2.5px (a fast clock or counter)? */
function denseOf(g: Groups, times: Float64Array, tL: number, scale: number): (k: number) => boolean {
  const px = (k: number) => (times[g.start[k]!]! - tL) * scale
  return (k) => g.end[k]! - g.start[k]! > 1 || (k > 0 && px(k) - px(k - 1) < 2.5) || (k + 1 < g.count && px(k + 1) - px(k) < 2.5)
}

/** A busy pixel column: more than one change inside it. */
interface Busy {
  xa: number
  xb: number
  /** change range [a, b) */
  a: number
  b: number
  col: number
}

function drawBitRow(ctx: CanvasRenderingContext2D, scene: Scene, track: TrackData, y0: number, h: number): void {
  const { view, width, palette: P } = scene
  const { times, n } = track
  const vals = track.vals!
  const { top, bottom: bot } = waveBox(y0, h, scene.rowH)
  const mid = (top + bot) / 2
  const level = (v: number) => (v === 1 ? top : v === 0 ? bot : mid)
  const tL = view.t0
  const tR = tL + width / view.scale
  const g = groupsFor(width)
  lodGroups(times, n, tL, tR, view.scale, g)
  const i0 = indexAt(times, n, tL)
  const xzp = trackXz(track)
  const line = new Path2D()
  const xLine = new Path2D()
  const zLine = new Path2D()
  const hatch = new Path2D()
  const xband = new Path2D()
  const zband = new Path2D()
  const busy: Busy[] = []
  let cur = i0 >= 0 ? vals[i0]! : -1
  let x = 0
  const seg = (xa: number, xb: number, v: number) => {
    if (v < 0 || xb <= xa) return
    if (v <= 1) {
      line.moveTo(xa, level(v))
      line.lineTo(xb, level(v))
    } else if (v === 2) {
      hatch.rect(xa, top, xb - xa, bot - top)
      xband.rect(xa, top, xb - xa, bot - top)
      xLine.moveTo(xa, top)
      xLine.lineTo(xb, top)
      xLine.moveTo(xa, bot)
      xLine.lineTo(xb, bot)
    } else {
      zband.rect(xa, top, xb - xa, bot - top)
      zLine.moveTo(xa, mid)
      zLine.lineTo(xb, mid)
    }
  }
  const dense = denseOf(g, times, tL, view.scale)
  for (let k = 0; k < g.count; k += 1) {
    const a = g.start[k]!
    const b = g.end[k]!
    const xa = (times[a]! - tL) * view.scale
    // a sliver between two dense columns is part of the band, not a level of its own
    if (!(dense(k) && xa - x < 2.5)) seg(x, xa, cur)
    if (!dense(k)) {
      const next = vals[a]!
      if (cur >= 0) {
        line.moveTo(xa, cur === 2 || next === 2 ? top : level(cur))
        line.lineTo(xa, next === 2 || cur === 2 ? bot : level(next))
      }
      cur = next
      x = xa
    } else {
      const xb = Math.max((times[b - 1]! - tL) * view.scale, xa + 1)
      busy.push({ xa, xb, a, b, col: Math.floor(xa) })
      cur = vals[b - 1]!
      x = xb
    }
  }
  seg(x, width, cur)

  // busy columns: a run of them is a duty band (or a clock band with its frequency); a lone one is a solid tick
  const clocks: { x0: number; x1: number; half: number }[] = []
  const duty = new Path2D()
  const edges = new Path2D()
  let i = 0
  while (i < busy.length) {
    let j = i
    while (j + 1 < busy.length && busy[j + 1]!.xa - busy[j]!.xb <= 1.5) j += 1
    const run = busy.slice(i, j + 1)
    if (run.length >= 3) {
      const half = periodicHalf(times, run[0]!.a, run[run.length - 1]!.b)
      if (half > 0) clocks.push({ x0: run[0]!.xa, x1: run[run.length - 1]!.xb, half })
      else {
        for (const c of run) {
          const d = dutyBetween(track, tL + c.col / view.scale, tL + (c.col + 1) / view.scale)
          const hh = Math.min(bot - top - 1.2, Math.max(1.2, d * (bot - top)))
          duty.rect(c.col, bot - hh, 1, hh)
        }
        edges.moveTo(run[0]!.xa, top)
        edges.lineTo(run[run.length - 1]!.xb, top)
        edges.moveTo(run[0]!.xa, bot)
        edges.lineTo(run[run.length - 1]!.xb, bot)
      }
    } else {
      for (const c of run) {
        ctx.globalAlpha = 0.85
        ctx.fillStyle = P.wave
        ctx.fillRect(c.xa, top, c.xb - c.xa, bot - top)
        ctx.globalAlpha = 1
      }
    }
    i = j + 1
  }
  for (const c of busy) {
    if (xzp.cx[c.b]! - xzp.cx[c.a]! > 0) xband.rect(c.xa, top, c.xb - c.xa, bot - top)
    else if (xzp.cz[c.b]! - xzp.cz[c.a]! > 0) zband.rect(c.xa, top, c.xb - c.xa, bot - top)
  }

  ctx.globalAlpha = 0.3
  ctx.fillStyle = P.x
  ctx.fill(xband)
  ctx.globalAlpha = 0.24
  ctx.fillStyle = P.z
  ctx.fill(zband)
  ctx.globalAlpha = 0.55
  ctx.fillStyle = P.wave
  ctx.fill(duty)
  ctx.globalAlpha = 1
  const swing = bot - top
  const bandH = Math.max(4, swing * 0.42)
  for (const c of clocks) {
    ctx.fillStyle = hatchFill(ctx, P.hatch)
    ctx.fillRect(c.x0, mid - bandH / 2, c.x1 - c.x0, bandH)
    ctx.strokeStyle = P.wave
    ctx.lineWidth = 1
    ctx.strokeRect(c.x0 + 0.5, mid - bandH / 2 + 0.5, c.x1 - c.x0 - 1, bandH - 1)
    if (c.x1 - c.x0 >= 64) {
      const label = formatFrequency(2 * c.half * scene.secondsPerTick)
      if (label) haloText(ctx, label, (c.x0 + c.x1) / 2, mid + 3.6, P)
    }
  }
  ctx.fillStyle = hatchFill(ctx, P.hatch)
  ctx.fill(hatch)
  ctx.lineCap = 'round'
  ctx.lineWidth = 1.6
  ctx.strokeStyle = P.wave
  ctx.stroke(line)
  ctx.stroke(edges)
  ctx.lineWidth = 1.4
  ctx.stroke(xLine)
  ctx.strokeStyle = P.z
  ctx.setLineDash([1, 3])
  ctx.stroke(zLine)
  ctx.setLineDash([])
  ctx.lineCap = 'butt'
}

/** Text with a paper-colored halo so it reads over lines. */
function haloText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, P: Palette): void {
  ctx.font = labelFont(P)
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = P.paper
  ctx.strokeText(text, x, y)
  ctx.fillStyle = P.text
  ctx.fillText(text, x, y)
  ctx.textAlign = 'start'
  ctx.lineJoin = 'miter'
}

function decKey(track: TrackData, i: number): string {
  return formatVector(track, i, 'dec')
}

function vecText(track: TrackData, i: number, radix: VecRadix, avail: number, map?: ValueMap): string | null {
  const w = track.width
  if (map) {
    const nm = nameFor(map, decKey(track, i))
    if (nm) return nm.length * CHAR_W + 8 <= avail ? nm : null
  }
  const approx = radix === 'hex' ? Math.ceil(w / 4) : radix === 'bin' ? w : Math.ceil(w * 0.302) + 1
  if (approx * CHAR_W + 8 > avail) return null
  const s = formatVector(track, i, radix)
  return s.length * CHAR_W + 8 <= avail ? s : null
}

function drawVecRow(ctx: CanvasRenderingContext2D, scene: Scene, row: DrawRow, track: TrackData, y0: number, h: number): void {
  const { view, width, palette: P } = scene
  const { radix, map } = row
  const { times, n } = track
  const { top, bottom: bot } = waveBox(y0, h, scene.rowH)
  const mid = (top + bot) / 2
  const tL = view.t0
  const tR = tL + width / view.scale
  const g = groupsFor(width)
  lodGroups(times, n, tL, tR, view.scale, g)
  const xzp = trackXz(track)
  const fill = new Path2D()
  const bad = new Path2D()
  const zLine = new Path2D()
  const thin = new Path2D()
  const ticks = new Path2D()
  const lanes: Path2D[] = VALUE_LANES.map(() => new Path2D())
  const laneUsed: boolean[] = VALUE_LANES.map(() => false)
  const texts: { x: number; s: string }[] = []
  const busy: Busy[] = []
  const seg = (xa: number, xb: number, i: number) => {
    if (i < 0 || xb <= xa) return
    const k = vecKind(track, i)
    if (k === 2) {
      zLine.moveTo(xa, mid)
      zLine.lineTo(xb, mid)
      return
    }
    const colored = row.colorByValue && k === 0
    let p = k === 1 ? bad : fill
    if (colored) {
      const li = valueLaneIndex(decKey(track, i))
      laneUsed[li] = true
      p = lanes[li]!
    }
    // 칸 끝은 뾰족한 육각형. 기울기는 편집 화면의 busSlopeOf 와 같다(칸 폭의 1/4, 최대 4px).
    const c = Math.max(0, Math.min(4, (xb - xa) / 4))
    if (xb - xa < 3) {
      // too narrow for a hexagon: a faint block and a 1px tick at the change, so no change disappears
      thin.rect(xa, top, Math.max(1, xb - xa), bot - top)
      ticks.moveTo(xa, top)
      ticks.lineTo(xa, bot)
    } else {
      p.moveTo(xa, mid)
      p.lineTo(xa + c, top)
      p.lineTo(xb - c, top)
      p.lineTo(xb, mid)
      p.lineTo(xb - c, bot)
      p.lineTo(xa + c, bot)
      p.closePath()
    }
    const s = k === 1 ? null : vecText(track, i, radix, xb - xa - 2 * c, map)
    if (s) texts.push({ x: (xa + xb) / 2, s })
  }
  let cur = indexAt(times, n, tL)
  let x = 0
  const dense = denseOf(g, times, tL, view.scale)
  for (let k = 0; k < g.count; k += 1) {
    const a = g.start[k]!
    const b = g.end[k]!
    const xa = (times[a]! - tL) * view.scale
    // a sliver between two dense columns is part of the band, not a level of its own
    if (!(dense(k) && xa - x < 2.5)) seg(x, xa, cur)
    if (!dense(k)) {
      cur = a
      x = xa
    } else {
      const xb = Math.max((times[b - 1]! - tL) * view.scale, xa + 1)
      busy.push({ xa, xb, a, b, col: Math.floor(xa) })
      cur = b - 1
      x = xb
    }
  }
  seg(x, width, cur)
  for (const c of busy) {
    const hasX = xzp.cx[c.b]! - xzp.cx[c.a]! > 0
    const hasZ = !hasX && xzp.cz[c.b]! - xzp.cz[c.a]! > 0
    ctx.globalAlpha = hasX || hasZ ? 0.6 : 0.26
    ctx.fillStyle = hasX ? P.x : hasZ ? P.z : P.wave
    ctx.fillRect(c.xa, top, c.xb - c.xa, bot - top)
    // top and bottom hairlines keep a run of busy columns reading as a band
    ctx.globalAlpha = 0.9
    ctx.fillRect(c.xa, top, c.xb - c.xa, 1.2)
    ctx.fillRect(c.xa, bot - 1.2, c.xb - c.xa, 1.2)
  }
  ctx.globalAlpha = 0.14
  ctx.fillStyle = P.wave
  ctx.fill(thin)
  ctx.globalAlpha = 1
  ctx.lineWidth = 1
  ctx.strokeStyle = P.wave
  ctx.stroke(ticks)
  ctx.lineJoin = 'round'
  ctx.lineWidth = 1.4
  ctx.globalAlpha = 0.09
  ctx.fillStyle = P.wave
  ctx.fill(fill)
  ctx.globalAlpha = 0.3
  VALUE_LANES.forEach((_, li) => {
    if (!laneUsed[li]) return
    ctx.fillStyle = P.lanes[li]!
    ctx.fill(lanes[li]!)
  })
  ctx.globalAlpha = 1
  ctx.strokeStyle = P.wave
  ctx.stroke(fill)
  VALUE_LANES.forEach((_, li) => laneUsed[li] && ctx.stroke(lanes[li]!))
  ctx.globalAlpha = 0.22
  ctx.fillStyle = P.x
  ctx.fill(bad)
  ctx.globalAlpha = 1
  ctx.fillStyle = hatchFill(ctx, P.hatch)
  ctx.fill(bad)
  ctx.stroke(bad)
  ctx.strokeStyle = P.z
  ctx.setLineDash([1, 3])
  ctx.lineWidth = 1.6
  ctx.stroke(zLine)
  ctx.setLineDash([])
  ctx.lineJoin = 'miter'
  ctx.font = labelFont(P)
  ctx.textAlign = 'center'
  ctx.fillStyle = P.text
  for (const t of texts) ctx.fillText(t.s, t.x, mid + 4.2)
  ctx.textAlign = 'start'
}

/** The chart of a vector: step or interpolated line scaled to the min..max of the visible or of all data. */
function drawVecAnalog(ctx: CanvasRenderingContext2D, scene: Scene, row: DrawRow, track: TrackData, y0: number, h: number): void {
  const spec = row.analog!
  const { view, width, palette: P } = scene
  const { times, n } = track
  const { top, bottom: bot } = analogBox(y0, h)
  const mid = (top + bot) / 2
  const s = trackSeries(track, spec.signed === true)
  const tL = view.t0
  const tR = tL + width / view.scale
  const g = groupsFor(width)
  lodGroups(times, n, tL, tR, view.scale, g)
  const iFirst = Math.max(0, indexAt(times, n, tL))
  const iLast = Math.min(n, upperBound(times, n, tR))
  const range = chartRange(s, spec.scale, iFirst, iLast)
  ctx.strokeStyle = P.grid
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, bot + 0.5)
  ctx.lineTo(width, bot + 0.5)
  ctx.stroke()
  if (!range) return
  const yOf = (v: number) => yOfValue(v, range, top, bot)
  const interp = spec.mode === 'interp'
  const path = new Path2D()
  const bars = new Path2D()
  const xband = new Path2D()
  const zline = new Path2D()
  let pen = false
  let penY = 0
  /** value in effect at time t, linearly between changes in interpolated mode */
  const valueAt = (t: number): number => {
    const i = indexAt(times, n, t)
    if (i < 0) return NaN
    const v = s.v[i]!
    if (!interp || i + 1 >= n) return v
    const w = s.v[i + 1]!
    if (v !== v || w !== w) return v
    return v + ((w - v) * (t - times[i]!)) / (times[i + 1]! - times[i]!)
  }
  const point = (px: number, v: number) => {
    if (v !== v) {
      pen = false
      return
    }
    const yy = yOf(v)
    if (pen) path.lineTo(px, yy)
    else path.moveTo(px, yy)
    pen = true
    penY = yy
  }
  /** index i holds from xa to xb: X and Z bands in both modes, the staircase in step mode */
  const hold = (xa: number, xb: number, i: number) => {
    if (i < 0 || xb <= xa) return
    const v = s.v[i]!
    if (v !== v) {
      if (s.nk[i] === 2) {
        zline.moveTo(xa, mid)
        zline.lineTo(xb, mid)
      } else xband.rect(xa, top, xb - xa, bot - top)
      pen = false
      return
    }
    if (interp) return
    const yy = yOf(v)
    if (pen) {
      path.lineTo(xa, penY)
      path.lineTo(xa, yy)
    } else path.moveTo(xa, yy)
    path.lineTo(xb, yy)
    pen = true
    penY = yy
  }
  let cur = indexAt(times, n, tL)
  let x = 0
  if (interp) point(0, valueAt(tL))
  for (let k = 0; k < g.count; k += 1) {
    const a = g.start[k]!
    const b = g.end[k]!
    const xa = (times[a]! - tL) * view.scale
    hold(x, xa, cur)
    if (b - a === 1) {
      if (interp) point(xa, s.v[a]!)
      cur = a
      x = xa
    } else {
      const xb = Math.max((times[b - 1]! - tL) * view.scale, xa + 1)
      const r = seriesRange(s, a, b)
      if (r) {
        bars.moveTo(xa, yOf(r.min))
        bars.lineTo(xa, yOf(r.max))
      }
      const stride = Math.max(1, (b - a) >> 6)
      for (let j = a; j < b; j += stride) if (s.nk[j] === 1) xband.rect(xa, top, Math.max(1, xb - xa), bot - top)
      pen = false
      cur = b - 1
      x = xb
      if (interp) point(xb, s.v[b - 1]!)
    }
  }
  hold(x, width, cur)
  const vEnd = valueAt(tR)
  if (interp && pen && vEnd === vEnd) path.lineTo(width, yOf(vEnd))
  ctx.globalAlpha = 0.3
  ctx.fillStyle = P.x
  ctx.fill(xband)
  ctx.globalAlpha = 1
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = 1.6
  ctx.strokeStyle = P.wave
  ctx.stroke(path)
  ctx.lineWidth = 1.3
  ctx.stroke(bars)
  ctx.strokeStyle = P.z
  ctx.setLineDash([1, 3])
  ctx.stroke(zline)
  ctx.setLineDash([])
  ctx.lineCap = 'butt'
  ctx.lineJoin = 'miter'
  // min and max at the left edge of the row
  ctx.font = smallFont(P)
  ctx.textAlign = 'start'
  const label = (v: number) => formatAxis(v, row.radix === 'hex' || row.radix === 'bin' ? row.radix : 'dec', track.width, spec.signed === true)
  const shown = range.flat ? [(range.min + range.max) / 2] : [range.max, range.min]
  shown.forEach((v, k) => {
    const text = label(v)
    const ty = k === 0 ? top + 8 : bot - 2
    ctx.lineWidth = 3
    ctx.strokeStyle = P.paper
    ctx.strokeText(text, 4, ty)
    ctx.fillStyle = P.textDim
    ctx.fillText(text, 4, ty)
  })
}

function drawRealRow(ctx: CanvasRenderingContext2D, scene: Scene, track: TrackData, y0: number, h: number): void {
  const { view, width, palette: P } = scene
  const { times, n } = track
  const reals = track.reals!
  const box = waveBox(y0, h, scene.rowH)
  const top = box.top
  const bot = box.bottom
  const span = track.max - track.min || 1
  const yOf = (v: number) => bot - ((v - track.min) / span) * (bot - top)
  const tL = view.t0
  const tR = tL + width / view.scale
  const g = groupsFor(width)
  lodGroups(times, n, tL, tR, view.scale, g)
  const path = new Path2D()
  const i0 = indexAt(times, n, tL)
  let cur = i0 >= 0 ? reals[i0]! : NaN
  let x = 0
  let started = false
  const texts: { x: number; s: string }[] = []
  const hold = (xa: number, xb: number, v: number) => {
    if (Number.isNaN(v) || xb <= xa) return
    if (!started) {
      path.moveTo(xa, yOf(v))
      started = true
    } else path.lineTo(xa, yOf(v))
    path.lineTo(xb, yOf(v))
    const s = formatReal(v)
    if (s.length * CHAR_W + 10 < xb - xa) texts.push({ x: (xa + xb) / 2, s })
  }
  for (let k = 0; k < g.count; k += 1) {
    const a = g.start[k]!
    const b = g.end[k]!
    const xa = (times[a]! - tL) * view.scale
    hold(x, xa, cur)
    if (b - a === 1) {
      cur = reals[a]!
      x = xa
    } else {
      // 한 열 안의 최소·최대(많으면 일부만 훑는다)
      let lo = Infinity
      let hi = -Infinity
      const stride = Math.max(1, Math.floor((b - a) / 24))
      for (let j = a; j < b; j += stride) {
        const v = reals[j]!
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      path.moveTo(xa, yOf(lo))
      path.lineTo(xa, yOf(hi))
      path.moveTo(xa, yOf(reals[b - 1]!))
      started = false
      cur = reals[b - 1]!
      x = xa + 1
    }
  }
  hold(x, width, cur)
  ctx.lineWidth = 1.6
  ctx.strokeStyle = P.wave
  ctx.stroke(path)
  ctx.font = smallFont(P)
  ctx.fillStyle = P.textDim
  ctx.textAlign = 'center'
  for (const t of texts) ctx.fillText(t.s, t.x, y0 + 12)
  ctx.textAlign = 'start'
}

/* ── 눈금자(머리줄) ────────────────────────────────────────────────── */

export interface RulerExtra {
  cursor: number | null
  hover: number | null
  /** 만드는 중인 구간 */
  draft: { t0: number; t1: number } | null
}

export function drawRuler(ctx: CanvasRenderingContext2D, scene: Scene, extra: RulerExtra): void {
  const { width, view, palette: P } = scene
  setup(ctx, scene, width, RULER_H)
  ctx.font = smallFont(P)
  ctx.textBaseline = 'alphabetic'
  // 머리줄: 도메인 머리줄과 같은 띠 바탕, 위아래 가는 선, 눈금 숫자는 눈금 오른쪽 4px
  ctx.fillStyle = P.band
  ctx.fillRect(0, 0, width, RULER_H)
  ctx.fillStyle = P.gridMajor
  ctx.fillRect(0, 0, width, 1)
  ctx.fillRect(0, RULER_H - 1, width, 1)
  const { ticks, unit } = rulerTicks(scene)
  const baseY = RULER_H - 8
  // 표지 이름은 눈금 숫자와 겹치지 않게 그 자리를 비운다
  const flags = scene.markers.map((m, i) => ({ x: xAtTime(view, m.t), label: `M${i + 1}`, w: ctx.measureText(`M${i + 1}`).width }))
  ctx.fillStyle = P.textDim
  for (const t of ticks) {
    const x = xAtTime(view, t)
    const text = formatTime(t, scene.secondsPerTick, unit)
    const tw = ctx.measureText(text).width
    if (flags.some((f) => x + 2 < f.x + 14 + f.w && x + 6 + tw > f.x - 6)) continue
    // 오른쪽 끝에서 잘릴 글자는 눈금 왼쪽에 붙여 쓰고, 그래도 안 들어가면 그리지 않는다
    if (x + 4 + tw <= width - 2) ctx.fillText(text, x + 4, baseY)
    else if (x - 4 - tw >= 2 && x <= width) ctx.fillText(text, x - 4 - tw, baseY)
  }
  // 구간 띠
  const stripY = 1
  for (const r of scene.regions) {
    const x0 = xAtTime(view, r.t0)
    const x1 = xAtTime(view, r.t1)
    if (x1 < 0 || x0 > width) continue
    const a = Math.max(0, x0)
    const w = Math.max(2, Math.min(width, x1) - a)
    ctx.fillStyle = P.highlight[r.color]
    ctx.globalAlpha = 0.95
    ctx.fillRect(a, stripY, w, 5)
    ctx.globalAlpha = 1
    if (scene.selectedRegion === r.id) {
      ctx.strokeStyle = P.accent
      ctx.lineWidth = 1.5
      ctx.strokeRect(a + 0.5, stripY + 0.5, w - 1, 4)
    }
  }
  if (extra.draft) {
    const a = xAtTime(view, Math.min(extra.draft.t0, extra.draft.t1))
    const b = xAtTime(view, Math.max(extra.draft.t0, extra.draft.t1))
    ctx.fillStyle = P.accent
    ctx.globalAlpha = 0.45
    ctx.fillRect(a, stripY, Math.max(1, b - a), 5)
    ctx.globalAlpha = 1
  }
  // 표지: 아래쪽 작은 깃발과 이름
  for (const f of flags) {
    const x = Math.round(f.x) + 0.5
    if (x < -20 || x > width + 20) continue
    ctx.fillStyle = P.marker
    ctx.beginPath()
    ctx.moveTo(x - 4, RULER_H - 9)
    ctx.lineTo(x + 4, RULER_H - 9)
    ctx.lineTo(x, RULER_H - 2)
    ctx.closePath()
    ctx.fill()
    ctx.fillText(f.label, x + 7, baseY)
  }
  // 커서: 머리줄을 채우는 작은 알약
  if (extra.cursor != null) {
    const x = Math.round(xAtTime(view, extra.cursor)) + 0.5
    if (x >= 0 && x <= width) {
      const label = formatTime(extra.cursor, scene.secondsPerTick)
      const w = ctx.measureText(label).width + 12
      const bx = Math.min(Math.max(0, x - w / 2), width - w)
      ctx.fillStyle = P.accent
      ctx.beginPath()
      ctx.roundRect(bx, 4, w, RULER_H - 9, 4)
      ctx.fill()
      ctx.fillStyle = P.paper
      ctx.textAlign = 'center'
      ctx.fillText(label, bx + w / 2, baseY)
      ctx.textAlign = 'start'
    }
  }
}

/* ── 위 층: 커서·표지·끌기 ─────────────────────────────────────────── */

export function drawOverlay(ctx: CanvasRenderingContext2D, scene: Scene, extra: RulerExtra & { regionDraft: boolean }): void {
  const { width, height, view, palette: P } = scene
  setup(ctx, scene, width, height)
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.strokeStyle = P.marker
  ctx.setLineDash([4, 3])
  for (const m of scene.markers) {
    const x = Math.round(xAtTime(view, m.t)) + 0.5
    if (x < 0 || x > width) continue
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
  }
  ctx.stroke()
  ctx.setLineDash([])
  if (extra.hover != null && extra.hover !== extra.cursor) {
    const x = Math.round(xAtTime(view, extra.hover)) + 0.5
    ctx.beginPath()
    ctx.strokeStyle = P.textDim
    ctx.globalAlpha = 0.45
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  if (extra.cursor != null) {
    const x = Math.round(xAtTime(view, extra.cursor)) + 0.5
    ctx.beginPath()
    ctx.strokeStyle = P.accent
    ctx.lineWidth = 1.5
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  if (extra.draft) {
    const a = xAtTime(view, Math.min(extra.draft.t0, extra.draft.t1))
    const b = xAtTime(view, Math.max(extra.draft.t0, extra.draft.t1))
    ctx.fillStyle = P.accent
    ctx.globalAlpha = 0.14
    ctx.fillRect(a, 0, Math.max(1, b - a), height)
    ctx.globalAlpha = 0.8
    ctx.strokeStyle = P.accent
    ctx.strokeRect(a + 0.5, 0.5, Math.max(1, b - a) - 1, height - 1)
    ctx.globalAlpha = 1
  }
}
