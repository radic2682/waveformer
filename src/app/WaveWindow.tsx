/**
 * Culled drawing of the waves for the editor. Only what is inside a render window (see viewport.ts) is built,
 * so a diagram of 100,000 cycles costs about the same as one of 100.
 *
 *  - Everything here is drawn relative to the window's left edge (x = 0 is content x `win.x0`); the caller moves
 *    the whole group. Numbers stay small, so there is no float precision trouble far out in a long diagram.
 *  - Close up (a slot is 3 px or wider) the rows are drawn edge by edge exactly as before, but only for the
 *    slots in the window. Runs of one value are one path segment.
 *  - Far out the rows are summarized (lod.ts): one dense band for activity, a long run as one line, bus text left out.
 *  - Each row is its own memoized component, so editing one row rebuilds only that row.
 *
 * The image export does not use this file; it writes its own SVG (src/app/export/svg.ts).
 */
import { memo, useMemo } from 'react'
import { screenRowColor } from '../core/laneColor'
import { type SignalRow, clockOf, clockSlice, breaksWindow, clockValues, valueAt } from '../core/model'
import { rowStyleOf } from '../core/rowstyle'
import { displayBusValue } from '../core/busvalue'
import { FS, FW } from '../core/typography'
import { HEADER_H, type EdgeStyle, type Layout, anchorPoint, bitShape, busShape, clockRowShape, fitText, waveBox } from '../core/geometry'
import { bitSummary, busSummary, clockBand, clockHighsRange, clockPathRange, summaryOrigin } from '../core/lod'
import { type Win, cellSlots, gridStepFor, labelStepFor, lodFor, slotWindow } from '../core/viewport'
import type { WaveDoc } from '../core/model'
import type { Pal } from './WaveLayers'
import { markerBlocks } from './WaveLayers'

const TABULAR = { fontVariantNumeric: 'tabular-nums' } as const

/** Content x range and y range that are drawn. */
export interface DrawWin extends Win {
  y0: number
  y1: number
}

const f = (n: number) => Math.round(n * 100) / 100

/* ── one row ───────────────────────────────────────────────────────── */

interface RowWaveProps {
  row: SignalRow
  slots: number
  slotW: number
  top: number
  bottom: number
  edgeStyle: EdgeStyle
  x0: number
  x1: number
  pal: Pal
  hatch: string
}

