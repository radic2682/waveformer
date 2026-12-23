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
import { type SignalRow, type ValueMap, clockOf, clockSlice, breaksWindow, clockValues, valueAt } from '../core/model'
import { rowStyleOf } from '../core/rowstyle'
import { displayBusValue } from '../core/busvalue'
import { FS, FW, textWidthEst } from '../core/typography'
import { HEADER_H, type BusSeg, type EdgeStyle, type Layout, anchorPoint, bitShape, busShapeFromSegments, busShape, clockRowShape, fitText, waveBox } from '../core/geometry'
import { shiftView } from '../core/rowshift'
import { DividerWave } from './WaveLayers'
import { bitSummary, busSummary, clockBand, clockHighsRange, clockPathRange, summaryOrigin } from '../core/lod'
import { analogBox, analogDetail, analogOf, analogSummary, rowChart } from '../core/analog'
import { ACTIVITY_LEVELS, densityLayers, formatFrequency, segmentsIn } from '../core/density'
import { mapById, nameFor } from '../core/valuemap'
import { VALUE_LANES, valueLaneIndex } from '../core/valuecolor'
import { dumpRuler } from '../core/ruler'
import { type Win, cellSlots, gridStepFor, labelStepFor, lodFor, slotWindow } from '../core/viewport'
import type { WaveDoc } from '../core/model'
import type { RowFeed, RowFeeds } from '../core/feeds'
import type { RowSource } from '../core/rowseries'
import type { Pal } from './WaveLayers'
import { lineCrossesLabel } from './WaveLayers'

const TABULAR = { fontVariantNumeric: 'tabular-nums' } as const

/** Content x range and y range that are drawn. */
export interface DrawWin extends Win {
  y0: number
  y1: number
}

const f = (n: number) => Math.round(n * 100) / 100

/** Marks of short pulses: the accent on screen; an export palette has no accent, so its marker colour stands in. */
const tickColor = (pal: Pal) => pal.tick ?? (pal.marker.startsWith('var(') ? 'var(--accent)' : pal.marker)

/* ── one row ───────────────────────────────────────────────────────── */

interface RowWaveProps {
  row: SignalRow
  slots: number
  slotW: number
  /** length of one slot in ns (for the frequency label of a periodic stretch) */
  slotNs: number
  top: number
  bottom: number
  edgeStyle: EdgeStyle
  x0: number
  x1: number
  pal: Pal
  hatch: string
  /** the value name map assigned to this row */
  map?: ValueMap
  /** the data of a dump row (its values are not in the document); null while it loads */
  feed?: RowFeed | null
}

/** The name of a bus value when the row has a map, else the value in the row radix. */
function busLabelOf(row: SignalRow, map: ValueMap | undefined, text: string): string {
  return nameFor(map, text, row.radix) ?? displayBusValue(text, row.radix, row.width)
}

