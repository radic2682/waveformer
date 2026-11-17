/**
 * 화면 배치와 파형 모양 계산. React 를 모른다 — 화면과 이미지 내보내기가 같이 쓴다.
 * 좌표는 파형 영역(이름 열 오른쪽) 기준 px 이다.
 */
import {
  type Anchor,
  type Domain,
  type SignalRow,
  type Value,
  type WaveDoc,
  baseDomain,
  clockRowId,
  duration,
  hasClock,
  rowValues,
  slotCount,
  transitions,
} from './model'
import { type FlatEntry, flattenDomain } from './groups'
import type { RowGroup } from './model'

export const NAME_W = 232
export const HEADER_H = 26
export const CLOCK_H = 34
export const ROW_H = 40
/** 그룹 머리줄 높이. 접으면 이 줄이 요약 레인이 된다. */
export const GROUP_H = 28
/** 행 높이 설정: 좁게 / 보통 / 넓게 */
export type RowDensity = 'compact' | 'normal' | 'roomy'
export const ROW_HEIGHTS: Record<RowDensity, number> = { compact: 32, normal: ROW_H, roomy: 48 }
/**
 * High/low 선, 클럭, 버스 상자는 모두 같은 높이(swing)로 행 가운데에 놓는다.
 * 행 높이의 절반이며 짝수 px 로 맞춰 가운데 선이 픽셀 경계에 걸리지 않는다.
 */
export function waveSwing(rowH: number): number {
  return Math.round(rowH / 4) * 2
}

/** 높이 h 인 행(y 에서 시작)에서 파형의 위·아래 선 y. 항상 행 가운데에 맞춘다. */
export function waveBox(y: number, h: number, rowH: number = h): { top: number; bottom: number } {
  const swing = waveSwing(rowH)
  const top = y + (h - swing) / 2
  return { top, bottom: top + swing }
}

/**
 * 전이 모양.
 * - square: 시뮬레이터 뷰어(Verdi, GTKWave …)처럼 직각, 클럭 edge 와 같은 세로선에서 바뀐다.
 * - slope : 데이터시트처럼 사선, edge 직후(clk-to-q)에 바뀐다.
 */
export type EdgeStyle = 'square' | 'slope'

export type LayoutItem =
  | { kind: 'header'; id: string; domain: Domain; y: number; h: number }
  | { kind: 'clock'; id: string; domain: Domain; y: number; h: number }
  | { kind: 'empty'; id: string; domain: Domain; y: number; h: number }
  | { kind: 'row'; id: string; domain: Domain; row: SignalRow; index: number; y: number; h: number; depth?: number }

/** 그룹 머리줄. 행 사이에 끼므로 layout.items 가 아닌 layout.groups 에 둔다. */
export interface GroupItem {
  id: string
  domain: Domain
  group: RowGroup
  /** 최상위 그룹이 0 */
  depth: number
  collapsed: boolean
  /** 그룹이 차지하는 행 번호 범위(안쪽 그룹 포함) */
  first: number
  last: number
  count: number
  y: number
  h: number
}

/** 접힌 그룹 안에 숨은 행 */
export interface HiddenRow {
  row: SignalRow
  domain: Domain
  index: number
  /** 이 행을 숨긴 접힌 그룹 머리줄의 id */
  groupId: string
}

export interface DomainBand {
  domain: Domain
  /** 머리줄 아래(클럭 행 위)부터 */
  y0: number
  /** 첫 신호 행의 위 — async 면 y0 과 같다 */
  rowsY: number
  y1: number
  slots: number
  slotW: number
}

export interface Layout {
  items: LayoutItem[]
  bands: DomainBand[]
  width: number
  height: number
  pxPerNs: number
  edgeStyle: EdgeStyle
  /** 그룹 머리줄(위에서 아래 순서) */
  groups: GroupItem[]
  /** 접혀서 그려지지 않는 행. 키는 행 id. */
  hidden: Record<string, HiddenRow>
  /** 신호 행 하나의 높이(px) */
  rowH: number
}

