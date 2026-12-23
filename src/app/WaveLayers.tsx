/**
 * 파형 그리기. 화면과 이미지 내보내기가 같이 쓰므로 상태를 갖지 않는다.
 * 색은 Pal 로 받는다 — 화면은 CSS 변수, 내보내기는 실제 색값.
 */
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react'
import { shiftView } from '../core/rowshift'
import { screenRowColor } from '../core/laneColor'
import { type SignalRow, type WaveDoc, clockOf, clockSlice, rowValues, transitions } from '../core/model'
import { displayBusValue } from '../core/busvalue'
import { rowStyleOf } from '../core/rowstyle'
import { clampFlagLeft, clampRegionLabelX, flagShift, labelHitsFlag } from '../core/flagclamp'
import { markerGapText, markerLabel } from '../core/markers'
import type { RowFeeds } from '../core/feeds'
import { REGION_COLORS, type Region } from '../core/model'
import { dimText, dimsOf } from '../core/annotations'
import { lowerBound, transitionList } from '../core/lod'
import { FS, FW, textWidthEst } from '../core/typography'
import {
  HEADER_H,
  type Layout,
  anchorPoint,
  arrowGeom,
  arrowHandlePoint,
  bitShape,
  busShape,
  dividerStrokes,
  clockPath,
  clockRowShape,
  dataOffset,
  dimGeom,
  dimTextWidth,
  domainGrid,
  fitText,
  gapGeom,
  layoutGaps,
  waveBox,
} from '../core/geometry'

const TABULAR = { fontVariantNumeric: 'tabular-nums' } as const

export interface Pal {
  band: string
  grid: string
  gridHalf: string
  text: string
  textDim: string
  wave: string
  clock: string
  hatch: string
  /** X (red) and Z (amber) bands */
  x: string
  z: string
  arrow: string
  arrowSel: string
  labelBg: string
  divider: string
  /** Muted line colour of a divider row that has no colour of its own */
  rule?: string
  marker: string
  markerInk: string
  /** marks of short pulses (screen: the accent color); falls back to the marker color in an image */
  tick?: string
}

export const SCREEN_PAL: Pal = {
  band: 'var(--band)',
  grid: 'var(--grid-line)',
  gridHalf: 'var(--grid-half)',
  text: 'var(--text)',
  textDim: 'var(--text-dim)',
  wave: 'var(--wave)',
  clock: 'var(--clock)',
  hatch: 'var(--hatch)',
  x: 'var(--vcd-x)',
  z: 'var(--vcd-z)',
  arrow: 'var(--arrow)',
  arrowSel: 'var(--arrow-sel)',
  labelBg: 'var(--paper)',
  divider: 'var(--divider)',
  rule: 'var(--divider-strong)',
  marker: 'var(--marker)',
  markerInk: 'var(--marker-ink)',
}

export const EXPORT_PAL: Pal = {
  band: '#f6f6f6',
  grid: '#e8e8e8',
  gridHalf: '#efefef',
  text: '#1f1f1f',
  textDim: '#6f6f6f',
  wave: '#1f1f1f',
  clock: '#1e9e69',
  hatch: '#a8a8a8',
  x: '#cf4a3c',
  z: '#b25400',
  arrow: '#1f7ae0',
  arrowSel: '#e07a24',
  labelBg: '#ffffff',
  divider: '#d4d4d4',
  marker: '#7a5cd6',
  markerInk: '#ffffff',
}

/** 칸막이 한 줄: 파형 영역 전체 폭에 선을 긋는다. x0 는 그림 창의 왼쪽(창 좌표로 옮긴다). */
export function DividerWave({ row, y, h, width, x0 = 0, pal }: { row: { color: string | null; divider?: { style: string } }; y: number; h: number; width: number; x0?: number; pal: Pal }) {
  const strokes = dividerStrokes(row.divider?.style ?? 'solid', -x0, width - x0, y + h / 2)
  if (strokes.length === 0) return null
  const color = screenRowColor(row.color) ?? pal.rule ?? pal.textDim
  return (
    <g>
      {strokes.map((s, i) => (
        <path key={i} d={s.d} fill="none" stroke={color} strokeWidth={s.w} strokeDasharray={s.dash} strokeLinecap={s.round ? 'round' : 'butt'} opacity={row.color ? 0.85 : 1} />
      ))}
    </g>
  )
}