export const RowWave = memo(function RowWave({ row, slots, slotW, top, bottom, edgeStyle, x0, x1, pal, hatch }: RowWaveProps) {
  const color = screenRowColor(row.color) ?? pal.wave
  const clockColor = row.kind === 'clock' && color === pal.wave ? pal.clock : color
  const mode = lodFor(slotW)
  const isClockRow = row.kind === 'clock'
  // 클럭 행의 값은 규칙에서 나온다. 멀리서 볼 때는 한 번 만들어 두고 요약에 쓴다.
  const derived = useMemo(() => (isClockRow && mode === 'summary' ? clockValues(clockOf(row), slots) : null), [isClockRow, mode, row, slots])
  if (mode === 'summary') {
    const cell = cellSlots(slotW)
    const [a, b] = slotWindow(x0, x1, slotW, slots, cell)
    const args = { slotA: a, slotB: b, n: slots, slotW, cell, top, bottom }
    const { originX, k0, k1 } = summaryOrigin(args)
    if (row.kind === 'text') {
      // a text row has no bit activity: draw a faint block over every stretch that holds text
      const blocks: string[] = []
      let start = -1
      const end = Math.min(k1, Math.ceil(slots / cell))
      const flush = (k: number) => {
        if (start < 0) return
        const x0 = f((start - k0) * cell * slotW)
        const x1 = f((k - k0) * cell * slotW)
        blocks.push(`M${x0} ${f(top)}H${x1}V${f(bottom)}H${x0}Z`)
        start = -1
      }
      for (let k = k0; k < end; k += 1) {
        let any = false
        for (let i = k * cell; i < Math.min(slots, (k + 1) * cell); i += 1) if (valueAt(row, i) !== '') { any = true; break }
        if (any && start < 0) start = k
        if (!any) flush(k)
      }
      flush(end)
      return (
        <g transform={`translate(${f(originX - x0)} 0)`}>
          {blocks.length > 0 && <path d={blocks.join('')} fill={color} fillOpacity={0.2} stroke={color} strokeOpacity={0.6} strokeWidth={1} />}
        </g>
      )
    }
    const sum = derived ? bitSummary(derived, args) : row.kind === 'bit' ? bitSummary(row.values, args) : busSummary(row.values, args, row.breaks)
    return (
      <g transform={`translate(${f(originX - x0)} 0)`}>
        {sum.fill && <path d={sum.fill} fill={clockColor} fillOpacity={row.kind === 'bus' ? 0.28 : 0.5} />}
        {sum.hatch && <path d={sum.hatch} fill={hatch} />}
        {sum.zd && <path d={sum.zd} fill="none" stroke={clockColor} strokeWidth={1.4} strokeDasharray="1 3" />}
        {sum.d && <path d={sum.d} fill="none" stroke={clockColor} strokeWidth={row.kind === 'bus' ? 1.2 : 1.6} />}
      </g>
    )
  }
  // detail: one extra slot on each side keeps the neighbouring value, so edges at the window border are right
  const [a0, b0] = slotWindow(x0, x1, slotW, slots, 1)
  const a = Math.max(0, a0 - 1)
  const b = Math.min(slots, b0 + 1)
  const values: string[] = row.kind === 'clock' ? clockSlice(clockOf(row), a, b) : new Array(Math.max(0, b - a))
  if (row.kind !== 'clock') for (let i = a; i < b; i += 1) values[i - a] = valueAt(row, i)
  const move = `translate(${f(a * slotW - x0)} 0)`
  if (row.kind === 'clock') {
    const shape = clockRowShape(values, slotW, top, bottom)
    return (
      <g transform={move}>
        <path d={shape.highs} fill={clockColor} fillOpacity={0.1} />
        <path d={shape.d} fill="none" stroke={clockColor} strokeWidth={1.5} strokeLinejoin="round" />
        {shape.marks && <path d={shape.marks} fill={clockColor} />}
      </g>
    )
  }
  if (row.kind === 'bit') {
    const shape = bitShape(values, slotW, top, bottom, edgeStyle)
    const hatchPath = shape.hatches.map((pts) => `M${pts.replace(/ /g, 'L')}Z`).join('')
    return (
      <g transform={move}>
        {hatchPath && <path d={hatchPath} fill={hatch} />}
        <path d={shape.d} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
        {shape.zd && <path d={shape.zd} fill="none" stroke={color} strokeWidth={1.6} strokeDasharray="1 3" strokeLinecap="round" />}
      </g>
    )
  }
  const rs = rowStyleOf(row)
  const isText = row.kind === 'text'
  const segs = busShape(values, slotW, top, bottom, edgeStyle, { style: rs, text: isText, breaks: breaksWindow(row.breaks, a, b) })
  const edgeStroke = rs.border ? color : 'none'
  const tint = rs.fill === 'none' ? 0 : rs.fill === 'solid' ? 0.2 : 0.09
  const solids: string[] = []
  const fills: string[] = []
  const hatches: string[] = []
  const zs: string[] = []
  const labels: { x: number; text: string; anchor: string }[] = []
  for (const seg of segs) {
    if (seg.kind === 'empty') continue
    if (seg.kind === 'z') {
      zs.push(seg.d)
      continue
    }
    if (seg.kind === 'x') hatches.push(seg.d)
    else {
      fills.push(seg.d)
      if (rs.fill === 'solid') solids.push(seg.d)
      const label = fitText(isText ? seg.text : displayBusValue(seg.text, row.radix, row.width), seg.room, 7)
      if (label) labels.push({ x: seg.tx, text: label, anchor: seg.anchor })
    }
  }
  return (
    <g transform={move}>
      {solids.length > 0 && <path d={solids.join('')} fill={pal.labelBg} stroke="none" />}
      {fills.length > 0 && <path d={fills.join('')} fill={tint > 0 ? color : 'none'} fillOpacity={tint} stroke={edgeStroke} strokeWidth={1.4} strokeLinejoin="round" />}
      {hatches.length > 0 && <path d={hatches.join('')} fill={hatch} stroke={edgeStroke} strokeWidth={1.4} strokeLinejoin="round" />}
      {zs.length > 0 && <path d={zs.join('')} fill="none" stroke={color} strokeWidth={1.4} />}
      {labels.map((l, i) => (
        <text key={i} x={f(l.x)} y={(top + bottom) / 2 + 4.2} textAnchor={l.anchor as 'start' | 'middle'} fontSize={FS.md} fontWeight={FW.strong} style={TABULAR} fill={pal.text}>
          {l.text}
        </text>
      ))}
    </g>
  )
})

