/**
 * 피드백 잉크의 계산. React 를 모른다 — 화면 레이어와 이미지 내보내기가 같이 쓴다.
 * 잉크는 시간(ns)과 행에 묶여 저장되므로, 확대와 스크롤은 layout 만 바꾸면 따라온다.
 */
import { type InkItem, type InkTool, type WaveDoc, newId } from './model'
import type { Layout } from './geometry'

/** 펜 색: 라이트 레인 색(문서에는 이 hex 가 저장되고, 화면과 어두운 내보내기에서 테마 색으로 바뀐다). */
export const INK_COLORS = ['#cf4a3c', '#2f7be6', '#1e9e69', '#e07a24'] as const
export const INK_COLOR_NAMES = ['red', 'blue', 'green', 'orange'] as const
export const INK_WIDTHS = [2, 4] as const
export const HIGHLIGHT_WIDTH = 16
export const HIGHLIGHT_OPACITY = 0.32
export const NOTE_FONT = 13

/** 점 사이의 최소 거리(px). 이보다 가까운 점은 버린다. */
export const THIN_PX = 1.6

export interface InkPx {
  x: number
  y: number
}

/** 레이아웃에서 이 id 의 윗변 y 와 높이. 없으면 null. */
export function rowTopOf(layout: Layout, id: string): number | null {
  const it = layout.items.find((x) => x.id === id)
  if (it) return it.y
  const g = layout.groups.find((x) => x.id === id)
  return g ? g.y : null
}

/** 잉크 점 하나를 화면(내용) 좌표로 */
export function inkPointToPx(layout: Layout, row: string | null | undefined, p: readonly [number, number]): InkPx {
  const top = row ? rowTopOf(layout, row) : null
  return { x: p[0] * layout.pxPerNs, y: top === null ? p[1] : top + p[1] * layout.rowH }
}

export function inkToPx(layout: Layout, item: InkItem): InkPx[] {
  return item.points.map((p) => inkPointToPx(layout, item.row, p))
}

/** 화면 좌표 y 가 놓인 행 항목의 id(머리줄·클럭 줄·그룹 줄 포함). 어느 줄도 아니면 null. */
export function rowAtY(layout: Layout, y: number): string | null {
  const it = layout.items.find((x) => y >= x.y && y < x.y + x.h)
  if (it) return it.id
  const g = layout.groups.find((x) => y >= x.y && y < x.y + x.h)
  return g ? g.id : null
}

/** 화면 좌표 → 저장 좌표. row 를 정하면 그 행 기준, 아니면 y 를 px 로. */
export function pxToInkPoint(layout: Layout, row: string | null, x: number, y: number): [number, number] {
  const top = row ? rowTopOf(layout, row) : null
  const t = round3(x / layout.pxPerNs)
  return [t, top === null ? round3(y) : round3((y - top) / layout.rowH)]
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

/** 너무 가까운 점을 버린다. 처음과 끝은 항상 남긴다. */
export function thinPoints(pts: readonly InkPx[], minDist = THIN_PX): InkPx[] {
  if (pts.length <= 2) return pts.slice()
  const out: InkPx[] = [pts[0]!]
  for (let i = 1; i < pts.length - 1; i += 1) {
    const last = out[out.length - 1]!
    if (Math.hypot(pts[i]!.x - last.x, pts[i]!.y - last.y) >= minDist) out.push(pts[i]!)
  }
  out.push(pts[pts.length - 1]!)
  return out
}

const f2 = (n: number) => Math.round(n * 100) / 100

/** 부드러운 경로: 점 사이 가운데를 지나는 2차 곡선. 점이 하나면 점(짧은 선), 둘이면 직선. */
export function smoothPath(pts: readonly InkPx[]): string {
  if (pts.length === 0) return ''
  const p0 = pts[0]!
  if (pts.length === 1) return `M${f2(p0.x)} ${f2(p0.y)}h0.01`
  if (pts.length === 2) return `M${f2(p0.x)} ${f2(p0.y)}L${f2(pts[1]!.x)} ${f2(pts[1]!.y)}`
  let d = `M${f2(p0.x)} ${f2(p0.y)}`
  for (let i = 1; i < pts.length - 1; i += 1) {
    const a = pts[i]!
    const b = pts[i + 1]!
    d += `Q${f2(a.x)} ${f2(a.y)} ${f2((a.x + b.x) / 2)} ${f2((a.y + b.y) / 2)}`
  }
  const last = pts[pts.length - 1]!
  d += `L${f2(last.x)} ${f2(last.y)}`
  return d
}

/** 점 (px, py) 에서 선분 a-b 까지의 거리 */
export function distToSegment(px: number, py: number, a: InkPx, b: InkPx): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2))
  return Math.hypot(px - (a.x + u * dx), py - (a.y + u * dy))
}

