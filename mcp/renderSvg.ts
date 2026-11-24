/**
 * SVG rendering shared by the Node server and the in-app MCP server. It uses the app's own export code
 * (the same React drawing components), so pictures match what the app shows. No Node-only imports here.
 */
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
  /** draw the markup: shapes, text boxes, pen (default true) */
  markup?: boolean
  /** old name of markup */
  ink?: boolean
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
    markup: opts.markup ?? opts.ink ?? true,
  }
  return buildSvg(doc, zoom, opts.edge_style ?? 'square', { options })
}
