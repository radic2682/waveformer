/**
 * 파형을 <canvas> 에 그린다. 변화마다 객체를 만들지 않고, 보이는 시간 창 안의 변화만
 * 이진 탐색으로 골라 열(픽셀 한 칸) 단위로 묶어 그린다(query.ts 의 lodGroups).
 * 좌표는 CSS 픽셀이고 devicePixelRatio 는 setTransform 으로 맞춘다.
 */
import type { TrackData } from './types'
import { type Groups, type VecRadix, formatReal, formatVector, indexAt, lodGroups, makeGroups } from './query'
import { type View, tickStep, ticksIn, xAtTime } from './view'
import type { HighlightKey, VcdMarker, VcdRegion } from './session'
import { HIGHLIGHT_KEYS } from './session'
import { type UnitChoice, formatTime, unitFor } from './query'

export const ROW_H = 30
export const RULER_H = 44
const PAD_Y = 7
const FONT = '11px "Cascadia Mono", Consolas, monospace'
const CHAR_W = 6.6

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
  marker: string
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
    marker: v('--vcd-marker', '#e07a24'),
    highlight,
  }
}

export interface DrawRow {
  track: TrackData | null
  /** 불러오는 중이면 true */
  pending: boolean
  radix: VecRadix
  color: HighlightKey | null
}

export interface Scene {
  width: number
  height: number
  dpr: number
  view: View
  scrollTop: number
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
  ctx.font = FONT
  ctx.textBaseline = 'middle'
  const { ticks } = rulerTicks(scene)
  const t1 = view.t0 + width / view.scale

