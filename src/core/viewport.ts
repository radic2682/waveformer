/**
 * The viewport model of the editor: which part of a (possibly very long) diagram is on screen, how zoom and
 * scroll relate, which part is actually drawn (the render window), and how the overview strip maps onto it.
 * Pure math, no React and no DOM, so every rule here has a unit test.
 *
 * Words used here
 *  - content x: pixels from the start of the time axis (cycle 0) at the current zoom.
 *  - zoom: pixels of one base-domain cycle. Content width = cycles x zoom.
 *  - left: the content x at the left edge of the wave area (the scroll position).
 *  - window: the content x range that is really drawn. It is wider than the screen, so scrolling a little
 *    only moves the drawing; a new window is made when the screen gets near its edge.
 */

/**
 * Smallest and largest zoom the app ever uses (the real range also depends on the document). These are only
 * safety limits: they keep numbers finite and the content width sane. Zooming out may go until the whole
 * diagram is about MIN_FULL_PX wide, zooming in until one cycle is ZOOM_CEIL px wide.
 */
export const ZOOM_FLOOR = 1e-9
export const ZOOM_CEIL = 1e7
export const ZOOM_DEFAULT = 48
/** The browser cannot scroll much beyond 33 million px, so content stays well below that. */
export const MAX_CONTENT_PX = 24_000_000
/** Zooming out stops when the whole diagram is this many px wide. */
export const MIN_FULL_PX = 20
/**
 * Content coordinates stay below this, so the drawing keeps enough precision (the renderer works in 32-bit floats):
 * a long diagram cannot be zoomed in as far as a short one.
 */
export const MAX_COORD_PX = 4e9

export interface View {
  zoom: number
  left: number
}