function AnalogWave({ row, slots, slotW, top, bottom, x0, x1, pal, color, feed }: { row: SignalRow; slots: number; slotW: number; top: number; bottom: number; x0: number; x1: number; pal: Pal; color: string; feed?: RowFeed }) {
  const ch = rowChart(row, slots, slotW, x0, x1, feed?.num)!
  const args = { mode: ch.spec.mode, range: ch.range, top, bottom }
  const base = (
    <path d={`M0 ${f(bottom)}H${f(x1 - x0)}`} fill="none" stroke={pal.grid} strokeWidth={1} />
  )
  if (lodFor(slotW) === 'summary') {
    const cell = cellSlots(slotW)
    const [a, b] = slotWindow(x0, x1, slotW, slots, cell)
    const sargs = { slotA: a, slotB: b, n: slots, slotW, cell, top, bottom }
    const { originX, k0, k1 } = summaryOrigin(sargs)
    const sh = analogSummary(ch.s, args, k0, k1, cell, slotW, slots)
    return (
      <g>
        {base}
        <g transform={`translate(${f(originX - x0)} 0)`}>
          {sh.xBand && <path d={sh.xBand} fill={pal.x} fillOpacity={0.3} />}
          {sh.zLine && <path d={sh.zLine} fill="none" stroke={pal.z} strokeWidth={1.6} />}
          {sh.d && <path d={sh.d} fill="none" stroke={color} strokeWidth={1.3} strokeLinejoin="round" />}
        </g>
      </g>
    )
  }
  const [a0, b0] = slotWindow(x0, x1, slotW, slots, 1)
  const a = Math.max(0, a0 - 1)
  const b = Math.min(slots, b0 + 1)
  const values: string[] = new Array(Math.max(0, b - a))
  for (let i = a; i < b; i += 1) values[i - a] = feed ? feed.ser.at(i) : valueAt(row, i)
  const sh = analogDetail(values, { v: values.map((_, i) => ch.s.at(a + i)) }, slotW, args, breaksWindow(row.breaks, a, b))
  return (
    <g>
      {base}
      <g transform={`translate(${f(a * slotW - x0)} 0)`}>
        {sh.xBand && <path d={sh.xBand} fill={pal.x} fillOpacity={0.3} stroke={pal.x} strokeWidth={1} />}
        {sh.zLine && <path d={sh.zLine} fill="none" stroke={pal.z} strokeWidth={1.6} strokeDasharray="1 3" />}
        {sh.d && <path d={sh.d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />}
      </g>
    </g>
  )
}

export const RowWave = memo(function RowWave({ row, slots, slotW, slotNs, top, bottom, edgeStyle, x0, x1, pal, hatch, map, feed }: RowWaveProps) {
  const color = screenRowColor(row.color) ?? pal.wave
  const clockColor = row.kind === 'clock' && color === pal.wave ? pal.clock : color
  const mode = lodFor(slotW)
  const isClockRow = row.kind === 'clock'
  // 클럭 행의 값은 규칙에서 나온다. 멀리서 볼 때는 한 번 만들어 두고 요약에 쓴다.
  const derived = useMemo(() => (isClockRow && mode === 'summary' ? clockValues(clockOf(row), slots) : null), [isClockRow, mode, row, slots])
  if (feed === null) return <LoadingWave top={top} bottom={bottom} x0={x0} x1={x1} pal={pal} />
  if (analogOf(row) && (feed === undefined || feed.num)) return <AnalogWave row={row} slots={slots} slotW={slotW} top={top} bottom={bottom} x0={x0} x1={x1} pal={pal} color={color} feed={feed} />
  if (mode === 'summary') {
    const cell = cellSlots(slotW)
    const [a, b] = slotWindow(x0, x1, slotW, slots, cell)
    const args = { slotA: a, slotB: b, n: slots, slotW, cell, top, bottom }
    const { originX, k0, k1 } = summaryOrigin(args)
    // A bus whose segments are (nearly) all wide enough on screen (a fast domain next to a slow one, zoomed out) keeps its
    // pointed ends and boxes: draw it from its segments, the same way the detail view and the export do.
    if (row.kind === 'bus' || row.kind === 'text') {
      const wide = segmentsIn(feed?.ser ?? row.values, slots, row.breaks, k0 * cell, Math.min(slots, k1 * cell), WIDE_CAP)
      if (wide && wide.length > 0 && wide.filter((sg) => (sg.end - sg.start) * slotW < WIDE_SEG_PX).length <= WIDE_NARROW_MAX) {
        const shapes = busShapeFromSegments(wide, slots, slotW, top, bottom, edgeStyle, { style: rowStyleOf(row), text: row.kind === 'text' })
        return <BusBody row={row} shapes={shapes} map={map} color={color} pal={pal} hatch={hatch} top={top} bottom={bottom} transform={`translate(${f(-x0)} 0)`} />
      }
    }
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
    const isBit = derived !== null || row.kind === 'bit'
    const vals: RowSource = feed?.ser ?? derived ?? row.values
    const sum = isBit ? bitSummary(vals, { ...args, density: true }) : busSummary(feed?.ser ?? row.values, args, row.breaks)
    const dens = densityLayers(vals, args, isBit, row.breaks)
    // wide enough segments of a bus keep their value (or name) and color even when zoomed out
    const labels: { x: number; text: string }[] = []
    const lanes: string[][] = VALUE_LANES.map(() => [])
    if (!isBit) {
      const segs = segmentsIn(feed?.ser ?? row.values, slots, row.breaks, k0 * cell, Math.min(slots, k1 * cell))
      for (const sg of segs ?? []) {
        const s0 = Math.max(sg.start, k0 * cell)
        const s1 = Math.min(sg.end, k1 * cell)
        const w = (s1 - s0) * slotW
        if (sg.value === 'x' || sg.value === 'z') continue
        if (row.colorByValue && w >= 1) lanes[valueLaneIndex(sg.value, row.radix)]!.push(`M${f((s0 - k0 * cell) * slotW)} ${f(top)}H${f((s1 - k0 * cell) * slotW)}V${f(bottom)}H${f((s0 - k0 * cell) * slotW)}Z`)
        if (w < 26) continue
        const text = fitText(busLabelOf(row, map, sg.value), w - 10, 6.8)
        if (text && text !== '…') labels.push({ x: f(((s0 + s1) / 2 - k0 * cell) * slotW), text })
      }
    }
    const periodNs = (half: number) => half * 2 * slotNs
    const mid = (top + bottom) / 2
    const bandH = Math.max(4, (bottom - top) * 0.42)
    return (
      <g transform={`translate(${f(originX - x0)} 0)`}>
        {lanes.map((d, i) => d.length > 0 && <path key={i} d={d.join('')} fill={`var(--lane-${VALUE_LANES[i]})`} fillOpacity={0.3} />)}
        {dens.xband && <path d={dens.xband} fill={pal.x} fillOpacity={0.3} />}
        {dens.zband && <path d={dens.zband} fill={pal.z} fillOpacity={0.24} />}
        {sum.fill && <path d={sum.fill} fill={clockColor} fillOpacity={row.kind === 'bus' ? 0.28 : 0.5} />}
        {dens.busy.map((d, i) => d && <path key={`busy${i}`} className="busy-band" d={d} fill={clockColor} fillOpacity={ACTIVITY_LEVELS[i]} />)}
        {dens.duty && <path d={dens.duty} fill={clockColor} fillOpacity={0.55} />}
        {dens.clocks.map((c, i) => (
          <g key={i}>
            <rect x={c.x0} y={f(mid - bandH / 2)} width={f(c.x1 - c.x0)} height={f(bandH)} fill={hatch} stroke={clockColor} strokeWidth={1} strokeOpacity={0.8} />
            {slotNs > 0 && c.x1 - c.x0 >= 64 && (
              <ClockRate x={(c.x0 + c.x1) / 2} mid={mid} text={formatFrequency(periodNs(c.half) * 1e-9)} pal={pal} />
            )}
          </g>
        ))}
        {sum.hatch && <path d={sum.hatch} fill={hatch} />}
        {sum.zd && <path d={sum.zd} fill="none" stroke={clockColor} strokeWidth={1.4} strokeDasharray="1 3" />}
        {dens.d && <path d={dens.d} fill="none" stroke={clockColor} strokeWidth={1.6} strokeLinecap="round" />}
        {sum.d && <path d={sum.d} fill="none" stroke={clockColor} strokeWidth={row.kind === 'bus' ? 1.2 : 1.6} />}
        {dens.ticks && <path className="short-ticks" d={dens.ticks} fill={tickColor(pal)} fillOpacity={0.92} />}
        {labels.map((l, i) => (
          <text key={i} x={l.x} y={mid + 4.2} textAnchor="middle" fontSize={FS.md} fontWeight={FW.strong} style={TABULAR} fill={pal.text} stroke={pal.labelBg} strokeWidth={3} paintOrder="stroke">
            {l.text}
          </text>
        ))}
      </g>
    )
  }
  // detail: one extra slot on each side keeps the neighbouring value, so edges at the window border are right
  const [a0, b0] = slotWindow(x0, x1, slotW, slots, 1)
  const a = Math.max(0, a0 - 1)
  const b = Math.min(slots, b0 + 1)
  const values: string[] = row.kind === 'clock' ? clockSlice(clockOf(row), a, b) : new Array(Math.max(0, b - a))
  if (row.kind !== 'clock') for (let i = a; i < b; i += 1) values[i - a] = feed ? feed.ser.at(i) : valueAt(row, i)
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
        {hatchPath && <path d={hatchPath} fill={pal.x} fillOpacity={0.22} />}
        {hatchPath && <path d={hatchPath} fill={hatch} />}
        <path d={shape.d} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
        {shape.zd && <path d={shape.zd} fill="none" stroke={pal.z} strokeWidth={1.6} strokeDasharray="1 3" strokeLinecap="round" />}
      </g>
    )
  }
  const segs = busShape(values, slotW, top, bottom, edgeStyle, { style: rowStyleOf(row), text: row.kind === 'text', breaks: breaksWindow(row.breaks, a, b) })
  return <BusBody row={row} shapes={segs} map={map} color={color} pal={pal} hatch={hatch} top={top} bottom={bottom} transform={move} />
})

