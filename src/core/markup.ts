/**
 * 마크업(파형 위에 얹는 표시)의 계산. React 를 모른다. 화면 레이어, 이미지 내보내기, MCP 가 같이 쓴다.
 * 항목은 시간(ns)과 행에 묶여 저장되므로, 확대와 스크롤은 layout 만 바꾸면 따라온다.
 * 모든 도형은 같은 흐름으로 다룬다: 저장 점 -> 화면 px 점(markupPx) -> 그리기 조각(markupPrims) 또는 맞춤(hit, handles, move).
 */
import { type MarkupItem, type MarkupKind, type WaveDoc, MARKUP_HIGHLIGHT_OPACITY, MARKUP_HIGHLIGHT_WIDTH, markupDefaults, newId } from './model'
import { type Layout, bandOf, itemAtY } from './geometry'
import { textWidthEst } from './typography'

export { MARKUP_HIGHLIGHT_OPACITY, MARKUP_HIGHLIGHT_WIDTH }

/** 색 팔레트: 라이트 레인 색 hex(화면과 어두운 내보내기에서 테마 색으로 바뀐다)와 테마 글자색 'text'. */
export const MARKUP_COLORS = ['#cf4a3c', '#e07a24', '#1e9e69', '#1293a8', '#2f7be6', '#7a5cd6', '#d6487f', '#757575', 'text'] as const
export const MARKUP_COLOR_NAMES = ['red', 'orange', 'green', 'teal', 'blue', 'violet', 'pink', 'grey', 'text'] as const
export const MARKUP_WIDTHS = [1, 2, 3, 5] as const
export const MARKUP_SIZES = [11, 13, 16, 20, 26] as const
export const MARKUP_TINT_OPACITY = 0.16

/** 점 사이의 최소 거리(px). 이보다 가까운 점은 버린다. */
export const THIN_PX = 1.6
/** 눈금(사이클 경계, 행 가운데)에 달라붙는 거리(px) */
export const SNAP_PX = 7

export interface Px {
  x: number
  y: number
}
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

const round3 = (n: number) => Math.round(n * 1000) / 1000
const f2 = (n: number) => Math.round(n * 100) / 100

/* ── 저장 좌표와 화면 좌표 ───────────────────────────────────────────── */

/** 레이아웃에서 이 id 의 윗변 y. 없으면 null. */
export function rowTopOf(layout: Layout, id: string): number | null {
  const it = layout.items.find((x) => x.id === id)
  if (it) return it.y
  const g = layout.groups.find((x) => x.id === id)
  if (g) return g.y
  // 접힌 그룹 안의 행: 그룹 머리줄에 붙어 있는다(갑자기 그림 위로 튀지 않게)
  const hid = layout.hidden[id]
  const gh = hid ? layout.groups.find((x) => x.id === hid.groupId) : undefined
  return gh ? gh.y : null
}

/** 화면 좌표 y 가 놓인 행 항목의 id(머리줄·클럭 줄·그룹 줄 포함). 어느 줄도 아니면 null. */
export function rowAtY(layout: Layout, y: number): string | null {
  const it = layout.items.find((x) => y >= x.y && y < x.y + x.h)
  if (it) return it.id
  const g = layout.groups.find((x) => y >= x.y && y < x.y + x.h)
  return g ? g.id : null
}

export function pointToPx(layout: Layout, row: string | null | undefined, p: readonly [number, number]): Px {
  const top = row ? rowTopOf(layout, row) : null
  return { x: p[0] * layout.pxPerNs, y: top === null ? p[1] : top + p[1] * layout.rowH }
}

export function pxToPoint(layout: Layout, row: string | null, x: number, y: number): [number, number] {
  const top = row ? rowTopOf(layout, row) : null
  return [round3(x / layout.pxPerNs), top === null ? round3(y) : round3((y - top) / layout.rowH)]
}

/** 둘째 점을 따로 행에 묶는 종류(두 모서리, 시작과 끝, 상자와 가리키는 끝) */
const twoAnchor = (kind: MarkupKind) => kind !== 'pen' && kind !== 'highlighter'

/** 항목의 점들을 화면(내용) 좌표로. 점마다 자기 행의 윗변을 따라간다. */
export function markupPx(layout: Layout, item: MarkupItem): Px[] {
  return item.points.map((p, i) => pointToPx(layout, i > 0 && twoAnchor(item.kind) ? (item.row2 ?? item.row) : item.row, p))
}

/** 화면 좌표 점들을 저장 모양으로. 점이 놓인 행에 묶는다. prev 는 행을 찾지 못할 때 쓸 이전 값. */
export function pxToMarkup(layout: Layout, kind: MarkupKind, pts: readonly Px[]): Pick<MarkupItem, 'points' | 'row' | 'row2'> {
  const row = rowAtY(layout, pts[0]?.y ?? 0)
  if (!twoAnchor(kind) || pts.length < 2) return { row, points: pts.map((p) => pxToPoint(layout, row, p.x, p.y)) }
  const row2 = rowAtY(layout, pts[1]!.y)
  return { row, row2, points: pts.map((p, i) => pxToPoint(layout, i === 0 ? row : row2, p.x, p.y)) }
}

/** 점 하나 위치만 바꾼 항목 */
export function withPx(layout: Layout, item: MarkupItem, pts: readonly Px[]): MarkupItem {
  const { row2: _r2, ...rest } = item
  return { ...rest, ...pxToMarkup(layout, item.kind, pts) }
}

/** 너무 가까운 점을 버린다. 처음과 끝은 항상 남긴다. */
export function thinPoints(pts: readonly Px[], minDist = THIN_PX): Px[] {
  if (pts.length <= 2) return pts.slice()
  const out: Px[] = [pts[0]!]
  for (let i = 1; i < pts.length - 1; i += 1) {
    const last = out[out.length - 1]!
    if (Math.hypot(pts[i]!.x - last.x, pts[i]!.y - last.y) >= minDist) out.push(pts[i]!)
  }
  out.push(pts[pts.length - 1]!)
  return out
}

