/**
 * 내보내기용 SVG 만들기. 문자열로 직접 쓰므로 React 도 앱 CSS 도 필요 없다.
 * 모든 색과 글꼴은 속성으로 박고, 패턴·마스크·클래스를 쓰지 않아 어떤 뷰어에서도 같게 열린다.
 * 큰 문서에서 화면이 멈추지 않도록 제너레이터로 만들어 중간중간 쉴 수 있게 했다.
 *
 * 치수(metrics) 규칙
 *  - 화면 스타일: 편집 화면과 같은 치수. 이름 열은 nameWidthOf(doc), 행 높이는 사용자가 정한 행 높이
 *    (ctx.rowH, 없으면 보통), 파형 여백·클럭 줄·그룹 줄 높이는 geometry 의 값.
 *  - 문서·어둡게 스타일: 이름 열을 글자 폭에 맞춰 줄이고 행 높이 36 으로 촘촘하게 둔다. 문서에 넣거나
 *    슬라이드에 얹을 때 빈 공간이 없는 쪽이 낫기 때문이다.
 */
import { exportRowColor } from '../../core/laneColor'
import { type WaveDoc, clockRowId, hasClock, rowValues, transitions } from '../../core/model'
import { displayBusValue } from '../../core/busvalue'
import { type FlatEntry, flattenDomain } from '../../core/groups'
import { dimText, dimsOf } from '../../core/annotations'
import { formatDelta, markerDelta, markerLabel } from '../../core/markers'
import { nameWidthOf } from '../../core/model'
import {
  CLOCK_H,
  GROUP_H,
  ROW_H as SCREEN_ROW_H,
  WAVE_PAD,
  type EdgeStyle,
  anchorPoint,
  arrowGeom,
  bitShape,
  busSlopeOf,
  clockPath,
  dataOffset,
  dimGeom,
  layoutDoc,
  segments,
} from '../../core/geometry'
import {
  type CropResult,
  type ExportOptions,
  type RowPick,
  cropDoc,
  crispWidth,
  isFullRange,
  resolveRange,
  snapCycleWidth,
  snapLine,
  validPick,
} from './options'
import { type Measure, createMeasure, ellipsize } from './measure'
import { type ExportPalette, MONO, SANS, STYLES } from './styles'

export interface BuildContext {
  /** 화면의 한 사이클 px. cycleW 옵션이 없으면 이 값을 쓴다. */
  zoom: number
  edgeStyle: EdgeStyle
  /** 편집기의 행 선택. selectedOnly 일 때만 쓴다. */
  pick?: RowPick | null
  measure?: Measure
  /** 이 값보다 사이클이 많으면 앞부분만 만든다(미리보기용) */
  previewCycles?: number
  /** 스타일의 색 대신 쓸 팔레트 */
  palette?: ExportPalette
  /** undefined 면 옵션을 따르고, null 이면 투명, 문자열이면 그 색 */
  background?: string | null
  /** 화면 스타일에서 쓸 행 높이(px). 설정의 행 높이를 넘긴다. 없으면 보통(40). */
  rowH?: number
}

export interface BuiltSvg {
  svg: string
  width: number
  height: number
  /** 그린 사이클 수와 행 수 */
  cycles: number
  rows: number
}

const M = 2
/** 문서·어둡게 스타일의 치수. 화면 스타일은 geometry 의 값을 쓴다. */
const PAPER_ROW_H = 36
const PAPER_GROUP_H = 26
const PAPER_AMP_PAD = 8
const RULER_H = 22
const LANE_H = 16
const DOMAIN_HEAD_H = 20
const DOMAIN_GAP = 8
const TITLE_H = 28
const CAPTION_H = 24

const f = (n: number) => String(Math.round(n * 100) / 100)

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function trimNum(n: number): string {
  return String(Math.round(n * 1000) / 1000)
}