/* ── clock ─────────────────────────────────────────────────────────── */

interface ClockProps {
  slots: number
  slotW: number
  top: number
  bottom: number
  x0: number
  x1: number
  pal: Pal
}

export const ClockWave = memo(function ClockWave({ slots, slotW, top, bottom, x0, x1, pal }: ClockProps) {
  if (lodFor(slotW) === 'summary') {
    const cell = cellSlots(slotW)
    const [a, b] = slotWindow(x0, x1, slotW, slots, cell)
    const args = { slotA: a, slotB: b, n: slots, slotW, cell, top, bottom }
    const { originX } = summaryOrigin(args)
    const band = clockBand(args)
    return (
      <g transform={`translate(${f(originX - x0)} 0)`}>
        <path d={band} fill={pal.clock} fillOpacity={0.22} stroke={pal.clock} strokeWidth={1.2} strokeOpacity={0.8} />
      </g>
    )
  }
  const [a0, b0] = slotWindow(x0, x1, slotW, slots, 1)
  const a = Math.max(0, a0 - 1)
  const b = Math.min(slots, b0 + 1)
  const mid = (top + bottom) / 2
  const marks: string[] = []
  if (slotW * 2 >= 30) {
    for (let i = Math.max(2, a + (a % 2)); i < b; i += 2) {
      const x = (i - a) * slotW
      marks.push(`M${f(x - 3)} ${f(mid + 2.5)}L${f(x)} ${f(mid - 2.5)}L${f(x + 3)} ${f(mid + 2.5)}Z`)
    }
  }
  return (
    <g transform={`translate(${f(a * slotW - x0)} 0)`}>
      <path d={clockHighsRange(a, b, slotW, top, bottom)} fill={pal.clock} fillOpacity={0.1} />
      <path d={clockPathRange(a, b, slotW, top, bottom)} fill="none" stroke={pal.clock} strokeWidth={1.5} strokeLinejoin="round" />
      {marks.length > 0 && <path d={marks.join('')} fill={pal.clock} />}
    </g>
  )
})

/* ── arrows and dimensions ─────────────────────────────────────────── */

/**
 * The document with only the arrows and dimensions that touch the window (plus the ones in `keep`, the selected
 * ones). The same object when nothing is cut. Markers are not cut: there are few, and their letters depend on order.
 */
export function cullByX(doc: WaveDoc, layout: Layout, win: Win, keep: (string | null)[] = []): WaveDoc {
  const near = (a: { rowId: string; b: number }, c: { rowId: string; b: number }, id: string): boolean => {
    if (keep.includes(id)) return true
    const p = anchorPoint(layout, a)
    const q = anchorPoint(layout, c)
    if (!p || !q) return true
    const lo = Math.min(p.x, q.x) - 160
    const hi = Math.max(p.x, q.x) + 160
    return hi >= win.x0 && lo <= win.x1
  }
  const arrows = doc.arrows.length > 24 ? doc.arrows.filter((a) => near(a.from, a.to, a.id)) : doc.arrows
  const dims = doc.dims && doc.dims.length > 24 ? doc.dims.filter((d) => near(d.from, d.to, d.id)) : doc.dims
  if (arrows === doc.arrows && dims === doc.dims) return doc
  return { ...doc, arrows, ...(dims ? { dims } : {}) }
}

/* ── the window ────────────────────────────────────────────────────── */

