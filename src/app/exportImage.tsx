/**
 * 이미지 내보내기 빠른 길. 마지막에 쓴 내보내기 옵션으로 곧바로 SVG 나 PNG 를 만든다.
 * 그리기는 export/ 아래의 전용 렌더러가 하고, 이 파일은 기존 호출 모양을 지켜 준다.
 */
import type { WaveDoc } from '../core/model'
import type { EdgeStyle } from '../core/geometry'
import { type ExportOptions, loadExportOptions } from './export/options'
import { type ExportPalette } from './export/styles'
import { buildExportSvg } from './export/svg'
import { rasterize } from './export/raster'
import { getExportPick } from './export/selectionBridge'
import { t } from '../i18n'

export interface BuildExtra {
  /** 지정하면 옵션을 덮어쓴다 */
  options?: Partial<ExportOptions>
  palette?: ExportPalette
  /** undefined 면 옵션을 따르고, null 이면 투명, 문자열이면 그 색 */
  background?: string | null
  /** 화면 스타일의 행 높이(설정값) */
  rowH?: number
}

export function buildSvg(doc: WaveDoc, zoom: number, edgeStyle: EdgeStyle, extra: BuildExtra = {}): string {
  const o: ExportOptions = { ...loadExportOptions(), ...extra.options, format: 'svg', selectedOnly: false, from: null, to: null, title: '', caption: '' }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${buildExportSvg(doc, o, { zoom, edgeStyle, palette: extra.palette, background: extra.background, rowH: extra.rowH, pick: getExportPick() }).svg}`
}

export async function buildPng(doc: WaveDoc, zoom: number, edgeStyle: EdgeStyle, scale?: 1 | 2 | 3, extra: BuildExtra = {}): Promise<Blob> {
  const base = loadExportOptions()
  const o: ExportOptions = { ...base, ...extra.options, format: 'png', scale: scale ?? base.scale, selectedOnly: false, from: null, to: null, title: '', caption: '' }
  const built = buildExportSvg(doc, o, { zoom, edgeStyle, palette: extra.palette, background: extra.background, rowH: extra.rowH })
  const r = await rasterize(built.svg, built.width, built.height, o.scale)
  if (!r) throw new Error(t('export.err.create'))
  return r.blob
}
