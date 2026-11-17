/**
 * 이미지 내보내기용 잉크 그리기. 문자열 SVG 로 써서 화면 레이어(InkLayer)와 같은 자리에 같은 모양으로 놓는다.
 */
import { exportRowColor } from '../../core/laneColor'
import type { InkItem } from '../../core/model'
import { HIGHLIGHT_OPACITY, NOTE_FONT, smoothPath, thinPoints } from '../../core/ink'
import { FW } from '../../core/typography'

const f = (n: number) => String(Math.round(n * 100) / 100)

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export interface InkExportCtx {
  /** ns 당 px */
  pxPerNs: number
  /** 그림의 0 이 원래 문서의 몇 ns 인가 */
  timeOffset: number
  /** 그림 안 시간 길이(ns). 이 밖에만 있는 잉크는 그리지 않는다. */
  spanNs: number
  /** 행(레이아웃 항목) id 의 윗변 y. 그림에 없는 행이면 null. */
  rowTop: (id: string) => number | null
  /** 이 그림의 행 높이(px). 잉크의 세로 단위. */
  rowH: number
  dark: boolean
  /** 메모 바탕색 */
  knock: string
  textColor: string
}

/** 화면 레이어와 같은 좌표에서 그린 잉크 그룹. 그릴 것이 없으면 빈 문자열. */
export function buildInkSvg(ink: readonly InkItem[], c: InkExportCtx): string {
  const parts: string[] = []
  for (const item of ink) {
    const top = item.row ? c.rowTop(item.row) : null
    if (item.row && top === null) continue
    const inside = item.points.some((p) => p[0] >= c.timeOffset - 1e-6 && p[0] <= c.timeOffset + c.spanNs + 1e-6)
    if (!inside) continue
    const pts = item.points.map((p) => ({ x: (p[0] - c.timeOffset) * c.pxPerNs, y: top === null ? p[1] : top + p[1] * c.rowH }))
    const color = exportRowColor(item.color, c.dark) ?? item.color
    if (item.tool === 'note') {
      const p = pts[0]!
      const lines = (item.text ?? '').split('\n')
      const longest = Math.max(1, ...lines.map((l) => l.length))
      const w = longest * NOTE_FONT * 0.62 + 12
      const h = lines.length * (NOTE_FONT + 4) + 8
      let g = `<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(w)}" height="${f(h)}" rx="5" fill="${c.knock}" fill-opacity="0.92" stroke="${color}" stroke-width="1.2"/>`
      lines.forEach((l, i) => {
        g += `<text x="${f(p.x + 6)}" y="${f(p.y + 4 + (i + 1) * (NOTE_FONT + 4) - 4)}" font-size="${NOTE_FONT}" font-weight="${FW.normal}" fill="${c.textColor}" stroke="none">${esc(l)}</text>`
      })
      parts.push(`<g>${g}</g>`)
      continue
    }
    const d = smoothPath(thinPoints(pts))
    if (item.tool === 'highlighter') {
      parts.push(`<path d="${d}" stroke="${color}" stroke-opacity="${HIGHLIGHT_OPACITY}" stroke-width="${f(item.width)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`)
    } else {
      parts.push(`<path d="${d}" stroke="${color}" stroke-width="${f(item.width)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`)
    }
  }
  return parts.length ? `<g class="ink" fill="none">${parts.join('')}</g>` : ''
}