/** zoom = 기준 도메인 한 사이클의 px 폭 */
export function layoutDoc(doc: WaveDoc, zoom: number, edgeStyle: EdgeStyle = 'square', rowH: number = ROW_H): Layout {
  const pxPerNs = zoom / baseDomain(doc).period
  const items: LayoutItem[] = []
  const bands: DomainBand[] = []
  const groups: GroupItem[] = []
  const hidden: Record<string, HiddenRow> = {}
  let y = 0
  for (const domain of doc.domains) {
    items.push({ kind: 'header', id: `hdr:${domain.id}`, domain, y, h: HEADER_H })
    y += HEADER_H
    const y0 = y
    if (hasClock(domain)) {
      items.push({ kind: 'clock', id: clockRowId(domain.id), domain, y, h: CLOCK_H })
      y += CLOCK_H
    }
    const rowsY = y
    if (domain.rows.length === 0) {
      items.push({ kind: 'empty', id: `empty:${domain.id}`, domain, y, h: rowH })
      y += rowH
    }
    const groupY = new Map<string, number>()
    flattenDomain(domain).forEach((e: FlatEntry) => {
      if (e.type === 'group') {
        if (e.hiddenBy) return
        groupY.set(e.group.id, y)
        groups.push({ id: `grp:${e.group.id}`, domain, group: e.group, depth: e.depth, collapsed: e.group.collapsed, first: e.first, last: e.last, count: e.count, y, h: GROUP_H })
        y += GROUP_H
        return
      }
      if (e.hiddenBy) {
        hidden[e.row.id] = { row: e.row, domain, index: e.index, groupId: `grp:${e.hiddenBy}` }
        return
      }
      items.push({ kind: 'row', id: e.row.id, domain, row: e.row, index: e.index, y, h: rowH, depth: e.depth })
      y += rowH
    })
    bands.push({ domain, y0, rowsY, y1: y, slots: slotCount(doc, domain), slotW: (domain.period / 2) * pxPerNs })
  }
  // 주기가 기준과 나누어떨어지지 않는 도메인은 마지막 칸이 문서 끝을 조금 넘는다. 그림 폭은 그 끝까지 잡는다.
  const width = Math.ceil(Math.max(duration(doc) * pxPerNs, ...bands.map((b) => b.slots * b.slotW)) - 1e-6)
  return { items, bands, width, height: y, pxPerNs, edgeStyle, groups, hidden, rowH }
}

/**
 * 가로 `availW`(px) 안에 문서 전체가 들어오는 zoom(기준 사이클 한 칸의 px 폭).
 * `reserved` 는 이름 열과 오른쪽 여백처럼 파형이 쓰지 못하는 폭이다.
 */
export function fitZoomFor(doc: WaveDoc, availW: number, reserved: number): number {
  const d = duration(doc)
  if (d <= 0) return 48
  return ((availW - reserved) * baseDomain(doc).period) / d
}

export interface DomainGrid {
  /** 사이클 경계의 x (0 포함, 마지막 경계 포함) */
  cycles: number[]
  /** 반 사이클 경계의 x */
  halves: number[]
}

/**
 * 도메인 하나의 세로 격자. 자기 주기에 비례하고 자기 행 구간에만 그린다.
 * x = 사이클 번호 × 주기 × pxPerNs 이므로 도메인이 달라도 같은 시간 축 위에 놓인다.
 */
export function domainGrid(band: DomainBand): DomainGrid {
  const n = Math.ceil(band.slots / 2)
  const cycleW = band.slotW * 2
  const cycles: number[] = []
  const halves: number[] = []
  for (let c = 0; c <= n; c += 1) cycles.push(c * cycleW)
  for (let c = 0; c < n; c += 1) halves.push(c * cycleW + band.slotW)
  return { cycles, halves }
}

export function bandOf(layout: Layout, domainId: string): DomainBand | undefined {
  return layout.bands.find((b) => b.domain.id === domainId)
}

export function itemAtY(layout: Layout, y: number): LayoutItem | undefined {
  return layout.items.find((it) => y >= it.y && y < it.y + it.h)
}

export function itemById(layout: Layout, id: string): LayoutItem | undefined {
  return layout.items.find((it) => it.id === id)
}

