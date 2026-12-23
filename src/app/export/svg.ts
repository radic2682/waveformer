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
import { shiftView } from '../../core/rowshift'
import { themedRowColor } from '../../core/laneColor'
import { type Domain, type WaveDoc, clockChipText, clockRowId, hasClock, rowValues, transitions } from '../../core/model'
import { buildMarkupSvg } from './markupSvg'
import { displayBusValue } from '../../core/busvalue'
import { analogBox, analogDetail, analogOf, formatAxis, rowChart, rowHeightMult } from '../../core/analog'
import { LANE_HEX } from '../../core/laneColor'
import { mapById, nameFor } from '../../core/valuemap'
import { VALUE_LANES, valueLaneIndex } from '../../core/valuecolor'
import { rowStyleOf } from '../../core/rowstyle'
import { clockRowLabel } from '../../core/clocklabel'
import { formatFrequency, formatPeriod } from '../../core/period'
import { type FlatEntry, flattenDomain } from '../../core/groups'
import { dimText, dimsOf } from '../../core/annotations'
import { clampFlagLeft } from '../../core/flagclamp'
import { formatDelta, markerDelta, markerLabel } from '../../core/markers'
import { nameWidthOf } from '../../core/model'
import {
  CLOCK_H,
  GROUP_H,
  ROW_H as SCREEN_ROW_H,
  type EdgeStyle,
  anchorPoint,
  arrowGeom,
  bitShape,
  busShape,
  dividerStrokes,
  rowShiftPx,
  clockPath,
  clockRowShape,
  dataOffset,
  dimGeom,
  domainGrid,
  gapGeom,
  layoutDoc,
  waveBox,
} from '../../core/geometry'
import { FS, FW } from '../../core/typography'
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
import { type ExportPalette, SANS, STYLES } from './styles'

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
const RULER_H = 22
const LANE_H = 16
const DOMAIN_HEAD_H = 20
const DOMAIN_GAP = 8
const TITLE_H = 28
const CAPTION_H = 24
/** 클럭 행 이름 열의 아이콘 폭(아이콘 14 + 간격은 따로) */
const CLOCK_GLYPH_W = 14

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


function labelStep(cyclePx: number, labelW: number): number {
  for (const k of [1, 2, 5, 10, 20, 50, 100, 200, 500]) if (cyclePx * k >= labelW + 10) return k
  return 1000
}