/** Longest segment list a summary row turns into boxes, and the narrowest segment that still gets a box. */
const WIDE_CAP = 4000
const WIDE_SEG_PX = 3
/** A few narrow stretches (a one-cycle blip, a short tail) do not stop the boxes; a dense stretch does, and the summary band takes over. */
const WIDE_NARROW_MAX = 6

/** Boxes, labels and the X and Z marks of one bus or text row, from its outline segments. */
function BusBody({ row, shapes, map, color, pal, hatch, top, bottom, transform }: { row: SignalRow; shapes: BusSeg[]; map: ValueMap | undefined; color: string; pal: Pal; hatch: string; top: number; bottom: number; transform: string }) {
  const segs = shapes
  const rs = rowStyleOf(row)
  const isText = row.kind === 'text'
  const edgeStroke = rs.border ? color : 'none'
  const tint = rs.fill === 'none' ? 0 : rs.fill === 'solid' ? 0.2 : 0.09
  const solids: string[] = []
  const fills: string[] = []
  const lanes: string[][] = VALUE_LANES.map(() => [])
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
      if (row.colorByValue && !isText) lanes[valueLaneIndex(seg.text, row.radix)]!.push(seg.d)
      else fills.push(seg.d)
      if (rs.fill === 'solid') solids.push(seg.d)
      const label = fitText(isText ? seg.text : busLabelOf(row, map, seg.text), seg.room, 7)
      if (label) labels.push({ x: seg.tx, text: label, anchor: seg.anchor })
    }
  }
  return (
    <g transform={transform}>
      {solids.length > 0 && <path d={solids.join('')} fill={pal.labelBg} stroke="none" />}
      {lanes.map((d, i) => d.length > 0 && <path key={i} d={d.join('')} fill={`var(--lane-${VALUE_LANES[i]})`} fillOpacity={Math.max(0.26, tint)} stroke={edgeStroke} strokeWidth={1.4} strokeLinejoin="round" />)}
      {fills.length > 0 && <path d={fills.join('')} fill={tint > 0 ? color : 'none'} fillOpacity={tint} stroke={edgeStroke} strokeWidth={1.4} strokeLinejoin="round" />}
      {hatches.length > 0 && <path d={hatches.join('')} fill={pal.x} fillOpacity={0.22} stroke="none" />}
      {hatches.length > 0 && <path d={hatches.join('')} fill={hatch} stroke={edgeStroke} strokeWidth={1.4} strokeLinejoin="round" />}
      {zs.length > 0 && <path d={zs.join('')} fill="none" stroke={pal.z} strokeWidth={1.4} />}
      {labels.map((l, i) => (
        <text key={i} x={f(l.x)} y={(top + bottom) / 2 + 4.2} textAnchor={l.anchor as 'start' | 'middle'} fontSize={FS.md} fontWeight={FW.strong} style={TABULAR} fill={pal.text}>
          {l.text}
        </text>
      ))}
    </g>
  )
}