/** 부드러운 경로: 점 사이 가운데를 지나는 2차 곡선. 점이 하나면 점(짧은 선), 둘이면 직선. */
export function smoothPath(pts: readonly Px[]): string {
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
export function distToSegment(px: number, py: number, a: Px, b: Px): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2))
  return Math.hypot(px - (a.x + u * dx), py - (a.y + u * dy))
}

/** 펜 압력(0..1)을 굵기 배율로. 압력이 없는(마우스) 입력은 0.5 로 오므로 1 배. */
export function pressureScale(pressure: number, pointerType: string): number {
  if (pointerType !== 'pen' || !(pressure > 0)) return 1
  return 0.6 + pressure * 0.9
}

/* ── 모양 ───────────────────────────────────────────────────────────── */

export const TEXT_PAD_X = 7
export const TEXT_PAD_Y = 4

export function textLines(item: Pick<MarkupItem, 'text'>): string[] {
  return (item.text ?? '').split('\n')
}

/** 글자 상자의 크기(px). 글자 수와 크기에서 어림한다 — 화면과 내보내기가 같은 값을 쓴다. */
export function textSize(text: string, size: number): { w: number; h: number } {
  const lines = text.split('\n')
  const longest = Math.max(1, ...lines.map((l) => textWidthEst(l, size)))
  return { w: Math.max(28, Math.ceil(longest + TEXT_PAD_X * 2)), h: Math.ceil(lines.length * (size + 4) + TEXT_PAD_Y * 2) }
}

/** 두 점으로 만든 정규화된 상자 */
export function boxOf(a: Px, b: Px): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

/** 글자 상자(화면 좌표). 첫 점이 왼쪽 위. */
export function textBox(item: MarkupItem, pts: readonly Px[]): Box {
  const p = pts[0] ?? { x: 0, y: 0 }
  const s = textSize(item.text ?? '', item.size)
  return { x: p.x, y: p.y, w: s.w, h: s.h }
}

/** span 의 레이블 글자 위치와 크기 */
function spanLabel(item: MarkupItem, pts: readonly Px[]): Box | null {
  const text = (item.text ?? '').trim()
  if (!text || pts.length < 2) return null
  const s = textSize(text, item.size)
  const cx = (pts[0]!.x + pts[1]!.x) / 2
  return { x: cx - s.w / 2, y: pts[0]!.y - 8 - s.h, w: s.w, h: s.h }
}

/** 항목이 차지하는 화면 상자(선 굵기와 화살촉 포함) */
export function markupBox(layout: Layout, item: MarkupItem, pts: readonly Px[] = markupPx(layout, item)): Box {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  for (const p of pts) add(p.x, p.y)
  if (item.kind === 'text') {
    const b = textBox(item, pts)
    add(b.x, b.y)
    add(b.x + b.w, b.y + b.h)
  } else if (item.kind === 'span') {
    for (const p of pts) {
      add(p.x, p.y - 6)
      add(p.x, p.y + 6)
    }
    const l = spanLabel(item, pts)
    if (l) {
      add(l.x, l.y)
      add(l.x + l.w, l.y + l.h)
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 }
  const m = item.kind === 'highlighter' ? item.width / 2 : item.width / 2 + (item.head !== 'none' && (item.kind === 'arrow' || item.kind === 'line') ? 4 + item.width : 0)
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m }
}

export function unionBox(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.w))
  const y1 = Math.max(...boxes.map((b) => b.y + b.h))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h
}

const inBox = (b: Box, x: number, y: number, m = 0) => x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m

/* ── 맞추기(hit test) ───────────────────────────────────────────────── */

function distToBoxEdge(b: Box, x: number, y: number): number {
  const c = [
    { x: b.x, y: b.y },
    { x: b.x + b.w, y: b.y },
    { x: b.x + b.w, y: b.y + b.h },
    { x: b.x, y: b.y + b.h },
  ]
  return Math.min(...c.map((p, i) => distToSegment(x, y, p, c[(i + 1) % 4]!)))
}

/** 점 (x, y) 가 이 항목을 가리키는가. tol 은 화면 px 여유. 채워진 도형은 안쪽도, 빈 도형은 선 근처만 맞는다. */
export function markupHit(layout: Layout, item: MarkupItem, x: number, y: number, tol = 5, pts: readonly Px[] = markupPx(layout, item)): boolean {
  const reach = tol + Math.max(item.width, 1) / 2
  switch (item.kind) {
    case 'pen':
    case 'highlighter': {
      if (pts.length === 1) return Math.hypot(pts[0]!.x - x, pts[0]!.y - y) <= reach
      for (let i = 1; i < pts.length; i += 1) if (distToSegment(x, y, pts[i - 1]!, pts[i]!) <= reach) return true
      return false
    }
    case 'rect':
    case 'round': {
      const b = boxOf(pts[0]!, pts[1]!)
      if (item.fill !== 'none') return inBox(b, x, y, tol)
      return inBox(b, x, y, reach) && distToBoxEdge(b, x, y) <= reach
    }
    case 'ellipse': {
      const b = boxOf(pts[0]!, pts[1]!)
      const rx = Math.max(b.w / 2, 0.5)
      const ry = Math.max(b.h / 2, 0.5)
      const nx = (x - (b.x + rx)) / rx
      const ny = (y - (b.y + ry)) / ry
      const r = Math.hypot(nx, ny)
      if (item.fill !== 'none') return r <= 1 + tol / Math.min(rx, ry)
      // 가장자리까지의 거리를 어림한다
      return Math.abs(r - 1) * Math.min(rx, ry) <= reach
    }
    case 'line':
    case 'arrow':
      return distToSegment(x, y, pts[0]!, pts[1]!) <= reach + (item.head !== 'none' ? 3 : 0)
    case 'text': {
      if (inBox(textBox(item, pts), x, y, tol)) return true
      return pts.length > 1 && distToSegment(x, y, calloutStart(textBox(item, pts), pts[1]!), pts[1]!) <= reach
    }
    case 'span': {
      if (distToSegment(x, y, pts[0]!, pts[1]!) <= reach) return true
      for (const p of pts) if (Math.abs(x - p.x) <= reach && Math.abs(y - p.y) <= 6 + tol) return true
      const l = spanLabel(item, pts)
      return !!l && inBox(l, x, y, 2)
    }
  }
}

