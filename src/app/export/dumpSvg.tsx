/**
 * Image export of a dump tab. A dump is not a diagram: one slot is one tick, the file can hold billions of them, and
 * the screen draws it through summaries (activity bands, short-pulse marks, X/Z bands, charts) read from row feeds.
 * The export draws the same way: it renders the very components the screen uses (WaveWindow, RegionsBody,
 * MarkersBody, GroupsBody) to static markup for the time window that was asked for, then replaces the screen's CSS
 * variables with the colours of the export theme. So a dump picture and the screen can only differ in size.
 *
 * The window is a time stretch (resolveDumpWindow in options.ts) and the scale follows from the image width.
 * The size is known before anything is drawn: width is the option (capped), height is the rows.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { type ReactNode } from 'react'
import { LANE_HEX, themedRowColor } from '../../core/laneColor'
import { type LaneName } from '../../core/laneColor'
import { type SignalRow, type WaveDoc, nameWidthOf } from '../../core/model'
import { type EdgeStyle, HEADER_H, layoutDoc } from '../../core/geometry'
import { rowTopOf } from '../../core/markup'
import { repairGroups } from '../../core/groups'
import type { RowFeeds } from '../../core/feeds'
import { FS, FW } from '../../core/typography'
import type { DumpSource } from '../../vcd/dumpSource'
import { dumpPaths } from '../../vcd/dumpDoc'
import { GroupsBody, MarkersBody, type Pal, RegionsBody, WaveDefs } from '../WaveLayers'
import { WaveWindow } from '../WaveWindow'
import { buildMarkupSvg } from './markupSvg'
import { createMeasure, ellipsize, type Measure } from './measure'
import {
  type DumpWindow,
  type ExportOptions,
  type RowPick,
  dumpImageWidth,
  dumpWaveWidth,
  resolveDumpWindow,
  validPick,
} from './options'
import { type ExportPalette, SANS, STYLES } from './styles'

/** Row height of the paper-like themes (the screen themes use the setting). */
const PAPER_ROW_H = 36
const M = 2
const TITLE_H = 28
const CAPTION_H = 24

export interface DumpBuildContext {
  /** the data of the rows (DumpSource.feedFor) */
  feeds: RowFeeds
  /** what the screen shows now, in ticks (the default window); null when unknown */
  visible: DumpWindow | null
  /** width of the wave area on screen in px (the default image width follows it) */
  viewW: number
  edgeStyle: EdgeStyle
  /** row height of the screen themes (the setting) */
  rowH?: number
  pick?: RowPick | null
  palette?: ExportPalette
  /** undefined: follow the options; null: transparent; string: that colour */
  background?: string | null
  measure?: Measure
}

export interface DumpBuilt {
  svg: string
  width: number
  height: number
  rows: number
  /** the window that was drawn */
  window: DumpWindow
  /** px per tick */
  pxPerTick: number
}

const f = (n: number) => String(Math.round(n * 100) / 100)

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const luma = (hex: string): number => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return 1
  const n = parseInt(m[1]!, 16)
  return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255
}

