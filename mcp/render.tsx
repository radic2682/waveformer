/**
 * Rendering. The SVG comes from the app's own export code (the same React drawing components),
 * so the pictures match what the app shows. PNG is that SVG rasterised with resvg.
 */
import { Resvg } from '@resvg/resvg-js'
import { type Pal, EXPORT_PAL } from '../src/app/WaveLayers'
import { buildSvg } from '../src/app/exportImage'
import type { WaveDoc } from '../src/core/model'
import type { EdgeStyle } from '../src/core/geometry'
import { ToolError } from './errors'

export type Theme = 'light' | 'dark'

export interface RenderOptions {
  theme?: Theme
  /** transparent background instead of white (light) / dark paper */
  transparent?: boolean
  /** pixels per base-domain cycle for the drawing (default 48, like the app) */
  zoom?: number
  edge_style?: EdgeStyle
  /** PNG pixel scale (default 2) */
  scale?: number
}

const DARK_PAL: Pal = {
  band: '#24282d',
  grid: '#2a2f35',
  gridHalf: '#252a2f',
  text: '#e7e9ec',
  textDim: '#9ca4ad',
  wave: '#dfe3e8',
  clock: '#5cc2b0',
  hatch: '#5d6670',
  arrow: '#79addd',
  arrowSel: '#79addd',
  labelBg: '#1d2024',
  divider: '#3b424a',
  marker: '#9b86e6',
  markerInk: '#12141a',
}
const DARK_BG = '#1d2024'

export function renderSvg(doc: WaveDoc, opts: RenderOptions = {}): string {
  const dark = opts.theme === 'dark'
  const zoom = opts.zoom ?? 48
  if (!(zoom >= 8 && zoom <= 400)) throw new ToolError('zoom must be between 8 and 400 (pixels per cycle).')
  return buildSvg(doc, zoom, opts.edge_style ?? 'square', {
    pal: dark ? DARK_PAL : EXPORT_PAL,
    background: opts.transparent ? null : dark ? DARK_BG : '#ffffff',
  })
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