/** 맨 위(나중에 그린 것)부터 찾아 처음 맞는 항목 */
export function hitMarkup(layout: Layout, items: readonly MarkupItem[], x: number, y: number, tol = 5): MarkupItem | null {
  for (let i = items.length - 1; i >= 0; i -= 1) if (markupHit(layout, items[i]!, x, y, tol)) return items[i]!
  return null
}

/** 지우개: 점 (x, y) 에서 걸리는 항목 id */
export function markupHits(layout: Layout, items: readonly MarkupItem[], x: number, y: number, tol = 6): string[] {
  return items.filter((i) => markupHit(layout, i, x, y, tol)).map((i) => i.id)
}

/** 끌어서 고르는 사각형과 상자가 겹치는 항목 */
export function markupInBox(layout: Layout, items: readonly MarkupItem[], b: Box): string[] {
  return items.filter((i) => boxesIntersect(markupBox(layout, i), b)).map((i) => i.id)
}

/* ── 손잡이와 크기 바꾸기 ───────────────────────────────────────────── */

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'p0' | 'p1'
export interface Handle {
  id: HandleId
  x: number
  y: number
}

/** 항목 하나를 골랐을 때 보이는 손잡이. 펜·형광펜·글자 상자(끝 없음)는 움직이기만 한다. */
export function markupHandles(layout: Layout, item: MarkupItem, pts: readonly Px[] = markupPx(layout, item)): Handle[] {
  switch (item.kind) {
    case 'rect':
    case 'round':
    case 'ellipse': {
      const b = boxOf(pts[0]!, pts[1]!)
      const mx = b.x + b.w / 2
      const my = b.y + b.h / 2
      const r = b.x + b.w
      const bt = b.y + b.h
      return [
        { id: 'nw', x: b.x, y: b.y },
        { id: 'n', x: mx, y: b.y },
        { id: 'ne', x: r, y: b.y },
        { id: 'e', x: r, y: my },
        { id: 'se', x: r, y: bt },
        { id: 's', x: mx, y: bt },
        { id: 'sw', x: b.x, y: bt },
        { id: 'w', x: b.x, y: my },
      ]
    }
    case 'line':
    case 'arrow':
    case 'span':
      return [
        { id: 'p0', x: pts[0]!.x, y: pts[0]!.y },
        { id: 'p1', x: pts[1]!.x, y: pts[1]!.y },
      ]
    case 'text':
      return pts.length > 1 ? [{ id: 'p1', x: pts[1]!.x, y: pts[1]!.y }] : []
    default:
      return []
  }
}

/** 손잡이를 (x, y) 로 끌었을 때의 새 항목. keep 은 Shift(정사각형·45도). */
export function dragHandle(layout: Layout, item: MarkupItem, handle: HandleId, x: number, y: number, keep = false): MarkupItem {
  const pts = markupPx(layout, item)
  if (item.kind === 'rect' || item.kind === 'round' || item.kind === 'ellipse') {
    const b = boxOf(pts[0]!, pts[1]!)
    let x0 = b.x
    let x1 = b.x + b.w
    let y0 = b.y
    let y1 = b.y + b.h
    if (handle.includes('w')) x0 = x
    if (handle.includes('e')) x1 = x
    if (handle.includes('n')) y0 = y
    if (handle.includes('s')) y1 = y
    if (keep && handle.length === 2) {
      // 모서리 손잡이: 반대쪽 모서리를 고정하고 정사각형으로
      const fx = handle.includes('w') ? b.x + b.w : b.x
      const fy = handle.includes('n') ? b.y + b.h : b.y
      const side = Math.max(Math.abs(x - fx), Math.abs(y - fy))
      x0 = Math.min(fx, fx + Math.sign(x - fx || 1) * side)
      x1 = Math.max(fx, fx + Math.sign(x - fx || 1) * side)
      y0 = Math.min(fy, fy + Math.sign(y - fy || 1) * side)
      y1 = Math.max(fy, fy + Math.sign(y - fy || 1) * side)
    }
    return withPx(layout, item, [
      { x: Math.min(x0, x1), y: Math.min(y0, y1) },
      { x: Math.max(x0, x1), y: Math.max(y0, y1) },
    ])
  }
  if (item.kind === 'line' || item.kind === 'arrow') {
    const i = handle === 'p0' ? 0 : 1
    const other = pts[1 - i]!
    let q = { x, y }
    if (keep) q = constrain45(other, q)
    const next = pts.slice()
    next[i] = q
    return withPx(layout, item, next)
  }
  if (item.kind === 'span') {
    const i = handle === 'p0' ? 0 : 1
    const next = pts.slice()
    next[i] = { x, y: pts[i]!.y }
    return withPx(layout, item, next)
  }
  if (item.kind === 'text' && pts.length > 1) return withPx(layout, item, [pts[0]!, { x, y }])
  return item
}

