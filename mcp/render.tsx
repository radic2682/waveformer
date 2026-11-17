/**
 * Rendering. The SVG comes from the app's own export code (the same React drawing components),
 * so the pictures match what the app shows. PNG is that SVG rasterised with resvg.
 */
import { Resvg } from '@resvg/resvg-js'
import type { WaveDoc } from '../src/core/model'
import { ToolError } from './errors'
import { type RenderOptions, renderSvg } from './renderSvg'

export { type RenderOptions, type Style, renderSvg } from './renderSvg'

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