export function groupAtY(layout: Layout, y: number): GroupItem | undefined {
  return layout.groups.find((g) => y >= g.y && y < g.y + g.h)
}

/** 도메인의 행 번호가 놓인 세로 구간. 숨은 행은 그 행을 숨긴 그룹 머리줄 자리를 돌려준다. */
export function rowSpanY(layout: Layout, domainId: string, index: number): { y: number; h: number } | null {
  const it = layout.items.find((x) => x.kind === 'row' && x.domain.id === domainId && x.index === index)
  if (it) return { y: it.y, h: it.h }
  const band = bandOf(layout, domainId)
  const row = band?.domain.rows[index]
  const hid = row ? layout.hidden[row.id] : undefined
  const gi = hid ? layout.groups.find((g) => g.id === hid.groupId) : undefined
  return gi ? { y: gi.y, h: gi.h } : null
}

/** y 좌표에 해당하는(그룹 머리줄이면 가장 가까운) 보이는 행의 번호. 보이는 행이 없으면 -1. */
export function rowIndexAtY(layout: Layout, domainId: string, y: number): number {
  let best = -1
  let bestD = Infinity
  for (const it of layout.items) {
    if (it.kind !== 'row' || it.domain.id !== domainId) continue
    if (y >= it.y && y < it.y + it.h) return it.index
    const d = y < it.y ? it.y - y : y - (it.y + it.h)
    if (d < bestD) {
      bestD = d
      best = it.index
    }
  }
  return best
}

/* ── 연결점 ─────────────────────────────────────────────────────────── */

export interface AnchorPoint extends Anchor {
  x: number
  y: number
}

/** 모든 행의 전이 지점. 클럭 행은 모든 반주기 경계(0 포함)가 전이다. */
export function allAnchors(layout: Layout): AnchorPoint[] {
  const out: AnchorPoint[] = []
  for (const it of layout.items) {
    if (it.kind === 'header' || it.kind === 'empty') continue
    const band = bandOf(layout, it.domain.id)
    if (!band) continue
    const cy = it.y + it.h / 2
    if (it.kind === 'clock') {
      for (let b = 0; b < band.slots; b += 1) out.push({ rowId: it.id, b, x: b * band.slotW, y: cy })
    } else {
      const off = dataOffset(band.slotW, it.row.kind, layout.edgeStyle)
      for (const b of transitions(rowValues(it.row, band.slots))) out.push({ rowId: it.id, b, x: b * band.slotW + off, y: cy })
    }
  }
  return out
}

/** 화살표 끝점 좌표. 행이 사라졌으면 null. */
export function anchorPoint(layout: Layout, anchor: Anchor): { x: number; y: number } | null {
  const hid = layout.hidden[anchor.rowId]
  if (hid) {
    // 접힌 그룹 안의 행: 그룹 요약 레인의 같은 시각에 붙는다
    const gi = layout.groups.find((g) => g.id === hid.groupId)
    const band = bandOf(layout, hid.domain.id)
    if (!gi || !band) return null
    return { x: anchor.b * band.slotW + dataOffset(band.slotW, hid.row.kind, layout.edgeStyle), y: gi.y + gi.h / 2 }
  }
  const it = itemById(layout, anchor.rowId)
  if (!it || it.kind === 'header' || it.kind === 'empty') return null
  const band = bandOf(layout, it.domain.id)
  if (!band) return null
  const off = it.kind === 'row' ? dataOffset(band.slotW, it.row.kind, layout.edgeStyle) : 0
  return { x: anchor.b * band.slotW + off, y: it.y + it.h / 2 }
}

export function nearestAnchor(anchors: readonly AnchorPoint[], x: number, y: number, radius: number): AnchorPoint | null {
  let best: AnchorPoint | null = null
  let bestD = radius * radius
  for (const a of anchors) {
    const dx = a.x - x
    const dy = (a.y - y) * 1.6 // 세로로는 조금 덜 너그럽게 — 옆 행을 잘못 잡지 않도록
    const d = dx * dx + dy * dy
    if (d <= bestD) {
      bestD = d
      best = a
    }
  }
  return best
}

