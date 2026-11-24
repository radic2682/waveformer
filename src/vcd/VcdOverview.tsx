/**
 * Overview strip of a VCD tab. Same look as the editor's overview (overview.css): the whole dump in miniature,
 * rows as activity bars, regions and markers as marks, and a rectangle for what the wave area shows.
 * Click jumps there, drag the rectangle to pan, drag its edges to zoom, wheel zooms.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { TrackData } from './types'
import { indexAt, formatTime } from './query'
import type { TimeRange } from './view'
import type { VcdMarker, VcdRegion } from './session'

import { NAME_W } from '../core/geometry'
import { useT } from '../i18n/react'

export interface ViewStore {
  get(): { t0: number; t1: number } | null
  set(v: { t0: number; t1: number } | null): void
  subscribe(fn: () => void): () => void
}

export function createViewStore(): ViewStore {
  let cur: { t0: number; t1: number } | null = null
  const subs = new Set<() => void>()
  return {
    get: () => cur,
    set(v) {
      if (v && cur && v.t0 === cur.t0 && v.t1 === cur.t1) return
      cur = v
      subs.forEach((f) => f())
    },
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}

const EDGE = 5

function cssColor(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback
}

export function VcdOverview({
  store,
  range,
  tracks,
  trackList,
  regions,
  markers,
  secondsPerTick,
  setView,
}: {
  store: ViewStore
  range: TimeRange
  /** the tracks of the shown rows, in row order (null while loading) */
  tracks: Map<number, TrackData>
  trackList: (number | null)[]
  regions: VcdRegion[]
  markers: VcdMarker[]
  secondsPerTick: number
  setView: (t0: number, t1: number) => void
}) {
  const tr = useT()
  const view = useSyncExternalStore(store.subscribe, store.get)
  const trackRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [trackW, setTrackW] = useState(0)
  const [themeTick, setThemeTick] = useState(0)
  const drag = useRef<{ mode: 'pan' | 'left' | 'right'; startX: number; start: { t0: number; t1: number } } | null>(null)
  const [dragging, setDragging] = useState<'pan' | 'edge' | null>(null)
  const [hoverEdge, setHoverEdge] = useState(false)
  const span = Math.max(1, range.end - range.start)

  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return
    const read = () => {
      const w = Math.floor(el.clientWidth)
      if (w > 0) setTrackW(w)
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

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

  /* ── the picture: changes per column of every loaded row ── */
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
    const padY = Math.round(3 * dpr)
    const usable = Math.max(1, H - 2 * padY)
    const n = trackList.length
    const rowPx = Math.max(1, Math.min(usable / Math.max(1, n), 6 * dpr))
    const y0 = padY + (usable - rowPx * n) / 2
    const colT = (x: number) => range.start + (x / W) * span
    trackList.forEach((store, i) => {
      const tk = store === null ? undefined : tracks.get(store)
      if (!tk || tk.n === 0) return
      const y = Math.round(y0 + i * rowPx)
      const h = Math.max(1, Math.round(rowPx - (rowPx > 3 * dpr ? dpr : 0)))
      let prev = indexAt(tk.times, tk.n, colT(0))
      for (let x = 0; x < W; x += 1) {
        const idx = indexAt(tk.times, tk.n, colT(x + 1))
        const c = idx - prev
        prev = idx
        if (c <= 0) continue
        ctx.globalAlpha = c === 1 ? 0.5 : 0.95
        ctx.fillStyle = ink
        ctx.fillRect(x, y, 1, h)
      }
    })
    ctx.globalAlpha = 1
    const tw = Math.max(1, Math.round(dpr))
    for (const r of regions) {
      const a = Math.round(((r.t0 - range.start) / span) * W)
      const b = Math.round(((r.t1 - range.start) / span) * W)
      ctx.globalAlpha = 0.28
      ctx.fillStyle = cssColor(host, `--vcd-hl-${r.color}`, '#e0a800')
      ctx.fillRect(Math.max(0, a), 0, Math.max(tw, b - a), H)
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = markerColor
    for (const m of markers) {
      const x = Math.round(((m.t - range.start) / span) * W)
      ctx.fillRect(Math.min(W - tw, Math.max(0, x)), 0, tw, H)
    }
  }, [tracks, trackList, regions, markers, range.start, range.end, span, trackW, themeTick])

  /* ── geometry: time <-> track px ── */
  const toX = (t: number) => ((t - range.start) / span) * trackW
  const rect = view ? { x: Math.max(0, toX(view.t0)), w: Math.max(6, Math.min(trackW, toX(view.t1)) - Math.max(0, toX(view.t0))) } : { x: 0, w: trackW }
  const trackX = (e: { clientX: number }) => e.clientX - trackRef.current!.getBoundingClientRect().left
  const timeAt = (x: number) => range.start + (Math.max(0, Math.min(trackW, x)) / Math.max(1, trackW)) * span
  const hitMode = (x: number): 'pan' | 'left' | 'right' | 'jump' => {
    const wide = rect.w >= EDGE * 3
    if (wide && Math.abs(x - rect.x) <= EDGE) return 'left'
    if (wide && Math.abs(x - (rect.x + rect.w)) <= EDGE) return 'right'
    return x >= rect.x && x <= rect.x + rect.w ? 'pan' : 'jump'
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !view) return
    e.preventDefault()
    const x = trackX(e)
    const mode = hitMode(x)
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    if (mode === 'jump') {
      const half = (view.t1 - view.t0) / 2
      const c = timeAt(x)
      setView(c - half, c + half)
      drag.current = { mode: 'pan', startX: e.clientX, start: { t0: c - half, t1: c + half } }
      setDragging('pan')
      return
    }
    drag.current = { mode, startX: e.clientX, start: { t0: view.t0, t1: view.t1 } }
    setDragging(mode === 'pan' ? 'pan' : 'edge')
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    const x = trackX(e)
    if (!d) {
      const m = hitMode(x)
      setHoverEdge(m === 'left' || m === 'right')
      return
    }
    const dt = ((e.clientX - d.startX) / Math.max(1, trackW)) * span
    if (d.mode === 'pan') setView(d.start.t0 + dt, d.start.t1 + dt)
    else if (d.mode === 'left') setView(Math.min(timeAt(x), d.start.t1 - span / 5000), d.start.t1)
    else setView(d.start.t0, Math.max(timeAt(x), d.start.t0 + span / 5000))
  }
  const endDrag = () => {
    drag.current = null
    setDragging(null)
  }

  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = store.get()
      if (!v) return
      const factor = Math.pow(1.0017, -Math.max(-240, Math.min(240, e.deltaY)))
      const c = (v.t0 + v.t1) / 2
      const half = (v.t1 - v.t0) / 2 / factor
      setView(c - half, c + half)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [store, setView])

  const rangeText = view ? `${formatTime(Math.max(range.start, view.t0), secondsPerTick)} – ${formatTime(Math.min(range.end, view.t1), secondsPerTick)}` : ''

  return (
    <div className="overview" style={{ '--ov-name-w': `${NAME_W}px` } as React.CSSProperties} role="group" aria-label={tr('ov.title')}>
      <div className="ov-name">
        <span className="ov-title">{tr('ov.title')}</span>
        <span className="ov-range">{rangeText}</span>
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
        {view && trackW > 0 && (
          <div className="ov-rect" style={{ left: rect.x, width: rect.w }}>
            <span className="ov-grip l" />
            <span className="ov-grip r" />
          </div>
        )}
      </div>
    </div>
  )
}