export function* buildGen(doc0: WaveDoc, o: ExportOptions, ctx: BuildContext): Generator<void, BuiltSvg> {
  const measure = ctx.measure ?? createMeasure()
  const style = STYLES[o.style]
  const pal = ctx.palette ?? style.pal
  // X is red and Z amber from the theme's lanes; a monochrome theme keeps ink
  const darkBg = (() => {
    const m = /^#?([0-9a-f]{6})$/i.exec(pal.bg)
    if (!m) return false
    const n = parseInt(m[1]!, 16)
    return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255 < 0.5
  })()
  const xCol = style.lanes === 'ink' ? pal.ink : style.lanes ? style.lanes.red : LANE_HEX.red
  const zCol = style.lanes === 'ink' ? pal.ink : darkBg ? '#f29b52' : '#b25400'
  const valueColor = (text: string, radix: Parameters<typeof valueLaneIndex>[1], fallback: string): string => {
    if (style.lanes === 'ink') return fallback
    const lane = VALUE_LANES[valueLaneIndex(text, radix)]!
    return style.lanes ? style.lanes[lane] : LANE_HEX[lane]
  }
  const bg = ctx.background !== undefined ? ctx.background : o.transparent ? null : pal.bg
  const knock = bg ?? pal.bg
  const snap = o.format === 'png' ? o.scale : 2
  const wave = crispWidth(style.waveW, snap)
  const hair = 1 / snap
  const edge: EdgeStyle = o.edge === 'auto' ? ctx.edgeStyle : o.edge
  const onScreen = style.layout === 'screen'
  const ROW_H = onScreen ? (ctx.rowH ?? SCREEN_ROW_H) : PAPER_ROW_H
  const CLOCK_ROW_H = onScreen ? CLOCK_H : PAPER_ROW_H
  const GROUP_ROW_H = onScreen ? GROUP_H : PAPER_GROUP_H

  // 범위와 행 선택 적용
  let range = resolveRange(doc0, o.from, o.to)
  if (ctx.previewCycles && range.to - range.from + 1 > ctx.previewCycles) range = { from: range.from, to: range.from + ctx.previewCycles - 1 }
  const pick = o.selectedOnly ? validPick(doc0, ctx.pick ?? null) : null
  const crop: CropResult =
    isFullRange(doc0, range) && !pick
      ? { doc: doc0, timeOffset: 0, periodRatio: 1, firstCycle: 0 }
      : cropDoc(doc0, range, pick)
  const doc = crop.doc

  // 아주 긴 문서를 멀리서 보다가 내보내도 글자가 읽히도록 한 사이클은 10px 아래로 내려가지 않는다
  const cyclePx = snapCycleWidth(o.cycleW ?? Math.max(10, ctx.zoom), snap)
  const layout = layoutDoc(doc, cyclePx * crop.periodRatio, edge)
  // 도메인 주기가 기준과 나누어떨어지지 않으면 칸이 문서 끝을 조금 넘는다. 그림 폭은 그 끝까지 잡는다.
  const W = Math.ceil(Math.max(layout.width, ...layout.bands.map((b) => b.slots * b.slotW)))
  const markerX = doc.markers.map((m) => m.t * layout.pxPerNs)

  // 글꼴
  const fName = `${FW.normal} ${FS.md}px ${SANS}`
  const fNameB = `${FW.strong} ${FS.md}px ${SANS}`
  const fDim = `${FW.normal} ${FS.sm}px ${SANS}`
  /** The header line of a domain: "500 ns · 2 MHz", or the grid step of an async domain ("10 ns, async"). */
  const periodHead = (d: Domain) => (hasClock(d) ? `${formatPeriod(d.period, d.periodUnit)} · ${formatFrequency(d.period)}` : `${formatPeriod(d.period, d.periodUnit)} async`)
  const fBus = `${FW.strong} ${FS.md}px ${SANS}`
  const fLbl = fDim

  // 눈금이 있거나 도메인이 여럿이면 도메인 머리줄이 이름과 주기를 보인다. 그때 클럭 행에는 이름을 다시 쓰지 않는다.
  const headerShown = o.ruler !== 'off' || (doc.domains.length > 1 && o.names)

  // 이름 열 폭
  const rowsOf = (d: (typeof doc.domains)[number]) => d.rows
  let nameW = 0
  /** 배지 글자(버스 폭, 클럭 분주)는 이름 앞 왼쪽에 놓고, 모든 행이 같은 열을 쓴다 */
  const chipOf = (r: (typeof doc.domains)[number]['rows'][number]) => (r.kind === 'bus' ? `[${r.width - 1}:0]` : r.kind === 'clock' ? clockChipText(r.clock) : '')
  let chipColW = 0
  if (o.names) for (const d of doc.domains) for (const r of rowsOf(d)) chipColW = Math.max(chipColW, chipOf(r) ? measure(chipOf(r), fDim) : 0)
  const chipGap = chipColW ? 8 : 0
  if (o.names) {
    let longest = 0
    for (const d of doc.domains) {
      const head = measure(d.name, fNameB) + 8 + measure(periodHead(d), fDim)
      longest = Math.max(longest, head)
      if (hasClock(d)) {
        const cl = clockRowLabel(d, headerShown)
        longest = Math.max(longest, (cl.name ? measure(cl.name, fName) + 6 : 0) + CLOCK_GLYPH_W)
      }
      for (const r of rowsOf(d)) {
        longest = Math.max(longest, measure(r.name, fName) + (chipColW ? chipColW + chipGap : 0))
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
  const gapsOut: string[] = []
  const gapW = crispWidth(style.waveW * 0.9, snap).px
  /** 두 물결선과 그 사이의 바탕색. 바탕색이 파형을 끊는다. */
  const gapPiece = (x: number, ya: number, yb: number, kc: string): string => {
    const g = gapGeom(x, ya, yb)
    return `<path d="${g.knock}" fill="${kc}" stroke="none"/><path d="${g.strokes.join('')}" stroke="${pal.wave}" stroke-width="${f(gapW)}" stroke-linecap="butt" fill="none"/>`
  }
  const ruler: string[] = []
  const texts: string[] = []
  const heads: string[] = []
  const rowCy = new Map<string, number>()
  /** 행(레이아웃 항목) id → 윗변 y. 잉크가 행에 묶여 있어서 필요하다. */
  const rowTop = new Map<string, number>()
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
    rowTop.set(`hdr:${d.id}`, rt)
    if (headH > 0) {
      if (o.ruler !== 'off' && pal.rulerBand) bandRects.push(`<rect x="${f(ox)}" y="${f(rt)}" width="${f(nameW + W)}" height="${RULER_H}" fill="${pal.rulerBand}"/>`)
      if (o.names) {
        const nx = ox
        heads.push(
          `<text x="${f(nx)}" y="${f(rt + headH / 2 + 4)}" font-size="${FS.md}" font-weight="${FW.strong}" fill="${pal.ink}">${esc(d.name)}</text>` +
            `<text x="${f(nx + measure(d.name, fNameB) + 8)}" y="${f(rt + headH / 2 + 4)}" font-size="${FS.sm}" fill="${pal.inkDim}">${esc(periodHead(d))}</text>`,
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
        ruler.push(`<g font-size="${FS.sm}" fill="${pal.inkDim}" style="font-variant-numeric:tabular-nums">${lab.join('')}</g>`)
      }
    }
    y += hh

    const y0 = y
    const rowSpan = new Map<string, { y: number; h: number }>()
    for (const r of rows) {
      if (r.kind === 'group' && r.entry) {
        const e = r.entry
        rowTop.set(r.id, y)
        const gcy = y + GROUP_ROW_H / 2
        rowCy.set(r.id, gcy)
        bandRects.push(`<rect x="${f(ox)}" y="${f(y)}" width="${f(nameW + W)}" height="${GROUP_ROW_H}" fill="${pal.rulerBand ?? pal.grid}" stroke="none"/>`)
        if (o.names) {
          const gx = ox + 6 + e.depth * 12
          const chev = e.group.collapsed ? `${f(gx)},${f(gcy - 4)} ${f(gx + 7)},${f(gcy)} ${f(gx)},${f(gcy + 4)}` : `${f(gx - 1)},${f(gcy - 3)} ${f(gx + 7)},${f(gcy - 3)} ${f(gx + 3)},${f(gcy + 4)}`
          heads.push(
            `<polygon points="${chev}" fill="${pal.inkDim}" stroke="none"/><text x="${f(gx + 14)}" y="${f(gcy + 4)}" font-size="${FS.md}" font-weight="${FW.strong}" fill="${pal.ink}">${esc(e.group.name)}<tspan font-size="${FS.sm}" font-weight="${FW.normal}" fill="${pal.inkDim}">${esc(`  ${e.count}`)}</tspan></text>`,
          )
        }
        if (e.group.collapsed) {
          // 접힌 그룹: 안쪽 행의 전이를 눈금으로 모아 보인다
          const set = new Set<number>()
          for (const row of d.rows.slice(e.first, e.last + 1)) for (const b of transitions(rowValues(row, band.slots), row.breaks)) set.add(b)
          const off = dataOffset(slotW, 'bit', edge)
          const ticks = [...set].sort((a, c) => a - c).map((b) => `M${f(b * slotW + off)} ${f(gcy - 6)}V${f(gcy + 6)}`)
          waves.push(`<g><path d="M0 ${f(gcy)}H${f(W)}" stroke="${pal.grid}" stroke-width="${f(hair)}" stroke-linecap="butt"/>${ticks.length ? `<path d="${ticks.join('')}" stroke="${pal.wave}" stroke-opacity="0.75"/>` : ''}</g>`)
        }
        y += GROUP_ROW_H
        continue
      }
      rowTop.set(r.id, y)
      const rowObj = r.kind === 'row' ? d.rows[r.idx] : undefined
      const rh = r.kind === 'clock' ? CLOCK_ROW_H : ROW_H * (rowObj ? rowHeightMult(rowObj) : 1)
      const { top, bottom } = rowObj && analogOf(rowObj) ? analogBox(y, rh) : waveBox(y, rh, rh)
      const mid = (top + bottom) / 2
      rowCy.set(r.id, y + rh / 2)
      rowSpan.set(r.id, { y, h: rh })
      rowCount += 1
      if (r.kind === 'clock') {
        if (o.names) {
          // 클럭 행: 아이콘과 주파수만. 머리줄이 없는 그림에서만 이름을 앞에 둔다.
          const cl = clockRowLabel(d, headerShown)
          const freqText = cl.name ? fitName(cl.name, CLOCK_GLYPH_W) : ''
          const tw = freqText ? measure(freqText, fName) : 0
          const gx = X0 - 14 - tw - (tw ? 6 : 0) - CLOCK_GLYPH_W
          texts.push(
            `<path d="M${f(gx + 0.5)} ${f(mid + 3.5)}H${f(gx + 3.5)}V${f(mid - 3.5)}H${f(gx + 7)}V${f(mid + 3.5)}H${f(gx + 10.5)}V${f(mid - 3.5)}H${f(gx + 13.5)}" stroke="${pal.inkDim}" stroke-width="${f(Math.max(hair * 2, 1))}" stroke-linecap="butt" stroke-linejoin="miter" fill="none"/>` +
              (freqText ? `<text x="${f(X0 - 14)}" y="${f(mid + 4.5)}" text-anchor="end" font-size="${FS.md}" fill="${pal.inkDim}">${esc(freqText)}</text>` : ''),
          )
        }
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
        const rowColor = themedRowColor(row.color, style.lanes)
        const color = rowColor ?? pal.wave
        if (row.kind === 'divider') {
          // Divider: the line runs across the wave area, and the name column shows the title with the line going on after it
          const dmid = y + rh / 2
          const lineColor = rowColor ?? pal.inkDim
          const lineOpacity = rowColor ? 0.85 : 0.55
          const dstyle = row.divider?.style ?? 'solid'
          const strokeMarkup = (strokes: ReturnType<typeof dividerStrokes>) =>
            strokes.map((s) => `<path d="${s.d}" fill="none" stroke="${lineColor}" stroke-width="${f(s.w)}" stroke-opacity="${lineOpacity}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''} stroke-linecap="${s.round ? 'round' : 'butt'}"/>`).join('')
          const strokes = dividerStrokes(dstyle, 0, W, dmid)
          if (strokes.length) waves.push(`<g>${strokeMarkup(strokes)}</g>`)
          if (o.names) {
            let lineFrom = ox + 12
            if (dstyle === 'title' && row.name) {
              const label = fitName(row.name)
              texts.push(`<text x="${f(ox + 12)}" y="${f(dmid + 4)}" font-size="11.5" font-weight="600" fill="${rowColor ?? pal.inkDim}">${esc(label)}</text>`)
              lineFrom = ox + 12 + measure(label, `600 11.5px ${SANS}`) + 8
            }
            const nameStrokes = dividerStrokes(dstyle, lineFrom - 8, X0, dmid)
            if (nameStrokes.length) texts.push(`<g>${strokeMarkup(nameStrokes)}</g>`)
          }
          y += rh
          if (((tick += 1) & 7) === 0) yield
          continue
        }
        if (o.names) {
          const chipText = chipOf(row)
          const chip = chipText ? `<text x="${f(ox + 10)}" y="${f(mid + 4)}" font-size="${FS.sm}" fill="${pal.inkDim}">${esc(chipText)}</text>` : ''
          texts.push(
            `${chip}<text x="${f(X0 - 14)}" y="${f(mid + 4.5)}" text-anchor="end" font-size="${FS.md}" fill="${rowColor ?? pal.ink}">${esc(fitName(row.name, chipColW + chipGap))}</text>`,
          )
        }
        // 행 밀기: 앞뒤 끝을 늘인 행을 그리고 마지막에 문서 끝에서 자른다(아날로그 행은 늘이지 않고 옮기기만 한다)
        const sv = analogOf(row) ? null : shiftView(row, band.slots)
        const shiftDx = sv ? sv.dxSlots * slotW : rowShiftPx(row, slotW)
        const shifted = shiftDx !== 0 || sv !== null
        const w0 = waves.length
        const t0 = texts.length
        const bb0 = busBoxes.length
        const srow = sv ? sv.row : row
        const values = rowValues(srow, sv ? sv.slots : band.slots)
        if (row.kind === 'clock') {
          const shape = clockRowShape(values, slotW, top, bottom)
          const cc = rowColor ?? pal.clock
          let g = `<path d="${shape.d}" stroke="${cc}"/>`
          if (shape.marks) g += `<path d="${shape.marks}" fill="${cc}" fill-opacity="0.55" stroke="none"/>`
          waves.push(`<g>${g}</g>`)
        } else if (analogOf(row)) {
          const ch = rowChart(row, band.slots, slotW, 0, W)!
          const sh = analogDetail(values, { v: values.map((_, i) => ch.s.at(i)) }, slotW, { mode: ch.spec.mode, range: ch.range, top, bottom }, row.breaks)
          let g = `<path d="M0 ${f(bottom)}H${f(W)}" stroke="${pal.grid}" stroke-width="${f(hair)}" stroke-linecap="butt"/>`
          if (sh.xBand) g += `<path d="${sh.xBand}" fill="${xCol}" fill-opacity="0.28" stroke="${xCol}" stroke-width="${f(hair)}"/>`
          if (sh.zLine) g += `<path d="${sh.zLine}" stroke="${zCol}" stroke-dasharray="1 3" stroke-linecap="butt"/>`
          if (sh.d) g += `<path d="${sh.d}" stroke="${color}" stroke-linejoin="round"/>`
          waves.push(`<g>${g}</g>`)
          if (ch.range) {
            const real = ch.range.flat ? [(ch.range.min + ch.range.max) / 2] : [ch.range.max, ch.range.min]
            const labels = real.map((v, i) => `<text x="${f(X0 + 3)}" y="${f(i === 0 ? top + 8 : bottom - 2)}">${esc(formatAxis(v, row.radix, row.width, ch.spec.signed === true))}</text>`)
            texts.push(`<g font-size="${FS.sm - 1}" fill="${pal.inkDim}" style="font-variant-numeric:tabular-nums">${labels.join('')}</g>`)
          }
        } else if (row.kind === 'bit') {
          const shape = bitShape(values, slotW, top, bottom, edge)
          let hatch = ''
          for (const pts of shape.hatches) {
            const p = pts.split(' ').map((s) => s.split(',').map(Number) as [number, number])
            hatch += hatchPath(p[0]![0], p[1]![0], top, bottom)
          }
          let g = ''
          if (shape.hatches.length) g += `<path d="${shape.hatches.map((pts) => `M${pts.replace(/ /g, 'L')}Z`).join('')}" fill="${xCol}" fill-opacity="0.2" stroke="none"/>`
          if (hatch) g += `<path d="${hatch}" stroke="${pal.hatch}" stroke-width="${f(Math.max(hair, 0.9))}" stroke-linecap="butt"/>`
          g += `<path d="${shape.d}" stroke="${color}"/>`
          if (shape.zd) g += `<path d="${shape.zd}" stroke="${zCol}" stroke-opacity="0.8" stroke-linecap="butt"/>`
          waves.push(`<g>${g}</g>`)
        } else {
          const rs = rowStyleOf(row)
          const isText = row.kind === 'text'
          const segs = busShape(values, slotW, top, bottom, edge, { style: rs, text: isText, breaks: srow.breaks })
          const map = mapById(doc, row.valueMap)
          const colored = row.colorByValue === true && !isText
          const data = segs.filter((s) => s.kind === 'data' && !colored).map((s) => s.d).join('')
          const xs = segs.filter((s) => s.kind === 'x')
          const zs = segs.filter((s) => s.kind === 'z').map((s) => s.d).join('')
          const edgeStroke = rs.border ? color : 'none'
          let g = ''
          if (data) {
            // solid: 바탕색으로 한 번 깔아 뒤의 격자와 선이 비치지 않게 하고, 그 위에 진한 옅은 색을 얹는다
            if (rs.fill === 'solid') g += `<path d="${data}" fill="${knock}" stroke="none"/>`
            const op = rs.fill === 'none' ? 0 : rs.fill === 'solid' ? Math.max(0.2, pal.busFillOpacity * 2.4) : pal.busFillOpacity
            g += `<path d="${data}" fill="${op > 0 ? color : 'none'}"${op > 0 ? ` fill-opacity="${f(op)}"` : ''} stroke="${edgeStroke}" stroke-linejoin="${rs.shape === 'hex' ? 'miter' : 'round'}"/>`
          }
          if (colored) {
            // one path per lane color so equal values share a color in every theme
            const byColor = new Map<string, string[]>()
            for (const sg of segs) {
              if (sg.kind !== 'data') continue
              const c = valueColor(sg.text, row.radix, color)
              byColor.set(c, [...(byColor.get(c) ?? []), sg.d])
            }
            for (const [c, ds] of byColor) g += `<path d="${ds.join('')}" fill="${c}" fill-opacity="${f(Math.max(0.26, pal.busFillOpacity * 2.4))}" stroke="${edgeStroke}" stroke-linejoin="${rs.shape === 'hex' ? 'miter' : 'round'}"/>`
          }
          if (xs.length) {
            g += `<path d="${xs.map((s) => s.d).join('')}" fill="${xCol}" fill-opacity="0.2" stroke="none"/>`
            g += `<path d="${xs.map((s) => s.d).join('')}" stroke="${edgeStroke}" stroke-linejoin="miter"/>`
            const h = xs.map((s) => hatchPath(s.L + 0.5, s.R - 0.5, top + 0.5, bottom - 0.5)).join('')
            if (h) g += `<path d="${h}" stroke="${pal.hatch}" stroke-width="${f(Math.max(hair, 0.9))}" stroke-linecap="butt"/>`
          }
          if (zs) g += `<path d="${zs}" stroke="${zCol}" stroke-opacity="0.8" stroke-linecap="butt"/>`
          waves.push(`<g>${g}</g>`)
          const t: string[] = []
          for (const s of segs) {
            if (s.kind !== 'data') continue
            const raw = isText ? s.text : (nameFor(map, s.text, row.radix) ?? displayBusValue(s.text, row.radix, row.width))
            const shown = ellipsize(raw, s.room + 2, fBus, measure)
            if (!shown) continue
            const tw = measure(shown, fBus)
            const bx0 = s.anchor === 'start' ? s.tx - 3 : s.tx - tw / 2 - 3
            busBoxes.push({ x0: bx0, x1: bx0 + tw + 6, y0: mid - 8, y1: mid + 8 })
            t.push(`<text x="${f(s.tx)}" y="${f(mid + 4.2)}" text-anchor="${s.anchor}">${esc(shown)}</text>`)
          }
          if (t.length) texts.push(`<g transform="translate(${f(X0)} 0)" font-size="${FS.md}" font-weight="${FW.strong}" style="font-variant-numeric:tabular-nums" fill="${pal.ink}">${t.join('')}</g>`)
        }
        // 행 밀기: 이 행이 그린 것(이름 열 글자는 빼고)을 통째로 옮긴다
        if (shifted) {
          const cw = band.slots * slotW
          const cy = y - 3
          const ch = rh + 6
          const clip = (inner: string, ox: number) => `<svg x="${f(ox)}" y="${f(cy)}" width="${f(cw)}" height="${f(ch)}" viewBox="${f(ox)} ${f(cy)} ${f(cw)} ${f(ch)}" overflow="hidden"><g transform="translate(${f(shiftDx)} 0)">${inner}</g></svg>`
          for (let i = w0; i < waves.length; i += 1) waves[i] = clip(waves[i]!, 0)
          // 글자는 이름 열 쪽 여백을 지나 파형 칸의 X0 에서 시작한다
          for (let i = t0; i < texts.length; i += 1) texts[i] = clip(texts[i]!, X0)
          for (let i = bb0; i < busBoxes.length; i += 1) busBoxes[i] = { ...busBoxes[i]!, x0: busBoxes[i]!.x0 + shiftDx, x1: busBoxes[i]!.x1 + shiftDx }
        }
      }
      y += rh
      if (((tick += 1) & 7) === 0) yield
    }
    bands.push({ y0, y1: y })
    // 끊김 표시: 도메인 전체는 눈금부터 마지막 행까지, 행 하나는 그 행만 가른다
    for (const gp of d.gaps ?? []) {
      const gRow = gp.row === null ? undefined : d.rows.find((r) => r.id === gp.row)
      const gx = gp.b * slotW + (gRow ? rowShiftPx(gRow, slotW) : 0)
      if (gp.b < 1 || gx < 0 || gx >= W) continue
      if (gp.row === null) {
        if (y > y0) gapsOut.push(gapPiece(gx, y0, y, knock))
        if (o.ruler !== 'off') gapsOut.push(gapPiece(gx, rt, y0, pal.rulerBand ?? knock))
      } else {
        const sp = rowSpan.get(gp.row)
        if (sp) gapsOut.push(gapPiece(gx, sp.y + 2, sp.y + sp.h - 2, knock))
      }
    }
    if (o.grid && y > y0) {
      const parts: string[] = []
      for (const gx of domainGrid(band).cycles) {
        const x = hl(X0 + Math.min(gx, W), 1, snap)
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
  const labelBox = (text: string, cx0: number, cy: number, border = false): string => {
    const w = Math.ceil(measure(text, fLbl)) + 12
    // a label near the edge of the picture moves inward instead of being cut
    const cx = clampFlagLeft(cx0, w, 0, W) + w / 2
    return (
      `<rect x="${f(cx - w / 2)}" y="${f(cy - 8.5)}" width="${f(w)}" height="17" rx="4" fill="${knock}" stroke="${border ? pal.arrow : 'none'}" stroke-width="${f(Math.max(hair, 0.8))}"/>` +
      `<text x="${f(cx)}" y="${f(cy + 3.9)}" text-anchor="middle" font-size="${FS.sm}" fill="${pal.arrow}" stroke="none">${esc(text)}</text>`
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
    const g0 = arrowGeom(p1, p2, a.shape === 'curve', { bend: a.bend, labelAt: a.labelAt })
    const { d } = g0
    const mid = g0.label
    let g = ''
    if (bg !== null) g += `<path d="${d}" stroke="${knock}" stroke-width="${f(arrowW + 3.5)}" stroke-linecap="butt"/>`
    g += `<path d="${d}" stroke="${pal.arrow}" stroke-width="${f(arrowW)}" stroke-linecap="butt"/>`
    g += `<polygon points="${g0.head}" fill="${pal.arrow}" stroke="${pal.arrow}" stroke-width="0.6" stroke-linejoin="round"/>`
    g += `<circle cx="${f(p1.x)}" cy="${f(p1.y)}" r="2" fill="${pal.arrow}" stroke="none"/>`
    if (a.label) labels.push(labelBox(a.label, mid.x, mid.y, true))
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
      // the flag stays inside the picture: held at the left or right edge it grows toward the inside, the line stays put
      const name = labelOf(m.id)
      const fw = Math.max(14, Math.ceil(measure(name, fLbl)) + 8)
      const fl = clampFlagLeft(xOf(m.t), fw, 0, W)
      markers.push(`<rect x="${f(fl)}" y="${f(mt)}" width="${f(fw)}" height="14" rx="3.5" fill="${pal.marker}" stroke="none"/>`)
      markers.push(
        `<text x="${f(fl + fw / 2)}" y="${f(mt + 10.6)}" text-anchor="middle" font-size="${FS.sm}" font-weight="${FW.strong}" fill="${pal.markerInk}" stroke="none">${esc(name)}</text>`,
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
      markers.push(`<text x="${f(cx)}" y="${f(mt + 10.4)}" text-anchor="middle" font-size="${FS.sm}" fill="${pal.marker}" stroke="none">${esc(text)}</text>`)
    })
  }

  // 마크업: 도형, 펜, 글자 상자
  let markupOut = ''
  if (o.markup && doc.markup?.length) {
    markupOut = buildMarkupSvg(doc.markup, {
      pxPerNs: layout.pxPerNs,
      timeOffset: crop.timeOffset,
      spanNs: doc.cycles * doc.domains[0]!.period,
      // a row inside a closed group stays on the group line, as on screen
      rowTop: (id) => rowTop.get(id) ?? rowTop.get(hiddenAt.get(id) ?? '') ?? null,
      rowH: ROW_H,
      colorOf: (c) => (c === 'text' ? pal.ink : (themedRowColor(c, style.lanes) ?? pal.ink)),
      paper: knock,
      ink: pal.ink,
      solidText: knock,
      height: bottomY,
    })
  }

  // 제목과 설명
  const cap: string[] = []
  let endY = bottomY
  if (title) cap.push(`<text x="${f(ox)}" y="${f(o.padding + M + 15)}" font-size="${FS.lg}" font-weight="${FW.strong}" fill="${pal.ink}">${esc(title)}</text>`)
  if (caption) {
    cap.push(`<text x="${f(ox)}" y="${f(endY + 17)}" font-size="${FS.sm}" fill="${pal.inkDim}">${esc(caption)}</text>`)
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
  if (gapsOut.length) out.push(`<g transform="translate(${f(X0)} 0)">${gapsOut.join('')}</g>`)
  out.push(`<g transform="translate(${f(X0)} 0)">${arrows.join('')}${dimsOut.join('')}${markers.join('')}${labels.join('')}${markupOut}</g>`)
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