export function WaveDefs({ pal, prefix }: { pal: Pal; prefix: string }) {
  return (
    <defs>
      <pattern id={`${prefix}-hatch`} patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="5" stroke={pal.hatch} strokeWidth="1.2" />
      </pattern>
    </defs>
  )
}

/** 사이클 번호를 몇 개마다 쓸지 — 글자가 겹치지 않게 */
function labelStep(cyclePx: number): number {
  for (const k of [1, 2, 5, 10, 20, 50, 100]) if (cyclePx * k >= 22) return k
  return 200
}

export function WaveBody({
  doc,
  layout,
  pal,
  prefix,
  showHalf,
}: {
  doc: WaveDoc
  layout: Layout
  pal: Pal
  prefix: string
  showHalf: boolean
}) {
  const hatch = `url(#${prefix}-hatch)`
  const W = layout.width
  return (
    <g>
      {layout.bands.map((band) => {
        const cyclePx = band.slotW * 2
        const cycles = Math.ceil(band.slots / 2)
        const step = labelStep(cyclePx)
        const hy = band.y0 - HEADER_H
        const grid = domainGrid(band)
        const crossed = band === layout.bands[0] ? doc.markers.map((m) => m.t * layout.pxPerNs) : []
        return (
          <g key={band.domain.id}>
            <rect x={0} y={hy} width={W} height={HEADER_H} fill={pal.band} />
            <line x1={0} x2={W} y1={hy + 0.5} y2={hy + 0.5} stroke={pal.divider} />
            <line x1={0} x2={W} y1={band.y0 - 0.5} y2={band.y0 - 0.5} stroke={pal.divider} />
            {grid.cycles.map((x, c) => (
              <g key={c}>
                <line x1={x} x2={x} y1={band.y0} y2={band.y1} stroke={pal.grid} strokeWidth={1} />
                {c < cycles && c % step === 0 && !lineCrossesLabel(crossed, x, String(c).length) && (
                  <text x={x + 4} y={hy + HEADER_H - 8} fontSize={FS.sm} fill={pal.textDim} style={TABULAR}>
                    {c}
                  </text>
                )}
              </g>
            ))}
            {showHalf &&
              grid.halves.map((x, c) => <line key={`h${c}`} x1={x} x2={x} y1={band.y0} y2={band.y1} stroke={pal.gridHalf} strokeDasharray="2 3" />)}
          </g>
        )
      })}

      {layout.items.map((it) => {
        const el = renderItem(it)
        if (!el || it.kind !== 'row') return el
        const band = layout.bands.find((b) => b.domain.id === it.domain.id)
        const sv = band ? shiftView(it.row, band.slots) : null
        if (!band || !sv) return el
        // 행 밀기: 늘인 끝까지 그린 행을 옮기고 문서 끝에서 자른다
        const w = band.slots * band.slotW
        const y = it.y - 3
        const h = it.h + 6
        return (
          <svg key={it.id} x={0} y={y} width={w} height={h} viewBox={`0 ${y} ${w} ${h}`} overflow="hidden">
            <g transform={`translate(${sv.dxSlots * band.slotW} 0)`}>{el}</g>
          </svg>
        )
      })}
    </g>
  )

  function renderItem(item: Layout['items'][number]) {
    {
        if (item.kind === 'header' || item.kind === 'empty') return null
        const band = layout.bands.find((b) => b.domain.id === item.domain.id)
        if (!band) return null
        const sv = item.kind === 'row' ? shiftView(item.row, band.slots) : null
        const it = sv && item.kind === 'row' ? { ...item, row: sv.row } : item
        const nSlots = sv ? sv.slots : band.slots
        if (it.kind === 'row' && it.row.kind === 'divider') return <DividerWave key={it.id} row={it.row} y={it.y} h={it.h} width={layout.width} pal={pal} />
        const { top, bottom } = waveBox(it.y, it.h, layout.rowH)
        if (it.kind === 'clock') return <ClockWave key={it.id} slots={band.slots} slotW={band.slotW} top={top} bottom={bottom} pal={pal} />
        const color = screenRowColor(it.row.color) ?? pal.wave
        const values = rowValues(it.row, nSlots)
        if (it.row.kind === 'clock') {
          const shape = clockRowShape(values, band.slotW, top, bottom)
          return (
            <g key={it.id}>
              <path d={shape.highs} fill={pal.clock} fillOpacity={0.1} />
              <path d={shape.d} fill="none" stroke={color === pal.wave ? pal.clock : color} strokeWidth={1.5} strokeLinejoin="round" />
              {shape.marks && <path d={shape.marks} fill={color === pal.wave ? pal.clock : color} />}
            </g>
          )
        }
        if (it.row.kind === 'bit') {
          const shape = bitShape(values, band.slotW, top, bottom, layout.edgeStyle)
          return (
            <g key={it.id}>
              {shape.hatches.map((pts, i) => (
                <polygon key={i} points={pts} fill={hatch} />
              ))}
              <path d={shape.d} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
              {shape.zd && <path d={shape.zd} fill="none" stroke={color} strokeWidth={1.6} strokeDasharray="1 3" strokeLinecap="round" />}
            </g>
          )
        }
        const rs = rowStyleOf(it.row)
        const isText = it.row.kind === 'text'
        const segs = busShape(values, band.slotW, top, bottom, layout.edgeStyle, { style: rs, text: isText, breaks: it.row.breaks })
        const edgeStroke = rs.border ? color : 'none'
        const tint = rs.fill === 'none' ? 0 : rs.fill === 'solid' ? 0.2 : 0.09
        return (
          <g key={it.id}>
            {segs.map((seg, i) => {
              if (seg.kind === 'empty') return null
              if (seg.kind === 'z') return <path key={i} d={seg.d} fill="none" stroke={color} strokeWidth={1.4} />
              const label = fitText(isText ? seg.text : displayBusValue(seg.text, it.row.radix, it.row.width), seg.room, 7)
              return (
                <g key={i}>
                  {seg.kind === 'data' && rs.fill === 'solid' && <path d={seg.d} fill={pal.labelBg} stroke="none" />}
                  <path
                    d={seg.d}
                    fill={seg.kind === 'x' ? hatch : tint > 0 ? color : 'none'}
                    fillOpacity={seg.kind === 'x' ? 1 : tint}
                    stroke={edgeStroke}
                    strokeWidth={1.4}
                    strokeLinejoin="round"
                  />
                  {label && (
                    <text
                      x={seg.tx}
                      y={(top + bottom) / 2 + 4.2}
                      textAnchor={seg.anchor}
                      fontSize={FS.md}
                      fontWeight={FW.strong}
                      style={TABULAR}
                      fill={pal.text}
                    >
                      {label}
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )
    }
  }
}

/**
 * 끊김 표시(물결표). 파형 위에 얹어 두 물결선 사이를 바탕색으로 지운다. 도메인 전체 끊김은 눈금(머리줄)까지 가른다.
 * 행 순회와 무관한 따로 그리는 층이다.
 */
export function GapsBody({ layout, pal, win }: { layout: Layout; pal: Pal; win?: { x0: number; x1: number; y0?: number; y1?: number } }) {
  // with a window (the editor) only the marks inside it are drawn; the image export draws all of them
  const spans = layoutGaps(layout).filter((s) => !win || (s.x >= win.x0 - 20 && s.x <= win.x1 + 20 && (win.y0 === undefined || win.y1 === undefined || (s.body.y1 >= win.y0 && s.body.y0 <= win.y1) || (s.head !== null && s.head.y1 >= win.y0 && s.head.y0 <= win.y1))))
  if (spans.length === 0) return null
  const piece = (key: string, x: number, y0: number, y1: number, knock: string) => {
    const g = gapGeom(x, y0, y1)
    return (
      <g key={key}>
        <path d={g.knock} fill={knock} stroke="none" />
        <path d={g.strokes.join('')} fill="none" stroke={pal.wave} strokeWidth={1.4} strokeLinecap="butt" />
      </g>
    )
  }
  return (
    <g className="gaps-body" pointerEvents="none">
      {spans.flatMap((s) => [
        piece(`${s.id}-b`, s.x, s.body.y0, s.body.y1, pal.labelBg),
        ...(s.head ? [piece(`${s.id}-h`, s.x, s.head.y0, s.head.y1, pal.band)] : []),
      ])}
    </g>
  )
}

/** 기준 클럭: high 구간을 옅게 채우고, 넉넉할 때는 rising edge 에 작은 화살촉을 단다. */
function ClockWave({ slots, slotW, top, bottom, pal }: { slots: number; slotW: number; top: number; bottom: number; pal: Pal }) {
  const highs: string[] = []
  for (let i = 0; i < slots; i += 2) highs.push(`M${i * slotW} ${top}h${slotW}V${bottom}h${-slotW}Z`)
  const mid = (top + bottom) / 2
  const marks: string[] = []
  if (slotW * 2 >= 30) {
    for (let i = 2; i < slots; i += 2) {
      const x = i * slotW
      marks.push(`M${x - 3} ${mid + 2.5}L${x} ${mid - 2.5}L${x + 3} ${mid + 2.5}Z`)
    }
  }
  return (
    <g>
      <path d={highs.join('')} fill={pal.clock} fillOpacity={0.1} />
      <path d={clockPath(slots, slotW, top, bottom)} fill="none" stroke={pal.clock} strokeWidth={1.5} strokeLinejoin="round" />
      {marks.length > 0 && <path d={marks.join('')} fill={pal.clock} />}
    </g>
  )
}

/** 머리줄 글자의 화면 폭 추정 */
function textWidth(text: string): number {
  return textWidthEst(text, FS.sm)
}

export interface Block { x0: number; x1: number; pill?: { cx: number; w: number; text: string } }

/** a marker's flag is wider than the letter when it carries a name */
export function markerFlagW(text: string): number {
  return Math.max(16, Math.round(text.length * 7 + 9))
}

/** the visible range flags are kept inside */
export interface FlagView { lo: number; hi: number }

/**
 * Flags and gap badges sit above the ruler numbers, so they hide none. Only a marker line running through the
 * digits of a number (drawn from x + 4, about 6.4px a digit) does.
 */
export function lineCrossesLabel(lineXs: readonly number[], x: number, digits: number): boolean {
  return lineXs.some((m) => labelHitsFlag(x + 3, digits * 6.4 + 2, m - 0.6, m + 0.6))
}

/** 머리줄에서 표지 이름표와 간격 표시가 차지하는 가로 구간. */
export function markerBlocks(doc: WaveDoc, layout: Layout, view: FlagView = { lo: 0, hi: layout.width }): Block[] {
  const sorted = doc.markers.slice().sort((a, b) => a.t - b.t)
  const xOf = (t: number) => t * layout.pxPerNs
  const out: Block[] = sorted.map((m) => {
    const w = markerFlagW(markerLabel(doc, m.id))
    const l = clampFlagLeft(xOf(m.t), w, view.lo, view.hi)
    return { x0: Math.min(l, xOf(m.t) - 8) - 2, x1: Math.max(l + w, xOf(m.t) + 8) + 2 }
  })
  sorted.slice(1).forEach((m, i) => {
    const a = sorted[i]!
    const text = markerGapText(doc, a, m)
    const w = textWidth(text) + 16
    const x0 = xOf(a.t)
    const x1 = xOf(m.t)
    if (x1 - x0 < w + 40) return
    const cx = (x0 + x1) / 2
    out.push({ x0: cx - w / 2 - 2, x1: cx + w / 2 + 2, pill: { cx, w, text } })
  })
  return out
}

/** 시간 표지: 세로선, 머리줄의 이름표, 이웃한 표지 사이의 간격 */
/** `live`: the editor places the flags itself while scrolling (placeFlags), so no shift is drawn here */
export function MarkersBody({ doc, layout, pal, selectedId, hoverId, win, view, live = false }: { doc: WaveDoc; layout: Layout; pal: Pal; selectedId?: string | null; hoverId?: string | null; win?: { x0: number; x1: number }; view?: FlagView; live?: boolean }) {
  if (doc.markers.length === 0) return null
  const all = doc.markers.slice().sort((a, b) => a.t - b.t)
  // with a window (a long dump) the marks are drawn relative to its left edge, so far-out x stays a small number
  const x0 = win ? win.x0 : 0
  const fv = view ?? { lo: 0, hi: layout.width }
  const xOf = (t: number) => t * layout.pxPerNs - x0
  const sorted = win ? all.filter((m) => m.t * layout.pxPerNs >= win.x0 - 24 && m.t * layout.pxPerNs <= win.x1 + 24) : all
  const pills = markerBlocks(doc, layout).filter((b) => b.pill && (!win || (b.pill.cx >= win.x0 - 200 && b.pill.cx <= win.x1 + 200))).map((b) => ({ pill: { ...b.pill!, cx: b.pill!.cx - x0 } }))
  return (
    <g className="markers" pointerEvents="none" transform={win ? `translate(${x0} 0)` : undefined}>
      {sorted.map((m) => {
        const x = xOf(m.t)
        const sel = m.id === selectedId
        const hot = sel || m.id === hoverId
        const text = markerLabel(doc, m.id)
        // a name is wider than the letter: the tag grows with it
        const w = markerFlagW(text)
        const shift = live ? 0 : flagShift(m.t * layout.pxPerNs, w, fv.lo, fv.hi)
        return (
          <g key={m.id}>
            <line x1={x} x2={x} y1={4} y2={layout.height} stroke={pal.marker} strokeWidth={hot ? 1.8 : 1.2} strokeDasharray={hot ? undefined : '5 3'} />
            <g className="mk-flag" data-cx={m.t * layout.pxPerNs} data-w={w} transform={shift ? `translate(${shift} 0)` : undefined}>
              <rect x={x - w / 2} y={4} width={w} height={16} rx={4} fill={pal.marker} stroke={sel ? pal.markerInk : 'none'} strokeWidth={sel ? 1.2 : 0} />
              <text x={x} y={15.3} textAnchor="middle" fontSize={FS.sm} fontWeight={FW.strong} fill={pal.markerInk}>
                {text}
              </text>
            </g>
          </g>
        )
      })}
      {pills.map(({ pill }) => (
        <g key={pill!.cx} className="mk-pill" data-a={pill!.cx - pill!.w / 2 - 2 + x0} data-b={pill!.cx + pill!.w / 2 + 2 + x0}>
          <rect x={pill!.cx - pill!.w / 2} y={3.5} width={pill!.w} height={17} rx={8.5} fill={pal.labelBg} stroke={pal.marker} strokeWidth={1.2} />
          <text x={pill!.cx} y={15.3} textAnchor="middle" fontSize={FS.sm} fill={pal.marker}>
            {pill!.text}
          </text>
        </g>
      ))}
    </g>
  )
}

export interface ArrowHandlers {
  onDown?: (id: string, e: ReactPointerEvent) => void
  onDoubleClick?: (id: string, e: ReactMouseEvent) => void
  onContextMenu?: (id: string, e: ReactMouseEvent) => void
  /** 선택한 화살표의 레이블을 잡았다 */
  onLabelDown?: (id: string, e: ReactPointerEvent) => void
  /** 선택한 화살표의 가운데 손잡이(곡선)를 잡았다 */
  onBendDown?: (id: string, e: ReactPointerEvent) => void
  onBendDouble?: (id: string, e: ReactMouseEvent) => void
  /** 선택한 화살표의 끝점을 잡았다 */
  onEndDown?: (id: string, end: 'from' | 'to', e: ReactPointerEvent) => void
}

export function ArrowsBody({
  doc,
  layout,
  pal,
  selectedId,
  handlers,
}: {
  doc: WaveDoc
  layout: Layout
  pal: Pal
  selectedId?: string | null
  handlers?: ArrowHandlers
}) {
  // 선택한 화살표를 맨 위에 그린다. 눈금이나 도메인 머리줄 위에 걸쳐도 선, 레이블, 손잡이가 눌린다.
  const ordered = selectedId ? [...doc.arrows.filter((a) => a.id !== selectedId), ...doc.arrows.filter((a) => a.id === selectedId)] : doc.arrows
  return (
    <g className="arrows-body">
      {ordered.map((a) => {
        const p1 = anchorPoint(layout, a.from)
        const p2 = anchorPoint(layout, a.to)
        if (!p1 || !p2) return null
        const g = arrowGeom(p1, p2, a.shape === 'curve', { bend: a.bend, labelAt: a.labelAt })
        const selected = a.id === selectedId
        const color = selected ? pal.arrowSel : pal.arrow
        const labelW = Math.ceil(textWidthEst(a.label, FS.sm)) + 12
        const handlePt = arrowHandlePoint(g, p1, p2, a.label ? labelW : null)
        // a label near the edge of the drawing moves inward instead of being cut
        const lx = clampFlagLeft(g.label.x, labelW, 0, layout.width) + labelW / 2
        return (
          <g key={a.id} className="arrow">
            <path d={g.d} fill="none" stroke={color} strokeWidth={selected ? 2 : 1.4} />
            <polygon points={g.head} fill={color} />
            <circle cx={p1.x} cy={p1.y} r={2.6} fill={color} />
            {handlers && (
              <path
                d={g.d}
                className="arrow-hit"
                fill="none"
                stroke="transparent"
                strokeWidth={11}
                onPointerDown={(e) => handlers.onDown?.(a.id, e)}
                onDoubleClick={(e) => handlers.onDoubleClick?.(a.id, e)}
                onContextMenu={(e) => handlers.onContextMenu?.(a.id, e)}
              />
            )}
            {a.label && (
              <g
                className={selected && handlers ? 'arrow-label arrow-label-sel' : 'arrow-label'}
                onPointerDown={handlers ? (e) => (selected && handlers.onLabelDown ? handlers.onLabelDown(a.id, e) : handlers.onDown?.(a.id, e)) : undefined}
                onDoubleClick={handlers ? (e) => handlers.onDoubleClick?.(a.id, e) : undefined}
                onContextMenu={handlers ? (e) => handlers.onContextMenu?.(a.id, e) : undefined}
              >
                <rect x={lx - labelW / 2} y={g.label.y - 9} width={labelW} height={17} rx={4} fill={pal.labelBg} stroke={color} strokeWidth={0.8} />
                <text x={lx} y={g.label.y + 3.9} textAnchor="middle" fontSize={FS.sm} fill={color} pointerEvents="none">
                  {a.label}
                </text>
              </g>
            )}
            {selected && handlers?.onBendDown && (
              <g className="arrow-handles">
                {(['from', 'to'] as const).map((end) => {
                  const p = end === 'from' ? p1 : p2
                  return <circle key={end} className="arrow-end-handle" cx={p.x} cy={p.y} r={5.5} onPointerDown={(e) => handlers.onEndDown?.(a.id, end, e)} />
                })}
                <circle
                  className="arrow-bend-handle"
                  cx={handlePt.x}
                  cy={handlePt.y}
                  r={5}
                  onPointerDown={(e) => handlers.onBendDown?.(a.id, e)}
                  onDoubleClick={(e) => handlers.onBendDouble?.(a.id, e)}
                />
              </g>
            )}
          </g>
        )
      })}
    </g>
  )
}

/** A derived clock row stores no values: its edges in [lo, hi] are made from the rule, for that stretch only. */
function clockEdges(row: SignalRow, lo: number, hi: number): number[] {
  const from = Math.max(1, lo)
  if (hi < from) return []
  const v = clockSlice(clockOf(row), from - 1, hi + 1)
  const out: number[] = []
  for (let i = 1; i < v.length; i += 1) if (v[i] !== v[i - 1]) out.push(from - 1 + i)
  return out
}

/** 그룹 머리줄 띠. 접힌 그룹은 안쪽 행의 전이를 눈금으로 모아 보이는 요약 레인이 된다. */
export function GroupsBody({ layout, pal, win, feeds }: { layout: Layout; pal: Pal; win?: { x0: number; x1: number }; feeds?: RowFeeds }) {
  if (layout.groups.length === 0) return null
  // with a window (the editor) only that stretch is drawn; the image export draws all of it
  const X0 = win ? win.x0 : 0
  const W = win ? win.x1 : layout.width
  return (
    <g className="groups-body" pointerEvents="none">
      {layout.groups.map((g) => {
        const band = layout.bands.find((b) => b.domain.id === g.domain.id)
        const cy = g.y + g.h / 2
        const ticks: string[] = []
        if (g.collapsed && band) {
          const set = new Set<number>()
          const off = dataOffset(band.slotW, 'bit', layout.edgeStyle)
          if (win) {
            // only the transitions inside the window, merged to half-pixels so a dense stretch stays a few hundred marks
            const bLo = Math.max(0, Math.floor((win.x0 - off) / band.slotW) - 1)
            const bHi = Math.ceil((win.x1 - off) / band.slotW) + 1
            for (const row of g.domain.rows.slice(g.first, g.last + 1)) {
              if (row.src && feeds) {
                // a dump row: its change boundaries come from the feed (a row that is still loading adds none);
                // the search jumps half a pixel at a time, so a dense stretch costs a few hundred steps
                const feed = feeds(row, band.slots)
                if (!feed) continue
                const ser = feed.ser
                const hop = Math.max(1, 0.5 / band.slotW)
                for (let j = ser.tlower(bLo); j < ser.tcount; ) {
                  const b = ser.tat(j)
                  if (b > bHi) break
                  set.add(Math.round((b * band.slotW + off) * 2) / 2)
                  j = ser.tlower(b + hop)
                }
                continue
              }
              const tl = row.kind === 'clock' ? clockEdges(row, bLo, Math.min(band.slots - 1, bHi)) : transitionList(row.values, band.slots, row.breaks)
              for (let i = lowerBound(tl, bLo); i < tl.length && tl[i]! <= bHi; i += 1) set.add(Math.round((tl[i]! * band.slotW + off) * 2) / 2)
            }
            for (const x of [...set].sort((a, c) => a - c)) ticks.push(`M${x} ${cy - 6}V${cy + 6}`)
          } else {
            const bs = new Set<number>()
            for (const row of g.domain.rows.slice(g.first, g.last + 1)) for (const b of transitions(rowValues(row, band.slots), row.breaks)) bs.add(b)
            for (const b of [...bs].sort((a, c) => a - c)) {
              const x = Math.round((b * band.slotW + off) * 100) / 100
              ticks.push(`M${x} ${cy - 6}V${cy + 6}`)
            }
          }
        }
        return (
          <g key={g.id}>
            <rect x={X0} y={g.y} width={W - X0} height={g.h} fill={pal.band} />
            <line x1={X0} x2={W} y1={g.y + 0.5} y2={g.y + 0.5} stroke={pal.divider} />
            <line x1={X0} x2={W} y1={g.y + g.h - 0.5} y2={g.y + g.h - 0.5} stroke={pal.divider} />
            {g.collapsed && (
              <>
                <line x1={X0} x2={W} y1={cy} y2={cy} stroke={pal.grid} strokeWidth={1} />
                <path d={ticks.join('')} fill="none" stroke={pal.wave} strokeWidth={1.4} strokeLinecap="round" opacity={0.75} />
              </>
            )}
          </g>
        )
      })}
    </g>
  )
}

/** 이미지 내보내기용: 이름 열의 그룹 머리줄 */
export function GroupNameBand({ layout, pal, nameW }: { layout: Layout; pal: Pal; nameW: number }) {
  return (
    <g>
      {layout.groups.map((g) => {
        const x = 8 + g.depth * 12
        const cy = g.y + g.h / 2
        const chevron = g.collapsed ? `${x},${cy - 4} ${x + 7},${cy} ${x},${cy + 4}` : `${x - 1},${cy - 3} ${x + 7},${cy - 3} ${x + 3},${cy + 4}`
        return (
          <g key={g.id}>
            <rect x={0} y={g.y} width={nameW} height={g.h} fill={pal.band} />
            <line x1={0} x2={nameW} y1={g.y + 0.5} y2={g.y + 0.5} stroke={pal.divider} />
            <line x1={0} x2={nameW} y1={g.y + g.h - 0.5} y2={g.y + g.h - 0.5} stroke={pal.divider} />
            <polygon points={chevron} fill={pal.textDim} />
            <text x={x + 14} y={cy + 4} fontSize={FS.md} fontWeight={FW.strong} fill={pal.text}>
              {g.group.name}
              <tspan fill={pal.textDim} fontWeight={FW.normal} fontSize={FS.sm}>{`  ${g.count}`}</tspan>
            </text>
          </g>
        )
      })}
    </g>
  )
}

export interface DimHandlers {
  onDown?: (id: string, e: ReactPointerEvent) => void
  onDoubleClick?: (id: string, e: ReactMouseEvent) => void
  onContextMenu?: (id: string, e: ReactMouseEvent) => void
}

/** 시간 치수: 보조선, 양방향 화살표, 글자. 화면과 내보내기가 같은 그림을 쓴다. */
export function DimensionsBody({
  doc,
  layout,
  pal,
  selectedId,
  handlers,
}: {
  doc: WaveDoc
  layout: Layout
  pal: Pal
  selectedId?: string | null
  handlers?: DimHandlers
}) {
  return (
    <g className="dims-body">
      {dimsOf(doc).map((dim) => {
        const p1 = anchorPoint(layout, dim.from)
        const p2 = anchorPoint(layout, dim.to)
        if (!p1 || !p2) return null
        const text = dimText(doc, dim)
        const g = dimGeom(p1, p2, dim.side, dimTextWidth(text))
        const selected = dim.id === selectedId
        const color = selected ? pal.arrowSel : pal.arrow
        return (
          <g key={dim.id} className="dim">
            <path d={g.ext} fill="none" stroke={color} strokeWidth={1} strokeDasharray="2 2" opacity={0.75} />
            <path d={g.line} fill="none" stroke={color} strokeWidth={selected ? 1.8 : 1.3} />
            {g.heads.map((pts, i) => (
              <polygon key={i} points={pts} fill={color} />
            ))}
            {text && (
              <g>
                <rect x={g.tx - g.boxW / 2} y={g.ty - 8.5} width={g.boxW} height={17} rx={4} fill={pal.labelBg} />
                <text x={g.tx} y={g.ty + 3.9} textAnchor="middle" fontSize={FS.sm} fill={color}>
                  {text}
                </text>
              </g>
            )}
            {handlers && (
              <path
                d={`${g.ext}${g.line}`}
                className="dim-hit"
                fill="none"
                stroke="transparent"
                strokeWidth={11}
                onPointerDown={(e) => handlers.onDown?.(dim.id, e)}
                onDoubleClick={(e) => handlers.onDoubleClick?.(dim.id, e)}
                onContextMenu={(e) => handlers.onContextMenu?.(dim.id, e)}
              />
            )}
          </g>
        )
      })}
    </g>
  )
}

/** Regions: named, coloured time ranges. A soft band behind the rows and a solid strip in the ruler, with the name. */
export function RegionsBody({ regions, layout, pal, selectedId, hoverId, win, part = 'all', view }: { part?: 'all' | 'body' | 'head'; regions: readonly Region[]; layout: Layout; pal: Pal; selectedId?: string | null; hoverId?: string | null; win: { x0: number; x1: number }; view?: FlagView }) {
  if (regions.length === 0) return null
  const px = layout.pxPerNs
  const shown = regions.filter((r) => r.t1 * px >= win.x0 && r.t0 * px <= win.x1)
  return (
    <g className="regions" pointerEvents="none" data-ox={win.x0} transform={`translate(${win.x0} 0)`}>
      {shown.map((r) => {
        // clip to the window: a region can be wider than the number range that is safe to draw
        const a = Math.max(r.t0 * px, win.x0 - 4) - win.x0
        const b = Math.min(r.t1 * px, win.x1 + 4) - win.x0
        const color = `var(--vcd-hl-${REGION_COLORS.includes(r.color) ? r.color : 'yellow'})`
        const sel = r.id === selectedId
        const hot = sel || r.id === hoverId
        const x0 = Math.max(a, 0)
        const room = Math.min(b, win.x1 - win.x0) - x0 - 10
        const chars = Math.floor(room / 6.6)
        const label = r.label.length <= chars ? r.label : chars >= 3 ? `${r.label.slice(0, chars - 1)}…` : ''
        const head = layout.items.find((i) => i.kind === 'header')?.h ?? 26
        const onL = r.t0 * px >= win.x0 - 4
        const onR = r.t1 * px <= win.x1 + 4
        return (
          <g key={r.id}>
            {part !== 'head' && <rect x={a} y={0} width={Math.max(1, b - a)} height={layout.height} fill={color} fillOpacity={sel ? 0.2 : 0.12} />}
            {part !== 'head' && sel && <path d={`M${a} 0V${layout.height}M${b} 0V${layout.height}`} stroke={color} strokeWidth={1.2} fill="none" />}
            {part !== 'body' && <rect x={a} y={0} width={Math.max(1, b - a)} height={11} fill={color} fillOpacity={hot ? 0.95 : 0.8} />}
            {part !== 'body' && hot && (
              <g className="region-grips">
                {onL && <rect x={a - 2.5} y={head / 2 - 7} width={5} height={14} rx={2.5} fill={color} stroke={pal.labelBg} strokeWidth={1.2} />}
                {onR && <rect x={b - 2.5} y={head / 2 - 7} width={5} height={14} rx={2.5} fill={color} stroke={pal.labelBg} strokeWidth={1.2} />}
              </g>
            )}
            {part !== 'body' && label && (
              <text
                className="rg-lbl"
                data-s={r.t0 * px}
                data-e={r.t1 * px}
                data-tw={label.length * 6.6}
                x={view ? clampRegionLabelX(r.t0 * px, r.t1 * px, label.length * 6.6, view.lo) - win.x0 : x0 + 6}
                y={8.4}
                fontSize={9.5}
                fontWeight={FW.strong}
                fill="#141414"
              >
                {label}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}
