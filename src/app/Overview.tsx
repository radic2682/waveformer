/**
 * Overview strip (minimap): the whole timeline in miniature with a rectangle for what the wave area shows.
 *
 *  - Few rows: one lane each (activity dim/bright, X/Z colour, short events as bars). Many rows: the lanes would be
 *    thinner than ~3 px, so the strip shows all rows together: a log-scaled activity band, a strip of isolated short
 *    events and a strip of X/Z. Regions and time markers go over either. Hover shows the time and the activity.
 *  - The bins are computed once per row and cached on its data (src/core/overviewBins.ts), so a resize or one more
 *    dump row loading does not redo the others.
 *  - Click: jump there. Drag the rectangle: pan. Drag its edges: zoom (the other edge stays). Wheel: zoom.
 *  - The picture is redrawn only when the document, the width or the theme changes; moving the rectangle is
 *    a cheap style update driven by the view store, so scrolling never redraws it.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { type SignalRow, type WaveDoc, baseDomain, clockOf, clockValues, slotCount } from '../core/model'
import type { RowFeeds } from '../core/feeds'
import { formatTime } from '../core/timefmt'
import { screenRowColor } from '../core/laneColor'
import { shiftedValuesRounded } from '../core/rowshift'
import { type AggBins, type RowBins, aggregateBins, rowBinsFor } from '../core/overviewBins'
import { type OvRowMeta, drawOverview } from './overviewDraw'
import { OVERVIEW_H_DEFAULT, OVERVIEW_H_MIN, loadOverviewH, saveOverviewH } from './shell/viewPrefs'
import { clampLeft, formatNs, leftForRectDrag, leftForTrackX, overviewRect, overviewToContent, viewForRectEdge, visibleCycleLabels, zoomAt } from '../core/viewport'
import type { ViewControl } from './viewControl'
import { useT } from '../i18n/react'

const EDGE = 5

/** Text for the visible stretch: "Cycles 120–168, 480 ns". Uses the view store, so it follows scrolling. */
export function RangeText({ api, className }: { api: ViewControl; className?: string }) {
  const tr = useT()
  const snap = useSyncExternalStore(api.store.subscribe, api.store.get)
  if (snap.viewW <= 0) return null
  const { first, last, spanCycles } = visibleCycleLabels({ zoom: snap.zoom, left: snap.left }, snap.viewW, snap.cycles)
  const fmt = (n: number) => n.toLocaleString('en-US')
  if (snap.time) {
    // a dump counts time: the visible stretch from its first to its last tick
    const c0 = Math.max(0, snap.left / snap.zoom)
    const c1 = Math.min(snap.cycles, (snap.left + snap.viewW) / snap.zoom)
    const from = formatTime(snap.time.start + c0 * 2, snap.time.tick)
    const to = formatTime(snap.time.start + c1 * 2, snap.time.tick)
    return (
      <span className={className} data-range={`${from}-${to}`}>
        {tr('ov.rangeTime', { from, to })}
      </span>
    )
  }
  return (
    <span className={className} data-range={`${first}-${last}`}>
      {tr('ov.range', { from: fmt(first), to: fmt(last), span: formatNs(spanCycles * snap.periodNs) })}
    </span>
  )
}

/** The visible range as a small pill over the waves, for when the overview is off. Hidden while everything is shown. */
export function RangeChip({ api }: { api: ViewControl }) {
  const snap = useSyncExternalStore(api.store.subscribe, api.store.get)
  if (snap.viewW <= 0 || snap.contentW <= snap.viewW + 1) return null
  return (
    <div className="range-chip">
      <RangeText api={api} />
    </div>
  )
}

/** The colour the main view paints this row with: its stored colour (a lane colour follows the theme), else the wave colour. */
function rowColor(host: Element, color: string | null): string {
  const c = screenRowColor(color)
  if (!c) return cssColor(host, '--wave', '#1f1f1f')
  const v = /^var\((--[\w-]+)\)$/.exec(c)
  return v ? cssColor(host, v[1]!, '#888') : c
}

function cssColor(el: Element, name: string, fallback: string): string {
  const v = getComputedStyle(el).getPropertyValue(name).trim()
  return v || fallback
}

