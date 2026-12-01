/**
 * Overview strip (minimap): the whole timeline in miniature with a rectangle for what the wave area shows.
 *
 *  - Rows are drawn as activity bars (little = dim, a lot = bright), time markers as thin lines.
 *  - Click: jump there. Drag the rectangle: pan. Drag its edges: zoom (the other edge stays). Wheel: zoom.
 *  - The picture is redrawn only when the document, the width or the theme changes; moving the rectangle is
 *    a cheap style update driven by the view store, so scrolling never redraws it.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { type SignalRow, type WaveDoc, baseDomain, clockOf, clockValues, slotCount } from '../core/model'
import type { RowFeeds } from '../core/feeds'
import type { RowSource } from '../core/rowseries'
import { formatTime } from '../core/timefmt'
import { activityBins } from '../core/lod'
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
  const [themeTick, setThemeTick] = useState(0)
  const drag = useRef<{ mode: 'pan' | 'left' | 'right'; startX: number; start: { zoom: number; left: number } } | null>(null)
  const [dragging, setDragging] = useState<'pan' | 'edge' | null>(null)
  const [hoverEdge, setHoverEdge] = useState(false)

  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return
    const read = () => setTrackW(Math.floor(el.clientWidth))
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
    if (!canvas || !host || trackW < 8) return
    const dpr = window.devicePixelRatio || 1
    const W = Math.round(trackW * dpr)
    const H = Math.round(host.clientHeight * dpr)
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, W, H)
    const ink = cssColor(host, '--accent', '#1f7ae0')
    const markerColor = cssColor(host, '--marker', '#7a5cd6')
    const rows: { values: RowSource | null; breaks?: readonly number[]; slots: number }[] = []
    const rowIndex = new Map<string, number>()
    for (const d of doc.domains) {
      const slots = slotCount(doc, d)
      for (const r of d.rows) {
        rowIndex.set(r.id, rows.length)
        // a dump row takes its data from the source (null while it loads: an empty lane)
        const feed = r.src ? (feeds?.(r, slots) ?? null) : undefined
        rows.push({ values: r.src ? (feed?.ser ?? null) : r.kind === 'clock' ? derivedClock(r, slots) : r.values, breaks: r.breaks, slots })
      }
    }
    const padY = Math.round(3 * dpr)
    const usable = Math.max(1, H - 2 * padY)
    const rowPx = Math.max(1, Math.min(usable / Math.max(1, rows.length), 6 * dpr))
    const y0 = padY + (usable - rowPx * rows.length) / 2
    rows.forEach((row, i) => {
      if (!row.values) return
      const bins = activityBins(row.values, row.slots, W, row.breaks)
      const y = Math.round(y0 + i * rowPx)
      const h = Math.max(1, Math.round(rowPx - (rowPx > 3 * dpr ? dpr : 0)))
      let x = 0
      while (x < W) {
        const lv = bins[x]!
        let e = x + 1
        while (e < W && bins[e] === lv) e += 1
        if (lv > 0) {
          ctx.globalAlpha = lv === 1 ? 0.5 : 0.95
          ctx.fillStyle = ink
          ctx.fillRect(x, y, e - x, h)
        }
        x = e
      }
    })
    ctx.globalAlpha = 1
    // gap marks: a short tick at the top and bottom for a whole-domain gap, a tick across the row for a row gap
    const gapColor = cssColor(host, '--text-dim', '#888')
    ctx.fillStyle = gapColor
    const tw = Math.max(1, Math.round(dpr))
    const tick = Math.round(3 * dpr)
    const seen = new Set<string>()
    for (const d of doc.domains) {
      const slots = slotCount(doc, d)
      for (const g of d.gaps ?? []) {
        const x = Math.min(W - tw, Math.round((g.b / slots) * W))
        if (g.row === null) {
          const key = `${x}`
          if (seen.has(key)) continue
          seen.add(key)
          ctx.fillRect(x, 0, tw, tick)
          ctx.fillRect(x, H - tick, tw, tick)
        } else {
          const i = rowIndex.get(g.row)
          if (i === undefined) continue
          const y = Math.round(y0 + i * rowPx)
          ctx.fillRect(x, y, tw, Math.max(1, Math.round(rowPx)))
        }
      }
    }
    // time markers
    const total = baseDomain(doc).period * doc.cycles
    ctx.fillStyle = markerColor
    for (const m of doc.markers) {
      const x = Math.round((m.t / total) * W)
      ctx.fillRect(Math.min(W - Math.max(1, Math.round(dpr)), x), 0, Math.max(1, Math.round(dpr)), H)
    }
  }, [doc, trackW, themeTick, feeds])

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
      return
    }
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
        onPointerLeave={() => setHoverEdge(false)}
      >
        <canvas ref={canvasRef} className="ov-canvas" />
        {snap.viewW > 0 && (
          <div className="ov-rect" style={{ left: rect.x, width: rect.w }}>
            <span className="ov-grip l" />
            <span className="ov-grip r" />
          </div>
        )}
      </div>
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