/** 시작점에서 가장 가까운 45도 방향으로 맞춘 끝점 */
export function constrain45(a: Px, b: Px): Px {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len === 0) return b
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len }
}

/* ── 움직이기, 복제, 붙여넣기 ───────────────────────────────────────── */

/** 항목들을 화면 좌표 (dx, dy) 만큼 옮긴다. 옮긴 자리의 행에 다시 묶인다. 각 항목의 id 는 그대로. */
export function moveMarkup(layout: Layout, items: readonly MarkupItem[], dx: number, dy: number): MarkupItem[] {
  return items.map((it) => {
    const pts = markupPx(layout, it).map((p) => ({ x: Math.max(0, p.x + dx), y: Math.max(0, p.y + dy) }))
    // 첫 점이 행에 묶이는 종류는 모양을 지키려고 첫 점의 행을 따라간다
    if (it.kind === 'pen' || it.kind === 'highlighter') {
      const row = rowAtY(layout, pts[0]!.y)
      return { ...it, row, points: pts.map((p) => pxToPoint(layout, row, p.x, p.y)) }
    }
    return withPx(layout, it, pts)
  })
}

/** 복제본(새 id). 화면 좌표 (dx, dy) 만큼 옮겨 놓는다. */
export function duplicateMarkup(layout: Layout, items: readonly MarkupItem[], dx = 14, dy = 14): MarkupItem[] {
  return moveMarkup(layout, items, dx, dy).map((i) => ({ ...i, id: newId('k') }))
}

/* ── 달라붙기 ───────────────────────────────────────────────────────── */

/** 이 y 에서 사이클 경계 x 에 가장 가까운 값(tol 안일 때만) */
export function snapXToCycle(layout: Layout, x: number, y: number, tol = SNAP_PX): number | null {
  const it = itemAtY(layout, y)
  const band = (it && bandOf(layout, it.domain.id)) ?? layout.bands[0]
  if (!band) return null
  const cyc = band.slotW * 2
  const s = Math.round(x / cyc) * cyc
  return Math.abs(s - x) <= tol && s <= band.slots * band.slotW + 1e-6 ? s : null
}

/** y 에서 가장 가까운 행의 윗변, 가운데, 아랫변(tol 안일 때만) */
export function snapYToRow(layout: Layout, y: number, tol = SNAP_PX): number | null {
  let best: number | null = null
  let bestD = tol + 1e-9
  for (const it of layout.items) {
    if (it.kind !== 'row' && it.kind !== 'clock') continue
    for (const c of [it.y, it.y + it.h / 2, it.y + it.h]) {
      const d = Math.abs(c - y)
      if (d < bestD) {
        bestD = d
        best = c
      }
    }
  }
  return best
}

export function snapPoint(layout: Layout, p: Px, tol = SNAP_PX): Px {
  const sy = snapYToRow(layout, p.y, tol)
  const y = sy ?? p.y
  const sx = snapXToCycle(layout, p.x, y, tol)
  return { x: sx ?? p.x, y }
}

/** 상자를 (dx, dy) 옮길 때 왼쪽·오른쪽 변이 사이클 경계에, 윗변·가운데·아랫변이 행에 붙도록 고친 이동량 */
export function snapMoveDelta(layout: Layout, box: Box, dx: number, dy: number, tol = SNAP_PX): { dx: number; dy: number } {
  const probeY = box.y + dy + box.h / 2
  let bx = 0
  let bestX = tol + 1e-9
  for (const edge of [box.x + dx, box.x + dx + box.w]) {
    const s = snapXToCycle(layout, edge, probeY, tol)
    if (s !== null && Math.abs(s - edge) < bestX) {
      bestX = Math.abs(s - edge)
      bx = s - edge
    }
  }
  let by = 0
  let bestY = tol + 1e-9
  for (const edge of [box.y + dy, box.y + dy + box.h / 2, box.y + dy + box.h]) {
    const s = snapYToRow(layout, edge, tol)
    if (s !== null && Math.abs(s - edge) < bestY) {
      bestY = Math.abs(s - edge)
      by = s - edge
    }
  }
  return { dx: dx + bx, dy: dy + by }
}

/* ── 만들기 ─────────────────────────────────────────────────────────── */

export type MarkupStyle = Pick<MarkupItem, 'color' | 'width' | 'dash' | 'fill' | 'opacity' | 'size' | 'head'>

export function styleOf(item: MarkupItem): MarkupStyle {
  return { color: item.color, width: item.width, dash: item.dash, fill: item.fill, opacity: item.opacity, size: item.size, head: item.head }
}

/** 화면 좌표 점들로 새 항목을 만든다. 점이 모자라거나 너무 작으면 null. */
export function makeMarkup(layout: Layout, kind: MarkupKind, style: Partial<MarkupStyle>, pts: readonly Px[], text?: string, id: string = newId('k')): MarkupItem | null {
  let use = pts
  if (kind === 'pen' || kind === 'highlighter') use = thinPoints(pts)
  if (use.length === 0) return null
  if (twoAnchor(kind) && kind !== 'text' && use.length < 2) return null
  if (kind === 'span') use = [use[0]!, { x: use[use.length - 1]!.x, y: use[0]!.y }]
  if (kind === 'text') use = use.length > 1 ? [use[0]!, use[use.length - 1]!] : [use[0]!]
  if (kind === 'rect' || kind === 'round' || kind === 'ellipse') {
    const b = boxOf(use[0]!, use[use.length - 1]!)
    use = [
      { x: b.x, y: b.y },
      { x: b.x + b.w, y: b.y + b.h },
    ]
  }
  if (kind === 'line' || kind === 'arrow' || kind === 'span') use = [use[0]!, use[use.length - 1]!]
  const s = { ...markupDefaults(kind, style.color), ...style }
  const item: MarkupItem = { id, kind, ...s, ...pxToMarkup(layout, kind, use) }
  if (kind === 'text' || kind === 'span') item.text = text ?? ''
  return item
}