/** A dump row whose signal is still loading: a dashed line, so the row does not look empty. */
function LoadingWave({ top, bottom, x0, x1, pal }: { top: number; bottom: number; x0: number; x1: number; pal: Pal }) {
  const y = (top + bottom) / 2
  return <path d={`M0 ${f(y)}H${f(x1 - x0)}`} fill="none" stroke={pal.grid} strokeWidth={1.4} strokeDasharray="3 5" />
}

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

/** The rate written over a hatched clock, on a backing of the canvas colour so the hatch and its border do not strike it through. */
function ClockRate({ x, mid, text, pal }: { x: number; mid: number; text: string; pal: Pal }) {
  const w = textWidthEst(text, FS.sm) + 8
  return (
    <>
      <rect className="rate-back" x={f(x - w / 2)} y={f(mid - 7.5)} width={f(w)} height={15} rx={3} fill={pal.labelBg} />
      <text x={f(x)} y={f(mid + 3.8)} textAnchor="middle" fontSize={FS.sm} fontWeight={FW.strong} style={TABULAR} fill={pal.text}>
        {text}
      </text>
    </>
  )
}

/* ── the window ────────────────────────────────────────────────────── */

export interface WaveWindowProps {
  doc: WaveDoc
  layout: Layout
  pal: Pal
  prefix: string
  showHalf: boolean
  win: DrawWin
  /** data of dump rows; diagram rows need none */
  feeds?: RowFeeds
  /** false: a dump's ruler keeps its small ticks but the grid lines through the rows are left out (image export) */
  grid?: boolean
  /** the editor: ruler numbers a marker line or the right edge would cut are hidden while scrolling (placeFlags), not when drawing */
  live?: boolean
  /** the visible range marker flags are kept inside (default: the drawn window) */
  view?: { lo: number; hi: number }
}