/** The colours the shared drawing needs, from an export theme. */
export function dumpTheme(o: Pick<ExportOptions, 'style' | 'transparent'>, palette?: ExportPalette, background?: string | null) {
  const style = STYLES[o.style]
  const pal = palette ?? style.pal
  const bg = background !== undefined ? background : o.transparent ? null : pal.bg
  const knock = bg ?? pal.bg
  const dark = luma(pal.bg) < 0.5
  const lanes = style.lanes
  const lane = (name: LaneName | 'olive'): string => {
    if (lanes === 'ink') return pal.ink
    if (name === 'olive') return dark ? '#9bcf5a' : '#5f9a1e'
    return lanes ? lanes[name] : LANE_HEX[name]
  }
  const x = lanes === 'ink' ? pal.ink : lanes ? lanes.red : LANE_HEX.red
  const z = lanes === 'ink' ? pal.ink : dark ? '#f29b52' : '#b25400'
  const vars: Record<string, string> = {
    accent: pal.arrow,
    'lane-olive': lane('olive'),
    'vcd-hl-yellow': dark ? '#f2cc60' : '#9a6700',
    'vcd-hl-green': lane('green'),
    'vcd-hl-blue': lane('blue'),
    'vcd-hl-pink': lane('pink'),
    'vcd-hl-orange': lane('orange'),
    'vcd-hl-violet': lane('violet'),
  }
  for (const n of ['blue', 'teal', 'green', 'orange', 'pink', 'violet', 'red', 'grey'] as const) vars[`lane-${n}`] = lane(n)
  const colours: Pal = {
    band: pal.rulerBand ?? (dark ? '#444444' : '#f4f4f4'),
    grid: pal.grid,
    gridHalf: pal.grid,
    text: pal.ink,
    textDim: pal.inkDim,
    wave: pal.wave,
    clock: pal.clock,
    hatch: pal.hatch,
    x,
    z,
    arrow: pal.arrow,
    arrowSel: lane('orange'),
    labelBg: knock,
    divider: pal.rulerBand === null ? pal.grid : pal.rulerLine,
    marker: pal.marker,
    markerInk: pal.markerInk,
    tick: pal.arrow,
  }
  return { style, pal, bg, knock, dark, colours, vars }
}

/** Replace every `var(--name)` the screen drawing wrote with the theme's colour. */
function resolveVars(svg: string, vars: Record<string, string>): string {
  return svg.replace(/var\(--([a-z-]+)\)/g, (m, name: string) => vars[name] ?? m)
}

/** Hatch patterns and the screen's inline helpers survive in any viewer; React's camelCase attributes are already SVG. */
function markup(node: ReactNode): string {
  return renderToStaticMarkup(<svg xmlns="http://www.w3.org/2000/svg">{node}</svg>)
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>$/, '')
}

/** The document with only the picked rows (the selected rows of the editor). */
function pickRows(doc: WaveDoc, pick: RowPick | null): WaveDoc {
  if (!pick) return doc
  const d = doc.domains.find((x) => x.id === pick.domainId)
  if (!d || d.rows.length === 0) return doc
  const lo = Math.max(0, Math.min(pick.r0, pick.r1))
  const hi = Math.min(d.rows.length - 1, Math.max(pick.r0, pick.r1))
  return { ...doc, domains: [repairGroups({ ...d, rows: d.rows.slice(lo, hi + 1) })] }
}

/** The size the picture will have, known before anything is drawn. Height needs the layout, which is cheap. */
export function dumpImageSize(doc: WaveDoc, o: ExportOptions, viewW: number, rowH: number, pick: RowPick | null): { width: number; height: number } {
  const d = pickRows(doc, o.selectedOnly ? validPick(doc, pick) : null)
  const style = STYLES[o.style]
  const layout = layoutDoc(d, 2, 'square', style.layout === 'screen' ? rowH : PAPER_ROW_H)
  const title = o.title.trim() ? TITLE_H : 0
  const caption = o.caption.trim() ? CAPTION_H : 0
  const width = dumpImageWidth(o, viewW, nameWidthOf(doc))
  return { width, height: Math.ceil(layout.height + title + caption + 2 * (o.padding + M)) }
}