export interface WaveWindowProps {
  doc: WaveDoc
  layout: Layout
  pal: Pal
  prefix: string
  showHalf: boolean
  win: DrawWin
}

/** Header bands, ruler, grid and every row that is inside the window. The group is drawn relative to win.x0. */
export const WaveWindow = memo(function WaveWindow({ doc, layout, pal, prefix, showHalf, win }: WaveWindowProps) {
  const hatch = `url(#${prefix}-hatch)`
  const W = win.x1 - win.x0
  const first = layout.bands[0]
  const blocks = first ? markerBlocks(doc, layout) : []
  return (
    <g transform={`translate(${f(win.x0)} 0)`} data-win={`${Math.round(win.x0)}-${Math.round(win.x1)}`}>
      {layout.bands.map((band) => {
        if (band.y1 < win.y0 - HEADER_H || band.y0 - HEADER_H > win.y1) return null
        const cycleW = band.slotW * 2
        const cycles = Math.ceil(band.slots / 2)
        const hy = band.y0 - HEADER_H
        const labelEvery = labelStepFor(cycleW, String(cycles).length)
        const gridEvery = gridStepFor(cycleW)
        const lo = Math.max(0, Math.floor(win.x0 / cycleW) - 1)
        const hi = Math.min(cycles, Math.ceil(win.x1 / cycleW) + 1)
        // cycle lines (every cycle with room, otherwise every few), one path for all
        const lines: string[] = []
        for (let c = Math.ceil(lo / gridEvery) * gridEvery; c <= hi; c += gridEvery) lines.push(`M${f(c * cycleW - win.x0)} ${band.y0}V${band.y1}`)
        const halves: string[] = []
        if (showHalf && cycleW >= 24) for (let c = lo; c < hi; c += 1) halves.push(`M${f(c * cycleW + band.slotW - win.x0)} ${band.y0}V${band.y1}`)
        const labels: number[] = []
        for (let c = Math.ceil(lo / labelEvery) * labelEvery; c < Math.min(cycles, hi + 1); c += labelEvery) labels.push(c)
        const blocked = band === first ? blocks : []
        return (
          <g key={band.domain.id}>
            <rect x={0} y={hy} width={W} height={HEADER_H} fill={pal.band} />
            <line x1={0} x2={W} y1={hy + 0.5} y2={hy + 0.5} stroke={pal.divider} />
            <line x1={0} x2={W} y1={band.y0 - 0.5} y2={band.y0 - 0.5} stroke={pal.divider} />
            <path d={lines.join('')} fill="none" stroke={pal.grid} strokeWidth={1} />
            {halves.length > 0 && <path d={halves.join('')} fill="none" stroke={pal.gridHalf} strokeDasharray="2 3" />}
            {labels.map((c) => {
              const x = c * cycleW
              if (blocked.some((b) => x + 2 < b.x1 && x + 6 + String(c).length * 6.4 > b.x0)) return null
              return (
                <text key={c} x={f(x - win.x0 + 4)} y={hy + HEADER_H - 8} fontSize={FS.sm} fill={pal.textDim} style={TABULAR}>
                  {c}
                </text>
              )
            })}
          </g>
        )
      })}

      {layout.items.map((it) => {
        if (it.kind === 'header' || it.kind === 'empty') return null
        if (it.y + it.h < win.y0 || it.y > win.y1) return null
        const band = layout.bands.find((b) => b.domain.id === it.domain.id)
        if (!band) return null
        const { top, bottom } = waveBox(it.y, it.h, layout.rowH)
        if (it.kind === 'clock') return <ClockWave key={it.id} slots={band.slots} slotW={band.slotW} top={top} bottom={bottom} x0={win.x0} x1={win.x1} pal={pal} />
        return (
          <RowWave
            key={it.id}
            row={it.row}
            slots={band.slots}
            slotW={band.slotW}
            top={top}
            bottom={bottom}
            edgeStyle={layout.edgeStyle}
            x0={win.x0}
            x1={win.x1}
            pal={pal}
            hatch={hatch}
          />
        )
      })}
    </g>
  )
})