/** 45도 빗금. 선은 x+y 가 일정한 값을 따라 놓아 이웃한 영역과 이어진다. */
function hatchPath(x0: number, x1: number, top: number, bottom: number, step = 4.5): string {
  if (x1 - x0 < 1) return ''
  const out: string[] = []
  for (let c = Math.ceil((x0 + top) / step) * step; c <= x1 + bottom; c += step) {
    const yT = Math.max(top, c - x1)
    const yB = Math.min(bottom, c - x0)
    if (yB - yT < 0.4) continue
    out.push(`M${f(c - yT)} ${f(yT)}L${f(c - yB)} ${f(yB)}`)
  }
  return out.join('')
}

function edgeX(b: number, n: number, slotW: number, off: number): number {
  return b <= 0 ? 0 : b >= n ? n * slotW : b * slotW + off
}

interface BusSeg {
  kind: 'data' | 'x' | 'z'
  d: string
  text: string
  x0: number
  x1: number
  L: number
  R: number
  s: number
}

function busSegs(values: readonly string[], slotW: number, top: number, bottom: number, edge: EdgeStyle): BusSeg[] {
  const mid = (top + bottom) / 2
  const s = busSlopeOf(slotW, edge)
  const off = dataOffset(slotW, 'bus', edge)
  const n = values.length
  const segs = segments(values)
  return segs.map((seg, i) => {
    const hasPrev = i > 0
    const hasNext = i < segs.length - 1
    const x0 = edgeX(seg.start, n, slotW, off)
    const x1 = edgeX(seg.end, n, slotW, off)
    const L = hasPrev ? x0 + s : x0
    const R = hasNext ? x1 - s : x1
    if (seg.value === 'z') return { kind: 'z', d: `M${f(x0)} ${f(mid)}H${f(x1)}`, text: '', x0, x1, L, R, s }
    const left = hasPrev ? `M${f(x0)} ${f(mid)}L${f(L)} ${f(top)}` : `M${f(x0)} ${f(top)}`
    const right = hasNext ? `H${f(R)}L${f(x1)} ${f(mid)}L${f(R)} ${f(bottom)}` : `H${f(R)}V${f(bottom)}`
    const close = hasPrev ? `H${f(L)}Z` : `H${f(x0)}Z`
    return { kind: seg.value === 'x' ? 'x' : 'data', d: `${left}${right}${close}`, text: seg.value === 'x' ? '' : seg.value, x0, x1, L, R, s }
  })
}

function labelStep(cyclePx: number, labelW: number): number {
  for (const k of [1, 2, 5, 10, 20, 50, 100, 200, 500]) if (cyclePx * k >= labelW + 10) return k
  return 1000
}