/** 너무 작은(거의 점인) 도형은 만들지 않는다 */
export function isTinyDrag(a: Px, b: Px, min = 4): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) < min
}

/* ── 그리기 조각(화면 레이어와 내보내기가 같이 쓴다) ─────────────────── */

export interface MarkupPaint {
  /** 선·채움 색(이미 테마 색으로 바뀐 것) */
  color: string
  /** 상자 바탕 */
  paper: string
  /** 글자색 */
  ink: string
  /** 색으로 가득 채운 상자 위의 글자색 */
  solidText: string
}

export type PrimAttrs = Record<string, string | number>
export interface Prim {
  tag: 'path' | 'rect' | 'ellipse' | 'text' | 'polygon' | 'circle'
  a: PrimAttrs
  /** text 조각의 글자 */
  text?: string
}

function dashArray(dash: MarkupItem['dash'], w: number): { 'stroke-dasharray'?: string; 'stroke-linecap': string } {
  const k = Math.max(w, 1)
  if (dash === 'dashed') return { 'stroke-dasharray': `${f2(k * 3.4 + 2)} ${f2(k * 2.4 + 2)}`, 'stroke-linecap': 'butt' }
  if (dash === 'dotted') return { 'stroke-dasharray': `0.01 ${f2(k * 2.2 + 2.5)}`, 'stroke-linecap': 'round' }
  return { 'stroke-linecap': 'round' }
}

/** 화살촉 삼각형. tip 에서 from 쪽으로 len 만큼 물러난 밑변. */
export function headPoints(tip: Px, from: Px, w: number): { points: string; back: Px; len: number } {
  const len = 6 + Math.max(w, 1) * 2.2
  const half = len * 0.42
  const dx = tip.x - from.x
  const dy = tip.y - from.y
  const d = Math.hypot(dx, dy) || 1
  const ux = dx / d
  const uy = dy / d
  const bx = tip.x - ux * len
  const by = tip.y - uy * len
  const pts = [tip, { x: bx - uy * half, y: by + ux * half }, { x: bx + uy * half, y: by - ux * half }]
  return { points: pts.map((p) => `${f2(p.x)},${f2(p.y)}`).join(' '), back: { x: bx + ux * 1.2, y: by + uy * 1.2 }, len }
}

/** 글자 상자에서 가리키는 끝으로 나가는 점: 끝점을 상자 가장자리로 눌러 붙인 점 */
export function calloutStart(b: Box, tip: Px): Px {
  const cx = Math.max(b.x, Math.min(b.x + b.w, tip.x))
  const cy = Math.max(b.y, Math.min(b.y + b.h, tip.y))
  if (cx === tip.x && cy === tip.y) return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  return { x: cx, y: cy }
}

function strokeAttrs(item: MarkupItem, paint: MarkupPaint): PrimAttrs {
  if (item.width <= 0) return { stroke: 'none' }
  return { stroke: paint.color, 'stroke-width': f2(item.width), 'stroke-linejoin': 'round', ...dashArray(item.dash, item.width) }
}

function fillAttrs(item: MarkupItem, paint: MarkupPaint, base: string = 'none'): PrimAttrs {
  if (item.fill === 'solid') return { fill: paint.color }
  if (item.fill === 'tint') return { fill: paint.color, 'fill-opacity': MARKUP_TINT_OPACITY }
  return { fill: base }
}

