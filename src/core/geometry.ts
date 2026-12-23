/**
 * 화면 배치와 파형 모양 계산. React 를 모른다 — 화면과 이미지 내보내기가 같이 쓴다.
 * 좌표는 파형 영역(이름 열 오른쪽) 기준 px 이다.
 */
import {
  type Anchor,
  type Domain,
  type SignalRow,
  clockOf,
  clockSlice,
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
import type { RowGroup, RowKind, RowStyle } from './model'
import { STYLE_DEFAULTS } from './rowstyle'
import { lowerBound, transitionList } from './lod'
import { rowHeightMult } from './analog'
import { runsAroundBy } from './segments'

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
  /** Top of the domain's block (its header row) */
  top: number
  /** Bottom of the block: the rows' end, plus the tail under the last domain */
  bottom: number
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

/** Space the screen leaves around domain blocks. Export keeps the default (none). */
export interface BlockGaps {
  /** above the first block */
  top: number
  /** between two blocks */
  between: number
  /** room inside the last block, under its rows (the add-row chips) */
  tail: number
}
export const NO_GAPS: BlockGaps = { top: 0, between: 0, tail: 0 }
/** The editor puts each clock domain in its own block with this much workspace between them. */
export const BLOCK_GAP = 12
/** Default room for the add-row chips under the last domain (the editor measures the real height). */
export const CHIPS_TAIL = 52
export const SCREEN_GAPS: BlockGaps = { top: BLOCK_GAP, between: BLOCK_GAP, tail: CHIPS_TAIL }
/** Below the last block: the gap, the add-domain button and some air. */
export const ADD_DOMAIN_H = 28
export const END_PAD = BLOCK_GAP + ADD_DOMAIN_H + 16

/** zoom = 기준 도메인 한 사이클의 px 폭 */
export function layoutDoc(doc: WaveDoc, zoom: number, edgeStyle: EdgeStyle = 'square', rowH: number = ROW_H, gaps: BlockGaps = NO_GAPS): Layout {
  const pxPerNs = zoom / baseDomain(doc).period
  const items: LayoutItem[] = []
  const bands: DomainBand[] = []
  const groups: GroupItem[] = []
  const hidden: Record<string, HiddenRow> = {}
  let y = gaps.top
  for (const [di, domain] of doc.domains.entries()) {
    if (di > 0) y += gaps.between
    const top = y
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
      const rh = rowH * rowHeightMult(e.row)
      items.push({ kind: 'row', id: e.row.id, domain, row: e.row, index: e.index, y, h: rh, depth: e.depth })
      y += rh
    })
    const last = di === doc.domains.length - 1
    const bottom = last ? y + gaps.tail : y
    bands.push({ domain, top, bottom, y0, rowsY, y1: y, slots: slotCount(doc, domain), slotW: (domain.period / 2) * pxPerNs })
    if (last) y = bottom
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

/**
 * 모든 행의 전이 지점. 클럭 행은 모든 반주기 경계(0 포함)가 전이다.
 * range 를 주면 그 가로 구간(content x) 안의 지점만 모은다 — 긴 문서에서 화면 밖 지점까지 만들지 않으려는 것이다.
 */
/** 행 밀기가 옮기는 가로 거리(px). 클럭 행과 도메인 클럭은 밀지 않는다. */
export function rowShiftPx(row: { kind: string; shift?: number }, slotW: number): number {
  return row.kind === 'clock' || !row.shift ? 0 : row.shift * 2 * slotW
}

export interface DividerStroke {
  d: string
  w: number
  dash?: string
  round?: boolean
}

/** Gap between a divider line's ends and the edge of the wave area (px). */
export const DIVIDER_INSET = 8

/** Smallest height of the hover and click area of a divider row (px). The line itself stays thin. */
export const DIVIDER_HIT_MIN = 24

/** The hover and click box of a divider row that sits at y with height h: at least DIVIDER_HIT_MIN tall, centred on the row. */
export function dividerHitBox(y: number, h: number): { y: number; h: number } {
  const hh = Math.max(h, DIVIDER_HIT_MIN)
  return { y: y + h / 2 - hh / 2, h: hh }
}

/** The divider row whose hit box holds y (the nearest centre wins where two overlap). */
export function dividerAtY(layout: Layout, y: number): { id: string; y: number; h: number } | null {
  let best: { id: string; y: number; h: number; d: number } | null = null
  for (const it of layout.items) {
    if (it.kind !== 'row' || it.row.kind !== 'divider') continue
    const box = dividerHitBox(it.y, it.h)
    if (y < box.y || y >= box.y + box.h) continue
    const d = Math.abs(y - (it.y + it.h / 2))
    if (!best || d < best.d) best = { id: it.id, y: it.y, h: it.h, d }
  }
  return best ? { id: best.id, y: best.y, h: best.h } : null
}

/**
 * A divider's strokes over x0..x1 at height mid. Every stroke has rounded caps and the ends are inset
 * by DIVIDER_INSET so the line sits inside the wave area's grid. blank has no line.
 */
export function dividerStrokes(style: string, x0: number, x1: number, mid: number): DividerStroke[] {
  const a = x0 + DIVIDER_INSET
  const b = x1 - DIVIDER_INSET
  const h = (y: number) => `M${f(a)} ${f(y)}H${f(Math.max(a, b))}`
  switch (style) {
    case 'blank':
      return []
    case 'dashed':
      return [{ d: h(mid), w: 1.25, dash: '5 5', round: true }]
    case 'dotted':
      return [{ d: h(mid), w: 1.8, dash: '0.1 4.6', round: true }]
    case 'thick':
      return [{ d: h(mid), w: 2.5, round: true }]
    case 'double':
      return [{ d: h(mid - 1.5), w: 1.1, round: true }, { d: h(mid + 1.5), w: 1.1, round: true }]
    default:
      return [{ d: h(mid), w: 1.25, round: true }]
  }
}

/** 클럭 행(분주, 게이트)의 값은 저장되지 않는다. [lo, hi) 안의 전이 경계만 규칙에서 만든다. */
function clockRowEdges(row: SignalRow, lo: number, hi: number): number[] {
  const from = Math.max(1, lo)
  if (hi <= from) return []
  const v = clockSlice(clockOf(row), from - 1, hi)
  const out: number[] = []
  for (let i = 1; i < v.length; i += 1) if (v[i] !== v[i - 1]) out.push(from - 1 + i)
  return out
}

export function allAnchors(layout: Layout, range?: { x0: number; x1: number }): AnchorPoint[] {
  const out: AnchorPoint[] = []
  for (const it of layout.items) {
    if (it.kind === 'header' || it.kind === 'empty') continue
    if (it.kind === 'row' && it.row.kind === 'divider') continue
    const band = bandOf(layout, it.domain.id)
    if (!band) continue
    const cy = it.y + it.h / 2
    const dx = it.kind === 'row' ? rowShiftPx(it.row, band.slotW) : 0
    // 칸 번호 범위(여유 두 칸)
    const lo = range ? Math.max(0, Math.floor((range.x0 - dx) / band.slotW) - 2) : 0
    const hi = range ? Math.min(band.slots, Math.ceil((range.x1 - dx) / band.slotW) + 2) : band.slots
    if (it.kind === 'clock') {
      for (let b = lo; b < hi; b += 1) out.push({ rowId: it.id, b, x: b * band.slotW, y: cy })
    } else {
      const off = dataOffset(band.slotW, it.row.kind, layout.edgeStyle)
      if (range && it.row.kind === 'clock') {
        for (const b of clockRowEdges(it.row, lo, hi)) out.push({ rowId: it.id, b, x: b * band.slotW + off + dx, y: cy })
      } else if (range) {
        const tl = transitionList(it.row.values, band.slots, it.row.breaks)
        for (let i = lowerBound(tl, Math.max(1, lo)); i < tl.length && tl[i]! < hi; i += 1) out.push({ rowId: it.id, b: tl[i]!, x: tl[i]! * band.slotW + off + dx, y: cy })
      } else {
        for (const b of transitions(rowValues(it.row, band.slots), it.row.breaks)) out.push({ rowId: it.id, b, x: b * band.slotW + off + dx, y: cy })
      }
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
    return { x: anchor.b * band.slotW + dataOffset(band.slotW, hid.row.kind, layout.edgeStyle) + rowShiftPx(hid.row, band.slotW), y: gi.y + gi.h / 2 }
  }
  const it = itemById(layout, anchor.rowId)
  if (!it || it.kind === 'header' || it.kind === 'empty') return null
  const band = bandOf(layout, it.domain.id)
  if (!band) return null
  const off = it.kind === 'row' ? dataOffset(band.slotW, it.row.kind, layout.edgeStyle) : 0
  const dx = it.kind === 'row' ? rowShiftPx(it.row, band.slotW) : 0
  return { x: anchor.b * band.slotW + off + dx, y: it.y + it.h / 2 }
}

/**
 * The same answer as nearestAnchor(allAnchors(layout), x, y, radius), without building the anchor list: only the rows within
 * reach vertically are looked at, and in each one only the transitions inside the radius (binary search). Hover over a
 * long diagram costs the rows, not the number of transitions.
 */
export function nearestAnchorIn(layout: Layout, x: number, y: number, radius: number): AnchorPoint | null {
  let best: AnchorPoint | null = null
  let bestD = radius * radius
  for (const it of layout.items) {
    if (it.kind === 'header' || it.kind === 'empty') continue
    if (it.kind === 'row' && it.row.kind === 'divider') continue
    const cy = it.y + it.h / 2
    const dyp = (cy - y) * 1.6
    if (dyp * dyp > bestD) continue
    const band = bandOf(layout, it.domain.id)
    if (!band) continue
    const dx = it.kind === 'row' ? rowShiftPx(it.row, band.slotW) : 0
    const take = (b: number, ax: number) => {
      const ddx = ax - x
      const d = ddx * ddx + dyp * dyp
      if (d <= bestD) {
        bestD = d
        best = { rowId: it.id, b, x: ax, y: cy }
      }
    }
    const reach = Math.sqrt(bestD)
    if (it.kind === 'clock') {
      const b0 = Math.max(0, Math.ceil((x - reach) / band.slotW))
      const b1 = Math.min(band.slots - 1, Math.floor((x + reach) / band.slotW))
      for (let b = b0; b <= b1; b += 1) take(b, b * band.slotW)
    } else {
      const off = dataOffset(band.slotW, it.row.kind, layout.edgeStyle)
      const b0 = Math.max(1, Math.ceil((x - reach - off - dx) / band.slotW))
      const b1 = Math.min(band.slots - 1, Math.floor((x + reach - off - dx) / band.slotW))
      if (it.row.kind === 'clock') {
        for (const b of clockRowEdges(it.row, b0, b1 + 1)) take(b, b * band.slotW + off + dx)
      } else {
        const tl = transitionList(it.row.values, band.slots, it.row.breaks)
        for (let i = lowerBound(tl, b0); i < tl.length && tl[i]! <= b1; i += 1) take(tl[i]!, tl[i]! * band.slotW + off + dx)
      }
    }
  }
  return best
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

/** 같은 값이 이어진 칸 덩어리. breaks 에 든 칸에서는 값이 같아도 새 덩어리가 시작된다. */
export function segments(values: readonly Value[], breaks?: readonly number[]): Segment[] {
  const out: Segment[] = []
  const br = breaks && breaks.length ? new Set(breaks) : null
  for (let i = 0; i < values.length; i += 1) {
    const last = out[out.length - 1]
    if (last && last.value === values[i] && !(br && br.has(i))) last.end = i + 1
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
export function dataOffset(slotW: number, kind: RowKind, style: EdgeStyle): number {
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
  /** empty: 글자가 없는 text 칸(상자를 그리지 않는다) */
  kind: 'data' | 'x' | 'z' | 'empty'
  /** 윤곽(닫힌 육각형 또는 Z 의 가운데 선) */
  d: string
  /** 육각형 꼭짓점. Z 는 선의 두 끝. */
  pts: [number, number][]
  text: string
  cx: number
  /** 글자를 놓을 x 와 맞춤(center 면 가운데, left 면 왼쪽 끝) */
  tx: number
  anchor: 'middle' | 'start'
  /** 글자가 들어갈 수 있는 폭 */
  room: number
  /** 칸의 처음과 끝 x, 윗변·아랫변이 시작하고 끝나는 x, 비스듬한 폭 */
  x0: number
  x1: number
  L: number
  R: number
  s: number
}

export interface BusOpts {
  /** 칸 꾸밈. 없으면 bus 기본(육각형). */
  style?: RowStyle
  /** text 행: 값이 글자 그대로이고 빈 값은 상자를 그리지 않는다 */
  text?: boolean
  /** 값이 같아도 새 구간이 시작되는 칸 번호(values 안 번호) */
  breaks?: readonly number[]
}

function roundedBox(L: number, R: number, top: number, bottom: number, radius: number): string {
  const r = Math.min(radius, (R - L) / 2, (bottom - top) / 2)
  if (r < 0.5) return `M${f(L)} ${f(top)}H${f(R)}V${f(bottom)}H${f(L)}Z`
  const a = (x: number, y: number) => `A${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y)}`
  return `M${f(L + r)} ${f(top)}H${f(R - r)}${a(R, top + r)}V${f(bottom - r)}${a(R - r, bottom)}H${f(L + r)}${a(L, bottom - r)}V${f(top + r)}${a(L + r, top)}Z`
}

/**
 * 버스 윤곽. 기본(hex)은 값이 바뀌는 곳이 뾰족하게 접힌 육각형 끝이고, 이웃한 칸의 끝이 X 로 엇갈린다.
 * rect 는 세로 모서리 상자, round 는 둥근 상자이고 이웃한 상자 사이에 작은 틈을 둔다.
 * X·Z 칸도 같은 모양의 끝을 가진다(X 는 빗금으로 채우고 Z 는 가운데 선만 긋는다).
 * 문서의 처음과 끝은 평평하게 닫는다. text 행은 빈 값에서 상자를 그리지 않고, 빈 칸과 맞닿은 끝은 평평하다.
 */
export function busShape(values: readonly Value[], slotW: number, top: number, bottom: number, style: EdgeStyle = 'square', opts: BusOpts = {}): BusSeg[] {
  return busShapeFromSegments(segments(values, opts.breaks), values.length, slotW, top, bottom, style, opts)
}

/**
 * Outline of the one box that covers slot, from the cells around it only (the box and its two neighbours), so selecting
 * a segment in a long row costs the size of that segment. Same shape as busShape(...)[index of that box].d.
 */
export function busBoxAtBy(get: (i: number) => Value | undefined, n: number, slot: number, slotW: number, top: number, bottom: number, style: EdgeStyle = 'square', opts: BusOpts = {}): BusSeg | null {
  const r = runsAroundBy(get, n, slot, opts.breaks)
  if (!r) return null
  const segs: Segment[] = [...(r.prev ? [r.prev] : []), r.cur, ...(r.next ? [r.next] : [])]
  const shapes = busShapeFromSegments(segs, n, slotW, top, bottom, style, opts)
  return shapes[r.prev ? 1 : 0] ?? null
}

/**
 * The same outline from segments that are already known (runs of one value over n slots), so a far zoomed-out
 * row can be drawn from the few segments it has instead of from one value per slot. `opts.breaks` is not used here:
 * the segments already carry their starts.
 */
export function busShapeFromSegments(segs: readonly Segment[], n: number, slotW: number, top: number, bottom: number, style: EdgeStyle = 'square', opts: BusOpts = {}): BusSeg[] {
  const st = opts.style ?? STYLE_DEFAULTS.bus
  const text = opts.text === true
  const hex = st.shape === 'hex'
  const mid = (top + bottom) / 2
  const gap = hex ? 0 : st.shape === 'round' ? 1.5 : 1
  const off = dataOffset(slotW, 'bus', style)
  const isEmpty = (v: Value) => text && v === ''
  // 이웃이 상자를 가졌는가. 육각형은 Z 도 이웃으로 친다(가운데 선이 뾰족한 끝에 닿는다). 상자 모양은 상자끼리만 틈을 둔다.
  const boxed = (v: Value | undefined) => v !== undefined && !isEmpty(v) && (hex || text || v !== 'z')
  // 뾰족한 끝의 폭은 칸이 아니라 값 구간이 화면에서 실제로 차지하는 폭으로 정한다.
  // 경계 하나에 두 구간이 같은 값을 써야 X 가 닫힌다(좁은 쪽 폭의 1/4, 최대 4px).
  const xs = segs.map((seg) => [edgeX(seg.start, n, slotW, off), edgeX(seg.end, n, slotW, off)] as const)
  const bound = (i: number) => (hex ? Math.max(0, Math.min(4, Math.min(xs[i]![1] - xs[i]![0], xs[i + 1]![1] - xs[i + 1]![0]) / 4)) : 0)
  return segs.map((seg, i) => {
    const sL = i > 0 ? bound(i - 1) : 0
    const sR = i < segs.length - 1 ? bound(i) : 0
    const s = Math.max(sL, sR)
    const hasPrev = i > 0 && boxed(segs[i - 1]!.value)
    const hasNext = i < segs.length - 1 && boxed(segs[i + 1]!.value)
    const x0 = edgeX(seg.start, n, slotW, off)
    const x1 = edgeX(seg.end, n, slotW, off)
    // 육각형은 그림 양 끝이 아니면 늘 뾰족하다(빈 칸 옆에 혼자 있는 상자도 <값> 모양)
    const ptL = hex && i > 0
    const ptR = hex && i < segs.length - 1
    const L = hex ? (ptL ? x0 + sL : x0) : x0 + (hasPrev ? gap : 0)
    const R = hex ? (ptR ? x1 - sR : x1) : x1 - (hasNext ? gap : 0)
    const cx = (x0 + x1) / 2
    if (!text && seg.value === 'z') {
      return { kind: 'z', d: `M${f(x0)} ${f(mid)}H${f(x1)}`, pts: [[x0, mid], [x1, mid]], text: '', cx, tx: cx, anchor: 'middle', room: 0, x0, x1, L, R, s }
    }
    if (isEmpty(seg.value)) {
      return { kind: 'empty', d: '', pts: [], text: '', cx, tx: cx, anchor: 'middle', room: 0, x0, x1, L, R, s }
    }
    let pts: [number, number][]
    let d: string
    if (hex) {
      pts = []
      if (ptL) pts.push([x0, mid], [L, top])
      else pts.push([x0, top])
      if (ptR) pts.push([R, top], [x1, mid], [R, bottom])
      else pts.push([x1, top], [x1, bottom])
      pts.push([L, bottom])
      d = `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`
    } else {
      pts = [[L, top], [R, top], [R, bottom], [L, bottom]]
      d = st.shape === 'round' ? roundedBox(L, R, top, bottom, st.radius) : `M${f(L)} ${f(top)}H${f(R)}V${f(bottom)}H${f(L)}Z`
    }
    const isX = !text && seg.value === 'x'
    const pad = hex ? sL + 5 : 5 + (st.shape === 'round' ? Math.min(st.radius, 8) * 0.4 : 0)
    const left = st.align === 'left'
    const tx = left ? L + pad : (L + R) / 2
    // 가운데 맞춤의 육각형은 예전 값을 그대로 쓴다(글자 폭이 달라지지 않게)
    const room = left ? R - tx - (hex ? sR + 2 : 4) : hex ? x1 - x0 - sL - sR - 6 : R - L - 2 * pad
    return { kind: isX ? 'x' : 'data', d, pts, text: isX ? '' : seg.value, cx, tx, anchor: left ? 'start' : 'middle', room, x0, x1, L, R, s }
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
  /** 레이블 가운데. 곡선의 가운데(mid)에서 labelAt 만큼 옮긴 자리 */
  label: { x: number; y: number }
  /** 곡선이면 3차 베지어 제어점, 직선이면 null */
  bezier: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] | null
}

const CURVE_BEND = (32 * Math.PI) / 180

type Pt = { x: number; y: number }
export interface ArrowShapeOpts {
  /** 코드 기준 곡선 휘어짐(model 의 ArrowOffset). 없으면 기본 곡선 */
  bend?: { u: number; v: number } | null
  /** 코드 기준 레이블 이동 */
  labelAt?: { u: number; v: number } | null
}

/** 코드(p1→p2) 기준 (u, v)를 화면 벡터로. v 는 코드를 90도 돌린 방향이다. */
export function chordVector(p1: Pt, p2: Pt, o: { u: number; v: number }): Pt {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  return { x: o.u * dx - o.v * dy, y: o.u * dy + o.v * dx }
}

/** chordVector 의 반대: 화면 벡터를 코드 기준 (u, v)로. 코드가 점이면 null. */
export function vectorToChord(p1: Pt, p2: Pt, vec: Pt): { u: number; v: number } | null {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const l2 = dx * dx + dy * dy
  if (l2 < 1e-6) return null
  return { u: (vec.x * dx + vec.y * dy) / l2, v: (-vec.x * dy + vec.y * dx) / l2 }
}

/**
 * 곡선 화살표의 기본 휘어짐(화면 벡터). 바로 아래나 위의 행으로 가는 짧고 가파른 화살표는 S 자가
 * 거의 직선으로 보이므로 오른쪽으로 불룩하게 휘어 촉과 레이블이 선과 겹치지 않게 한다.
 * 가로로 충분히 먼 화살표는 null(기본 S 곡선)이다.
 */
export function defaultBendVec(p1: Pt, p2: Pt): Pt | null {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const len = Math.hypot(dx, dy)
  if (len <= 6) return null
  const w = Math.max(0, 1 - Math.abs(dx) / 72)
  if (w < 0.08 || Math.abs(dy) < 4) return null
  return { x: Math.min(40 * w, len * 0.6), y: 0 }
}

/**
 * 두 전이를 잇는 화살표. 직선은 곧게, 곡선은 S 자로 휘되 양 끝 접선이 같아서
 * 곡선의 마지막 부분이 화살촉 방향과 같게 들어간다. 위쪽 끝은 두 점을 잇는 방향에서
 * 최대 32도까지만 수평 쪽으로 눕는다 — 더 눕히면 촉이 납작해 보인다.
 */
export function arrowGeom(p1: { x: number; y: number }, p2: { x: number; y: number }, curve: boolean, opts: ArrowShapeOpts = {}): ArrowGeom {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const len = Math.hypot(dx, dy)
  const cmid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
  // 곡선이 지나가는 가운데 점까지의 벡터: 정한 휘어짐, 없으면 기본 휘어짐
  const bendVec: Pt | null = curve && len > 6 ? (opts.bend ? chordVector(p1, p2, opts.bend) : defaultBendVec(p1, p2)) : null
  const ctrl: Pt | null = bendVec ? { x: cmid.x + 2 * bendVec.x, y: cmid.y + 2 * bendVec.y } : null
  const placeLabel = (mid: Pt): Pt => {
    if (!opts.labelAt) return mid
    const v = chordVector(p1, p2, opts.labelAt)
    return { x: mid.x + v.x, y: mid.y + v.y }
  }
  const hl = Math.max(4.5, Math.min(ARROW_HEAD.len, len * 0.55))
  const size: ArrowHeadSize = { len: hl, half: (hl * ARROW_HEAD.half) / ARROW_HEAD.len }
  const lap = Math.min(1.5, hl * 0.4)
  let u: { x: number; y: number }
  let bez: ArrowGeom['bezier'] = null
  if (ctrl) {
    // 끝에서 제어점 쪽으로 들어오는 방향
    const cx = p2.x - ctrl.x
    const cy = p2.y - ctrl.y
    const cl = Math.hypot(cx, cy)
    u = cl > 1e-6 ? { x: cx / cl, y: cy / cl } : { x: 1, y: 0 }
  } else if (curve && len > 6) {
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
  if (ctrl) {
    // 2차 곡선을 3차로 올려 쓴다
    const c1 = { x: p1.x + (2 / 3) * (ctrl.x - p1.x), y: p1.y + (2 / 3) * (ctrl.y - p1.y) }
    const c2 = { x: base.x + (2 / 3) * (ctrl.x - base.x), y: base.y + (2 / 3) * (ctrl.y - base.y) }
    bez = [p1, c1, c2, base]
    d = `M${f(p1.x)} ${f(p1.y)}C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(base.x)} ${f(base.y)}L${f(end.x)} ${f(end.y)}`
    mid = { x: (p1.x + 3 * c1.x + 3 * c2.x + base.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + base.y) / 8 }
  } else if (curve && len > 6) {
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
  return { d, head: head.points, mid, label: placeLabel(mid), dir: u, tip: p2, base, bezier: bez }
}

/**
 * 선택한 화살표의 굽힘 손잡이 자리. 보통은 곡선의 가운데이지만, 레이블 상자가 거기 걸려 있으면
 * 곡선을 따라 가운데에서 가장 가까운 레이블 밖의 점으로 비킨다. 손잡이는 레이블 글자 위에 앉지 않는다.
 * labelW 는 레이블 상자의 폭(없으면 null).
 */
export function arrowHandlePoint(g: ArrowGeom, p1: Pt, p2: Pt, labelW: number | null): Pt {
  if (labelW === null) return g.mid
  const hx = labelW / 2 + 9
  const hy = 8.5 + 9
  const inside = (p: Pt) => Math.abs(p.x - g.label.x) < hx && Math.abs(p.y - g.label.y) < hy
  if (!inside(g.mid)) return g.mid
  const at = (t: number): Pt => {
    if (g.bezier) {
      const [a, b, c, d] = g.bezier
      const u = 1 - t
      return { x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y }
    }
    return { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t }
  }
  for (let k = 1; k <= 38; k += 1) {
    for (const s of [1, -1]) {
      const t = 0.5 + s * k * 0.0125
      if (t < 0.06 || t > 0.94) continue
      const p = at(t)
      if (!inside(p)) return p
    }
  }
  return g.mid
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

/* ── 끊김 표시(물결표) ─────────────────────────────────────────────── */

/** 두 물결선 사이 간격의 절반(선 중심까지)과 물결 진폭(px) */
export const GAP_HALF = 3.4
export const GAP_AMP = 1.5
/** 물결 한 주기의 세로 길이(px) 쯤. 높이에 맞춰 주기 수를 정한다. */
const GAP_PERIOD = 26

export interface GapGeom {
  /** 두 물결선 사이를 메우는 닫힌 경로. 바탕색으로 칠해 파형을 끊는다. */
  knock: string
  /** 나란한 두 물결선 */
  strokes: [string, string]
  /** 물결을 포함한 가로 폭(선 중심 기준) */
  width: number
}

/** x = cx 에서 세로로 y0..y1 에 걸친 끊김 표시. 높이에 맞춰 물결 수가 정해진다. */
export function gapGeom(cx: number, y0: number, y1: number): GapGeom {
  const h = Math.max(4, y1 - y0)
  const half = Math.max(2, Math.round(h / GAP_PERIOD) * 2)
  const dy = h / half
  const k = GAP_AMP * (4 / 3)
  const curves = (o: number) => {
    const out: [number, number, number, number, number, number][] = []
    for (let i = 0; i < half; i += 1) {
      const sg = i % 2 === 0 ? 1 : -1
      const ya = y0 + i * dy
      out.push([cx + o + sg * k, ya + dy / 3, cx + o + sg * k, ya + (2 * dy) / 3, cx + o, ya + dy])
    }
    return out
  }
  const fwd = (o: number) => `M${f(cx + o)} ${f(y0)}${curves(o).map((c) => `C${c.map(f).join(' ')}`).join('')}`
  const right = curves(GAP_HALF)
  // 오른쪽 선을 거꾸로 되짚어 닫는다
  let back = `L${f(cx + GAP_HALF)} ${f(y0 + h)}`
  for (let i = right.length - 1; i >= 0; i -= 1) {
    const c = right[i]!
    const sy = i === 0 ? y0 : right[i - 1]![5]
    back += `C${f(c[2])} ${f(c[3])} ${f(c[0])} ${f(c[1])} ${f(cx + GAP_HALF)} ${f(sy)}`
  }
  return { knock: `${fwd(-GAP_HALF)}${back}Z`, strokes: [fwd(-GAP_HALF), fwd(GAP_HALF)], width: 2 * (GAP_HALF + GAP_AMP) }
}

export interface GapSpan {
  id: string
  x: number
  /** 본문(클럭과 행)의 세로 구간 */
  body: { y0: number; y1: number }
  /** 머리줄(눈금)의 세로 구간. 행 끊김에는 없다. */
  head: { y0: number; y1: number } | null
  rowId: string | null
  b: number
  domainId: string
}

/** 화면용: 모든 끊김의 위치와 세로 구간 */
export function layoutGaps(layout: Layout): GapSpan[] {
  const out: GapSpan[] = []
  for (const band of layout.bands) {
    for (const g of band.domain.gaps ?? []) {
      let x = g.b * band.slotW
      if (g.row === null) {
        out.push({ id: g.id, x, body: { y0: band.y0, y1: band.y1 }, head: { y0: band.y0 - HEADER_H, y1: band.y0 }, rowId: null, b: g.b, domainId: band.domain.id })
        continue
      }
      const it = layout.items.find((i) => i.kind === 'row' && i.id === g.row)
      if (!it) continue
      // 행 밀기: 행의 물결표는 행과 함께 움직이고, 문서 밖으로 나가면 그리지 않는다
      if (it.kind === 'row') x += rowShiftPx(it.row, band.slotW)
      if (x < 0 || x > band.slots * band.slotW) continue
      out.push({ id: g.id, x, body: { y0: it.y + 2, y1: it.y + it.h - 2 }, head: null, rowId: g.row, b: g.b, domainId: band.domain.id })
    }
  }
  return out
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