export function* buildGen(doc0: WaveDoc, o: ExportOptions, ctx: BuildContext): Generator<void, BuiltSvg> {
  const measure = ctx.measure ?? createMeasure()
  const style = STYLES[o.style]
  const pal = ctx.palette ?? style.pal
  const bg = ctx.background !== undefined ? ctx.background : o.transparent ? null : pal.bg
  const knock = bg ?? pal.bg
  const snap = o.format === 'png' ? o.scale : 2
  const wave = crispWidth(style.waveW, snap)
  const hair = 1 / snap
  const edge: EdgeStyle = o.edge === 'auto' ? ctx.edgeStyle : o.edge
  const onScreen = o.style === 'screen'
  const ROW_H = onScreen ? (ctx.rowH ?? SCREEN_ROW_H) : PAPER_ROW_H
  const CLOCK_ROW_H = onScreen ? CLOCK_H : PAPER_ROW_H
  const GROUP_ROW_H = onScreen ? GROUP_H : PAPER_GROUP_H
  const AMP_PAD = onScreen ? WAVE_PAD : PAPER_AMP_PAD

  // 범위와 행 선택 적용
  let range = resolveRange(doc0, o.from, o.to)
  if (ctx.previewCycles && range.to - range.from + 1 > ctx.previewCycles) range = { from: range.from, to: range.from + ctx.previewCycles - 1 }
  const pick = o.selectedOnly ? validPick(doc0, ctx.pick ?? null) : null
  const crop: CropResult =
    isFullRange(doc0, range) && !pick
      ? { doc: doc0, timeOffset: 0, periodRatio: 1, firstCycle: 0 }
      : cropDoc(doc0, range, pick)
  const doc = crop.doc

  const cyclePx = snapCycleWidth(o.cycleW ?? ctx.zoom, snap)
  const layout = layoutDoc(doc, cyclePx * crop.periodRatio, edge)
  // 도메인 주기가 기준과 나누어떨어지지 않으면 칸이 문서 끝을 조금 넘는다. 그림 폭은 그 끝까지 잡는다.
  const W = Math.ceil(Math.max(layout.width, ...layout.bands.map((b) => b.slots * b.slotW)))
  const markerX = doc.markers.map((m) => m.t * layout.pxPerNs)

  // 글꼴
  const fName = `400 12.5px ${SANS}`
  const fNameB = `600 12px ${SANS}`
  const fDim = `400 10.5px ${SANS}`
  const fBus = `400 11px ${MONO}`
  const fLbl = `400 10.5px ${SANS}`

  // 이름 열 폭
  const rowsOf = (d: (typeof doc.domains)[number]) => d.rows
  let nameW = 0
  if (o.names) {
    let longest = 0
    for (const d of doc.domains) {
      const head = measure(d.name, fNameB) + 8 + measure(hasClock(d) ? `${trimNum(d.period)} ns` : 'async', fDim)
      longest = Math.max(longest, head)
      if (hasClock(d)) longest = Math.max(longest, measure(d.name, fName))
      for (const r of rowsOf(d)) {
        const suffix = r.kind === 'bus' ? ` [${r.width - 1}:0]` : ''
        longest = Math.max(longest, measure(r.name, fName) + (suffix ? measure(suffix, fDim) : 0))
      }
    }
    nameW = onScreen ? nameWidthOf(doc0) : Math.ceil(longest) + 28
  }

  /** 이름이 이름 열보다 길면 뒤를 …로 줄인다(화면의 이름 열 너비를 따를 때) */
  const fitName = (text: string, extra = 0) => ellipsize(text, nameW - 28 - extra, fName, measure)
  const title = o.title.trim()
  const caption = o.caption.trim()
  const ox = o.padding + M
  const X0 = ox + nameW
  let y = o.padding + M + (title ? TITLE_H : 0)

  const hasMarkers = doc.markers.length > 0
  const multi = doc.domains.length > 1
  const headH = o.ruler !== 'off' ? RULER_H : multi && o.names ? DOMAIN_HEAD_H : 0

  const grid: string[] = []
  const waves: string[] = []
  const ruler: string[] = []
  const texts: string[] = []
  const heads: string[] = []
  const rowCy = new Map<string, number>()
  /** 버스 값 글자가 차지하는 칸(파형 영역 기준). 표지 점선이 글자를 가로지르지 않게 한다. */
  const busBoxes: { x0: number; x1: number; y0: number; y1: number }[] = []
  /** 접힌 그룹 안에 숨은 행 id → 그 그룹 머리줄 id */
  const hiddenAt = new Map<string, string>()
  const rulerLines: string[] = []
  const rulerTicks: string[] = []
  const bands: { y0: number; y1: number }[] = []
  const bandRects: string[] = []
  let laneTop = -1
  let tick = 0
  let rowCount = 0

  const hl = snapLine
  for (const [di, d] of doc.domains.entries()) {
    const band = layout.bands[di]!
    const slotW = band.slotW
    const cycles = Math.ceil(band.slots / 2)
    const cPx = slotW * 2
    const lane = di === 0 && hasMarkers ? LANE_H : 0
    const hh = headH + lane
    const rows: { id: string; kind: 'clock' | 'row' | 'group'; idx: number; entry?: Extract<FlatEntry, { type: 'group' }> }[] = []
    if (hasClock(d)) rows.push({ id: clockRowId(d.id), kind: 'clock', idx: -1 })
    for (const e of flattenDomain(d)) {
      if (e.type === 'group') {
        if (!e.hiddenBy) rows.push({ id: `grp:${e.group.id}`, kind: 'group', idx: -1, entry: e })
      } else if (e.hiddenBy) hiddenAt.set(e.row.id, `grp:${e.hiddenBy}`)
      else rows.push({ id: e.row.id, kind: 'row', idx: e.index })
    }
    if (rows.length === 0 && hh === 0) continue

    // 머리줄: 위쪽 표지 줄 + 눈금
    const hy = y
    if (di === 0) laneTop = hy
    const rt = hy + lane
    if (headH > 0) {
      if (o.ruler !== 'off' && pal.rulerBand) bandRects.push(`<rect x="${f(ox)}" y="${f(rt)}" width="${f(nameW + W)}" height="${RULER_H}" fill="${pal.rulerBand}"/>`)
      if (o.names) {
        const nx = ox
        heads.push(
          `<text x="${f(nx)}" y="${f(rt + headH / 2 + 4)}" font-size="12" font-weight="600" fill="${pal.ink}">${esc(d.name)}</text>` +
            `<text x="${f(nx + measure(d.name, fNameB) + 8)}" y="${f(rt + headH / 2 + 4)}" font-size="10.5" fill="${pal.inkDim}">${esc(hasClock(d) ? `${trimNum(d.period)} ns` : 'async')}</text>`,
        )
      }
      if (o.ruler !== 'off') {
        const by = hl(rt + RULER_H - 0.5, 1, snap)
        rulerLines.push(`M${f(ox)} ${f(by)}H${f(X0 + W)}`)
        const firstNo = Math.round(crop.timeOffset / d.period)
        const sample = o.ruler === 'cycle' ? String(firstNo + cycles) : `${trimNum(crop.timeOffset + cycles * d.period)}`
        const step = labelStep(cPx, measure(sample, fDim))
        const lab: string[] = []
        for (let c = 0; c <= cycles; c += 1) {
          const x = hl(X0 + c * cPx, 1, snap)
          const major = c % step === 0
          rulerTicks.push(`M${f(x)} ${f(by - (major ? 6 : 3))}V${f(by)}`)
          if (!major || (c === cycles && o.ruler === 'cycle')) continue
          const lx = o.ruler === 'cycle' ? (c + 0.5) * cPx : c * cPx + 12
          if (markerX.some((mx) => Math.abs(mx - lx) < 12)) continue
          if (o.ruler === 'cycle') lab.push(`<text x="${f(X0 + (c + 0.5) * cPx)}" y="${f(rt + 11.5)}" text-anchor="middle">${firstNo + c}</text>`)
          else lab.push(`<text x="${f(X0 + c * cPx + 3)}" y="${f(rt + 11.5)}">${trimNum(crop.timeOffset + c * d.period)}${c === 0 ? ' ns' : ''}</text>`)
        }
        ruler.push(`<g font-size="10.5" fill="${pal.inkDim}" font-variant-numeric="tabular-nums">${lab.join('')}</g>`)
      }
    }
    y += hh

    const y0 = y
    for (const r of rows) {
      if (r.kind === 'group' && r.entry) {
        const e = r.entry
        const gcy = y + GROUP_ROW_H / 2
        rowCy.set(r.id, gcy)
        bandRects.push(`<rect x="${f(ox)}" y="${f(y)}" width="${f(nameW + W)}" height="${GROUP_ROW_H}" fill="${pal.rulerBand ?? pal.grid}" stroke="none"/>`)
        if (o.names) {
          const gx = ox + 6 + e.depth * 12
          const chev = e.group.collapsed ? `${f(gx)},${f(gcy - 4)} ${f(gx + 7)},${f(gcy)} ${f(gx)},${f(gcy + 4)}` : `${f(gx - 1)},${f(gcy - 3)} ${f(gx + 7)},${f(gcy - 3)} ${f(gx + 3)},${f(gcy + 4)}`
          heads.push(
            `<polygon points="${chev}" fill="${pal.inkDim}" stroke="none"/><text x="${f(gx + 14)}" y="${f(gcy + 4)}" font-size="12" font-weight="600" fill="${pal.ink}">${esc(e.group.name)}<tspan font-size="10.5" font-weight="400" fill="${pal.inkDim}">${esc(`  ${e.count}`)}</tspan></text>`,
          )
        }
        if (e.group.collapsed) {
          // 접힌 그룹: 안쪽 행의 전이를 눈금으로 모아 보인다
          const set = new Set<number>()
          for (const row of d.rows.slice(e.first, e.last + 1)) for (const b of transitions(rowValues(row, band.slots))) set.add(b)
          const off = dataOffset(slotW, 'bit', edge)
          const ticks = [...set].sort((a, c) => a - c).map((b) => `M${f(b * slotW + off)} ${f(gcy - 6)}V${f(gcy + 6)}`)
          waves.push(`<g><path d="M0 ${f(gcy)}H${f(W)}" stroke="${pal.grid}" stroke-width="${f(hair)}" stroke-linecap="butt"/>${ticks.length ? `<path d="${ticks.join('')}" stroke="${pal.wave}" stroke-opacity="0.75"/>` : ''}</g>`)
        }
        y += GROUP_ROW_H
        continue
      }
      const rh = r.kind === 'clock' ? CLOCK_ROW_H : ROW_H
      const top = y + AMP_PAD
      const bottom = y + rh - AMP_PAD
      const mid = (top + bottom) / 2
      rowCy.set(r.id, y + rh / 2)
      rowCount += 1
      if (r.kind === 'clock') {
        if (o.names) texts.push(`<text x="${f(X0 - 14)}" y="${f(mid + 4.5)}" text-anchor="end" font-size="12.5" fill="${pal.inkDim}">${esc(fitName(d.name))}</text>`)
        let g = `<path d="${clockPath(band.slots, slotW, top, bottom)}" stroke="${pal.clock}"/>`
        if (cPx >= 28) {
          const marks: string[] = []
          for (let i = 2; i < band.slots; i += 2) {
            const x = i * slotW
            marks.push(`M${f(x - 3)} ${f(mid + 2.5)}L${f(x)} ${f(mid - 2.5)}L${f(x + 3)} ${f(mid + 2.5)}Z`)
          }
          if (marks.length) g += `<path d="${marks.join('')}" fill="${pal.clock}" fill-opacity="0.55" stroke="none"/>`
        }
        waves.push(`<g>${g}</g>`)
      } else {
        const row = d.rows[r.idx]!
        const rowColor = exportRowColor(row.color, o.style === 'dark')
        const color = rowColor ?? pal.wave
        if (o.names) {
          const suffixW = row.kind === 'bus' ? measure(` [${row.width - 1}:0]`, fDim) : 0
          const suffix = row.kind === 'bus' ? `<tspan font-size="10.5" fill="${pal.inkDim}">${esc(` [${row.width - 1}:0]`)}</tspan>` : ''
          texts.push(
            `<text x="${f(X0 - 14)}" y="${f(mid + 4.5)}" text-anchor="end" font-size="12.5" fill="${rowColor ?? pal.ink}">${esc(fitName(row.name, suffixW))}${suffix}</text>`,
          )
        }
        const values = rowValues(row, band.slots)
        if (row.kind === 'bit') {
          const shape = bitShape(values, slotW, top, bottom, edge)
          let hatch = ''
          for (const pts of shape.hatches) {
            const p = pts.split(' ').map((s) => s.split(',').map(Number) as [number, number])
            hatch += hatchPath(p[0]![0], p[1]![0], top, bottom)
          }
          let g = ''
          if (hatch) g += `<path d="${hatch}" stroke="${pal.hatch}" stroke-width="${f(Math.max(hair, 0.9))}" stroke-linecap="butt"/>`
          g += `<path d="${shape.d}" stroke="${color}"/>`
          if (shape.zd) g += `<path d="${shape.zd}" stroke="${color}" stroke-opacity="0.5" stroke-linecap="butt"/>`
          waves.push(`<g>${g}</g>`)
        } else {
          const segs = busSegs(values, slotW, top, bottom, edge)
          const data = segs.filter((s) => s.kind === 'data').map((s) => s.d).join('')
          const xs = segs.filter((s) => s.kind === 'x')
          const zs = segs.filter((s) => s.kind === 'z').map((s) => s.d).join('')
          let g = ''
          if (data) g += `<path d="${data}" fill="${color}" fill-opacity="${pal.busFillOpacity}" stroke="${color}" stroke-linejoin="miter"/>`
          if (xs.length) {
            g += `<path d="${xs.map((s) => s.d).join('')}" stroke="${color}" stroke-linejoin="miter"/>`
            const h = xs.map((s) => hatchPath(s.L + 0.5, s.R - 0.5, top + 0.5, bottom - 0.5)).join('')
            if (h) g += `<path d="${h}" stroke="${pal.hatch}" stroke-width="${f(Math.max(hair, 0.9))}" stroke-linecap="butt"/>`
          }
          if (zs) g += `<path d="${zs}" stroke="${color}" stroke-opacity="0.5" stroke-linecap="butt"/>`
          waves.push(`<g>${g}</g>`)
          const t: string[] = []
          for (const s of segs) {
            if (s.kind !== 'data') continue
            const shown = ellipsize(displayBusValue(s.text, row.radix, row.width), s.x1 - s.x0 - 2 * s.s - 10, fBus, measure)
            if (!shown) continue
            const cx = (s.x0 + s.x1) / 2
            const hw = measure(shown, fBus) / 2 + 3
            busBoxes.push({ x0: cx - hw, x1: cx + hw, y0: mid - 8, y1: mid + 8 })
            t.push(`<text x="${f(cx)}" y="${f(mid + 4)}" text-anchor="middle">${esc(shown)}</text>`)
          }
          if (t.length) texts.push(`<g transform="translate(${f(X0)} 0)" font-family="${MONO}" font-size="11" fill="${pal.ink}">${t.join('')}</g>`)
        }
      }
      y += rh
      if (((tick += 1) & 7) === 0) yield
    }
    bands.push({ y0, y1: y })
    if (o.grid && y > y0) {
      const parts: string[] = []
      for (let c = 0; c <= cycles; c += 1) {
        const x = hl(X0 + Math.min(c * cPx, W), 1, snap)
        parts.push(`M${f(x)} ${f(y0)}V${f(y)}`)
      }
      grid.push(parts.join(''))
    }
    if (di < doc.domains.length - 1) y += DOMAIN_GAP
  }
  const bottomY = y
  for (const [rid, gid] of hiddenAt) {
    const cy = rowCy.get(gid)
    if (cy !== undefined) rowCy.set(rid, cy)
  }

  /** 글자 아래를 바탕색으로 지운 레이블. 투명 배경이어도 스타일 바탕색으로 지운다. */
  const labelBox = (text: string, cx: number, cy: number): string => {
    const w = measure(text, fLbl) + 10
    return (
      `<rect x="${f(cx - w / 2)}" y="${f(cy - 8.5)}" width="${f(w)}" height="17" rx="3" fill="${knock}" stroke="none"/>` +
      `<text x="${f(cx)}" y="${f(cy + 3.6)}" text-anchor="middle" font-size="10.5" fill="${pal.arrow}" stroke="none">${esc(text)}</text>`
    )
  }

  // 화살표
  const arrows: string[] = []
  /** 화살표·치수 글자는 선과 표지 점선 위에 얹어 바탕색으로 지운 자리에 쓴다 */
  const labels: string[] = []
  const arrowW = style.arrowW
  for (const a of doc.arrows) {
    const p1r = anchorPoint(layout, a.from)
    const p2r = anchorPoint(layout, a.to)
    const cy1 = rowCy.get(a.from.rowId)
    const cy2 = rowCy.get(a.to.rowId)
    if (!p1r || !p2r || cy1 === undefined || cy2 === undefined) continue
    const p1 = { x: p1r.x, y: cy1 }
    const p2 = { x: p2r.x, y: cy2 }
    const dx = p2.x - p1.x
    const dy = p2.y - p1.y
    let d: string
    let mid: { x: number; y: number }
    let ux: number
    let uy: number
    if (Math.abs(dx) < 14 && Math.abs(dy) > ROW_H * 0.5) {
      // 거의 세로인 화살표는 옆으로 휘어 돌아 들어가 파형 위를 곧바로 가르지 않게 한다
      const k = 20
      d = `M${f(p1.x)} ${f(p1.y)}C${f(p1.x + k)} ${f(p1.y)} ${f(p2.x + k)} ${f(p2.y)} ${f(p2.x)} ${f(p2.y)}`
      mid = { x: (p1.x + p2.x) / 2 + k * 0.75, y: (p1.y + p2.y) / 2 }
      ux = -1
      uy = 0
    } else {
      const g = arrowGeom(p1, p2, a.shape === 'curve')
      d = g.d
      mid = g.mid
      const len = Math.hypot(dx, dy) || 1
      if (a.shape === 'curve' && Math.abs(dx) > 6) {
        ux = Math.sign(dx)
        uy = 0
      } else {
        ux = dx / len
        uy = dy / len
      }
    }
    const hl2 = 7
    const hw = 3
    const bx = p2.x - ux * hl2
    const by = p2.y - uy * hl2
    const head = `${f(p2.x)},${f(p2.y)} ${f(bx - uy * hw)},${f(by + ux * hw)} ${f(bx + uy * hw)},${f(by - ux * hw)}`
    let g = ''
    if (bg !== null) g += `<path d="${d}" stroke="${knock}" stroke-width="${f(arrowW + 3.5)}" stroke-linecap="butt"/>`
    g += `<path d="${d}" stroke="${pal.arrow}" stroke-width="${f(arrowW)}"/>`
    g += `<polygon points="${head}" fill="${pal.arrow}" stroke="${pal.arrow}" stroke-width="0.6" stroke-linejoin="round"/>`
    g += `<circle cx="${f(p1.x)}" cy="${f(p1.y)}" r="2" fill="${pal.arrow}" stroke="none"/>`
    if (a.label) labels.push(labelBox(a.label, mid.x, mid.y))
    arrows.push(`<g>${g}</g>`)
  }

  // 시간 치수: 보조선, 양방향 화살표, 글자
  const dimsOut: string[] = []
  for (const dim of dimsOf(doc)) {
    const p1r = anchorPoint(layout, dim.from)
    const p2r = anchorPoint(layout, dim.to)
    const cy1 = rowCy.get(dim.from.rowId)
    const cy2 = rowCy.get(dim.to.rowId)
    if (!p1r || !p2r || cy1 === undefined || cy2 === undefined) continue
    const text = dimText(doc, dim)
    const g = dimGeom({ x: p1r.x, y: cy1 }, { x: p2r.x, y: cy2 }, dim.side, text ? measure(text, fLbl) : 0)
    let s = `<path d="${g.ext}" stroke="${pal.arrow}" stroke-width="${f(hair)}" stroke-dasharray="2 2" stroke-opacity="0.75" stroke-linecap="butt"/>`
    s += `<path d="${g.line}" stroke="${pal.arrow}" stroke-width="${f(arrowW)}" stroke-linecap="butt"/>`
    for (const pts of g.heads) s += `<polygon points="${pts}" fill="${pal.arrow}" stroke="${pal.arrow}" stroke-width="0.6" stroke-linejoin="round"/>`
    if (text) labels.push(labelBox(text, g.tx, g.ty))
    dimsOut.push(`<g>${s}</g>`)
  }

  // 표지
  const markers: string[] = []
  if (hasMarkers) {
    const sorted = doc.markers.slice().sort((a, b) => a.t - b.t)
    const xOf = (t: number) => t * layout.pxPerNs
    const labelOf = (id: string) => markerLabel(doc0, id) || markerLabel(doc, id)
    const mt = laneTop
    for (const m of sorted) {
      const x = snapLine(X0 + xOf(m.t), 1, snap) - X0
      // 버스 값 글자 자리는 비워 두고 그 위아래만 긋는다
      const cuts = busBoxes.filter((b) => x >= b.x0 && x <= b.x1).sort((a, b) => a.y0 - b.y0)
      let from = mt + LANE_H - 1
      let dline = ''
      for (const c of cuts) {
        if (c.y0 > from) dline += `M${f(x)} ${f(from)}V${f(c.y0)}`
        from = Math.max(from, c.y1)
      }
      if (bottomY > from) dline += `M${f(x)} ${f(from)}V${f(bottomY)}`
      if (dline) markers.push(`<path d="${dline}" stroke="${pal.marker}" stroke-width="${f(hair)}" stroke-dasharray="4 3" stroke-linecap="butt"/>`)
      markers.push(`<rect x="${f(xOf(m.t) - 7)}" y="${f(mt)}" width="14" height="14" rx="3.5" fill="${pal.marker}" stroke="none"/>`)
      markers.push(
        `<text x="${f(xOf(m.t))}" y="${f(mt + 10.6)}" text-anchor="middle" font-family="${MONO}" font-size="10" font-weight="700" fill="${pal.markerInk}" stroke="none">${esc(labelOf(m.id))}</text>`,
      )
    }
    sorted.slice(1).forEach((m, i) => {
      const a = sorted[i]!
      const text = formatDelta(markerDelta(doc, a, m))
      const w = measure(text, fLbl) + 14
      const x0 = xOf(a.t)
      const x1 = xOf(m.t)
      if (x1 - x0 < w + 28) return
      const cx = (x0 + x1) / 2
      markers.push(`<rect x="${f(cx - w / 2)}" y="${f(mt - 0.5)}" width="${f(w)}" height="15" rx="7.5" fill="${knock}" stroke="${pal.marker}" stroke-width="${f(hair)}"/>`)
      markers.push(`<text x="${f(cx)}" y="${f(mt + 10.4)}" text-anchor="middle" font-size="10.5" fill="${pal.marker}" stroke="none">${esc(text)}</text>`)
    })
  }

  // 제목과 설명
  const cap: string[] = []
  let endY = bottomY
  if (title) cap.push(`<text x="${f(ox)}" y="${f(o.padding + M + 15)}" font-size="14" font-weight="600" fill="${pal.ink}">${esc(title)}</text>`)
  if (caption) {
    cap.push(`<text x="${f(ox)}" y="${f(endY + 17)}" font-size="11.5" fill="${pal.inkDim}">${esc(caption)}</text>`)
    endY += CAPTION_H
  }

  const width = Math.ceil(X0 + W + M + o.padding)
  const height = Math.ceil(endY + M + o.padding)
  const off = (wave.dev % 2) / 2 / snap

  const out: string[] = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${SANS}" fill="none" stroke-linecap="square" stroke-linejoin="round">`,
  )
  out.push(`<title>${esc(title || 'Timing diagram')}</title>`)
  if (bg !== null) out.push(`<rect width="${width}" height="${height}" fill="${bg}"/>`)
  out.push(...bandRects)
  if (grid.length) out.push(`<path d="${grid.join('')}" stroke="${pal.grid}" stroke-width="${f(hair)}" stroke-linecap="butt"/>`)
  if (rulerLines.length) out.push(`<path d="${rulerLines.join('')}" stroke="${pal.rulerLine}" stroke-width="${f(hair)}" stroke-linecap="butt"/>`)
  if (rulerTicks.length) out.push(`<path d="${rulerTicks.join('')}" stroke="${pal.rulerLine}" stroke-width="${f(hair)}" stroke-linecap="butt"/>`)
  out.push(...ruler.map((r) => r))
  out.push(`<g transform="translate(${f(X0 + off)} ${f(off)})" stroke-width="${f(wave.px)}">${waves.join('')}</g>`)
  out.push(`<g transform="translate(${f(X0)} 0)">${arrows.join('')}${dimsOut.join('')}${markers.join('')}${labels.join('')}</g>`)
  out.push(`<g>${heads.join('')}${texts.join('')}${cap.join('')}</g>`)
  out.push('</svg>')
  return { svg: out.join('\n'), width, height, cycles: doc.cycles, rows: rowCount }
}

export function buildExportSvg(doc: WaveDoc, o: ExportOptions, ctx: BuildContext): BuiltSvg {
  const it = buildGen(doc, o, ctx)
  for (;;) {
    const r = it.next()
    if (r.done) return r.value
  }
}

const pause = () => new Promise<void>((r) => setTimeout(r, 0))

/** 한 번에 12ms 넘게 붙잡지 않고 틈틈이 화면에 양보하면서 만든다. */
export async function buildExportSvgAsync(doc: WaveDoc, o: ExportOptions, ctx: BuildContext, isStale?: () => boolean): Promise<BuiltSvg | null> {
  const it = buildGen(doc, o, ctx)
  let last = performance.now()
  for (;;) {
    const r = it.next()
    if (r.done) return r.value
    if (performance.now() - last > 12) {
      await pause()
      if (isStale?.()) return null
      last = performance.now()
    }
  }
}