/** Header bands, ruler, grid and every row that is inside the window. The group is drawn relative to win.x0. */
export const WaveWindow = memo(function WaveWindow({ doc, layout, pal, prefix, showHalf, win, feeds, grid = true, live = false, view }: WaveWindowProps) {
  const hatch = `url(#${prefix}-hatch)`
  const W = win.x1 - win.x0
  const first = layout.bands[0]
  const crossed = first && !live ? doc.markers.map((m) => m.t * layout.pxPerNs) : []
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
        const halves: string[] = []
        // the labels: cycle numbers for a diagram, time for a dump (the same header, only the marks differ)
        const labels: { x: number; text: string }[] = []
        if (doc.dump) {
          const marks = dumpRuler(doc.dump, band.slotW, win.x0, win.x1)
          for (const x of marks.lines) lines.push(grid ? `M${f(x - win.x0)} ${band.y0}V${band.y1}` : `M${f(x - win.x0)} ${band.y0 - 6}V${band.y0}`)
          labels.push(...marks.labels)
        } else {
          for (let c = Math.ceil(lo / gridEvery) * gridEvery; c <= hi; c += gridEvery) lines.push(`M${f(c * cycleW - win.x0)} ${band.y0}V${band.y1}`)
          if (showHalf && cycleW >= 24) for (let c = lo; c < hi; c += 1) halves.push(`M${f(c * cycleW + band.slotW - win.x0)} ${band.y0}V${band.y1}`)
          for (let c = Math.ceil(lo / labelEvery) * labelEvery; c < Math.min(cycles, hi + 1); c += labelEvery) labels.push({ x: c * cycleW, text: String(c) })
        }
        const lineXs = band === first ? crossed : []
        return (
          <g key={band.domain.id}>
            <rect x={0} y={hy} width={W} height={HEADER_H} fill={pal.band} />
            <line x1={0} x2={W} y1={hy + 0.5} y2={hy + 0.5} stroke={pal.divider} />
            <line x1={0} x2={W} y1={band.y0 - 0.5} y2={band.y0 - 0.5} stroke={pal.divider} />
            <path d={lines.join('')} fill="none" stroke={pal.grid} strokeWidth={1} />
            {halves.length > 0 && <path d={halves.join('')} fill="none" stroke={pal.gridHalf} strokeDasharray="2 3" />}
            {labels.map((l) => {
              // no half number at the right end of the picture (the editor does this while scrolling, placeFlags)
              if (lineCrossesLabel(lineXs, l.x, l.text.length) || (!live && view !== undefined && l.x + 4 + l.text.length * 6.4 > view.hi)) return null
              return (
                <text key={l.x} className={live ? 'tick-lbl' : undefined} data-x={live ? l.x : undefined} data-n={live ? l.text.length : undefined} data-first={live && band === first ? '' : undefined} x={f(l.x - win.x0 + 4)} y={hy + HEADER_H - 8} fontSize={FS.sm} fill={pal.textDim} style={TABULAR}>
                  {l.text}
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
        if (it.kind === 'row' && it.row.kind === 'divider') return <DividerWave key={it.id} row={it.row} y={it.y} h={it.h} width={layout.width} x0={win.x0} pal={pal} />
        const { top, bottom } = it.kind === 'row' && analogOf(it.row) ? analogBox(it.y, it.h) : waveBox(it.y, it.h, layout.rowH)
        if (it.kind === 'clock') return <ClockWave key={it.id} slots={band.slots} slotW={band.slotW} top={top} bottom={bottom} x0={win.x0} x1={win.x1} pal={pal} />
        // 행 밀기: 앞뒤 끝을 늘인 행을 그리고 문서 끝에서 자른다
        const sv = shiftView(it.row, band.slots)
        const dxPx = sv ? sv.dxSlots * band.slotW : 0
        const wave = (
          <RowWave
            key={it.id}
            row={sv ? sv.row : it.row}
            slots={sv ? sv.slots : band.slots}
            slotW={band.slotW}
            slotNs={band.domain.period / 2}
            map={mapById(doc, it.row.valueMap)}
            feed={it.row.src && feeds ? feeds(it.row, band.slots) : undefined}
            top={top}
            bottom={bottom}
            edgeStyle={layout.edgeStyle}
            x0={win.x0 - dxPx}
            x1={win.x1 - dxPx}
            pal={pal}
            hatch={hatch}
          />
        )
        if (!sv) return wave
        const clipX = -win.x0
        const clipY = it.y - 3
        const clipW = band.slots * band.slotW
        const clipH = it.h + 6
        return (
          <svg key={it.id} x={clipX} y={clipY} width={clipW} height={clipH} viewBox={`${clipX} ${clipY} ${clipW} ${clipH}`} overflow="hidden">
            {wave}
          </svg>
        )
      })}
    </g>
  )
})