/** 항목을 그리는 조각들. 전체 불투명도(opacity)는 호출하는 쪽이 묶음 하나에 적용한다. */
export function markupPrims(item: MarkupItem, pts: readonly Px[], paint: MarkupPaint): Prim[] {
  const out: Prim[] = []
  const stroke = strokeAttrs(item, paint)
  switch (item.kind) {
    case 'pen':
    case 'highlighter':
      out.push({ tag: 'path', a: { d: smoothPath(thinPoints(pts)), fill: 'none', ...stroke, 'stroke-linecap': item.dash === 'dashed' ? 'butt' : 'round' , ...(item.dash === 'dashed' || item.dash === 'dotted' ? dashArray(item.dash, item.width) : {}) } })
      break
    case 'rect':
    case 'round': {
      const b = boxOf(pts[0]!, pts[1]!)
      const rx = item.kind === 'round' ? Math.max(0, Math.min(14, Math.min(b.w, b.h) * 0.25)) : 0
      out.push({ tag: 'rect', a: { x: f2(b.x), y: f2(b.y), width: f2(b.w), height: f2(b.h), ...(rx ? { rx: f2(rx) } : {}), ...fillAttrs(item, paint), ...stroke } })
      break
    }
    case 'ellipse': {
      const b = boxOf(pts[0]!, pts[1]!)
      out.push({ tag: 'ellipse', a: { cx: f2(b.x + b.w / 2), cy: f2(b.y + b.h / 2), rx: f2(b.w / 2), ry: f2(b.h / 2), ...fillAttrs(item, paint), ...stroke } })
      break
    }
    case 'line':
    case 'arrow': {
      let a = pts[0]!
      let b = pts[1]!
      const heads: Prim[] = []
      const w = Math.max(item.width, 1)
      const headA = item.head === 'both'
      const headB = item.head === 'end' || item.head === 'both'
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) b = { x: b.x + 0.01, y: b.y }
      const ha = headA ? headPoints(a, b, w) : null
      const hb = headB ? headPoints(b, a, w) : null
      if (ha) {
        heads.push({ tag: 'polygon', a: { points: ha.points, fill: paint.color, stroke: 'none' } })
        a = ha.back
      }
      if (hb) {
        heads.push({ tag: 'polygon', a: { points: hb.points, fill: paint.color, stroke: 'none' } })
        b = hb.back
      }
      out.push({ tag: 'path', a: { d: `M${f2(a.x)} ${f2(a.y)}L${f2(b.x)} ${f2(b.y)}`, fill: 'none', ...stroke } }, ...heads)
      break
    }
    case 'span': {
      const [p, q] = [pts[0]!, pts[1]!]
      const t = 6
      out.push({
        tag: 'path',
        a: { d: `M${f2(p.x)} ${f2(p.y)}L${f2(q.x)} ${f2(q.y)}`, fill: 'none', ...stroke },
      })
      // 끝 눈금은 실선으로: 점선이어도 끝이 분명해야 한다
      out.push({
        tag: 'path',
        a: { d: `M${f2(p.x)} ${f2(p.y - t)}V${f2(p.y + t)}M${f2(q.x)} ${f2(q.y - t)}V${f2(q.y + t)}`, fill: 'none', stroke: item.width <= 0 ? 'none' : paint.color, 'stroke-width': f2(Math.max(item.width, 1)), 'stroke-linecap': 'round' },
      })
      const l = spanLabel(item, pts)
      if (l) {
        const lines = textLines({ text: (item.text ?? '').trim() })
        lines.forEach((line, i) => {
          out.push({
            tag: 'text',
            text: line,
            a: { x: f2(l.x + l.w / 2), y: f2(l.y + TEXT_PAD_Y + (i + 1) * (item.size + 4) - 5), 'text-anchor': 'middle', 'font-size': item.size, fill: paint.color, stroke: paint.paper, 'stroke-width': 3, 'stroke-linejoin': 'round', 'paint-order': 'stroke', 'font-weight': 600 },
          })
        })
      }
      break
    }
    case 'text': {
      const b = textBox(item, pts)
      if (pts.length > 1) {
        const s = calloutStart(b, pts[1]!)
        const w = Math.max(item.width, 1.2)
        const tip = pts[1]!
        const hasHead = item.head !== 'none'
        const h = hasHead ? headPoints(tip, s, w) : null
        const end = h ? h.back : tip
        out.push({ tag: 'path', a: { d: `M${f2(s.x)} ${f2(s.y)}L${f2(end.x)} ${f2(end.y)}`, fill: 'none', stroke: paint.color, 'stroke-width': f2(w), 'stroke-linecap': 'round' } })
        out.push(h ? { tag: 'polygon', a: { points: h.points, fill: paint.color, stroke: 'none' } } : { tag: 'circle', a: { cx: f2(tip.x), cy: f2(tip.y), r: f2(w + 1.8), fill: paint.color, stroke: 'none' } })
      }
      // 바탕: 파형이 비치지 않게 종이색을 깔고, 채움이 있으면 그 위에 색을 얹는다
      out.push({ tag: 'rect', a: { x: f2(b.x), y: f2(b.y), width: f2(b.w), height: f2(b.h), rx: 5, fill: item.fill === 'solid' ? paint.color : paint.paper, 'fill-opacity': item.fill === 'solid' ? 1 : 0.94, stroke: 'none' } })
      if (item.fill === 'tint') out.push({ tag: 'rect', a: { x: f2(b.x), y: f2(b.y), width: f2(b.w), height: f2(b.h), rx: 5, fill: paint.color, 'fill-opacity': MARKUP_TINT_OPACITY, stroke: 'none' } })
      if (item.width > 0) out.push({ tag: 'rect', a: { x: f2(b.x), y: f2(b.y), width: f2(b.w), height: f2(b.h), rx: 5, fill: 'none', ...strokeAttrs(item, paint) } })
      textLines(item).forEach((line, i) => {
        out.push({ tag: 'text', text: line, a: { x: f2(b.x + TEXT_PAD_X), y: f2(b.y + TEXT_PAD_Y + (i + 1) * (item.size + 4) - 5), 'font-size': item.size, fill: item.fill === 'solid' ? paint.solidText : paint.ink } })
      })
      break
    }
  }
  return out
}

const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 조각 하나를 SVG 문자열로 */
export function primToSvg(p: Prim): string {
  const attrs = Object.entries(p.a)
    .map(([k, v]) => ` ${k}="${typeof v === 'number' ? f2(v) : escXml(String(v))}"`)
    .join('')
  return p.tag === 'text' ? `<text${attrs}>${escXml(p.text ?? '')}</text>` : `<${p.tag}${attrs}/>`
}

/** 항목 하나를 SVG 묶음 문자열로(내보내기) */
export function markupToSvg(item: MarkupItem, pts: readonly Px[], paint: MarkupPaint): string {
  const body = markupPrims(item, pts, paint).map(primToSvg).join('')
  const op = item.opacity < 1 ? ` opacity="${f2(item.opacity)}"` : ''
  return `<g${op}>${body}</g>`
}

/* ── 문서에서 읽기: 범위, 보고서, 설명 ───────────────────────────────── */

/** 문서 안 마크업의 시간 범위(ns). 없으면 null. */
export function markupBounds(doc: Pick<WaveDoc, 'markup'>): { t0: number; t1: number } | null {
  const items = doc.markup ?? []
  let t0 = Infinity
  let t1 = -Infinity
  for (const i of items) {
    for (const p of i.points) {
      if (p[0] < t0) t0 = p[0]
      if (p[0] > t1) t1 = p[0]
    }
  }
  return items.length && Number.isFinite(t0) ? { t0: round3(t0), t1: round3(t1) } : null
}

