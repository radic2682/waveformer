/**
 * Rendering. The SVG comes from the app's own export code (the same React drawing components),
 * so the pictures match what the app shows. PNG is that SVG rasterised with resvg.
 */
import { Resvg } from '@resvg/resvg-js'
import { buildSvg } from '../src/app/exportImage'
import type { ExportOptions, ExportStyleId } from '../src/app/export/options'
import type { WaveDoc } from '../src/core/model'
import type { EdgeStyle } from '../src/core/geometry'
import { ToolError } from './errors'

/** paper = 문서 (print), screen = 화면 (matches the app), dark = 어둡게 */
export type Style = ExportStyleId

export interface RenderOptions {
  style?: Style
  /** transparent background instead of the style's paper color */
  transparent?: boolean
  /** pixels per base-domain cycle for the drawing (default 48, like the app) */
  zoom?: number
  edge_style?: EdgeStyle
  /** time ruler: cycle numbers (default), ns, or none */
  ruler?: ExportOptions['ruler']
  grid?: boolean
  /** PNG pixel scale (default 2) */
  scale?: number
}

export function renderSvg(doc: WaveDoc, opts: RenderOptions = {}): string {
  const zoom = opts.zoom ?? 48
  if (!(zoom >= 8 && zoom <= 400)) throw new ToolError('zoom must be between 8 and 400 (pixels per cycle).')
  const options: Partial<ExportOptions> = {
    style: opts.style ?? 'screen',
    transparent: opts.transparent ?? false,
    ruler: opts.ruler ?? 'cycle',
    grid: opts.grid ?? false,
    names: true,
    edge: 'auto',
    padding: 16,
  }
  return buildSvg(doc, zoom, opts.edge_style ?? 'square', { options })
}

function fontOptions() {
  const extra = process.env.WAVEFORMER_FONT_DIR
  const p = process.platform
  return {
    loadSystemFonts: true,
    ...(extra ? { fontDirs: [extra] } : {}),
    defaultFontFamily: p === 'win32' ? 'Segoe UI' : p === 'darwin' ? 'Helvetica Neue' : 'DejaVu Sans',
    sansSerifFamily: p === 'win32' ? 'Segoe UI' : p === 'darwin' ? 'Helvetica Neue' : 'DejaVu Sans',
    monospaceFamily: p === 'win32' ? 'Consolas' : p === 'darwin' ? 'Menlo' : 'DejaVu Sans Mono',
  }
}

export function svgToPng(svg: string, scale = 2): Buffer {
  if (!(scale >= 0.5 && scale <= 6)) throw new ToolError('scale must be between 0.5 and 6.')
  const resvg = new Resvg(svg, { fitTo: { mode: 'zoom', value: scale }, font: fontOptions() })
  return Buffer.from(resvg.render().asPng())
}

export function renderPng(doc: WaveDoc, opts: RenderOptions = {}): Buffer {
  return svgToPng(renderSvg(doc, opts), opts.scale ?? 2)
}