export function buildDumpSvg(doc0: WaveDoc, o: ExportOptions, ctx: DumpBuildContext): DumpBuilt {
  const info = doc0.dump
  if (!info) throw new Error('not a dump document')
  const measure = ctx.measure ?? createMeasure()
  const th = dumpTheme(o, ctx.palette, ctx.background)
  const { style, pal, bg, knock, colours } = th
  const doc = pickRows(doc0, o.selectedOnly ? validPick(doc0, ctx.pick ?? null) : null)
  const rowH = style.layout === 'screen' ? (ctx.rowH ?? 40) : PAPER_ROW_H

  const win = resolveDumpWindow(info, o, ctx.visible)
  const ticks = win.t1 - win.t0
  const nameW = o.names ? nameWidthOf(doc0) : 0
  const imgW = dumpImageWidth(o, ctx.viewW, nameWidthOf(doc0))
  const waveW = dumpWaveWidth(imgW, o, nameWidthOf(doc0))
  const pxPerTick = waveW / ticks
  const layout = layoutDoc(doc, pxPerTick * 2, o.edge === 'auto' ? ctx.edgeStyle : o.edge, rowH)
  const left = (win.t0 - info.start) * pxPerTick
  const pad = 8
  const drawWin = { x0: Math.max(0, left - pad), x1: left + waveW + pad, y0: 0, y1: layout.height }

  // flags stay inside the exported range
  const view = { lo: left, hi: left + waveW }
  const body = markup(
    <g>
      <WaveDefs pal={colours} prefix="ex" />
      <RegionsBody regions={doc.regions ?? []} layout={layout} pal={colours} win={drawWin} part="body" />
      <WaveWindow doc={doc} layout={layout} pal={colours} prefix="ex" showHalf={false} win={drawWin} feeds={ctx.feeds} grid={o.grid} view={view} />
      <GroupsBody layout={layout} pal={colours} win={drawWin} feeds={ctx.feeds} />
      <RegionsBody regions={doc.regions ?? []} layout={layout} pal={colours} win={drawWin} part="head" view={view} />
      <MarkersBody doc={doc} layout={layout} pal={colours} win={drawWin} view={view} />
    </g>,
  )
  const waves = resolveVars(body, th.vars)

  const title = o.title.trim()
  const caption = o.caption.trim()
  const ox = o.padding + M
  const oy = o.padding + M + (title ? TITLE_H : 0)
  const X0 = ox + nameW
  const fName = `${FW.normal} ${FS.md}px ${SANS}`
  const fNameB = `${FW.strong} ${FS.md}px ${SANS}`
  const fDim = `${FW.normal} ${FS.sm}px ${SANS}`

  // the name column, in the screen's layout: header band, group bands, one label per row
  const names: string[] = []
  const nameBands: string[] = []
  let rows = 0
  if (o.names) {
    nameBands.push(`<rect x="${f(ox)}" y="${f(oy)}" width="${f(nameW)}" height="${HEADER_H}" fill="${colours.band}"/>`)
    nameBands.push(`<path d="M${f(ox)} ${f(oy + 0.5)}H${f(X0)}M${f(ox)} ${f(oy + HEADER_H - 0.5)}H${f(X0)}" stroke="${colours.divider}" stroke-width="1" fill="none"/>`)
    for (const g of layout.groups) {
      const gy = oy + g.y
      const gcy = gy + g.h / 2
      nameBands.push(`<rect x="${f(ox)}" y="${f(gy)}" width="${f(nameW)}" height="${g.h}" fill="${colours.band}"/>`)
      nameBands.push(`<path d="M${f(ox)} ${f(gy + 0.5)}H${f(X0)}M${f(ox)} ${f(gy + g.h - 0.5)}H${f(X0)}" stroke="${colours.divider}" stroke-width="1" fill="none"/>`)
      const gx = ox + 6 + g.depth * 12
      const chev = g.collapsed ? `${f(gx)},${f(gcy - 4)} ${f(gx + 7)},${f(gcy)} ${f(gx)},${f(gcy + 4)}` : `${f(gx - 1)},${f(gcy - 3)} ${f(gx + 7)},${f(gcy - 3)} ${f(gx + 3)},${f(gcy + 4)}`
      const label = ellipsize(g.group.name, nameW - 40 - g.depth * 12, fNameB, measure)
      names.push(
        `<polygon points="${chev}" fill="${pal.inkDim}" stroke="none"/><text x="${f(gx + 14)}" y="${f(gcy + 4)}" font-size="${FS.md}" font-weight="${FW.strong}" fill="${pal.ink}">${esc(label)}<tspan font-size="${FS.sm}" font-weight="${FW.normal}" fill="${pal.inkDim}">${esc(`  ${g.count}`)}</tspan></text>`,
      )
    }
  }
  let chipColW = 0
  if (o.names) for (const it of layout.items) if (it.kind === 'row' && it.row.kind === 'bus') chipColW = Math.max(chipColW, measure(`[${it.row.width - 1}:0]`, fDim))
  for (const it of layout.items) {
    if (it.kind !== 'row') continue
    rows += 1
    if (!o.names) continue
    const row: SignalRow = it.row
    const cy = oy + it.y + it.h / 2
    const rowColor = themedRowColor(row.color, style.lanes)
    const chip = row.kind === 'bus' ? `[${row.width - 1}:0]` : ''
    const label = ellipsize(row.name, nameW - 28 - chipColW - (chipColW ? 8 : 0) - (it.depth ?? 0) * 12, fName, measure)
    names.push(
      `${chip ? `<text x="${f(ox + 10 + (it.depth ?? 0) * 12)}" y="${f(cy + 4)}" font-size="${FS.sm}" fill="${pal.inkDim}">${esc(chip)}</text>` : ''}<text x="${f(X0 - 14)}" y="${f(cy + 4.5)}" text-anchor="end" font-size="${FS.md}" fill="${rowColor ?? pal.ink}">${esc(label)}</text>`,
    )

  }

  // markup (shapes, text boxes, pen) in the picture's own coordinates
  let markupOut = ''
  if (o.markup && doc.markup?.length) {
    markupOut = buildMarkupSvg(doc.markup, {
      pxPerNs: layout.pxPerNs,
      timeOffset: left / layout.pxPerNs,
      spanNs: waveW / layout.pxPerNs,
      // the same lines the screen anchors to: rows, header, group lines, and rows inside a closed group
      rowTop: (id) => rowTopOf(layout, id),
      rowH,
      colorOf: (c) => (c === 'text' ? pal.ink : (themedRowColor(c, style.lanes) ?? pal.ink)),
      paper: knock,
      ink: pal.ink,
      solidText: knock,
      height: layout.height,
    })
  }

  const cap: string[] = []
  let endY = oy + layout.height
  if (title) cap.push(`<text x="${f(ox)}" y="${f(o.padding + M + 15)}" font-size="${FS.lg}" font-weight="${FW.strong}" fill="${pal.ink}">${esc(title)}</text>`)
  if (caption) {
    cap.push(`<text x="${f(ox)}" y="${f(endY + 17)}" font-size="${FS.sm}" fill="${pal.inkDim}">${esc(caption)}</text>`)
    endY += CAPTION_H
  }
  const width = imgW
  const height = Math.ceil(endY + M + o.padding)
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${SANS}" stroke-linecap="square" stroke-linejoin="round">`)
  out.push(`<title>${esc(title || 'Timing diagram')}</title>`)
  if (bg !== null) out.push(`<rect width="${width}" height="${height}" fill="${bg}"/>`)
  out.push(...nameBands)
  out.push(`<svg x="${f(X0)}" y="${f(oy)}" width="${f(waveW)}" height="${f(layout.height)}" viewBox="${left} 0 ${f(waveW)} ${f(layout.height)}" overflow="hidden">${waves}</svg>`)
  if (markupOut) out.push(`<g transform="translate(${f(X0)} ${f(oy)})">${markupOut}</g>`)
  out.push(`<g>${names.join('')}${cap.join('')}</g>`)
  out.push('</svg>')
  return { svg: out.join('\n'), width, height, rows, window: win, pxPerTick }
}

/** Ask the source for every signal the document shows and wait until they are loaded (or the time is up). */
export async function ensureLoaded(source: DumpSource, doc: WaveDoc, timeoutMs = 60_000): Promise<boolean> {
  source.need(dumpPaths(doc))
  if (source.pending.size === 0) return true
  return new Promise<boolean>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      if (source.pending.size === 0) {
        unsub()
        if (timer) clearTimeout(timer)
        resolve(true)
      }
    }
    const unsub = source.subscribe(check)
    timer = setTimeout(() => {
      unsub()
      resolve(false)
    }, timeoutMs)
  })
}