/* ── 파형 모양 ──────────────────────────────────────────────────────── */

const f = (n: number) => Math.round(n * 100) / 100

export interface Segment {
  start: number
  end: number
  value: Value
}

export function segments(values: readonly Value[]): Segment[] {
  const out: Segment[] = []
  for (let i = 0; i < values.length; i += 1) {
    const last = out[out.length - 1]
    if (last && last.value === values[i]) last.end = i + 1
    else out.push({ start: i, end: i + 1, value: values[i]! })
  }
  return out
}

/** 전이의 기울기 반폭. 직각이면 0. */
export function slopeOf(slotW: number, style: EdgeStyle = 'slope'): number {
  return style === 'square' ? 0 : Math.min(2.5, slotW / 5)
}

/**
 * 버스 값이 바뀌는 곳의 비스듬한 폭(한쪽, px). 직각·사선 둘 다 같다 —
 * 버스는 데이터시트처럼 끝이 뾰족한 육각형이고, 값이 바뀌는 곳은 X 로 엇갈린다.
 * 짧은 칸에서도 읽히도록 칸 폭의 1/4 로 줄인다.
 */
export function busSlopeOf(slotW: number, _style: EdgeStyle = 'slope'): number {
  return Math.max(0, Math.min(4, slotW / 4))
}

/**
 * 데이터 전이를 클럭 edge 보다 얼마나 뒤에 그릴지(전이 한가운데까지의 거리).
 * 플롭 출력은 edge 직후에 바뀌므로(clk-to-q) edge 순간에는 이전 값이 그대로 보여야 한다 —
 * edge 에 전이를 걸쳐 그리면 setup/hold 를 어긴 것처럼 읽힌다. 그림에만 적용되고 데이터는 그대로다.
 */
export function dataOffset(slotW: number, kind: 'bit' | 'bus' | 'clock', style: EdgeStyle): number {
  if (kind === 'clock') return 0
  if (style === 'square') return 0
  const gap = Math.min(4, slotW * 0.12)
  return gap + (kind === 'bit' ? slopeOf(slotW) : busSlopeOf(slotW))
}

/** 칸 경계 b 의 전이 중심 x. 처음과 끝은 그림의 가장자리 그대로. */
function edgeX(b: number, n: number, slotW: number, off: number): number {
  return b <= 0 ? 0 : b >= n ? n * slotW : b * slotW + off
}

export interface BitShape {
  /** 선(stroke) 경로 */
  d: string
  /** Z 구간의 가운데 선 — 흐리게 따로 그린다 */
  zd: string
  /** X 구간 빗금 다각형 */
  hatches: string[]
}

/** 1-bit 파형. top/bottom 은 high/low 선의 y. */
export function bitShape(values: readonly Value[], slotW: number, top: number, bottom: number, style: EdgeStyle = 'square'): BitShape {
  const mid = (top + bottom) / 2
  const s = slopeOf(slotW, style)
  const off = dataOffset(slotW, 'bit', style)
  const n = values.length
  const levels = (v: Value): number[] => (v === '1' ? [top] : v === '0' ? [bottom] : v === 'z' ? [mid] : [top, bottom])
  const segs = segments(values)
  const parts: string[] = []
  const zparts: string[] = []
  const hatches: string[] = []
  segs.forEach((seg, i) => {
    const prev = segs[i - 1]
    const next = segs[i + 1]
    const x0 = edgeX(seg.start, n, slotW, off)
    const x1 = edgeX(seg.end, n, slotW, off)
    const L = prev ? x0 + s : x0
    const R = next ? x1 - s : x1
    const ys = levels(seg.value)
    for (const y of ys) (seg.value === 'z' ? zparts : parts).push(`M${f(L)} ${f(y)}H${f(R)}`)
    if (next) {
      for (const ya of ys) for (const yb of levels(next.value)) parts.push(`M${f(R)} ${f(ya)}L${f(x1 + s)} ${f(yb)}`)
    }
    if (seg.value === 'x') {
      const pts: [number, number][] = [[L, top], [R, top]]
      if (next) pts.push([x1 + s, levels(next.value)[0]!])
      pts.push([R, bottom], [L, bottom])
      if (prev) pts.push([x0 - s, levels(prev.value)[0]!])
      hatches.push(pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' '))
    }
  })
  return { d: parts.join(''), zd: zparts.join(''), hatches }
}

