/**
 * 이미지 내보내기. 화면과 같은 그리기 컴포넌트로 독립 SVG 를 만들고,
 * PNG 는 그 SVG 를 캔버스에 2배로 그려 얻는다. 배경은 항상 흰색(문서·슬라이드용).
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { type WaveDoc, hasClock } from '../core/model'
import { CLOCK_H, type EdgeStyle, HEADER_H, layoutDoc } from '../core/geometry'
import { ArrowsBody, EXPORT_PAL, MarkersBody, type Pal, WaveBody, WaveDefs } from './WaveLayers'

const FONT = "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
const PAD = 12

function nameColumnWidth(doc: WaveDoc): number {
  let longest = 0
  for (const d of doc.domains) {
    longest = Math.max(longest, `${d.name}  ${d.period}ns`.length)
    for (const r of d.rows) longest = Math.max(longest, r.name.length + (r.kind === 'bus' ? 7 : 0))
  }
  return Math.max(70, Math.min(320, longest * 7.4 + 24))
}

/** pal: 색 팔레트(기본은 밝은 내보내기 색). background: 배경색, null 이면 투명. */
export interface SvgOptions {
  pal?: Pal
  background?: string | null
}

function ExportDiagram({ doc, zoom, edgeStyle, opts }: { doc: WaveDoc; zoom: number; edgeStyle: EdgeStyle; opts: SvgOptions }) {
  const pal = opts.pal ?? EXPORT_PAL
  const background = opts.background === undefined ? '#ffffff' : opts.background
  const layout = layoutDoc(doc, zoom, edgeStyle)
  const nameW = nameColumnWidth(doc)
  const width = PAD + nameW + layout.width + PAD
  const height = PAD + layout.height + PAD
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={FONT}>
      {background && <rect width={width} height={height} fill={background} />}
      <WaveDefs pal={pal} prefix="wfx" />
      <g transform={`translate(${PAD} ${PAD})`}>
        {layout.items.map((it) => {
          if (it.kind === 'header') {
            return (
              <g key={it.id}>
                <rect x={0} y={it.y} width={nameW} height={HEADER_H} fill={pal.band} />
                <line x1={0} x2={nameW} y1={it.y + 0.5} y2={it.y + 0.5} stroke={pal.divider} />
                <line x1={0} x2={nameW} y1={it.y + HEADER_H - 0.5} y2={it.y + HEADER_H - 0.5} stroke={pal.divider} />
                <text x={8} y={it.y + 17} fontSize={11.5} fontWeight={650} fill={pal.text}>
                  {it.domain.name}
                  <tspan fill={pal.textDim} fontWeight={400}>{hasClock(it.domain) ? `  ${it.domain.period} ns` : '  async'}</tspan>
                </text>
              </g>
            )
          }
          const cy = it.y + it.h / 2 + 4
          if (it.kind === 'clock') {
            return (
              <text key={it.id} x={nameW - 10} y={it.y + CLOCK_H / 2 + 4} textAnchor="end" fontSize={12} fill={pal.textDim}>
                {it.domain.name}
              </text>
            )
          }
          return (
            <text key={it.id} x={nameW - 10} y={cy} textAnchor="end" fontSize={12.5} fill={it.row.color ?? pal.text}>
              {it.row.name}
              {it.row.kind === 'bus' && <tspan fill={pal.textDim} fontSize={10.5}>{` [${it.row.width - 1}:0]`}</tspan>}
            </text>
          )
        })}
        <g transform={`translate(${nameW} 0)`}>
          <WaveBody doc={doc} layout={layout} pal={pal} prefix="wfx" showHalf={false} />
          <ArrowsBody doc={doc} layout={layout} pal={pal} />
          <MarkersBody doc={doc} layout={layout} pal={pal} />
        </g>
      </g>
    </svg>
  )
}

export function buildSvg(doc: WaveDoc, zoom: number, edgeStyle: EdgeStyle, opts: SvgOptions = {}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${renderToStaticMarkup(<ExportDiagram doc={doc} zoom={zoom} edgeStyle={edgeStyle} opts={opts} />)}`
}

export async function buildPng(doc: WaveDoc, zoom: number, edgeStyle: EdgeStyle, scale = 2): Promise<Blob> {
  const svg = buildSvg(doc, zoom, edgeStyle)
  const m = /width="([\d.]+)" height="([\d.]+)"/.exec(svg)
  const w = Number(m?.[1] ?? 800)
  const h = Number(m?.[2] ?? 400)
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('캔버스를 만들 수 없습니다')
  ctx.scale(scale, scale)
  ctx.drawImage(img, 0, 0, w, h)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 변환 실패'))), 'image/png'),
  )
}
