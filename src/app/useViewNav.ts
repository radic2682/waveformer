/**
 * Zoom, scroll and navigation of the editor's wave area. One hook owns the viewport so the rest of WaveEditor
 * only reads it:
 *
 *  - `zoom` is the live zoom (it changes every frame while an animation runs); the App's zoom is told when a
 *    change is done, and a change made by the App (toolbar, shortcut, MCP) is animated here.
 *  - the scroll position is the browser's own scrollLeft of the scroll container. The svg is only as wide as the
 *    screen and moved by an imperative transform (no React render while scrolling); `getWindow` hands out the
 *    render window and makes a new one only when the screen gets near its edge.
 *  - wheel, middle-drag and space-drag, keys and the rubber band all end up in `animateTo` / `setLeft`.
 */
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  type View,
  type Win,
  ZOOM_DEFAULT,
  animationMs,
  centerOn,
  clampLeft,
  clampZoom,
  contentWidth,
  easeOutCubic,
  emptyHistory,
  fitView,
  goBack,
  goForward,
  lerpView,
  needsWindow,
  panBy,
  recordView,
  viewForRange,
  proxyScale,
  windowFor,
  zoomAt,
  zoomBounds,
  zoomTo,
} from '../core/viewport'
import { type ViewControl, type ViewSnap, createViewStore, registerViewControl } from './viewControl'

export interface DrawWin extends Win {
  y0: number
  y1: number
}

interface Opts {
  scrollRef: RefObject<HTMLDivElement | null>
  cycles: number
  periodNs: number
  /** right padding after the last cycle, px */
  pad: number
  nameW: number
  /** the App's zoom */
  zoom: number
  onZoom: (zoom: number) => void
  /** a dump: the content can be wider than the browser can scroll (the scroll element is a proxy) */
  virtual?: boolean
  /** a dump's time base (see ViewSnap.time); keep the same object while it does not change */
  time?: { start: number; tick: number } | null
  /** selected range in base cycles, or null */
  getSelectionCycles: () => [number, number] | null
}

const prefersReduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export function useViewNav(o: Opts) {
  const { scrollRef, cycles, periodNs, pad, nameW, zoom: zoomProp, onZoom } = o
  const optsRef = useRef(o)
  optsRef.current = o

  const store = useMemo(createViewStore, [])
  const [size, setSize] = useState({ w: 0, h: 0 })
  const viewW = Math.max(120, (size.w || (typeof window === 'undefined' ? 1200 : window.innerWidth)) - nameW)
  const viewH = Math.max(120, size.h || (typeof window === 'undefined' ? 700 : window.innerHeight))
  const virtual = o.virtual === true
  const bounds = useMemo(() => zoomBounds(cycles, viewW - pad, virtual), [cycles, viewW, pad, virtual])
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const viewWRef = useRef(viewW)
  viewWRef.current = viewW

  const [zoom, setZoomState] = useState(() => clampZoom(zoomProp, zoomBounds(cycles, Math.max(300, viewW - pad), virtual)))
  const zoomRef = useRef(zoom)
  const pendingLeft = useRef<number | null>(null)
  /** the real left when the scroll element is only a proxy (see proxyScale); the element position is leftV x scale */
  const leftV = useRef(0)
  const lastPhys = useRef(0)
  const raf = useRef(0)
  const animTarget = useRef<View | null>(null)
  const reported = useRef(zoomProp)
  const history = useRef(emptyHistory())
  const viewG = useRef<SVGGElement | null>(null)
  const winRef = useRef<{ zoom: number; cycles: number; win: DrawWin } | null>(null)
  const [, bump] = useReducer((n: number) => n + 1, 0)

  /* ── size ── */
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [scrollRef])

  /* ── reading and writing the view ── */
  /** scroll element scale for the current zoom: 1 for a diagram, below 1 when the content is too wide to scroll */
  const proxyK = useCallback(() => proxyScale(contentWidth(optsRef.current.cycles, zoomRef.current, optsRef.current.pad), viewWRef.current), [])
  const readLeft = useCallback((): number => {
    const el = scrollRef.current
    if (pendingLeft.current !== null) return pendingLeft.current
    return proxyK() === 1 ? (el?.scrollLeft ?? 0) : leftV.current
  }, [scrollRef, proxyK])
  const writeLeft = useCallback(
    (left: number) => {
      const el = scrollRef.current
      const k = proxyK()
      leftV.current = left
      if (!el) return
      lastPhys.current = left * k
      el.scrollLeft = lastPhys.current
    },
    [scrollRef, proxyK],
  )
  const getView = useCallback((): View => ({ zoom: zoomRef.current, left: readLeft() }), [readLeft])

  const syncStore = useCallback(() => {
    const c = optsRef.current
    const z = zoomRef.current
    const snap: ViewSnap = {
      zoom: z,
      left: readLeft(),
      viewW: viewWRef.current,
      cycles: c.cycles,
      contentW: contentWidth(c.cycles, z, c.pad),
      periodNs: c.periodNs,
      bounds: boundsRef.current,
      time: c.time ?? null,
    }
    store.set(snap)
  }, [readLeft, store])

  /** Show a view now. A changed zoom re-renders and then scrolls (the content width changes first). */
  const applyView = useCallback(
    (v: View) => {
      const el = scrollRef.current
      if (!el) return
      if (v.zoom !== zoomRef.current) {
        zoomRef.current = v.zoom
        pendingLeft.current = v.left
        setZoomState(v.zoom)
      } else {
        pendingLeft.current = null
        writeLeft(v.left)
        syncStore()
      }
    },
    [scrollRef, syncStore, writeLeft],
  )

  useLayoutEffect(() => {
    if (pendingLeft.current !== null) {
      const left = pendingLeft.current
      pendingLeft.current = null
      writeLeft(left)
    }
    syncStore()
  }, [zoom, cycles, periodNs, viewW, writeLeft, syncStore])

  const finish = useCallback(
    (v: View) => {
      reported.current = v.zoom
      onZoom(v.zoom)
    },
    [onZoom],
  )

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current)
    animTarget.current = null
  }, [])

  const animateTo = useCallback(
    (target: View, ms?: number) => {
      cancelAnimationFrame(raf.current)
      const w = viewWRef.current
      const c = optsRef.current
      const b = boundsRef.current
      const from = getView()
      const t: View = { zoom: clampZoom(target.zoom, b), left: clampLeft(target.left, contentWidth(c.cycles, clampZoom(target.zoom, b), c.pad), w) }
      // 보기가 바뀔 때는 중간 모습을 거치지 않는다(animationMs 는 0). 끌 때만 호출자가 정한 짧은 시간을 쓸 수 있다.
      const dur = Math.min(ms ?? animationMs(from, t), animationMs())
      const same = Math.abs(Math.log(from.zoom / t.zoom)) < 1e-6 && Math.abs(from.left - t.left) < 0.5
      if (same) {
        animTarget.current = null
        return
      }
      if (prefersReduced() || dur <= 0) {
        animTarget.current = null
        applyView(t)
        finish(t)
        return
      }
      animTarget.current = t
      const t0 = performance.now()
      const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / dur)
        if (k >= 1) {
          animTarget.current = null
          applyView(t)
          finish(t)
          return
        }
        applyView(lerpView(from, t, easeOutCubic(k), w, c.cycles, b, c.pad))
        raf.current = requestAnimationFrame(tick)
      }
      raf.current = requestAnimationFrame(tick)
    },
    [applyView, finish, getView],
  )

  /** Remember where we are before a zoom, so "back" can return. */
  const noteView = useCallback(() => {
    history.current = recordView(history.current, getView(), viewWRef.current)
  }, [getView])

  /* ── the App changed the zoom (toolbar, shortcuts, MCP): animate to it around the middle of the screen ── */
  useEffect(() => {
    if (Math.abs(Math.log(zoomProp / reported.current)) < 1e-4) return
    reported.current = zoomProp
    const c = optsRef.current
    const w = viewWRef.current
    noteView()
    const base = animTarget.current ?? getView()
    animateTo(zoomTo(base, zoomProp, w / 2, c.cycles, w, boundsRef.current, c.pad))
  }, [zoomProp, animateTo, getView, noteView])

  /* ── the controller ── */
  const api = useMemo<ViewControl>(() => {
    const base = () => animTarget.current ?? getView()
    const geo = () => ({ cycles: optsRef.current.cycles, w: viewWRef.current, b: boundsRef.current, pad: optsRef.current.pad })
    const toRange = (c0: number, c1: number) => {
      const g = geo()
      noteView()
      animateTo(viewForRange(c0, c1, g.cycles, g.w, g.b, g.pad))
    }
    return {
      store,
      getView,
      zoomBy(factor, anchorX) {
        const g = geo()
        noteView()
        animateTo(zoomAt(base(), factor, anchorX ?? g.w / 2, g.cycles, g.w, g.b, g.pad), 130)
      },
      fit() {
        const g = geo()
        noteView()
        animateTo(fitView(g.cycles, g.w, g.b, g.pad))
      },
      actual() {
        const g = geo()
        noteView()
        animateTo(zoomTo(base(), ZOOM_DEFAULT, g.w / 2, g.cycles, g.w, g.b, g.pad))
      },
      zoomToCycles: toRange,
      zoomToSelection() {
        const r = optsRef.current.getSelectionCycles()
        if (!r) return false
        toRange(r[0], r[1])
        return true
      },
      panBy(fraction) {
        const g = geo()
        animateTo(panBy(base(), fraction * g.w, g.cycles, g.w, g.pad), 120)
      },
      home() {
        const g = geo()
        animateTo({ zoom: base().zoom, left: clampLeft(0, contentWidth(g.cycles, base().zoom, g.pad), g.w) })
      },
      end() {
        const g = geo()
        animateTo({ zoom: base().zoom, left: contentWidth(g.cycles, base().zoom, g.pad) })
      },
      back() {
        const r = goBack(history.current, getView(), viewWRef.current)
        history.current = r.history
        if (r.view) animateTo(r.view)
      },
      forward() {
        const r = goForward(history.current)
        history.current = r.history
        if (r.view) animateTo(r.view)
      },
      centerOn(cycle, animate = true) {
        const g = geo()
        const v = centerOn(base(), cycle, g.cycles, g.w, g.pad)
        if (animate) animateTo(v)
        else {
          stop()
          applyView(v)
          finish(v)
        }
      },
      setLeft(left) {
        stop()
        const g = geo()
        const v = getView()
        const next = clampLeft(left, contentWidth(g.cycles, v.zoom, g.pad), g.w)
        applyView({ zoom: v.zoom, left: next })
      },
      setView(v, animate = true) {
        const g = geo()
        const t = { zoom: clampZoom(v.zoom, g.b), left: v.left }
        if (animate) animateTo(t)
        else {
          stop()
          applyView(t)
          finish(t)
        }
      },
      noteView,
    }
  }, [animateTo, applyView, finish, getView, noteView, stop, store])

  useEffect(() => {
    registerViewControl(api)
    return () => {
      registerViewControl(null)
      cancelAnimationFrame(raf.current)
    }
  }, [api])

  /* ── scrolling: move the drawing, make a new window only when needed ── */
  const needsY = (w: DrawWin, top: number, h: number) => (w.y0 > 0 && top < w.y0 + h * 0.2) || top + h > w.y1 - h * 0.2 || top < w.y0
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let frame = 0
    const onScroll = () => {
      if (pendingLeft.current !== null) return
      const k = proxyK()
      // a scroll the app did itself keeps its exact left; one from the user (thumb, wheel) is read back through the proxy
      if (k !== 1 && Math.abs(el.scrollLeft - lastPhys.current) > 1.5) leftV.current = el.scrollLeft / k
      const left = k === 1 ? el.scrollLeft : leftV.current
      viewG.current?.setAttribute('transform', `translate(${-left} 0)`)
      const c = optsRef.current
      const w = winRef.current
      const contentW = contentWidth(c.cycles, zoomRef.current, c.pad)
      if (!w || needsWindow(w.win, left, viewWRef.current, contentW) || needsY(w.win, el.scrollTop, el.clientHeight)) bump()
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          syncStore()
        })
      }
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [scrollRef, syncStore, proxyK])

  /** The render window for the current view; the same object until the screen nears its edge. */
  const getWindow = (totalH: number): DrawWin => {
    const el = scrollRef.current
    const left = readLeft()
    const top = el?.scrollTop ?? 0
    const h = el?.clientHeight || viewH
    const contentW = contentWidth(cycles, zoom, pad)
    const cur = winRef.current
    if (cur && cur.zoom === zoom && cur.cycles === cycles && !needsWindow(cur.win, left, viewW, contentW) && !needsY(cur.win, top, h)) return cur.win
    const x = windowFor(left, viewW, contentW)
    const y0 = Math.max(0, top - h * 0.75)
    const y1 = Math.min(Math.max(totalH, top + h), top + h * 1.75)
    const win: DrawWin = { ...x, y0, y1 }
    winRef.current = { zoom, cycles, win }
    return win
  }

  /** The scroll position the drawing should be placed at in this render. */
  const leftNow = () => readLeft()

  /* ── wheel zoom, space and middle-button pan ── */
  const wheelZoom = useCallback(
    (e: WheelEvent) => {
      const el = scrollRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const anchorX = e.clientX - rect.left - optsRef.current.nameW
      const c = optsRef.current
      const w = viewWRef.current
      const factor = Math.pow(1.0017, -Math.max(-240, Math.min(240, e.deltaY)))
      const base = animTarget.current ?? getView()
      if (!animTarget.current) noteView()
      animateTo(zoomAt(base, factor, Math.max(0, Math.min(w, anchorX)), c.cycles, w, boundsRef.current, c.pad), 120)
    },
    [animateTo, getView, noteView, scrollRef],
  )

  const startPan = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const el = scrollRef.current
      if (!el) return
      stop()
      const sx = e.clientX
      const sy = e.clientY
      const l0 = readLeft()
      const t0 = el.scrollTop
      el.classList.add('panning')
      const move = (ev: PointerEvent) => {
        writeLeft(clampLeft(l0 - (ev.clientX - sx), contentWidth(optsRef.current.cycles, zoomRef.current, optsRef.current.pad), viewWRef.current))
        el.scrollTop = t0 - (ev.clientY - sy)
      }
      const up = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', up)
        el.classList.remove('panning')
        syncStore()
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    },
    [scrollRef, stop, syncStore, readLeft, writeLeft],
  )

  /** Space held: the cursor becomes a hand and a drag pans. Returns a ref the pointer handler can read. */
  const spaceDown = useRef(false)
  useEffect(() => {
    const el = scrollRef.current
    const inField = (t: EventTarget | null) => {
      const n = t as HTMLElement | null
      return !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'BUTTON' || n.tagName === 'SELECT' || n.isContentEditable || !!n.closest?.('[role="dialog"]'))
    }
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || inField(e.target)) return
      e.preventDefault()
      spaceDown.current = true
      el?.classList.add('pan-ready')
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      spaceDown.current = false
      el?.classList.remove('pan-ready')
    }
    const blur = () => {
      spaceDown.current = false
      el?.classList.remove('pan-ready')
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [scrollRef])

  return { zoom, viewW, viewH, bounds, api, store, viewG, getWindow, leftNow, wheelZoom, startPan, spaceDown, animateTo, getView, stop }
}