export interface BusSeg {
  kind: 'data' | 'x' | 'z'
  /** 윤곽(닫힌 육각형 또는 Z 의 가운데 선) */
  d: string
  /** 육각형 꼭짓점. Z 는 선의 두 끝. */
  pts: [number, number][]
  text: string
  cx: number
  /** 글자가 들어갈 수 있는 폭 */
  room: number
  /** 칸의 처음과 끝 x, 윗변·아랫변이 시작하고 끝나는 x, 비스듬한 폭 */
  x0: number
  x1: number
  L: number
  R: number
  s: number
}

/**
 * 버스 윤곽. 값이 바뀌는 곳은 뾰족하게 접힌 육각형 끝이고, 이웃한 칸의 끝이 X 로 엇갈린다.
 * X·Z 칸도 같은 모양의 뾰족한 끝을 가진다(X 는 빗금으로 채우고 Z 는 가운데 선만 긋는다).
 * 문서의 처음과 끝은 평평하게 닫는다.
 */
export function busShape(values: readonly Value[], slotW: number, top: number, bottom: number, style: EdgeStyle = 'square'): BusSeg[] {
  const mid = (top + bottom) / 2
  const s = busSlopeOf(slotW, style)
  const off = dataOffset(slotW, 'bus', style)
  const n = values.length
  const segs = segments(values)
  return segs.map((seg, i) => {
    const hasPrev = i > 0
    const hasNext = i < segs.length - 1
    const x0 = edgeX(seg.start, n, slotW, off)
    const x1 = edgeX(seg.end, n, slotW, off)
    const L = hasPrev ? x0 + s : x0
    const R = hasNext ? x1 - s : x1
    if (seg.value === 'z') {
      return { kind: 'z', d: `M${f(x0)} ${f(mid)}H${f(x1)}`, pts: [[x0, mid], [x1, mid]], text: '', cx: (x0 + x1) / 2, room: 0, x0, x1, L, R, s }
    }
    const pts: [number, number][] = []
    if (hasPrev) pts.push([x0, mid], [L, top])
    else pts.push([x0, top])
    if (hasNext) pts.push([R, top], [x1, mid], [R, bottom])
    else pts.push([x1, top], [x1, bottom])
    pts.push([L, bottom])
    const d = `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`
    return {
      kind: seg.value === 'x' ? 'x' : 'data',
      d,
      pts,
      text: seg.value === 'x' ? '' : seg.value,
      cx: (x0 + x1) / 2,
      room: x1 - x0 - 2 * s - 6,
      x0,
      x1,
      L,
      R,
      s,
    }
  })
}

/** 대략적인 글자 폭으로 잘라 말줄임표를 붙인다. */
export function fitText(text: string, room: number, charW = 7): string {
  const max = Math.floor(room / charW)
  if (max <= 0) return ''
  if (text.length <= max) return text
  if (max === 1) return '…'
  return `${text.slice(0, max - 1)}…`
}

export function clockPath(slots: number, slotW: number, top: number, bottom: number): string {
  const parts: string[] = [`M0 ${f(bottom)}V${f(top)}`]
  for (let i = 0; i < slots; i += 1) {
    // 짝수 칸은 high, 홀수 칸은 low. 칸 끝에서 반대 레벨로 넘어간다.
    parts.push(`H${f((i + 1) * slotW)}`)
    if (i < slots - 1) parts.push(`V${f(i % 2 === 0 ? bottom : top)}`)
  }
  return parts.join('')
}

/* ── 화살표 ─────────────────────────────────────────────────────────── */

/** 화살촉: 꼭짓점(tip)에서 방향 u 의 반대쪽으로 hl 만큼 물러난 밑변의 가운데에 선이 들어간다. */
export interface ArrowHeadSize {
  len: number
  half: number
}

