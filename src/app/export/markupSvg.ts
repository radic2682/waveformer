/**
 * 이미지 내보내기용 마크업 그리기. 문자열 SVG 로 써서 화면 레이어(MarkupLayer)와 같은 조각(markupPrims)을
 * 같은 자리에 놓는다. 그림 범위 밖에 있는 항목은 건너뛴다.
 */
import type { MarkupItem } from '../../core/model'
import { type Box, type Px, boxesIntersect, markupBox, markupToSvg, pointToPx } from '../../core/markup'
import type { Layout } from '../../core/geometry'

export interface MarkupExportCtx {
  /** ns 당 px */
  pxPerNs: number
  /** 그림의 0 이 원래 문서의 몇 ns 인가 */
  timeOffset: number
  /** 그림 안 시간 길이(ns). 이 밖에만 있는 항목은 그리지 않는다. */
  spanNs: number
  /** 행(레이아웃 항목) id 의 윗변 y. 그림에 없는 행이면 null. */
  rowTop: (id: string) => number | null
  /** 이 그림의 행 높이(px). 세로 단위. */
  rowH: number
  /** 저장된 색을 이 테마의 색으로 */
  colorOf: (stored: string) => string
  /** 상자 바탕 */
  paper: string
  /** 글자색 */
  ink: string
  /** 색으로 가득 채운 상자 위의 글자색 */
  solidText: string
  /** 그림 높이(px). 그림 밖(아래)으로 나간 항목을 거른다. */
  height: number
}

/** 화면 레이어와 같은 좌표에서 그린 마크업 그룹. 그릴 것이 없으면 빈 문자열. */
export function buildMarkupSvg(items: readonly MarkupItem[], c: MarkupExportCtx): string {
  const parts: string[] = []
  // 그림의 좌표계로 쓰는 가짜 레이아웃: pointToPx 가 읽는 것만 채운다
  const lay = {
    pxPerNs: c.pxPerNs,
    rowH: c.rowH,
    items: [],
    groups: [],
  } as unknown as Layout
  const win: Box = { x: 0, y: 0, w: c.spanNs * c.pxPerNs, h: c.height }
  for (const item of items) {
    const rows = [item.row, item.row2 ?? item.row]
    // 행이 그림에 없으면(선택한 행만 내보내기 등) 건너뛴다
    if ((item.row && c.rowTop(item.row) === null) || (item.row2 && c.rowTop(item.row2) === null)) continue
    const pts: Px[] = item.points.map((p, i) => {
      const row = i > 0 && item.kind !== 'pen' && item.kind !== 'highlighter' ? rows[1] : rows[0]
      const top = row ? c.rowTop(row) : null
      const px = pointToPx(lay, null, [p[0] - c.timeOffset, 0])
      return { x: px.x, y: top === null ? p[1] : top + p[1] * c.rowH }
    })
    if (!boxesIntersect(markupBox(lay, item, pts), win)) continue
    const color = c.colorOf(item.color)
    const g = markupToSvg(item, pts, { color, paper: c.paper, ink: c.ink, solidText: c.solidText })
    parts.push(g)
  }
  return parts.length ? `<g class="markup">${parts.join('')}</g>` : ''
}