/** 행(레이아웃 항목) id 를 사람이 읽는 이름으로: 신호 행 이름, 도메인 클럭, 머리줄 */
export function markupRowName(doc: WaveDoc, id: string | null | undefined): string | null {
  if (!id) return null
  for (const d of doc.domains) {
    if (id === `clk:${d.id}`) return `clock:${d.name}`
    if (id === `hdr:${d.id}`) return `header:${d.name}`
    const r = d.rows.find((x) => x.id === id)
    if (r) return doc.domains.some((o) => o.rows.some((x) => x.name === r.name && x.id !== r.id)) ? `${d.name}/${r.name}` : r.name
    const g = d.groups?.find((x) => `grp:${x.id}` === id)
    if (g) return `group:${g.name}`
  }
  return null
}

/** 점의 시각(ns)에 해당하는 사이클 번호(그 행 도메인의 주기 기준) */
export function nsToCycle(doc: WaveDoc, row: string | null | undefined, ns: number): number {
  let period = doc.domains[0]?.period ?? 10
  if (row) {
    for (const d of doc.domains) {
      if (d.rows.some((r) => r.id === row) || row === `clk:${d.id}` || row === `hdr:${d.id}`) period = d.period
    }
  }
  return Math.round((ns / period) * 100) / 100
}

/** 이 행(또는 클럭·머리줄)이 속한 도메인의 주기(ns). 못 찾으면 첫 도메인. */
export function periodOfRow(doc: WaveDoc, row: string | null | undefined): number {
  let period = doc.domains[0]?.period ?? 10
  if (row) for (const d of doc.domains) if (d.rows.some((r) => r.id === row) || row === `clk:${d.id}` || row === `hdr:${d.id}`) period = d.period
  return period
}

const KIND_LABEL: Record<MarkupKind, string> = {
  pen: 'pen',
  highlighter: 'highlighter',
  rect: 'rectangle',
  round: 'rounded rectangle',
  ellipse: 'ellipse',
  line: 'line',
  arrow: 'arrow',
  text: 'text',
  span: 'span',
}

/** MCP 용 한 줄 설명 요소 */
export interface MarkupInfo {
  n: number
  id: string
  kind: MarkupKind
  from: { cycle: number; row: string | null }
  to?: { cycle: number; row: string | null }
  text?: string
  color: string
  width: number
  dash: string
  fill: string
  opacity: number
  font_size?: number
  head?: string
}

export function markupInfo(doc: WaveDoc, item: MarkupItem, n: number): MarkupInfo {
  const p0 = item.points[0]!
  const last = item.points[item.points.length - 1]!
  const two = item.points.length > 1 && item.kind !== 'pen' && item.kind !== 'highlighter'
  const info: MarkupInfo = {
    n,
    id: item.id,
    kind: item.kind,
    from: { cycle: nsToCycle(doc, item.row, p0[0]), row: markupRowName(doc, item.row) },
    color: item.color,
    width: item.width,
    dash: item.dash,
    fill: item.fill,
    opacity: item.opacity,
  }
  if (two) info.to = { cycle: nsToCycle(doc, item.row2 ?? item.row, last[0]), row: markupRowName(doc, item.row2 ?? item.row) }
  if (item.kind === 'pen' || item.kind === 'highlighter') info.to = { cycle: nsToCycle(doc, item.row, last[0]), row: markupRowName(doc, item.row) }
  if (item.text) info.text = item.text
  if (item.kind === 'text' || item.kind === 'span') info.font_size = item.size
  if (item.kind === 'arrow' || item.kind === 'line' || (item.kind === 'text' && item.points.length > 1)) info.head = item.head
  return info
}

/** 한 줄 설명(describe_diagram) */
export function markupLine(doc: WaveDoc, item: MarkupItem, n: number): string {
  const i = markupInfo(doc, item, n)
  const at = (e: { cycle: number; row: string | null }) => `${e.row ?? 'canvas'}@${e.cycle}`
  const extra: string[] = [`${i.color}`]
  if (i.dash !== 'solid') extra.push(i.dash)
  if (i.fill !== 'none') extra.push(`fill ${i.fill}`)
  if (i.opacity < 1 && item.kind !== 'highlighter') extra.push(`opacity ${i.opacity}`)
  if (i.head && i.head !== 'none') extra.push(`head ${i.head}`)
  return `  #${n} ${KIND_LABEL[item.kind]} ${at(i.from)}${i.to ? ` -> ${at(i.to)}` : ''}${i.text ? ` "${i.text.replace(/\n/g, ' / ')}"` : ''} [${extra.join(', ')}] [id ${item.id}]`
}

/** get_markup 의 답: 종류별 개수, 시간 범위(ns), 항목 목록, 글자 항목의 글자 */
export function markupReport(doc: WaveDoc): {
  count: number
  by_kind: Partial<Record<MarkupKind, number>>
  bounds_ns: { from: number; to: number } | null
  items: MarkupInfo[]
  texts: { text: string; at_ns: number; row: string | null }[]
  rows_touched: string[]
} {
  const items = doc.markup ?? []
  const b = markupBounds(doc)
  const by: Partial<Record<MarkupKind, number>> = {}
  const touched = new Set<string>()
  for (const i of items) {
    by[i.kind] = (by[i.kind] ?? 0) + 1
    const n = markupRowName(doc, i.row)
    if (n) touched.add(n)
  }
  return {
    count: items.length,
    by_kind: by,
    bounds_ns: b ? { from: b.t0, to: b.t1 } : null,
    items: items.map((it, i) => markupInfo(doc, it, i + 1)),
    texts: items.filter((i) => (i.kind === 'text' || i.kind === 'span') && i.text).map((i) => ({ text: i.text ?? '', at_ns: i.points[0]![0], row: markupRowName(doc, i.row) })),
    rows_touched: [...touched],
  }
}

/* ── 복사와 붙여넣기(칸 범위, 행) ───────────────────────────────────── */