export interface ZoomBounds {
  min: number
  max: number
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** The zoom at which the whole diagram just fits `availW` px. */
export function fitZoom(cycles: number, availW: number): number {
  return Math.max(1, availW) / Math.max(1, cycles)
}

/**
 * Allowed zoom range: out until the whole diagram (or dump) is a few pixels wide (MIN_FULL_PX, or "fit" when the
 * window is narrower than that), in until one cycle is ZOOM_CEIL px wide, or earlier for a very long diagram so
 * that the content coordinates stay precise. A content wider than the browser can scroll is fine: the scroll
 * bar then only stands for the position (see proxyScale), for diagrams as for dumps.
 */
export function zoomBounds(cycles: number, availW: number, _virtual = false): ZoomBounds {
  const n = Math.max(1, cycles)
  const fit = fitZoom(n, availW)
  const min = clamp(Math.min(fit, MIN_FULL_PX / n), ZOOM_FLOOR, ZOOM_CEIL)
  const max = Math.max(min, Math.min(ZOOM_CEIL, MAX_COORD_PX / n))
  return { min, max }
}

/**
 * Scroll bar proxy. The browser cannot scroll beyond MAX_CONTENT_PX, so a view with a wider content keeps its real
 * position (the `left` of a View, any size) in the app and lets the scroll element stand for it at a smaller scale.
 * The factor is 1 for every diagram.
 */
export function proxyScale(contentW: number, viewW: number): number {
  return contentW > MAX_CONTENT_PX ? Math.max(0, MAX_CONTENT_PX - viewW) / Math.max(1, contentW - viewW) : 1
}

export function clampZoom(zoom: number, b: ZoomBounds): number {
  return clamp(Number.isFinite(zoom) ? zoom : ZOOM_DEFAULT, b.min, b.max)
}

export function clampLeft(left: number, contentW: number, viewW: number): number {
  return clamp(Number.isFinite(left) ? left : 0, 0, Math.max(0, contentW - viewW))
}

/** Content width for a view: the drawing plus its right padding. */
export function contentWidth(cycles: number, zoom: number, pad = 0): number {
  return Math.ceil(cycles * zoom) + pad
}

/** Zoom by `factor` while the cycle under `anchorX` (px from the left edge of the wave area) stays put. */
export function zoomAt(view: View, factor: number, anchorX: number, cycles: number, viewW: number, b: ZoomBounds, pad = 0): View {
  const zoom = clampZoom(view.zoom * factor, b)
  const cycleAtAnchor = (view.left + anchorX) / view.zoom
  return { zoom, left: clampLeft(cycleAtAnchor * zoom - anchorX, contentWidth(cycles, zoom, pad), viewW) }
}

/** Same, to an absolute zoom. */
export function zoomTo(view: View, zoom: number, anchorX: number, cycles: number, viewW: number, b: ZoomBounds, pad = 0): View {
  return zoomAt(view, zoom / view.zoom, anchorX, cycles, viewW, b, pad)
}

/** The view that shows base-cycle range [c0, c1] across the whole wave area (with `padFrac` of space each side). */
export function viewForRange(c0: number, c1: number, cycles: number, viewW: number, b: ZoomBounds, pad = 0, padFrac = 0.04): View {
  const lo = Math.min(c0, c1)
  const span = Math.max(Math.abs(c1 - c0), 0.25)
  const room = span * (1 + 2 * padFrac)
  const zoom = clampZoom(viewW / room, b)
  const mid = lo + span / 2
  return { zoom, left: clampLeft(mid * zoom - viewW / 2, contentWidth(cycles, zoom, pad), viewW) }
}

/** The whole diagram. */
export function fitView(cycles: number, viewW: number, b: ZoomBounds, pad = 0): View {
  const zoom = clampZoom(fitZoom(cycles, viewW - pad) * 0.9995, b)
  return { zoom, left: 0 }
}

export function panBy(view: View, dx: number, cycles: number, viewW: number, pad = 0): View {
  return { zoom: view.zoom, left: clampLeft(view.left + dx, contentWidth(cycles, view.zoom, pad), viewW) }
}

/** Put base-cycle `cycle` in the middle of the wave area. */
export function centerOn(view: View, cycle: number, cycles: number, viewW: number, pad = 0): View {
  return { zoom: view.zoom, left: clampLeft(cycle * view.zoom - viewW / 2, contentWidth(cycles, view.zoom, pad), viewW) }
}

/** The base cycles that are on screen (fractional). */
export function visibleCycles(view: View, viewW: number, cycles: number): { c0: number; c1: number } {
  return { c0: clamp(view.left / view.zoom, 0, cycles), c1: clamp((view.left + viewW) / view.zoom, 0, cycles) }
}

/**
 * A view part-way between two views. The zoom is mixed in log space and the cycle at the middle of the
 * screen moves in a straight line, so a zoom animation feels even and never overshoots.
 */
export function lerpView(a: View, b: View, k: number, viewW: number, cycles: number, bounds: ZoomBounds, pad = 0): View {
  const zoom = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * k)
  const ca = (a.left + viewW / 2) / a.zoom
  const cb = (b.left + viewW / 2) / b.zoom
  const mid = ca + (cb - ca) * k
  const z = clampZoom(zoom, bounds)
  return { zoom: z, left: clampLeft(mid * z - viewW / 2, contentWidth(cycles, z, pad), viewW) }
}

export const easeOutCubic = (k: number) => 1 - Math.pow(1 - clamp(k, 0, 1), 3)

/** How long a view change takes: short hops are quick, big jumps a little longer, never slow. */
export function animationMs(a: View, b: View): number {
  const ratio = Math.abs(Math.log(b.zoom / a.zoom))
  return Math.round(clamp(110 + ratio * 55, 110, 260))
}

/* ── render window ─────────────────────────────────────────────────── */

export interface Win {
  /** content x range that is drawn */
  x0: number
  x1: number
}

/** How much more than the screen is drawn on each side, as a fraction of the screen width. */
export const WINDOW_MARGIN = 0.6

/** A window around the screen. Edges snap to a coarse grid, so scrolling a bit does not make a new one. */
export function windowFor(left: number, viewW: number, contentW: number, margin = WINDOW_MARGIN): Win {
  const m = Math.max(80, viewW * margin)
  const q = Math.max(40, viewW * 0.25)
  const x0 = Math.max(0, Math.floor((left - m) / q) * q)
  const x1 = Math.min(Math.max(contentW, left + viewW), Math.ceil((left + viewW + m) / q) * q)
  return { x0, x1 }
}