/** 메모 글자 상자(화면 좌표). 첫 점이 왼쪽 위. */
export function noteBox(layout: Layout, item: InkItem): { x: number; y: number; w: number; h: number } {
  const p = inkToPx(layout, item)[0] ?? { x: 0, y: 0 }
  const lines = (item.text ?? '').split('\n')
  const longest = Math.max(1, ...lines.map((l) => l.length))
  return { x: p.x, y: p.y, w: longest * NOTE_FONT * 0.62 + 12, h: lines.length * (NOTE_FONT + 4) + 8 }
}

/** 지우개: 점 (x, y) 반지름 r 안에 이 잉크가 걸리는가 */
export function inkHit(layout: Layout, item: InkItem, x: number, y: number, r: number): boolean {
  if (item.tool === 'note') {
    const b = noteBox(layout, item)
    return x >= b.x - r && x <= b.x + b.w + r && y >= b.y - r && y <= b.y + b.h + r
  }
  const pts = inkToPx(layout, item)
  const reach = r + item.width / 2
  if (pts.length === 1) return Math.hypot(pts[0]!.x - x, pts[0]!.y - y) <= reach
  for (let i = 1; i < pts.length; i += 1) if (distToSegment(x, y, pts[i - 1]!, pts[i]!) <= reach) return true
  return false
}

/** 지우개가 지나간 자리(x, y)에서 걸리는 잉크 id 목록 */
export function inkHits(layout: Layout, ink: readonly InkItem[], x: number, y: number, r = 6): string[] {
  return ink.filter((i) => inkHit(layout, i, x, y, r)).map((i) => i.id)
}

/** 잉크 한 획 만들기: 화면 좌표 점들을 시간·행 기준으로 바꿔 저장 모양으로 */
export function makeStroke(
  layout: Layout,
  tool: Exclude<InkTool, 'note'>,
  color: string,
  width: number,
  pts: readonly InkPx[],
  id: string = newId('i'),
): InkItem | null {
  const thin = thinPoints(pts)
  if (thin.length === 0) return null
  const row = rowAtY(layout, thin[0]!.y)
  return { id, tool, color, width, row, points: thin.map((p) => pxToInkPoint(layout, row, p.x, p.y)) }
}

export function makeNote(layout: Layout, color: string, x: number, y: number, text: string, id: string = newId('i')): InkItem | null {
  const body = text.trim()
  if (!body) return null
  const row = rowAtY(layout, y)
  return { id, tool: 'note', color, width: 2, row, points: [pxToInkPoint(layout, row, x, y)], text: body }
}

/** 문서 안 잉크의 시간 범위(ns). 없으면 null. */
export function inkBounds(doc: Pick<WaveDoc, 'ink'>): { t0: number; t1: number } | null {
  const ink = doc.ink ?? []
  let t0 = Infinity
  let t1 = -Infinity
  for (const i of ink) {
    for (const p of i.points) {
      if (p[0] < t0) t0 = p[0]
      if (p[0] > t1) t1 = p[0]
    }
  }
  return ink.length && Number.isFinite(t0) ? { t0: round3(t0), t1: round3(t1) } : null
}

/** 행(레이아웃 항목) id 를 사람이 읽는 이름으로: 신호 행 이름, 도메인 클럭, 머리줄 */
function rowName(doc: WaveDoc, id: string | null | undefined): string | null {
  if (!id) return null
  for (const d of doc.domains) {
    if (id === `clk:${d.id}`) return `clock:${d.name}`
    if (id === `hdr:${d.id}`) return `header:${d.name}`
    const r = d.rows.find((x) => x.id === id)
    if (r) return r.name
    const g = d.groups?.find((x) => `grp:${x.id}` === id)
    if (g) return `group:${g.name}`
  }
  return null
}

/** get_ink 의 답: 개수, 시간 범위(ns), 메모 글자와 그 자리 */
export function inkReport(doc: WaveDoc): {
  strokes: number
  highlights: number
  notes: number
  bounds_ns: { from: number; to: number } | null
  notes_text: { text: string; at_ns: number; row: string | null }[]
  rows_touched: string[]
} {
  const ink = doc.ink ?? []
  const b = inkBounds(doc)
  const touched = new Set<string>()
  for (const i of ink) {
    const n = rowName(doc, i.row)
    if (n) touched.add(n)
  }
  return {
    strokes: ink.filter((i) => i.tool === 'pen').length,
    highlights: ink.filter((i) => i.tool === 'highlighter').length,
    notes: ink.filter((i) => i.tool === 'note').length,
    bounds_ns: b ? { from: b.t0, to: b.t1 } : null,
    notes_text: ink.filter((i) => i.tool === 'note').map((i) => ({ text: i.text ?? '', at_ns: i.points[0]![0], row: rowName(doc, i.row) })),
    rows_touched: [...touched],
  }
}

/** 펜 압력(0..1)을 굵기 배율로. 압력이 없는(마우스) 입력은 0.5 로 오므로 1 배. */
export function pressureScale(pressure: number, pointerType: string): number {
  if (pointerType !== 'pen' || !(pressure > 0)) return 1
  return 0.6 + pressure * 0.9
}