/** 클립에 실리는 마크업 하나. 범위 클립: 점은 [시작 시각에서 ns, 범위 윗행에서 행 단위 세로 위치]. 행 클립: 점은 문서 그대로, r 과 r2 가 클립 안 행 번호. */
export interface ClipMark {
  item: MarkupItem
  r: number
  r2: number
}
export interface ClipMarkup {
  /** 'range' 는 시작 시각 기준(붙이는 자리의 시각에 놓인다), 'rows' 는 문서 시각 그대로 */
  mode: 'range' | 'rows'
  marks: ClipMark[]
  /** 복사한 도메인의 주기(ns). 다른 도메인에 붙일 때 사이클 기준으로 맞춘다. */
  period: number
}

/** 점의 행 위치(행 번호 + 행 안 위치). 이 도메인 행에 묶이지 않았으면 null. */
function rowPos(rowIds: readonly string[], row: string | null | undefined, y: number): number | null {
  if (!row) return null
  const i = rowIds.indexOf(row)
  return i < 0 ? null : i + y
}

/**
 * 도메인 domainId 의 행 r0..r1, 칸 s0..s1 범위 안에 있는 마크업을 클립용으로 뽑는다.
 * 항목의 상자 가운데가 범위 안이면 들어간다. 행에 묶이지 않은 항목(머리줄·클럭 줄)과 다른 도메인 항목은 싣지 않는다.
 */
export function copyMarkupRange(doc: WaveDoc, domainId: string, r0: number, r1: number, s0: number, s1: number): ClipMarkup | null {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || !doc.markup?.length) return null
  const ids = domain.rows.map((r) => r.id)
  const t0 = s0 * (domain.period / 2)
  const t1 = s1 * (domain.period / 2)
  const marks: ClipMark[] = []
  for (const it of doc.markup) {
    const ys = it.points.map((p, i) => rowPos(ids, i > 0 && twoAnchor(it.kind) ? (it.row2 ?? it.row) : it.row, p[1]))
    if (ys.some((y) => y === null)) continue
    const yy = ys as number[]
    const ts = it.points.map((p) => p[0])
    const cy = (Math.min(...yy) + Math.max(...yy)) / 2
    const ct = (Math.min(...ts) + Math.max(...ts)) / 2
    if (ct < t0 || ct >= t1 || cy < r0 || cy >= r1 + 1) continue
    marks.push({ item: { ...it, row: null, row2: null, points: it.points.map((p, i) => [round3(p[0] - t0), round3(yy[i]! - r0)] as [number, number]) }, r: 0, r2: 0 })
  }
  return marks.length ? { mode: 'range', marks, period: domain.period } : null
}

/** 행을 통째로 복사할 때: 이 행들에 첫 점이 묶인 마크업(시각은 문서 그대로) */
export function copyMarkupRows(doc: WaveDoc, rowIds: readonly string[]): ClipMarkup | null {
  if (!doc.markup?.length) return null
  const marks: ClipMark[] = []
  let period = doc.domains[0]?.period ?? 10
  for (const d of doc.domains) if (d.rows.some((r) => rowIds.includes(r.id))) period = d.period
  for (const it of doc.markup) {
    const r = it.row ? rowIds.indexOf(it.row) : -1
    if (r < 0) continue
    const r2 = twoAnchor(it.kind) && it.row2 ? rowIds.indexOf(it.row2) : r
    marks.push({ item: { ...it, row: null, row2: null }, r, r2: r2 < 0 ? r : r2 })
  }
  return marks.length ? { mode: 'rows', marks, period } : null
}

/**
 * 클립의 마크업을 붙인다. 범위 클립은 (rowIndex, slot) 을 왼쪽 위로 놓고, 행 클립은 newRowIds(붙은 새 행들)에 묶는다.
 * 대상 행 밖으로 나가는 항목은 건너뛴다. 새 id 로 만든다.
 */
export function pasteMarkup(doc: WaveDoc, domainId: string, rowIndex: number, slot: number, cm: ClipMarkup, newRowIds?: readonly string[]): { doc: WaveDoc; ids: string[] } {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || cm.marks.length === 0) return { doc, ids: [] }
  const made: MarkupItem[] = []
  if (cm.mode === 'rows') {
    for (const m of cm.marks) {
      const row = newRowIds?.[m.r]
      if (!row) continue
      made.push({ ...m.item, id: newId('k'), row, row2: newRowIds?.[m.r2] ?? row })
    }
  } else {
    const scale = domain.period / (cm.period || domain.period)
    const tBase = slot * (domain.period / 2)
    for (const m of cm.marks) {
      const pos = m.item.points.map((p) => rowIndex + p[1])
      if (pos.some((y) => y < 0 || Math.floor(y) >= domain.rows.length)) continue
      const rowOf = (y: number) => domain.rows[Math.floor(y)]!.id
      const row = rowOf(pos[0]!)
      const row2 = pos.length > 1 && twoAnchor(m.item.kind) ? rowOf(pos[pos.length - 1]!) : row
      const points = m.item.points.map((p, i): [number, number] => {
        const base = i > 0 && twoAnchor(m.item.kind) ? Math.floor(pos[i]!) : Math.floor(pos[0]!)
        return [round3(tBase + p[0] * scale), round3(pos[i]! - base)]
      })
      made.push({ ...m.item, id: newId('k'), row, row2, points })
    }
  }
  if (made.length === 0) return { doc, ids: [] }
  return { doc: { ...doc, markup: [...(doc.markup ?? []), ...made] }, ids: made.map((i) => i.id) }
}

/** 가리키는 끝을 처음 넣을 때의 자리: 상자 왼쪽 위에서 곧장 아래로 행 하나 반 */
export function calloutDefaultTip(item: Pick<MarkupItem, 'points'>): [number, number] {
  const p = item.points[0]!
  return [p[0], round3(p[1] + 1.5)]
}