export const ARROW_HEAD: ArrowHeadSize = { len: 8, half: 3.2 }
export const DIM_HEAD: ArrowHeadSize = { len: 7, half: 2.8 }

/** 꼭짓점 tip, 진행 방향 단위 벡터 u 의 삼각형. 점 문자열("x,y x,y x,y")과 밑변 가운데를 돌려준다. */
export function arrowHead(tip: { x: number; y: number }, u: { x: number; y: number }, size: ArrowHeadSize = ARROW_HEAD): { points: string; base: { x: number; y: number } } {
  const bx = tip.x - u.x * size.len
  const by = tip.y - u.y * size.len
  const points = `${f(tip.x)},${f(tip.y)} ${f(bx - u.y * size.half)},${f(by + u.x * size.half)} ${f(bx + u.y * size.half)},${f(by - u.x * size.half)}`
  return { points, base: { x: bx, y: by } }
}

export interface ArrowGeom {
  /** 선. 화살촉 밑변에서 끝난다(촉 안으로 살짝 겹침). */
  d: string
  head: string
  mid: { x: number; y: number }
  /** 화살촉이 향하는 단위 벡터. 곡선이면 끝점의 접선이다. */
  dir: { x: number; y: number }
  tip: { x: number; y: number }
  /** 화살촉 밑변의 가운데 */
  base: { x: number; y: number }
  /** 곡선이면 3차 베지어 제어점, 직선이면 null */
  bezier: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] | null
}

const CURVE_BEND = (32 * Math.PI) / 180

/**
 * 두 전이를 잇는 화살표. 직선은 곧게, 곡선은 S 자로 휘되 양 끝 접선이 같아서
 * 곡선의 마지막 부분이 화살촉 방향과 같게 들어간다. 위쪽 끝은 두 점을 잇는 방향에서
 * 최대 32도까지만 수평 쪽으로 눕는다 — 더 눕히면 촉이 납작해 보인다.
 */
export function arrowGeom(p1: { x: number; y: number }, p2: { x: number; y: number }, curve: boolean): ArrowGeom {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const len = Math.hypot(dx, dy)
  const hl = Math.max(4.5, Math.min(ARROW_HEAD.len, len * 0.55))
  const size: ArrowHeadSize = { len: hl, half: (hl * ARROW_HEAD.half) / ARROW_HEAD.len }
  const lap = Math.min(1.5, hl * 0.4)
  let u: { x: number; y: number }
  let bez: ArrowGeom['bezier'] = null
  if (curve && len > 6) {
    const sx = dx >= 0 ? 1 : -1
    const theta = Math.atan2(dy, Math.max(Math.abs(dx), 1e-6))
    const bend = Math.sign(theta) * Math.min(Math.abs(theta), CURVE_BEND * Math.min(1, len / 70))
    const ang = theta - bend
    u = { x: sx * Math.cos(ang), y: Math.sin(ang) }
  } else {
    u = len > 0 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 }
  }
  const head = arrowHead(p2, u, size)
  const base = head.base
  const end = { x: p2.x - u.x * (hl - lap), y: p2.y - u.y * (hl - lap) }
  let d: string
  let mid: { x: number; y: number }
  if (curve && len > 6) {
    const k = Math.hypot(base.x - p1.x, base.y - p1.y) * 0.3
    const c1 = { x: p1.x + u.x * k, y: p1.y + u.y * k }
    const c2 = { x: base.x - u.x * k, y: base.y - u.y * k }
    bez = [p1, c1, c2, base]
    d = `M${f(p1.x)} ${f(p1.y)}C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(base.x)} ${f(base.y)}L${f(end.x)} ${f(end.y)}`
    mid = { x: (p1.x + 3 * c1.x + 3 * c2.x + base.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + base.y) / 8 }
  } else {
    d = `M${f(p1.x)} ${f(p1.y)}L${f(end.x)} ${f(end.y)}`
    mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
  }
  return { d, head: head.points, mid, dir: u, tip: p2, base, bezier: bez }
}

/* ── 시간 치수 ─────────────────────────────────────────────────────── */