/** True when the screen has come too close to the edge of the drawn window (or left it). */
export function needsWindow(win: Win | null, left: number, viewW: number, contentW: number, margin = WINDOW_MARGIN): boolean {
  if (!win) return true
  const guard = Math.max(40, viewW * margin * 0.35)
  const needLeft = win.x0 > 0 && left < win.x0 + guard
  const needRight = win.x1 < contentW && left + viewW > win.x1 - guard
  return needLeft || needRight || left < win.x0 || left + viewW > win.x1
}

/** Slots [a, b) of a domain that fall in content x range [x0, x1], widened by `pad` slots and clamped. */
export function slotWindow(x0: number, x1: number, slotW: number, slots: number, pad = 1): [number, number] {
  const a = clamp(Math.floor(x0 / slotW) - pad, 0, slots)
  const b = clamp(Math.ceil(x1 / slotW) + pad, 0, slots)
  return [Math.min(a, b), b]
}

/* ── level of detail ───────────────────────────────────────────────── */

/** Below this many pixels per half-cycle slot, waves are summarized instead of drawn edge by edge. */
export const SUMMARY_SLOT_PX = 3
/** A summary cell is never narrower than this many pixels. */
export const SUMMARY_CELL_PX = 2

export type LodMode = 'detail' | 'summary'

export function lodFor(slotW: number): LodMode {
  return slotW < SUMMARY_SLOT_PX ? 'summary' : 'detail'
}

/** Slots per summary cell. Cells sit on a fixed grid of slot numbers, so scrolling never changes them. */
export function cellSlots(slotW: number): number {
  return Math.max(1, Math.ceil(SUMMARY_CELL_PX / slotW))
}

/** Cycle numbers are written every 1, 2, 5, 10, 20, 50 ... cycles, enough apart not to touch. */
export function labelStepFor(cyclePx: number, digits = 3): number {
  const need = digits * 6.6 + 16
  let k = 1
  for (let guard = 0; guard < 40; guard += 1) {
    for (const m of [1, 2, 5]) if (cyclePx * k * m >= need) return k * m
    k *= 10
  }
  return k
}

/** Grid lines every cycle when there is room, otherwise every 1, 2, 5, 10 ... cycles that are at least 40 px apart. */
export function gridStepFor(cyclePx: number, minPx = 7): number {
  if (cyclePx >= minPx) return 1
  let k = 1
  for (let guard = 0; guard < 40; guard += 1) {
    for (const m of [1, 2, 5]) if (cyclePx * k * m >= 40) return k * m
    k *= 10
  }
  return k
}

/* ── readouts ──────────────────────────────────────────────────────── */

const sig3 = (n: number) => {
  const a = Math.abs(n)
  const s = a >= 100 ? n.toFixed(0) : a >= 10 ? n.toFixed(1) : n.toFixed(2)
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s
}

/** A time in ns with a sensible unit: "480 ns", "12.5 µs", "3.2 ms". */
export function formatNs(ns: number): string {
  const a = Math.abs(ns)
  if (a < 1000) return `${sig3(ns)} ns`
  if (a < 1e6) return `${sig3(ns / 1e3)} µs`
  if (a < 1e9) return `${sig3(ns / 1e6)} ms`
  return `${sig3(ns / 1e9)} s`
}

/** The visible stretch as integer cycle numbers (first and last cycle that are at least partly shown). */
export function visibleCycleLabels(view: View, viewW: number, cycles: number): { first: number; last: number; spanCycles: number } {
  const { c0, c1 } = visibleCycles(view, viewW, cycles)
  const first = Math.min(cycles - 1, Math.floor(c0 + 1e-6))
  const last = Math.max(first, Math.min(cycles - 1, Math.ceil(c1 - 1e-6) - 1))
  return { first, last, spanCycles: Math.max(0, c1 - c0) }
}