  // 행 배경 강조
  const first = Math.max(0, Math.floor(scene.scrollTop / ROW_H))
  const last = Math.min(scene.rows.length - 1, Math.floor((scene.scrollTop + height) / ROW_H))
  for (let i = first; i <= last; i += 1) {
    const color = scene.rows[i]!.color
    if (!color) continue
    ctx.globalAlpha = 0.3
    ctx.fillStyle = P.highlight[color]
    ctx.fillRect(0, i * ROW_H - scene.scrollTop, width, ROW_H)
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

  // 행 구분선
  ctx.beginPath()
  ctx.strokeStyle = P.hairline
  for (let i = first; i <= last + 1; i += 1) {
    const y = Math.round(i * ROW_H - scene.scrollTop) - 0.5
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
  }
  ctx.stroke()

  for (let i = first; i <= last; i += 1) {
    const row = scene.rows[i]!
    const y0 = i * ROW_H - scene.scrollTop
    if (!row.track) {
      if (row.pending) drawPending(ctx, scene, y0)
      continue
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, y0, width, ROW_H)
    ctx.clip()
    if (row.track.kind === 'bit') drawBitRow(ctx, scene, row.track, y0)
    else if (row.track.kind === 'vec') drawVecRow(ctx, scene, row.track, row.radix, y0)
    else drawRealRow(ctx, scene, row.track, y0)
    ctx.restore()
  }
}

function drawPending(ctx: CanvasRenderingContext2D, scene: Scene, y0: number): void {
  ctx.strokeStyle = scene.palette.textDim
  ctx.globalAlpha = 0.5
  ctx.setLineDash([2, 4])
  ctx.beginPath()
  ctx.moveTo(0, y0 + ROW_H / 2)
  ctx.lineTo(scene.width, y0 + ROW_H / 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.globalAlpha = 1
}

function drawBitRow(ctx: CanvasRenderingContext2D, scene: Scene, track: TrackData, y0: number): void {
  const { view, width, palette: P } = scene
  const { times, n } = track
  const vals = track.vals!
  const top = y0 + PAD_Y
  const bot = y0 + ROW_H - PAD_Y
  const mid = (top + bot) / 2
  const level = (v: number) => (v === 1 ? top : v === 0 ? bot : mid)
  const tL = view.t0
  const tR = tL + width / view.scale
  const g = groupsFor(width)
  lodGroups(times, n, tL, tR, view.scale, g)
  const i0 = indexAt(times, n, tL)
  const line = new Path2D()
  const xLine = new Path2D()
  const zLine = new Path2D()
  let cur = i0 >= 0 ? vals[i0]! : -1
  let x = 0
  const seg = (xa: number, xb: number, v: number) => {
    if (v < 0 || xb <= xa) return
    if (v <= 1) {
      line.moveTo(xa, level(v))
      line.lineTo(xb, level(v))
    } else if (v === 2) {
      ctx.globalAlpha = 0.18
      ctx.fillStyle = P.x
      ctx.fillRect(xa, top, xb - xa, bot - top)
      ctx.globalAlpha = 1
      xLine.moveTo(xa, top)
      xLine.lineTo(xb, top)
      xLine.moveTo(xa, bot)
      xLine.lineTo(xb, bot)
    } else {
      zLine.moveTo(xa, mid)
      zLine.lineTo(xb, mid)
    }
  }
  for (let k = 0; k < g.count; k += 1) {
    const a = g.start[k]!
    const b = g.end[k]!
    const xa = (times[a]! - tL) * view.scale
    seg(x, xa, cur)
    if (b - a === 1) {
      const next = vals[a]!
      if (cur >= 0) {
        line.moveTo(xa, cur === 2 || next === 2 ? top : level(cur))
        line.lineTo(xa, next === 2 || cur === 2 ? bot : level(next))
      }
      cur = next
      x = xa
    } else {
      const xb = Math.max((times[b - 1]! - tL) * view.scale, xa + 1)
      ctx.globalAlpha = 0.55
      ctx.fillStyle = P.wave
      ctx.fillRect(xa, top, xb - xa, bot - top)
      ctx.globalAlpha = 1
      cur = vals[b - 1]!
      x = xb
    }
  }
  seg(x, width, cur)
  ctx.lineWidth = 1.4
  ctx.strokeStyle = P.wave
  ctx.stroke(line)
  ctx.lineWidth = 1.2
  ctx.strokeStyle = P.x
  ctx.stroke(xLine)
  ctx.strokeStyle = P.z
  ctx.setLineDash([3, 3])
  ctx.stroke(zLine)
  ctx.setLineDash([])
}

function vecText(track: TrackData, i: number, radix: VecRadix, avail: number): string | null {
  const w = track.width
  const approx = radix === 'hex' ? Math.ceil(w / 4) : radix === 'bin' ? w : Math.ceil(w * 0.302) + 1
  if (approx * CHAR_W + 8 > avail) return null
  const s = formatVector(track, i, radix)
  return s.length * CHAR_W + 8 <= avail ? s : null
}

function drawVecRow(ctx: CanvasRenderingContext2D, scene: Scene, track: TrackData, radix: VecRadix, y0: number): void {
  const { view, width, palette: P } = scene
  const { times, n } = track
  const top = y0 + PAD_Y
  const bot = y0 + ROW_H - PAD_Y
  const mid = (top + bot) / 2
  const tL = view.t0
  const tR = tL + width / view.scale
  const g = groupsFor(width)
  lodGroups(times, n, tL, tR, view.scale, g)
  const line = new Path2D()
  const xLine = new Path2D()
  const hasMask = track.xz != null
  const nw = track.nw
  const isX = (i: number): boolean => {
    if (!hasMask) return false
    for (let j = 0; j < nw; j += 1) if (track.xz![i * nw + j] !== 0) return true
    return false
  }
  const texts: { x: number; s: string; bad: boolean }[] = []
  const seg = (xa: number, xb: number, i: number) => {
    if (i < 0 || xb <= xa) return
    const bad = isX(i)
    const p = bad ? xLine : line
    const c = Math.min(3, (xb - xa) / 3)
    if (xb - xa < 3) {
      p.moveTo(xa, top)
      p.lineTo(xb, top)
      p.moveTo(xa, bot)
      p.lineTo(xb, bot)
    } else {
      p.moveTo(xa, mid)
      p.lineTo(xa + c, top)
      p.lineTo(xb - c, top)
      p.lineTo(xb, mid)
      p.lineTo(xb - c, bot)
      p.lineTo(xa + c, bot)
      p.closePath()
    }
    if (bad) {
      ctx.globalAlpha = 0.14
      ctx.fillStyle = P.x
      ctx.fillRect(xa, top, xb - xa, bot - top)
      ctx.globalAlpha = 1
    }
    const s = vecText(track, i, radix, xb - xa - 2 * c)
    if (s) texts.push({ x: (xa + xb) / 2, s, bad })
  }
  let cur = indexAt(times, n, tL)
  let x = 0
  for (let k = 0; k < g.count; k += 1) {
    const a = g.start[k]!
    const b = g.end[k]!
    const xa = (times[a]! - tL) * view.scale
    seg(x, xa, cur)
    if (b - a === 1) {
      cur = a
      x = xa
    } else {
      const xb = Math.max((times[b - 1]! - tL) * view.scale, xa + 1)
      ctx.globalAlpha = 0.55
      ctx.fillStyle = P.wave
      ctx.fillRect(xa, top, xb - xa, bot - top)
      ctx.globalAlpha = 1
      cur = b - 1
      x = xb
    }
  }
  seg(x, width, cur)
  ctx.lineWidth = 1.2
  ctx.strokeStyle = P.wave
  ctx.stroke(line)
  ctx.strokeStyle = P.x
  ctx.stroke(xLine)
  ctx.textAlign = 'center'
  for (const t of texts) {
    ctx.fillStyle = t.bad ? P.x : P.text
    ctx.fillText(t.s, t.x, mid + 0.5)
  }
  ctx.textAlign = 'start'
}

function drawRealRow(ctx: CanvasRenderingContext2D, scene: Scene, track: TrackData, y0: number): void {
  const { view, width, palette: P } = scene
  const { times, n } = track
  const reals = track.reals!
  const top = y0 + PAD_Y - 2
  const bot = y0 + ROW_H - PAD_Y + 2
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
  ctx.lineWidth = 1.3
  ctx.strokeStyle = P.wave
  ctx.stroke(path)
  ctx.fillStyle = P.textDim
  ctx.textAlign = 'center'
  for (const t of texts) ctx.fillText(t.s, t.x, y0 + ROW_H / 2 - 7 + 0.5)
  ctx.textAlign = 'start'
}

/* ── 눈금자 ────────────────────────────────────────────────────────── */

export interface RulerExtra {
  cursor: number | null
  hover: number | null
  /** 만드는 중인 구간 */
  draft: { t0: number; t1: number } | null
}

export function drawRuler(ctx: CanvasRenderingContext2D, scene: Scene, extra: RulerExtra): void {
  const { width, view, palette: P } = scene
  setup(ctx, scene, width, RULER_H)
  ctx.font = '11px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = P.chrome
  ctx.fillRect(0, 0, width, RULER_H)
  const { ticks, step, unit } = rulerTicks(scene)
  const sub = tickStep(view.scale, 14)
  // 잔 눈금
  if (sub < step) {
    ctx.beginPath()
    ctx.strokeStyle = P.gridMajor
    const t1 = view.t0 + width / view.scale
    for (const t of ticksIn(view.t0, t1, sub)) {
      const x = Math.round(xAtTime(view, t)) + 0.5
      ctx.moveTo(x, RULER_H - 5)
      ctx.lineTo(x, RULER_H)
    }
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.strokeStyle = P.textDim
  for (const t of ticks) {
    const x = Math.round(xAtTime(view, t)) + 0.5
    ctx.moveTo(x, RULER_H - 11)
    ctx.lineTo(x, RULER_H)
  }
  ctx.stroke()
  ctx.fillStyle = P.textDim
  for (const t of ticks) {
    const x = xAtTime(view, t)
    const text = formatTime(t, scene.secondsPerTick, unit)
    const tw = ctx.measureText(text).width
    // 오른쪽 끝에서 잘릴 글자는 눈금 왼쪽에 붙여 쓰고, 그래도 안 들어가면 그리지 않는다
    if (x + 4 + tw <= width - 2) ctx.fillText(text, x + 4, RULER_H - 22)
    else if (x - 4 - tw >= 2 && x <= width) ctx.fillText(text, x - 4 - tw, RULER_H - 22)
  }
  // 구간 띠와 이름
  const stripY = 3
  for (const r of scene.regions) {
    const x0 = xAtTime(view, r.t0)
    const x1 = xAtTime(view, r.t1)
    if (x1 < 0 || x0 > width) continue
    const a = Math.max(0, x0)
    const w = Math.max(2, Math.min(width, x1) - a)
    ctx.fillStyle = P.highlight[r.color]
    ctx.globalAlpha = 0.95
    ctx.fillRect(a, stripY, w, 14)
    ctx.globalAlpha = 1
    if (scene.selectedRegion === r.id) {
      ctx.strokeStyle = P.accent
      ctx.lineWidth = 1.5
      ctx.strokeRect(a + 0.5, stripY + 0.5, w - 1, 13)
    }
    if (r.label && w > 30) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(a, stripY, w, 14)
      ctx.clip()
      ctx.fillStyle = P.text
      ctx.fillText(r.label, a + 5, stripY + 7.5)
      ctx.restore()
    }
  }
  if (extra.draft) {
    const a = xAtTime(view, Math.min(extra.draft.t0, extra.draft.t1))
    const b = xAtTime(view, Math.max(extra.draft.t0, extra.draft.t1))
    ctx.fillStyle = P.accent
    ctx.globalAlpha = 0.35
    ctx.fillRect(a, stripY, Math.max(1, b - a), 14)
    ctx.globalAlpha = 1
  }
  // 표지 깃발
  scene.markers.forEach((m, i) => {
    const x = Math.round(xAtTime(view, m.t)) + 0.5
    if (x < -20 || x > width + 20) return
    ctx.fillStyle = P.marker
    ctx.beginPath()
    ctx.moveTo(x - 5, RULER_H - 13)
    ctx.lineTo(x + 5, RULER_H - 13)
    ctx.lineTo(x, RULER_H - 6)
    ctx.closePath()
    ctx.fill()
    ctx.fillText(`M${i + 1}`, x + 7, RULER_H - 14)
  })
  // 커서 깃발
  if (extra.cursor != null) {
    const x = Math.round(xAtTime(view, extra.cursor)) + 0.5
    if (x >= 0 && x <= width) {
      const label = formatTime(extra.cursor, scene.secondsPerTick)
      const w = label.length * 6.4 + 12
      const bx = Math.min(Math.max(0, x - w / 2), width - w)
      ctx.fillStyle = P.accent
      ctx.beginPath()
      ctx.roundRect(bx, RULER_H - 22, w, 17, 4)
      ctx.fill()
      ctx.fillStyle = P.paper
      ctx.textAlign = 'center'
      ctx.fillText(label, bx + w / 2, RULER_H - 13)
      ctx.textAlign = 'start'
    }
  }
  ctx.fillStyle = P.gridMajor
  ctx.fillRect(0, RULER_H - 1, width, 1)
}

/* ── 위 층: 커서·표지·끌기 ─────────────────────────────────────────── */

export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  extra: RulerExtra & { regionDraft: boolean },
): void {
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