/** 치수 글자의 화면 폭 추정(11px): 한글은 두 칸 */
export function dimTextWidth(text: string): number {
  let w = 0
  for (const ch of text) w += ch.charCodeAt(0) > 0x2000 ? 11 : 6.3
  return Math.ceil(w)
}

export interface DimGeom {
  x1: number
  x2: number
  /** 치수선의 y */
  y: number
  /** 끝점에서 치수선까지의 보조선 */
  ext: string
  line: string
  /** 양 끝 화살촉 */
  heads: string[]
  /** 글자 중심 */
  tx: number
  ty: number
  /** 글자가 치수선 위에 얹히는가(좁으면 오른쪽 바깥) */
  inside: boolean
  /** 글자 상자(가로 중심 기준 폭, 높이 17) */
  boxW: number
}

const DIM_OFFSET = 15
const HEAD_L = DIM_HEAD.len

/** 두 끝점 사이의 치수선. side 는 두 끝점 행의 위(above)나 아래(below)로 띄운다. */
export function dimGeom(p1: { x: number; y: number }, p2: { x: number; y: number }, side: 'above' | 'below', textW: number): DimGeom {
  const x1 = Math.min(p1.x, p2.x)
  const x2 = Math.max(p1.x, p2.x)
  const y = side === 'above' ? Math.min(p1.y, p2.y) - DIM_OFFSET : Math.max(p1.y, p2.y) + DIM_OFFSET
  const over = side === 'above' ? -3 : 3
  const ext = [p1, p2].map((p) => `M${f(p.x)} ${f(p.y)}V${f(y + over)}`).join('')
  const span = x2 - x1
  const inward = span < HEAD_L * 2 + 4
  const head = (x: number, dir: 1 | -1) => arrowHead({ x, y }, { x: -dir, y: 0 }, DIM_HEAD).points
  // 좁으면 화살촉을 바깥에서 안쪽으로 향하게 하고 선을 바깥으로 뺀다
  const heads = inward ? [head(x1, -1), head(x2, 1)] : [head(x1, 1), head(x2, -1)]
  const line = inward ? `M${f(x1 - 12)} ${f(y)}H${f(x2 + 12)}` : `M${f(x1 + HEAD_L - 0.5)} ${f(y)}H${f(x2 - HEAD_L + 0.5)}`
  const boxW = textW + 10
  const inside = span >= boxW + 2 * HEAD_L + 6
  // 좁으면 글자를 치수선 바깥쪽(위 또는 아래)으로 비켜 놓는다
  const tx = (x1 + x2) / 2
  const ty = inside ? y : side === 'above' ? y - 11 : y + 11
  return { x1, x2, y, ext, line, heads, tx, ty, inside, boxW }
}

/* ── 클럭 행 ────────────────────────────────────────────────────────── */

export interface ClockRowShape {
  /** 선 경로 (도메인 클럭과 같은 직각 모양) */
  d: string
  /** High 구간을 옅게 채우는 사각형들 */
  highs: string
  /** rising edge 의 작은 화살촉(칸이 넉넉할 때만) */
  marks: string
}

/** 값에서 만든 클럭 행 모양. 도메인 클럭 행과 같은 높이·직각 모서리·화살촉을 쓴다. */
export function clockRowShape(values: readonly Value[], slotW: number, top: number, bottom: number): ClockRowShape {
  const mid = (top + bottom) / 2
  const d = bitShape(values, slotW, top, bottom, 'square').d
  const highs: string[] = []
  const marks: string[] = []
  const withMarks = slotW * 2 >= 30
  for (const seg of segments(values)) {
    if (seg.value !== '1') continue
    const w = (seg.end - seg.start) * slotW
    highs.push(`M${f(seg.start * slotW)} ${f(top)}h${f(w)}V${f(bottom)}h${f(-w)}Z`)
    if (withMarks && seg.start > 0) {
      const x = seg.start * slotW
      marks.push(`M${f(x - 3)} ${f(mid + 2.5)}L${f(x)} ${f(mid - 2.5)}L${f(x + 3)} ${f(mid + 2.5)}Z`)
    }
  }
  return { d, highs: highs.join(''), marks: marks.join('') }
}