/* ── overview strip ────────────────────────────────────────────────── */

export interface OverviewMap {
  /** px of the strip's track */
  trackW: number
  /** content px that the track stands for */
  contentW: number
}

export const MIN_RECT_PX = 6

/** The viewport rectangle on the track (px). Never thinner than a grabbable sliver. */
export function overviewRect(map: OverviewMap, left: number, viewW: number): { x: number; w: number } {
  const s = map.trackW / Math.max(1, map.contentW)
  const w = clamp(viewW * s, Math.min(MIN_RECT_PX, map.trackW), map.trackW)
  const x = clamp(left * s, 0, map.trackW - w)
  return { x, w }
}

/** Track x → content x. */
export function overviewToContent(map: OverviewMap, x: number): number {
  return (x / Math.max(1, map.trackW)) * map.contentW
}

/** Scroll position that centers the viewport on track x. */
export function leftForTrackX(map: OverviewMap, x: number, viewW: number): number {
  return clampLeft(overviewToContent(map, x) - viewW / 2, map.contentW, viewW)
}

/** Dragging the rectangle's body by dx track px. */
export function leftForRectDrag(map: OverviewMap, startLeft: number, dx: number, viewW: number): number {
  return clampLeft(startLeft + overviewToContent(map, dx), map.contentW, viewW)
}

/**
 * Dragging one edge of the rectangle to track x. The opposite edge stays where it is, so the view zooms:
 * the range between the edges becomes the new screen. Returns null for a rectangle thinner than the minimum.
 */
export function viewForRectEdge(map: OverviewMap, view: View, edge: 'left' | 'right', x: number, cycles: number, viewW: number, b: ZoomBounds, pad = 0): View | null {
  const r = overviewRect(map, view.left, viewW)
  const lo = edge === 'left' ? x : r.x
  const hi = edge === 'right' ? x : r.x + r.w
  if (hi - lo < MIN_RECT_PX) return null
  const c0 = overviewToContent(map, lo) / view.zoom
  const c1 = overviewToContent(map, hi) / view.zoom
  const zoom = clampZoom(viewW / (c1 - c0), b)
  // keep the fixed edge fixed even when the zoom was clamped
  const left = edge === 'left' ? c1 * zoom - viewW : c0 * zoom
  return { zoom, left: clampLeft(left, contentWidth(cycles, zoom, pad), viewW) }
}

/* ── zoom history ──────────────────────────────────────────────────── */

/** Back and forward through views, like browser history: `index` is the entry the user is "at". */
export interface ZoomHistory {
  stack: View[]
  index: number
}

export const HISTORY_MAX = 40

export const emptyHistory = (): ZoomHistory => ({ stack: [], index: -1 })

const sameView = (a: View, b: View, viewW: number) => Math.abs(Math.log(a.zoom / b.zoom)) < 0.02 && Math.abs(a.left - b.left) < viewW * 0.05

/** Remember a view. It replaces nothing: later (forward) entries are dropped, and a view like the current one is not stored twice. */
export function recordView(h: ZoomHistory, view: View, viewW: number): ZoomHistory {
  const at = h.stack[h.index]
  if (at && sameView(at, view, viewW)) return h
  const stack = [...h.stack.slice(0, h.index + 1), view].slice(-HISTORY_MAX)
  return { stack, index: stack.length - 1 }
}

/** Step back from `current` (which is remembered so that "forward" can return to it). */
export function goBack(h: ZoomHistory, current: View, viewW: number): { history: ZoomHistory; view: View | null } {
  const h1 = recordView(h, current, viewW)
  if (h1.index <= 0) return { history: h1, view: null }
  const history = { stack: h1.stack, index: h1.index - 1 }
  return { history, view: h1.stack[history.index]! }
}

export function goForward(h: ZoomHistory): { history: ZoomHistory; view: View | null } {
  if (h.index >= h.stack.length - 1) return { history: h, view: null }
  const history = { stack: h.stack, index: h.index + 1 }
  return { history, view: h.stack[history.index]! }
}