export function Overview({ doc, api, nameW, feeds }: { doc: WaveDoc; api: ViewControl; nameW: number; feeds?: RowFeeds }) {
  const tr = useT()
  const snap = useSyncExternalStore(api.store.subscribe, api.store.get)
  const trackRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [trackW, setTrackW] = useState(0)
  const [trackH, setTrackH] = useState(0)
  const [themeTick, setThemeTick] = useState(0)
  const drag = useRef<{ mode: 'pan' | 'left' | 'right'; startX: number; start: { zoom: number; left: number } } | null>(null)
  const [dragging, setDragging] = useState<'pan' | 'edge' | null>(null)
  const [hoverEdge, setHoverEdge] = useState(false)
  const aggRef = useRef<AggBins | null>(null)
  const [hover, setHover] = useState<{ x: number; tipX: number; text: string[] } | null>(null)

  // 개요 높이: 위쪽 가장자리를 끌어 바꾸고 기억한다. 값은 편집 영역이 읽는 --ov-h 로 둔다.
  const [ovH, setOvH] = useState(loadOverviewH)
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--ov-h', ovH + 'px')
  }, [ovH])
  const resize = useRef<{ y: number; h: number } | null>(null)
  const maxH = () => Math.max(OVERVIEW_H_MIN, Math.floor((trackRef.current?.closest('.editor')?.clientHeight ?? 600) * 0.6))
  function onResizeDown(e: React.PointerEvent) {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    resize.current = { y: e.clientY, h: ovH }
  }
  function onResizeMove(e: React.PointerEvent) {
    const r = resize.current
    if (r) setOvH(Math.max(OVERVIEW_H_MIN, Math.min(maxH(), Math.round(r.h + r.y - e.clientY))))
  }
  function onResizeUp() {
    if (!resize.current) return
    resize.current = null
    saveOverviewH(ovH)
  }

  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return
    const read = () => {
      setTrackW(Math.floor(el.clientWidth))
      setTrackH(Math.floor(el.clientHeight))
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // redraw when the theme changes
  useEffect(() => {
    const bump = () => setThemeTick((n) => n + 1)
    const mo = new MutationObserver(bump)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', bump)
    return () => {
      mo.disconnect()
      mq.removeEventListener('change', bump)
    }
  }, [])

  /* ── the picture ── */
  useEffect(() => {
    const canvas = canvasRef.current
    const host = trackRef.current
    if (!canvas || !host || trackW < 8 || trackH < 8) return
    const dpr = window.devicePixelRatio || 1
    const H = host.clientHeight
    canvas.width = Math.round(trackW * dpr)
    canvas.height = Math.round(H * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // one bin per CSS pixel column; every row's bins are cached on its data, so only new rows cost anything
    const bins = trackW
    const rows: (RowBins | null)[] = []
    const meta: OvRowMeta[] = []
    const rowIndex = new Map<string, number>()
    for (const d of doc.domains) {
      const slots = slotCount(doc, d)
      for (const r of d.rows) {
        // 칸막이는 칸이 없으니 얇은 빈 줄로 둔다
        rowIndex.set(r.id, rows.length)
        if (r.kind === 'divider') {
          rows.push(null)
          meta.push({ kind: 'divider', color: r.color && !r.color.startsWith('var(') ? r.color : cssColor(host, '--divider-strong', '#999'), style: r.divider?.style })
          continue
        }
        meta.push({
          kind: r.kind,
          // 파형 화면과 같은 색: 행 색이 없으면 파형 색(--wave)
          color: r.kind === 'clock' ? cssColor(host, '--clock', '#1e9e69') : rowColor(host, r.color),
        })
        if (r.src) {
          // a dump row takes its data from the source (null while it loads: an empty lane)
          const feed = feeds?.(r, slots) ?? null
          rows.push(feed ? rowBinsFor(feed.ser, feed.ser, slots, bins, r.kind === 'bit') : null)
        } else {
          // 행 밀기는 가장 가까운 칸으로 옮겨서 센다
          const sh = shiftedValuesRounded(r, slots)
          const values = r.kind === 'clock' ? derivedClock(r, slots) : (sh?.values ?? r.values)
          rows.push(rowBinsFor(values, values, slots, bins, r.kind === 'bit' || r.kind === 'clock', sh ? sh.breaks : r.breaks))
        }
      }
    }
    const agg = aggregateBins(rows, bins)
    aggRef.current = agg
    const total = baseDomain(doc).period * doc.cycles
    const gaps: { f: number; row: number | null }[] = []
    for (const d of doc.domains) {
      const slots = slotCount(doc, d)
      for (const g of d.gaps ?? []) {
        const i = g.row === null ? null : rowIndex.get(g.row)
        // 행의 물결표는 행이 밀린 만큼 함께 간다
        const gRow = g.row === null ? undefined : d.rows.find((q) => q.id === g.row)
        const at = g.b + Math.round(((gRow && gRow.kind !== 'clock' && !gRow.src ? gRow.shift : 0) ?? 0) * 2)
        if (i !== undefined && at > 0 && at < slots) gaps.push({ f: at / slots, row: i })
      }
    }
    drawOverview(ctx, {
      W: trackW,
      H,
      rows,
      meta,
      agg,
      colors: {
        ink: cssColor(host, '--accent', '#1f7ae0'),
        marker: cssColor(host, '--marker', '#7a5cd6'),
        x: cssColor(host, '--vcd-x', '#cf4a3c'),
        z: cssColor(host, '--vcd-z', '#e0a424'),
        gap: cssColor(host, '--text-dim', '#888'),
        divider: cssColor(host, '--divider-strong', '#999'),
      },
      regions: (doc.regions ?? []).map((r) => ({ a: r.t0 / total, b: r.t1 / total, color: cssColor(host, `--vcd-hl-${r.color}`, '#e0c424') })),
      markers: doc.markers.map((m) => m.t / total),
      gaps,
    })
  }, [doc, trackW, trackH, themeTick, feeds])

  /* ── geometry ── */
  const map = { trackW: Math.max(1, trackW), contentW: Math.max(1, snap.contentW) }
  const rect = overviewRect(map, snap.left, snap.viewW)
  const pad = Math.max(0, snap.contentW - Math.ceil(snap.cycles * snap.zoom))
  const trackX = (e: { clientX: number }) => {
    const r = trackRef.current!.getBoundingClientRect()
    return e.clientX - r.left
  }
  const hitMode = (x: number): 'pan' | 'left' | 'right' | 'jump' => {
    const wide = rect.w >= EDGE * 3
    if (wide && Math.abs(x - rect.x) <= EDGE) return 'left'
    if (wide && Math.abs(x - (rect.x + rect.w)) <= EDGE) return 'right'
    return x >= rect.x && x <= rect.x + rect.w ? 'pan' : 'jump'
  }

  /** Time and activity under the pointer, for the tip. */
  function hoverAt(x: number): { x: number; tipX: number; text: string[] } | null {
    const agg = aggRef.current
    if (!agg || trackW < 8) return null
    const frac = Math.max(0, Math.min(1, x / trackW))
    const i = Math.min(agg.bins - 1, Math.floor(frac * agg.bins))
    const cyc = frac * snap.cycles
    const time = snap.time ? formatTime(snap.time.start + cyc * 2, snap.time.tick) : formatNs(cyc * snap.periodNs)
    const text = [time, agg.total[i] ? tr('ov.hoverChanges', { n: agg.total[i]!.toLocaleString('en-US') }) : tr('ov.hoverQuiet')]
    if (agg.events[i]) text.push(tr('ov.hoverShort', { n: agg.events[i]! }))
    if (agg.xRows[i]) text.push(tr('ov.hoverX', { n: agg.xRows[i]! }))
    if (agg.zRows[i]) text.push(tr('ov.hoverZ', { n: agg.zRows[i]! }))
    const left = trackRef.current?.offsetLeft ?? 0
    const total = trackRef.current?.parentElement?.clientWidth ?? left + trackW
    return { x, tipX: Math.max(80, Math.min(total - 80, left + x)), text }
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return
    e.preventDefault()
    const x = trackX(e)
    const mode = hitMode(x)
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    const v = api.getView()
    if (mode === 'jump') {
      const left = leftForTrackX(map, x, snap.viewW)
      api.setView({ zoom: v.zoom, left }, true)
      drag.current = { mode: 'pan', startX: e.clientX, start: { zoom: v.zoom, left } }
      setDragging('pan')
      return
    }
    if (mode !== 'pan') api.noteView()
    drag.current = { mode, startX: e.clientX, start: v }
    setDragging(mode === 'pan' ? 'pan' : 'edge')
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current
    const x = trackX(e)
    if (!d) {
      const m = hitMode(x)
      setHoverEdge(m === 'left' || m === 'right')
      setHover(hoverAt(x))
      return
    }
    if (hover) setHover(null)
    if (d.mode === 'pan') {
      api.setLeft(leftForRectDrag(map, d.start.left, e.clientX - d.startX, snap.viewW))
      return
    }
    const startMap = { trackW: map.trackW, contentW: Math.ceil(snap.cycles * d.start.zoom) + pad }
    const next = viewForRectEdge(startMap, d.start, d.mode, Math.max(0, Math.min(map.trackW, x)), snap.cycles, snap.viewW, snap.bounds, pad)
    if (next) api.setView(next, false)
  }

  function endDrag() {
    drag.current = null
    setDragging(null)
  }

  // wheel zooms; a normal wheel is enough here
  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const s = api.store.get()
      const factor = Math.pow(1.0017, -Math.max(-240, Math.min(240, e.deltaY)))
      const r = el.getBoundingClientRect()
      const x = e.clientX - r.left
      const m = { trackW: Math.max(1, r.width), contentW: Math.max(1, s.contentW) }
      const rc = overviewRect(m, s.left, s.viewW)
      const v = api.getView()
      const p = Math.max(0, s.contentW - Math.ceil(s.cycles * s.zoom))
      if (x >= rc.x && x <= rc.x + rc.w) {
        // over the rectangle: zoom the picture around the middle of the screen
        api.noteView()
        api.setView(zoomAt(v, factor, s.viewW / 2, s.cycles, s.viewW, s.bounds, p), false)
      } else {
        // elsewhere: zoom and bring that place to the middle
        const cycle = overviewToContent(m, x) / v.zoom
        api.noteView()
        const z = zoomAt(v, factor, s.viewW / 2, s.cycles, s.viewW, s.bounds, p)
        api.setView({ zoom: z.zoom, left: clampLeft(cycle * z.zoom - s.viewW / 2, Math.ceil(s.cycles * z.zoom) + p, s.viewW) }, false)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [api])

  return (
    <div className="overview" style={{ '--ov-name-w': `${nameW}px` } as React.CSSProperties} role="group" aria-label={tr('ov.title')}>
      <div
        className="ov-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label={tr('ov.resize')}
        title={tr('ov.resize')}
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
        onDoubleClick={() => {
          setOvH(OVERVIEW_H_DEFAULT)
          saveOverviewH(OVERVIEW_H_DEFAULT)
        }}
      />
      <div className="ov-name">
        <span className="ov-title">{tr('ov.title')}</span>
        <RangeText api={api} className="ov-range" />
      </div>
      <div
        ref={trackRef}
        className={`ov-track${dragging ? ` dragging-${dragging}` : ''}${hoverEdge ? ' on-edge' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          setHoverEdge(false)
          setHover(null)
        }}
      >
        <canvas ref={canvasRef} className="ov-canvas" />
        {hover && !dragging && <div className="ov-cursor" style={{ left: hover.x }} />}
        {snap.viewW > 0 && (
          <div className="ov-rect" style={{ left: rect.x, width: rect.w }}>
            <span className="ov-grip l" />
            <span className="ov-grip r" />
          </div>
        )}
      </div>
      {hover && !dragging && (
        <div className="ov-tip" role="tooltip" style={{ left: hover.tipX }}>
          <div className="ov-tip-time">{hover.text[0]}</div>
          {hover.text.slice(1).map((l, k) => (
            <div key={k} className="ov-tip-line">
              {l}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** 클럭 행의 값은 규칙에서 나온다. 개요를 다시 그려도 같은 행이면 다시 만들지 않는다. */
const derivedCache = new WeakMap<SignalRow, { slots: number; values: string[] }>()
function derivedClock(row: SignalRow, slots: number): string[] {
  const hit = derivedCache.get(row)
  if (hit && hit.slots === slots) return hit.values
  const values = clockValues(clockOf(row), slots)
  derivedCache.set(row, { slots, values })
  return values
}
